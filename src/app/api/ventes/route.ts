import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';

// Marqueur stocké dans les notes d'une vente mise à la corbeille.
// Il permet de restaurer exactement l'état précédent (statut, stock, dette).
const SOFT_DELETE_MARKER = '[CORBEILLE]';

type SoftDeleteMeta = {
  previousStatus?: string;
  stockRestored?: boolean;
  debtRemoved?: number;
  previousMontantRestant?: number;
};

function parseSoftDeleteMeta(notes?: string | null): SoftDeleteMeta | null {
  if (!notes) return null;
  const index = notes.lastIndexOf(SOFT_DELETE_MARKER);
  if (index < 0) return null;
  const raw = notes.slice(index + SOFT_DELETE_MARKER.length).split('\n')[0];
  try {
    return JSON.parse(raw) as SoftDeleteMeta;
  } catch {
    return null;
  }
}

function stripSoftDeleteMeta(notes?: string | null): string {
  if (!notes) return '';
  const index = notes.lastIndexOf(SOFT_DELETE_MARKER);
  if (index < 0) return notes;
  return notes.slice(0, index).trimEnd();
}

function deriveVenteStatus(montantPaye: number, montantRestant: number): string {
  if (montantRestant <= 0) return 'PAYE';
  return montantPaye > 0 ? 'PARTIEL' : 'IMPAYE';
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get('q') || '';
    const statut = searchParams.get('statut') || '';
    const pointVenteId = searchParams.get('pointVenteId');

    const whereClause: Record<string, unknown> = {
      // Exclure les commandes en ligne (gérées dans /commandes) et les annulées depuis la boutique
      NOT: { typeVente: 'COMMANDE_EN_LIGNE', statutPaiement: 'EN_ATTENTE' },
    };

    if (pointVenteId && !isNaN(parseInt(pointVenteId))) {
      whereClause.pointVenteId = parseInt(pointVenteId);
    }

    if (search) {
      whereClause.OR = [
        { reference: { contains: search } },
        { nomClient: { contains: search } },
        { telephoneClient: { contains: search } },
      ];
    }

    if (statut === 'SUPPRIMEE') {
      whereClause.statutPaiement = 'SUPPRIMEE';
    } else if (statut) {
      whereClause.statutPaiement = statut;
    } else {
      // Par défaut, les factures mises à la corbeille ne sont pas affichées.
      whereClause.statutPaiement = { not: 'SUPPRIMEE' };
    }

    const ventes = await prisma.vente.findMany({
      where: whereClause,
      include: {
        client: true,
        vendeur: true,
        pointVente: true,
        lignes: true,
        factures: true,
      },
      orderBy: { dateVente: 'desc' },
      take: 100,
    });

    return NextResponse.json({
      success: true,
      ventes,
    });
  } catch (error) {
    console.error('Erreur API Ventes:', error);
    return NextResponse.json({ success: false, error: 'Erreur chargement ventes' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const id = parseInt(String(body?.id ?? ''));
    const action = String(body?.action ?? '').toUpperCase();

    if (!id || isNaN(id)) {
      return NextResponse.json({ success: false, error: 'ID de la vente requis' }, { status: 400 });
    }

    if (!['ANNULER', 'RESTAURER', 'VALIDER_BROUILLON'].includes(action)) {
      return NextResponse.json({ success: false, error: 'Action invalide' }, { status: 400 });
    }

    const vente = await prisma.vente.findUnique({
      where: { id },
      include: {
        lignes: {
          include: {
            variante: { include: { produit: true } },
          },
        },
        factures: true,
      },
    });

    if (!vente) {
      return NextResponse.json({ success: false, error: 'Vente introuvable' }, { status: 404 });
    }

    if (action === 'VALIDER_BROUILLON') {
      if (vente.statutPaiement !== 'BROUILLON') {
        return NextResponse.json({ success: false, error: "Cette vente n'est pas en brouillon" }, { status: 400 });
      }

      const statutFinal = deriveVenteStatus(vente.montantPaye, vente.montantRestant);

      await prisma.$transaction(async (tx) => {
        // 1. Décrémenter le stock des lignes et tracer les mouvements
        for (const ligne of vente.lignes) {
          if (!ligne.varianteId || !(ligne.quantite > 0)) continue;

          const stockPoint = await tx.stockParPoint.findUnique({
            where: {
              varianteId_pointDeVenteId: {
                varianteId: ligne.varianteId,
                pointDeVenteId: vente.pointVenteId,
              },
            },
          });

          if (stockPoint) {
            await tx.stockParPoint.update({
              where: { id: stockPoint.id },
              data: { quantite: Math.max(0, stockPoint.quantite - ligne.quantite) },
            });
          }

          const variante = await tx.produitVariante.findUnique({
            where: { id: ligne.varianteId },
            select: { quantiteStock: true },
          });
          if (variante) {
            await tx.produitVariante.update({
              where: { id: ligne.varianteId },
              data: { quantiteStock: Math.max(0, variante.quantiteStock - ligne.quantite) },
            });
          }

          const stockAvant = stockPoint?.quantite ?? variante?.quantiteStock ?? 0;
          const stockApres = Math.max(0, stockAvant - ligne.quantite);
          await tx.stockMouvement.create({
            data: {
              varianteId: ligne.varianteId,
              pointDeVenteId: vente.pointVenteId,
              typeMouvement: 'VENTE',
              quantite: -ligne.quantite,
              stockAvant,
              stockApres,
              motif: `Validation facture brouillon ${vente.reference}`,
              referenceDoc: vente.reference,
            },
          });
        }

        // 2. Appliquer la dette client si la facture validée reste impayée
        if (vente.clientId && vente.montantRestant > 0) {
          await tx.client.update({
            where: { id: vente.clientId },
            data: { soldeDette: { increment: vente.montantRestant } },
          });
        }

        // 3. Passer la vente et la facture au statut final
        await tx.vente.update({
          where: { id },
          data: {
            statutPaiement: statutFinal,
            notes: vente.notes ? `${vente.notes}\n[VALIDÉE le ${new Date().toLocaleString('fr-FR')}]` : `[VALIDÉE le ${new Date().toLocaleString('fr-FR')}]`,
          },
        });

        const factureIds = vente.factures.map((f) => f.id);
        if (factureIds.length > 0) {
          await tx.facture.updateMany({
            where: { id: { in: factureIds } },
            data: { statut: statutFinal === 'PAYE' ? 'PAYEE' : 'IMPAYEE' },
          });
        }
      }, {
        maxWait: 20000,
        timeout: 45000,
      });

      return NextResponse.json({
        success: true,
        message: `La facture brouillon ${vente.reference} a été validée. Le stock a été mis à jour.`,
        statutPaiement: statutFinal,
      });
    }

    if (action === 'RESTAURER') {
      if (vente.statutPaiement !== 'SUPPRIMEE') {
        return NextResponse.json(
          { success: false, error: "Cette facture n'est pas dans la corbeille" },
          { status: 400 }
        );
      }

      const meta = parseSoftDeleteMeta(vente.notes);
      const previousStatus =
        meta?.previousStatus && ['PAYE', 'PARTIEL', 'IMPAYE', 'ANNULEE'].includes(meta.previousStatus)
          ? meta.previousStatus
          : deriveVenteStatus(vente.montantPaye, vente.montantRestant);
      const stockWasRestored = meta?.stockRestored === true;
      const debtRemoved = Math.max(0, Number(meta?.debtRemoved) || 0);
      const restoredMontantRestant = Math.max(
        0,
        Number(meta?.previousMontantRestant ?? vente.montantRestant) || 0
      );
      // Une facture déjà annulée avait déjà rendu son stock : à la restauration
      // on la remet simplement en "Annulée" sans re-toucher au stock ni à la dette.
      const shouldAdjustStock = stockWasRestored && previousStatus !== 'ANNULEE';
      const shouldAdjustDebt = previousStatus !== 'ANNULEE' && debtRemoved > 0;

      await prisma.$transaction(async (tx) => {
        // 1. Re-déduire le stock qui avait été restitué à la suppression
        if (shouldAdjustStock) {
          for (const ligne of vente.lignes) {
            if (!ligne.varianteId || !(ligne.quantite > 0) || !ligne.variante?.produit?.actif) continue;

            const stockPoint = await tx.stockParPoint.findUnique({
              where: {
                varianteId_pointDeVenteId: {
                  varianteId: ligne.varianteId,
                  pointDeVenteId: vente.pointVenteId,
                },
              },
            });

            if (stockPoint) {
              await tx.stockParPoint.update({
                where: { id: stockPoint.id },
                data: { quantite: Math.max(0, stockPoint.quantite - ligne.quantite) },
              });
            }

            const variante = await tx.produitVariante.findUnique({
              where: { id: ligne.varianteId },
              select: { quantiteStock: true },
            });
            if (variante) {
              await tx.produitVariante.update({
                where: { id: ligne.varianteId },
                data: { quantiteStock: Math.max(0, variante.quantiteStock - ligne.quantite) },
              });
            }

            const stockAvant = stockPoint?.quantite ?? 0;
            await tx.stockMouvement.create({
              data: {
                varianteId: ligne.varianteId,
                pointDeVenteId: vente.pointVenteId,
                typeMouvement: 'VENTE',
                quantite: -ligne.quantite,
                stockAvant,
                stockApres: Math.max(0, stockAvant - ligne.quantite),
                motif: `Restauration facture ${vente.reference}`,
                referenceDoc: vente.reference,
              },
            });
          }
        }

        // 2. Ré-appliquer la dette client retirée lors de la suppression
        if (vente.clientId && shouldAdjustDebt) {
          await tx.client.update({
            where: { id: vente.clientId },
            data: { soldeDette: { increment: debtRemoved } },
          });
        }

        // 3. Restaurer le statut des factures
        const factureIds = vente.factures.map((f) => f.id);
        if (factureIds.length > 0) {
          const factureStatut =
            previousStatus === 'ANNULEE'
              ? 'ANNULEE'
              : restoredMontantRestant <= 0
              ? 'PAYEE'
              : 'IMPAYEE';
          await tx.facture.updateMany({
            where: { id: { in: factureIds } },
            data: { statut: factureStatut },
          });
        }

        // 4. Restaurer la vente et retirer le marqueur de corbeille
        await tx.vente.update({
          where: { id },
          data: {
            statutPaiement: previousStatus,
            montantRestant: restoredMontantRestant,
            notes: stripSoftDeleteMeta(vente.notes) || null,
          },
        });
      }, {
        maxWait: 20000,
        timeout: 45000,
      });

      return NextResponse.json({
        success: true,
        message: `La facture ${vente.reference} a été restaurée.`,
      });
    }

    if (vente.statutPaiement === 'ANNULEE') {
      return NextResponse.json({ success: false, error: 'Cette vente est déjà annulée' }, { status: 400 });
    }

    if (vente.statutPaiement === 'SUPPRIMEE') {
      return NextResponse.json(
        { success: false, error: "Cette facture est dans la corbeille. Restaurez-la avant de l'annuler." },
        { status: 400 }
      );
    }

    await prisma.$transaction(async (tx) => {
      // 1. Restaurer le stock
      for (const ligne of vente.lignes) {
        if (ligne.varianteId && ligne.quantite > 0 && ligne.variante?.produit?.actif) {
          const stockPoint = await tx.stockParPoint.findUnique({
            where: {
              varianteId_pointDeVenteId: {
                varianteId: ligne.varianteId,
                pointDeVenteId: vente.pointVenteId,
              },
            },
          });

          if (stockPoint) {
            await tx.stockParPoint.update({
              where: { id: stockPoint.id },
              data: { quantite: { increment: ligne.quantite } },
            });
          } else {
            await tx.stockParPoint.create({
              data: {
                varianteId: ligne.varianteId,
                pointDeVenteId: vente.pointVenteId,
                quantite: ligne.quantite,
              },
            });
          }

          await tx.produitVariante.updateMany({
            where: { id: ligne.varianteId },
            data: { quantiteStock: { increment: ligne.quantite } },
          });
        }
      }

      // 2. Supprimer les mouvements de stock liés à cette vente
      await tx.stockMouvement.deleteMany({
        where: { referenceDoc: vente.reference },
      });

      // 3. Ajuster la dette client si la vente avait un reste à payer
      if (vente.clientId && vente.montantRestant > 0) {
        const clientActuel = await tx.client.findUnique({
          where: { id: vente.clientId },
          select: { soldeDette: true },
        });
        const detteActuelle = clientActuel?.soldeDette || 0;
        if (detteActuelle > 0) {
          const detteADeduire = Math.min(vente.montantRestant, detteActuelle);
          await tx.client.update({
            where: { id: vente.clientId },
            data: { soldeDette: { decrement: detteADeduire } },
          });
        }
      }

      // 4. Supprimer les paiements de dette liés à cette vente
      await tx.paiementDette.deleteMany({
        where: { venteId: id },
      });

      // 5. Marquer les factures comme annulées (on garde la trace)
      const factureIds = vente.factures.map((f) => f.id);
      if (factureIds.length > 0) {
        await tx.facture.updateMany({
          where: { id: { in: factureIds } },
          data: { statut: 'ANNULEE' },
        });
      }

      // 6. Marquer la vente comme annulée (on garde la trace)
      const noteAnnulation = `[ANNULÉE le ${new Date().toLocaleString('fr-FR')}]`;
      await tx.vente.update({
        where: { id },
        data: {
          statutPaiement: 'ANNULEE',
          montantRestant: 0,
          notes: vente.notes ? `${vente.notes}\n${noteAnnulation}` : noteAnnulation,
        },
      });
    }, {
      maxWait: 20000,
      timeout: 45000,
    });

    return NextResponse.json({
      success: true,
      message: `La vente ${vente.reference} a été annulée. Le stock a été restauré.`,
    });
  } catch (error) {
    console.error('Erreur API Ventes PATCH (annulation):', error);
    return NextResponse.json({ success: false, error: "Erreur lors de l'annulation de la vente" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const idParam = searchParams.get('id');
    let id = idParam ? parseInt(idParam) : null;

    if (!id) {
      try {
        const body = await request.json();
        if (body.id) id = parseInt(body.id);
      } catch {
        // ignore
      }
    }

    if (!id || isNaN(id)) {
      return NextResponse.json({ success: false, error: 'ID de la facture/vente requis' }, { status: 400 });
    }

    const vente = await prisma.vente.findUnique({
      where: { id },
      include: {
        lignes: {
          include: {
            variante: {
              include: {
                produit: true,
              },
            },
          },
        },
        client: true,
        factures: true,
      },
    });

    if (!vente) {
      return NextResponse.json({ success: false, error: 'Facture / vente introuvable' }, { status: 404 });
    }

    if (vente.statutPaiement === 'SUPPRIMEE') {
      return NextResponse.json(
        { success: false, error: 'Cette facture est déjà dans la corbeille' },
        { status: 400 }
      );
    }

    const previousStatus = vente.statutPaiement;
    // Une vente déjà annulée a déjà restitué son stock et sa dette : on ne les touche pas une 2e fois.
    const alreadyCancelled = previousStatus === 'ANNULEE';
    let stockRestored = false;
    let debtRemoved = 0;

    await prisma.$transaction(async (tx) => {
      if (!alreadyCancelled) {
        // 1. Restaurer le stock si les variantes existent et sont actives
        for (const ligne of vente.lignes) {
          if (ligne.varianteId && ligne.quantite > 0 && ligne.variante?.produit?.actif) {
            const stockPoint = await tx.stockParPoint.findUnique({
              where: {
                varianteId_pointDeVenteId: {
                  varianteId: ligne.varianteId,
                  pointDeVenteId: vente.pointVenteId,
                },
              },
            });

            if (stockPoint) {
              await tx.stockParPoint.update({
                where: { id: stockPoint.id },
                data: { quantite: { increment: ligne.quantite } },
              });
            } else {
              await tx.stockParPoint.create({
                data: {
                  varianteId: ligne.varianteId,
                  pointDeVenteId: vente.pointVenteId,
                  quantite: ligne.quantite,
                },
              });
            }

            await tx.produitVariante.updateMany({
              where: { id: ligne.varianteId },
              data: { quantiteStock: { increment: ligne.quantite } },
            });
          }
        }

        // 2. Retirer les mouvements de stock liés à la vente
        await tx.stockMouvement.deleteMany({
          where: { referenceDoc: vente.reference },
        });

        // 3. Ajuster la dette du client si un montant restait dû (sans jamais passer en négatif)
        if (vente.clientId && vente.montantRestant > 0) {
          const clientActuel = await tx.client.findUnique({
            where: { id: vente.clientId },
            select: { soldeDette: true },
          });
          const detteActuelle = clientActuel?.soldeDette || 0;
          if (detteActuelle > 0) {
            debtRemoved = Math.min(vente.montantRestant, detteActuelle);
            if (debtRemoved > 0) {
              await tx.client.update({
                where: { id: vente.clientId },
                data: { soldeDette: { decrement: debtRemoved } },
              });
            }
          }
        }

        stockRestored = true;
      }

      // 4. Marquer les factures comme supprimées (on conserve la trace)
      const factureIds = vente.factures.map((f) => f.id);
      if (factureIds.length > 0) {
        await tx.facture.updateMany({
          where: { id: { in: factureIds } },
          data: { statut: 'SUPPRIMEE' },
        });
      }

      // 5. Mettre la vente à la corbeille (sans la supprimer définitivement)
      const meta = JSON.stringify({
        previousStatus,
        stockRestored,
        debtRemoved,
        previousMontantRestant: vente.montantRestant,
      });
      const baseNotes = vente.notes && vente.notes.trim() ? `${vente.notes.trimEnd()}\n` : '';
      await tx.vente.update({
        where: { id },
        data: {
          statutPaiement: 'SUPPRIMEE',
          montantRestant: 0,
          notes: `${baseNotes}${SOFT_DELETE_MARKER}${meta}`,
        },
      });
    }, {
      maxWait: 20000,
      timeout: 45000,
    });

    return NextResponse.json({
      success: true,
      message: `La facture ${vente.reference} a été mise à la corbeille. Elle peut être restaurée depuis l'onglet « Supprimées ».`,
    });
  } catch (error) {
    console.error('Erreur API Ventes DELETE:', error);
    return NextResponse.json({ success: false, error: 'Erreur lors de la suppression de la facture' }, { status: 500 });
  }
}

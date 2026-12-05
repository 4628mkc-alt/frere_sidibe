import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';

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

    if (statut) {
      whereClause.statutPaiement = statut;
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

    if (action !== 'ANNULER') {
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

    if (vente.statutPaiement === 'ANNULEE') {
      return NextResponse.json({ success: false, error: 'Cette vente est déjà annulée' }, { status: 400 });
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

    await prisma.$transaction(async (tx) => {
      // 1. Restaurer le stock si les variantes existent et sont actives
      for (const ligne of vente.lignes) {
        if (ligne.varianteId && ligne.quantite > 0) {
          // Si la variante et son produit sont encore actifs, on restaure le stock
          if (ligne.variante?.produit?.actif) {
            await tx.stockParPoint.updateMany({
              where: {
                pointDeVenteId: vente.pointVenteId,
                varianteId: ligne.varianteId,
              },
              data: {
                quantite: { increment: ligne.quantite },
              },
            });

            await tx.produitVariante.updateMany({
              where: { id: ligne.varianteId },
              data: {
                quantiteStock: { increment: ligne.quantite },
              },
            });
          }
        }
      }

      // 2. Mouvement de stock lié à la référence de la vente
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
          const detteADeduire = Math.min(vente.montantRestant, detteActuelle);
          await tx.client.update({
            where: { id: vente.clientId },
            data: {
              soldeDette: { decrement: detteADeduire },
            },
          });
        }
      }

      // 4. Supprimer les paiements de dette enregistrés pour cette vente
      await tx.paiementDette.deleteMany({
        where: { venteId: id },
      });

      // 5. Supprimer les factures et leurs lignes
      const factureIds = vente.factures.map((f) => f.id);
      if (factureIds.length > 0) {
        await tx.factureLigne.deleteMany({
          where: { factureId: { in: factureIds } },
        });
        await tx.facture.deleteMany({
          where: { id: { in: factureIds } },
        });
      }

      // 6. Supprimer les lignes de vente
      await tx.venteLigne.deleteMany({
        where: { venteId: id },
      });

      // 7. Supprimer la vente
      await tx.vente.delete({
        where: { id },
      });
    }, {
      maxWait: 20000,
      timeout: 45000,
    });

    return NextResponse.json({
      success: true,
      message: `La facture ${vente.reference} a été définitivement supprimée.`,
    });
  } catch (error) {
    console.error('Erreur API Ventes DELETE:', error);
    return NextResponse.json({ success: false, error: 'Erreur lors de la suppression de la facture' }, { status: 500 });
  }
}

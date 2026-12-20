import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getActorId } from '@/lib/actor';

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

class HttpError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

function parseStrictNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const normalized = typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
  return Number.isFinite(normalized) ? normalized : null;
}

function roundQty(value: number): number {
  return Math.round(value * 1000) / 1000;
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
      const orConditions: Record<string, unknown>[] = [
        { reference: { contains: search, mode: 'insensitive' } },
        { nomClient: { contains: search, mode: 'insensitive' } },
        { telephoneClient: { contains: search } },
        { client: { nom: { contains: search, mode: 'insensitive' } } },
      ];

      // Recherche par montant : « 284000 », « 284 000 », « 284 000 GNF »…
      if (/^[\d\s.,]+(gnf)?$/i.test(search.trim())) {
        const digits = search.replace(/[^\d]/g, '');
        const montant = Number(digits);
        if (Number.isFinite(montant) && montant > 0) {
          orConditions.push(
            { total: { equals: montant } },
            { montantPaye: { equals: montant } },
            { montantRestant: { equals: montant } }
          );
        }
      }

      // Recherche par statut, y compris les libellés affichés dans l'interface
      const statutNormalise = search
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();
      const statuts: Record<string, string> = {
        paye: 'PAYE',
        payee: 'PAYE',
        impaye: 'IMPAYE',
        impayee: 'IMPAYE',
        commencer: 'PARTIEL',
        acompte: 'PARTIEL',
        partiel: 'PARTIEL',
        brouillon: 'BROUILLON',
        annule: 'ANNULEE',
        annulee: 'ANNULEE',
        supprime: 'SUPPRIMEE',
        supprimee: 'SUPPRIMEE',
        credit: 'IMPAYE',
      };
      const statutTrouve = statuts[statutNormalise];
      if (statutTrouve) {
        orConditions.push({ statutPaiement: statutTrouve });
      }

      whereClause.OR = orConditions;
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
              utilisateurId: getActorId(request),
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
                utilisateurId: getActorId(request),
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

// Modifier entièrement une facture / vente (correction d'erreur)
export async function PUT(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const id = parseInt(String(body?.id ?? ''));
    if (!id || isNaN(id)) {
      return NextResponse.json({ success: false, error: 'ID de la facture / vente requis' }, { status: 400 });
    }

    const rawLignes = body?.lignes;
    if (!Array.isArray(rawLignes) || rawLignes.length === 0) {
      return NextResponse.json(
        { success: false, error: 'La facture doit contenir au moins un article.' },
        { status: 400 }
      );
    }

    const result = await prisma.$transaction(
      async (tx) => {
        const vente = await tx.vente.findUnique({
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

        if (!vente) throw new HttpError('Facture / vente introuvable', 404);
        if (vente.statutPaiement === 'SUPPRIMEE') {
          throw new HttpError("Cette facture est dans la corbeille. Restaurez-la avant de la modifier.", 400);
        }
        if (vente.statutPaiement === 'ANNULEE') {
          throw new HttpError('Cette facture est annulée et ne peut pas être modifiée.', 400);
        }
        if (vente.statutPaiement === 'EN_ATTENTE') {
          throw new HttpError(
            'Cette commande en ligne est en attente de validation et ne peut pas être modifiée depuis les factures.',
            400
          );
        }

        const estBrouillon = vente.statutPaiement === 'BROUILLON';

        // 1. Lire et valider les lignes envoyées
        const lignesRequete: Array<{
          varianteId: number | null;
          nomProduitSaisi: string;
          varianteInfoSaisie: string | null;
          quantite: number;
          prixUnitaire: number;
          coutUnitaireSaisi: number;
        }> = [];
        const varianteIdsDemandes = new Set<number>();

        rawLignes.forEach((raw: Record<string, unknown>, index: number) => {
          let varianteId: number | null = null;
          if (raw?.varianteId !== null && raw?.varianteId !== undefined && String(raw.varianteId).trim() !== '') {
            const parsed = parseInt(String(raw.varianteId), 10);
            if (!Number.isFinite(parsed)) {
              throw new HttpError(`Ligne ${index + 1} : variante invalide.`, 400);
            }
            varianteId = parsed;
            varianteIdsDemandes.add(parsed);
          }

          const quantite = parseStrictNumber(raw?.quantite);
          if (quantite === null || quantite <= 0) {
            throw new HttpError(`Ligne ${index + 1} : la quantité doit être supérieure à 0.`, 400);
          }

          const prix = parseStrictNumber(raw?.prixUnitaire);
          if (prix === null || prix < 0) {
            throw new HttpError(`Ligne ${index + 1} : le prix unitaire est invalide.`, 400);
          }

          const cout = parseStrictNumber(raw?.coutUnitaire);
          lignesRequete.push({
            varianteId,
            nomProduitSaisi: String(raw?.nomProduit ?? raw?.nom ?? '').trim(),
            varianteInfoSaisie:
              raw?.varianteInfo !== null && raw?.varianteInfo !== undefined
                ? String(raw.varianteInfo).trim() || null
                : null,
            quantite: roundQty(quantite),
            prixUnitaire: Math.max(0, Math.round(prix)),
            coutUnitaireSaisi: cout !== null && cout >= 0 ? Math.round(cout) : 0,
          });
        });

        // 2. Charger les variantes concernées (anciennes + nouvelles)
        const tousVarianteIds = new Set<number>();
        for (const ligne of vente.lignes) {
          if (ligne.varianteId) tousVarianteIds.add(ligne.varianteId);
        }
        for (const varianteId of varianteIdsDemandes) tousVarianteIds.add(varianteId);

        const variantesDb =
          tousVarianteIds.size > 0
            ? await tx.produitVariante.findMany({
                where: { id: { in: Array.from(tousVarianteIds) } },
                include: { produit: { select: { id: true, nom: true } } },
              })
            : [];
        const varianteMap = new Map(variantesDb.map((v) => [v.id, v]));

        // Le prix d'une facture ne peut pas être abaissé sous le prix fixé à l'entrée du produit
        for (const [index, ligne] of lignesRequete.entries()) {
          if (!ligne.varianteId) continue;
          const prixFixe = varianteMap.get(ligne.varianteId)?.prix;
          if (prixFixe !== undefined && ligne.prixUnitaire < prixFixe) {
            throw new HttpError(
              `Ligne ${index + 1} : le prix (${Math.round(ligne.prixUnitaire)} GNF) ne peut pas être inférieur au prix fixé (${Math.round(prixFixe)} GNF).`,
              400
            );
          }
        }

        const coutHistoriqueParVariante = new Map<number, number>();
        for (const ligne of vente.lignes) {
          if (ligne.varianteId && !coutHistoriqueParVariante.has(ligne.varianteId)) {
            coutHistoriqueParVariante.set(ligne.varianteId, Number(ligne.coutUnitaire) || 0);
          }
        }

        const nouvellesLignes = lignesRequete.map((ligne, index) => {
          if (ligne.varianteId) {
            const variante = varianteMap.get(ligne.varianteId);
            if (!variante) {
              throw new HttpError(
                `Ligne ${index + 1} : article / variante introuvable (ID ${ligne.varianteId}).`,
                400
              );
            }
            const nomProduit = variante.produit?.nom || ligne.nomProduitSaisi || 'Article';
            const varianteInfo =
              `${variante.taille || ''} ${variante.couleur || ''}`.trim() ||
              ligne.varianteInfoSaisie ||
              null;
            const coutUnitaire = coutHistoriqueParVariante.has(ligne.varianteId)
              ? coutHistoriqueParVariante.get(ligne.varianteId)!
              : Number(variante.coutAchat) || 0;

            return {
              varianteId: ligne.varianteId as number | null,
              produitId: variante.produitId as number | null,
              nomProduit,
              varianteInfo,
              quantite: ligne.quantite,
              prixUnitaire: ligne.prixUnitaire,
              coutUnitaire,
              totalLigne: Math.round(ligne.quantite * ligne.prixUnitaire),
            };
          }

          if (!ligne.nomProduitSaisi) {
            throw new HttpError(`Ligne ${index + 1} : le nom de l'article est requis.`, 400);
          }

          return {
            varianteId: null as number | null,
            produitId: null as number | null,
            nomProduit: ligne.nomProduitSaisi,
            varianteInfo: ligne.varianteInfoSaisie,
            quantite: ligne.quantite,
            prixUnitaire: ligne.prixUnitaire,
            coutUnitaire: ligne.coutUnitaireSaisi,
            totalLigne: Math.round(ligne.quantite * ligne.prixUnitaire),
          };
        });

        // 3. Client lié
        let nouveauClientId: number | null = vente.clientId ?? null;
        if (Object.prototype.hasOwnProperty.call(body, 'clientId')) {
          const rawClientId = body.clientId;
          if (rawClientId === null || rawClientId === undefined || String(rawClientId).trim() === '') {
            nouveauClientId = null;
          } else {
            const parsedClientId = parseInt(String(rawClientId), 10);
            if (!Number.isFinite(parsedClientId)) {
              throw new HttpError('Client sélectionné invalide.', 400);
            }
            nouveauClientId = parsedClientId;
          }
        }

        const clientCible = nouveauClientId
          ? await tx.client.findUnique({
              where: { id: nouveauClientId },
              select: { id: true, nom: true, telephone: true, soldeDette: true },
            })
          : null;
        if (nouveauClientId && !clientCible) {
          throw new HttpError('Client sélectionné introuvable.', 400);
        }

        const nomClientSaisi =
          body?.nomClient !== undefined ? String(body.nomClient ?? '').trim() : (vente.nomClient ?? '');
        const telephoneSaisi =
          body?.telephoneClient !== undefined
            ? String(body.telephoneClient ?? '').trim()
            : (vente.telephoneClient ?? '');
        const nomClient = nomClientSaisi || clientCible?.nom || null;
        const telephoneClient = telephoneSaisi || clientCible?.telephone || null;

        // 4. Date, mode de paiement, notes
        let dateVente = vente.dateVente;
        if (body?.dateVente !== undefined && body.dateVente !== null && String(body.dateVente).trim() !== '') {
          const parsedDate = new Date(String(body.dateVente));
          if (isNaN(parsedDate.getTime())) {
            throw new HttpError('Date de facture invalide.', 400);
          }
          dateVente = parsedDate;
        }

        const modePaiement =
          body?.modePaiement !== undefined && String(body.modePaiement).trim() !== ''
            ? String(body.modePaiement).trim()
            : vente.modePaiement;

        const notes =
          body?.notes !== undefined ? String(body.notes ?? '').trim() || null : vente.notes;

        // 5. Recalcul des totaux
        const sousTotal = nouvellesLignes.reduce((sum, l) => sum + l.totalLigne, 0);
        const remiseSaisie = body?.remise !== undefined ? parseStrictNumber(body.remise) : null;
        const remiseBrute = remiseSaisie !== null ? remiseSaisie : Number(vente.remise) || 0;
        const remise = Math.min(Math.max(0, Math.round(remiseBrute)), sousTotal);
        const total = Math.max(0, sousTotal - remise);

        const paiementSaisi = body?.montantPaye !== undefined ? parseStrictNumber(body.montantPaye) : null;
        const montantPaye = Math.max(
          0,
          Math.round(paiementSaisi !== null ? paiementSaisi : Number(vente.montantPaye) || 0)
        );
        const montantRestant = Math.max(0, total - montantPaye);
        const statutPaiement = estBrouillon ? 'BROUILLON' : deriveVenteStatus(montantPaye, montantRestant);

        // 6. Ajuster le stock de la boutique et les mouvements (hors brouillon)
        if (!estBrouillon) {
          let utilisateurId: number | null = null;
          const utilisateurCandidat = parseInt(String(body?.utilisateurId ?? ''), 10);
          if (Number.isFinite(utilisateurCandidat)) {
            const u = await tx.user.findUnique({ where: { id: utilisateurCandidat }, select: { id: true } });
            if (u) utilisateurId = u.id;
          }

          const quantiteAncienne = new Map<number, number>();
          for (const ligne of vente.lignes) {
            if (ligne.varianteId && ligne.quantite > 0) {
              quantiteAncienne.set(
                ligne.varianteId,
                (quantiteAncienne.get(ligne.varianteId) || 0) + ligne.quantite
              );
            }
          }
          const quantiteNouvelle = new Map<number, number>();
          for (const ligne of nouvellesLignes) {
            if (ligne.varianteId) {
              quantiteNouvelle.set(
                ligne.varianteId,
                (quantiteNouvelle.get(ligne.varianteId) || 0) + ligne.quantite
              );
            }
          }

          const variantesImpactees = new Set<number>([
            ...Array.from(quantiteAncienne.keys()),
            ...Array.from(quantiteNouvelle.keys()),
          ]);

          for (const varianteId of variantesImpactees) {
            const qteAvant = quantiteAncienne.get(varianteId) || 0;
            const qteApres = quantiteNouvelle.get(varianteId) || 0;
            // delta > 0 : stock remis en boutique ; delta < 0 : stock supplémentaire sorti
            const delta = roundQty(qteAvant - qteApres);
            if (Math.abs(delta) < 1e-9) continue;

            const variante = varianteMap.get(varianteId);
            if (!variante) continue;

            const stockPoint = await tx.stockParPoint.findUnique({
              where: {
                varianteId_pointDeVenteId: {
                  varianteId,
                  pointDeVenteId: vente.pointVenteId,
                },
              },
            });
            const stockPointAvant = Number(stockPoint?.quantite ?? 0);

            if (delta < 0 && stockPointAvant + 1e-9 < -delta) {
              const infoVar = [variante.taille, variante.couleur].filter(Boolean).join(' ');
              const nomVar = variante.produit?.nom || `Variante #${varianteId}`;
              throw new HttpError(
                `Stock insuffisant pour « ${nomVar}${infoVar ? ` (${infoVar})` : ''} » dans cette boutique : disponible ${stockPointAvant}, il manque ${roundQty(-delta)}.`,
                400
              );
            }

            const stockPointApres = Math.max(0, roundQty(stockPointAvant + delta));

            if (stockPoint) {
              await tx.stockParPoint.update({
                where: { id: stockPoint.id },
                data: { quantite: stockPointApres },
              });
            } else {
              await tx.stockParPoint.create({
                data: {
                  varianteId,
                  pointDeVenteId: vente.pointVenteId,
                  quantite: stockPointApres,
                  stockMin: 3,
                },
              });
            }

            const stockGlobalAvant = Number(variante.quantiteStock ?? 0);
            await tx.produitVariante.update({
              where: { id: varianteId },
              data: { quantiteStock: Math.max(0, roundQty(stockGlobalAvant + delta)) },
            });

            await tx.stockMouvement.create({
              data: {
                varianteId,
                pointDeVenteId: vente.pointVenteId,
                typeMouvement: 'AJUSTEMENT',
                quantite: delta,
                stockAvant: roundQty(stockPointAvant),
                stockApres: stockPointApres,
                motif: `Correction facture ${vente.reference}`,
                referenceDoc: vente.reference,
                utilisateurId: getActorId(request) ?? utilisateurId ?? undefined,
              },
            });
          }
        }

        // 7. Ajuster la dette du client (hors brouillon)
        if (!estBrouillon) {
          const ancienRestant = Math.max(0, Math.round(Number(vente.montantRestant) || 0));
          const ancienClientId = vente.clientId ?? null;

          if (ancienClientId && ancienClientId !== nouveauClientId && ancienRestant > 0) {
            const ancienClient = await tx.client.findUnique({
              where: { id: ancienClientId },
              select: { id: true, soldeDette: true },
            });
            if (ancienClient) {
              await tx.client.update({
                where: { id: ancienClientId },
                data: {
                  soldeDette: Math.max(
                    0,
                    roundQty((Number(ancienClient.soldeDette) || 0) - ancienRestant)
                  ),
                },
              });
            }
          }

          if (nouveauClientId && clientCible) {
            if (nouveauClientId === ancienClientId) {
              const deltaDette = montantRestant - ancienRestant;
              if (Math.abs(deltaDette) > 1e-6) {
                await tx.client.update({
                  where: { id: nouveauClientId },
                  data: {
                    soldeDette: Math.max(
                      0,
                      roundQty((Number(clientCible.soldeDette) || 0) + deltaDette)
                    ),
                  },
                });
              }
            } else if (montantRestant > 0) {
              await tx.client.update({
                where: { id: nouveauClientId },
                data: {
                  soldeDette: roundQty((Number(clientCible.soldeDette) || 0) + montantRestant),
                },
              });
            }
          }
        }

        // 8. Remplacer les lignes et mettre à jour la vente
        await tx.venteLigne.deleteMany({ where: { venteId: vente.id } });

        const venteMiseAJour = await tx.vente.update({
          where: { id: vente.id },
          data: {
            dateVente,
            nomClient,
            telephoneClient,
            clientId: nouveauClientId,
            modePaiement,
            total,
            sousTotal,
            remise,
            montantPaye,
            montantRestant,
            statutPaiement,
            notes,
            lignes: {
              create: nouvellesLignes.map((l) => ({
                produitId: l.produitId,
                varianteId: l.varianteId,
                nomProduit: l.nomProduit,
                varianteInfo: l.varianteInfo ?? undefined,
                quantite: l.quantite,
                prixUnitaire: l.prixUnitaire,
                coutUnitaire: l.coutUnitaire,
                totalLigne: l.totalLigne,
              })),
            },
          },
          include: {
            client: true,
            vendeur: true,
            pointVente: true,
            lignes: true,
            factures: true,
          },
        });

        // 9. Synchroniser la / les facture(s) associée(s)
        const statutFacture = estBrouillon ? 'BROUILLON' : montantRestant <= 0 ? 'PAYEE' : 'IMPAYEE';
        for (const facture of vente.factures) {
          await tx.factureLigne.deleteMany({ where: { factureId: facture.id } });
          await tx.facture.update({
            where: { id: facture.id },
            data: {
              dateFacture: dateVente,
              totalFacture: total,
              sousTotal,
              remise,
              statut: statutFacture,
              lignes: {
                create: nouvellesLignes.map((l) => ({
                  varianteId: l.varianteId,
                  description: l.nomProduit,
                  quantite: l.quantite,
                  prixUnitaire: l.prixUnitaire,
                  totalLigne: l.totalLigne,
                })),
              },
            },
          });
        }

        return venteMiseAJour;
      },
      {
        maxWait: 20000,
        timeout: 45000,
      }
    );

    return NextResponse.json({
      success: true,
      message: `La facture ${result.reference} a été modifiée avec succès.`,
      vente: result,
    });
  } catch (error) {
    if (error instanceof HttpError || (error as { name?: string })?.name === 'HttpError') {
      const httpError = error as HttpError;
      return NextResponse.json(
        { success: false, error: httpError.message || 'Requête invalide' },
        { status: httpError.status || 400 }
      );
    }
    console.error('Erreur API Ventes PUT (modification):', error);
    return NextResponse.json(
      { success: false, error: 'Erreur lors de la modification de la facture' },
      { status: 500 }
    );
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

import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { notifyAdminLowStock } from '@/lib/sms';
import { notifyAdminLowStockEmail } from '@/lib/email';
import { getActorId } from '@/lib/actor';
import { readSettings } from '@/lib/settingsStore';
import {
  applyBoutiqueMarkup,
  computeBoutiquePriceBoundaries,
  getBoutiquePriceConfig,
  resolveBoutiqueAdjustmentPercent,
} from '@/lib/boutiquePricing';
import { buildAutoVirement } from '@/lib/virementAuto';
import { buildAutoDepense } from '@/lib/depenseAuto';

interface CheckoutItem {
  produitId?: number;
  varianteId?: number;
  nom: string;
  taille?: string;
  couleur?: string;
  quantite: number | string;
  prix: number | string;
  coutAchat?: number | string;
}

interface LigneVente extends Omit<CheckoutItem, 'quantite' | 'prix' | 'coutAchat'> {
  quantite: number;
  prix: number;
  coutAchat: number;
  totalLigne: number;
}

/** Convertit un montant reçu du client en entier GNF, en ignorant les valeurs invalides. */
function parseAmount(value: unknown): number {
  const nombre = typeof value === 'number' ? value : parseFloat(String(value ?? 0));
  return Number.isFinite(nombre) ? Math.round(nombre) : 0;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      cartItems,
      clientId,
      nomClient,
      telephoneClient,
      adresseClient,
      emailClient,
      modePaiement = 'ESPECES',
      montantPaye = 0,
      remise: remiseSaisie = 0,
      notes = '',
      pointVenteId = 1,
      vendeurId,
      offlineId,
      reference: clientReference,
      brouillon = false,
    } = body;
    const actorId = getActorId(request) ?? (parseInt(String(vendeurId ?? '')) || null);
    const acteur = actorId
      ? await prisma.user.findUnique({ where: { id: actorId }, select: { role: true } })
      : null;
    const estAdminCreateur = acteur?.role === 'ADMIN';

    if (!cartItems || cartItems.length === 0) {
      return NextResponse.json({ success: false, error: 'Le panier est vide' }, { status: 400 });
    }

    // Normaliser les lignes puis calculer les montants de fa?on autoritative c?t? serveur.
    const lignesVente: LigneVente[] = (cartItems as CheckoutItem[]).map((item) => {
      const qRaw = parseFloat(String(item.quantite));
      const quantite = Number.isFinite(qRaw) && qRaw > 0 ? qRaw : 0;
      const prix = Math.max(0, parseAmount(item.prix));
      return {
        ...item,
        quantite,
        prix,
        coutAchat: Math.max(0, parseAmount(item.coutAchat)),
        totalLigne: Math.round(prix * quantite),
      };
    }).filter((l) => l.quantite > 0);

    const sousTotal = lignesVente.reduce((sum, item) => sum + item.totalLigne, 0);

    // La remise est un montant global en GNF : bornée entre 0 et le sous-total.
    const remise = Math.min(Math.max(0, parseAmount(remiseSaisie)), sousTotal);
    const totalVente = Math.max(0, sousTotal - remise);

    const paye = Math.max(0, parseAmount(montantPaye));
    const restant = Math.max(0, totalVente - paye);
    const pvId = parseInt(String(pointVenteId)) || 1;

    // ── Règle rupture de stock ──────────────────────────────────────────────
    // Si une ou plusieurs variantes du panier sont à stock 0 dans la boutique
    // de vente, la facture est automatiquement enregistrée en BROUILLON :
    // aucun stock, aucune dette et aucune écriture de caisse ne sont validés.
    const varianteIdsStock = lignesVente
      .map((l) => l.varianteId)
      .filter((id): id is number => typeof id === 'number' && Number.isFinite(id));

    const [variantesStock, stockPointsBoutique] = await Promise.all([
      varianteIdsStock.length > 0
        ? prisma.produitVariante.findMany({
            where: { id: { in: varianteIdsStock } },
            select: { id: true, quantiteStock: true },
          })
        : Promise.resolve([] as Array<{ id: number; quantiteStock: number }>),
      varianteIdsStock.length > 0
        ? prisma.stockParPoint.findMany({
            where: { varianteId: { in: varianteIdsStock }, pointDeVenteId: pvId },
            select: { varianteId: true, quantite: true },
          })
        : Promise.resolve([] as Array<{ varianteId: number; quantite: number }>),
    ]);

    const stockGlobalMap = new Map(variantesStock.map((v) => [v.id, Number(v.quantiteStock) || 0]));
    const stockBoutiqueMap = new Map(
      stockPointsBoutique.map((s) => [s.varianteId, Number(s.quantite) || 0])
    );

    const produitsRupture: string[] = [];
    for (const ligne of lignesVente) {
      if (!ligne.varianteId) continue; // article libre sans stock suivi
      const stockEffectif = stockBoutiqueMap.has(ligne.varianteId)
        ? (stockBoutiqueMap.get(ligne.varianteId) ?? 0)
        : (stockGlobalMap.get(ligne.varianteId) ?? 0);
      if (stockEffectif <= 0) produitsRupture.push(ligne.nom);
    }
    const produitsRuptureUniques = [...new Set(produitsRupture)];
    const ruptureStock = produitsRuptureUniques.length > 0;

    const estBrouillon = (brouillon === true || brouillon === 'true') || ruptureStock;
    // Toute remise saisie par un non-admin doit être approuvée avant validation
    // (sauf si la facture est un brouillon, notamment forcé pour rupture).
    const attenteRemise = !estBrouillon && remise > 0 && !estAdminCreateur;
    const statutPaiement = estBrouillon
      ? 'BROUILLON'
      : attenteRemise
        ? 'EN_ATTENTE_REMISE'
        : restant <= 0
          ? 'PAYE'
          : paye > 0
            ? 'PARTIEL'
            : 'IMPAYE';
    const referenceVente = (typeof clientReference === 'string' && clientReference.trim())
      ? clientReference.trim()
      : (typeof offlineId === 'string' && offlineId.trim() ? `VTE-OFF-${offlineId.trim().slice(-12)}` : `VTE-${Date.now().toString().slice(-6)}`);
    const numeroFacture = `FAC-${Date.now().toString().slice(-6)}`;

    const notesVente = [
      typeof notes === 'string' && notes.trim() ? notes.trim() : null,
      ruptureStock
        ? `[RUPTURE STOCK] Facture mise en brouillon automatiquement — article(s) à stock 0 : ${produitsRuptureUniques.join(', ')}.`
        : null,
    ]
      .filter(Boolean)
      .join(' | ') || undefined;

    // Idempotence: si une vente avec cette r?f?rence existe d?j? (rejeu offline), on la renvoie.
    const existingVente = await prisma.vente.findUnique({
      where: { reference: referenceVente },
      include: { factures: true, pointVente: true, client: true, lignes: true },
    });
    if (existingVente) {
      return NextResponse.json({
        success: true,
        vente: existingVente,
        facture: existingVente.factures?.[0] || null,
        pointDeVente: existingVente.pointVente || null,
        message: 'Vente d?j? synchronis?e',
        deduped: true,
      });
    }

    // Récupérer le point de vente avec tous ses détails d'adresse et ville
    const pdv = await prisma.pointDeVente.findUnique({
      where: { id: pvId },
      select: { id: true, nom: true, codeBoutique: true, ville: true, adresse: true, telephone: true },
    });

    // Un nouveau prix de vente ne peut jamais être inférieur au prix fixé à l'entrée du produit
    const variantesPrix = await prisma.produitVariante.findMany({
      where: {
        id: {
          in: cartItems
            .map((item: CheckoutItem) => item.varianteId)
            .filter((id: unknown): id is number => typeof id === 'number' && Number.isFinite(id)),
        },
      },
      select: { id: true, prix: true },
    });
    const prixFixeParVariante = new Map(variantesPrix.map((v) => [v.id, v.prix]));
    if (!estBrouillon) {
      const reglagesPrix = readSettings();
      // Bornes automatiques des 3 groupes de prix sur tout le catalogue actif.
      const toutesVariantesPrix = await prisma.produitVariante.findMany({
        where: { produit: { actif: true } },
        select: { prix: true },
      });
      const boundariesPrixPOS = computeBoutiquePriceBoundaries(
        toutesVariantesPrix.map((variante) => Number(variante.prix) || 0)
      );
      const configPrixBoutique = getBoutiquePriceConfig(reglagesPrix.boutiquePriceAdjustments, pvId);
      for (const ligne of lignesVente) {
        const prixFixe = ligne.varianteId ? prixFixeParVariante.get(ligne.varianteId) : undefined;
        if (prixFixe === undefined) continue;
        const plancherAutorise = configPrixBoutique
          ? applyBoutiqueMarkup(
              prixFixe,
              resolveBoutiqueAdjustmentPercent(configPrixBoutique, prixFixe, boundariesPrixPOS)
            )
          : Math.round(prixFixe);
        if (ligne.prix < plancherAutorise - 1) {
          return NextResponse.json(
            {
              success: false,
              error: `Le prix de "${ligne.nom}" (${Math.round(ligne.prix)} GNF) ne peut pas être inférieur au prix autorisé pour cette boutique (${plancherAutorise} GNF).`,
            },
            { status: 400 }
          );
        }
      }
    }

    // Alertes stock bas à envoyer après le commit de la transaction
    const lowStockAlerts: Array<{
      produitNom: string;
      varianteInfo: string;
      quantiteRestante: number;
      boutiqueNom: string;
    }> = [];

    // Exécution transactionnelle avec timeout augmenté (30s) pour éviter les expirations réseau
    const result = await prisma.$transaction(
      async (tx) => {
        // 1. Chercher ou créer automatiquement le client s'il a été saisi
        let finalClientId = clientId ? parseInt(String(clientId)) : undefined;

        if (!finalClientId && nomClient && nomClient.trim() && nomClient !== 'Client de passage') {
          const clientExistant = telephoneClient && telephoneClient.trim()
            ? await tx.client.findFirst({ where: { telephone: telephoneClient.trim() } })
            : await tx.client.findFirst({ where: { nom: nomClient.trim() } });

          if (clientExistant) {
            finalClientId = clientExistant.id;
            if (adresseClient || emailClient) {
              await tx.client.update({
                where: { id: clientExistant.id },
                data: {
                  adresse: adresseClient ? adresseClient.trim() : clientExistant.adresse,
                  email: emailClient ? emailClient.trim() : clientExistant.email,
                },
              });
            }
          } else {
            const nouveauClient = await tx.client.create({
              data: {
                nom: nomClient.trim(),
                codeClient: `CLI-${Date.now().toString().slice(-6)}`,
                telephone: telephoneClient ? telephoneClient.trim() : '',
                adresse: adresseClient ? adresseClient.trim() : '',
                email: emailClient ? emailClient.trim() : '',
                ville: pdv?.ville || 'Guinée',
                soldeDette: 0,
              },
            });
            finalClientId = nouveauClient.id;
          }
        }

        // 2. Créer la vente et ses lignes
        const vente = await tx.vente.create({
          data: {
            reference: referenceVente,
            total: totalVente,
            sousTotal,
            remise,
            montantPaye: paye,
            montantRestant: restant,
            modePaiement: modePaiement,
            statutPaiement: statutPaiement,
            nomClient: nomClient || (finalClientId ? undefined : 'Client de passage'),
            telephoneClient: telephoneClient || undefined,
            clientId: finalClientId,
            vendeurId: actorId ?? (vendeurId ? parseInt(String(vendeurId)) : undefined),
            pointVenteId: pvId,
            pointVenteNom: pdv?.nom || `Boutique #${pvId}`,
            notes: notesVente,
            lignes: {
              create: lignesVente.map((item) => ({
                produitId: item.produitId,
                varianteId: item.varianteId,
                nomProduit: item.nom,
                varianteInfo: `${item.taille || ''} ${item.couleur || ''}`.trim() || undefined,
                quantite: item.quantite,
                prixUnitaire: item.prix,
                coutUnitaire: item.coutAchat,
                totalLigne: item.totalLigne,
              })),
            },
          },
          include: {
            lignes: true,
            client: true,
            pointVente: true,
          },
        });

        // 3. Récupérer en 2 requêtes groupées toutes les variantes et stocks boutique (ultra-rapide)
        // Pour un brouillon, on ne touche ni au stock ni aux mouvements.
        const validVarianteIds: number[] = estBrouillon || attenteRemise ? [] : lignesVente
          .map((item) => item.varianteId)
          .filter((id): id is number => typeof id === 'number' && Number.isFinite(id));

        const [variantesDb, stockPointsDb] = await Promise.all([
          validVarianteIds.length > 0
            ? tx.produitVariante.findMany({
                where: { id: { in: validVarianteIds } },
                include: { produit: true },
              })
            : Promise.resolve([]),
          validVarianteIds.length > 0
            ? tx.stockParPoint.findMany({
                where: {
                  varianteId: { in: validVarianteIds },
                  pointDeVenteId: pvId,
                },
              })
            : Promise.resolve([]),
        ]);

        const varianteMap = new Map(variantesDb.map((v) => [v.id, v]));
        const stockPointMap = new Map(stockPointsDb.map((sp) => [sp.varianteId, sp]));

        // Préparer les mises à jour et les mouvements
        const updatePromises: Promise<unknown>[] = [];
        const mouvementsData: Array<{
          varianteId: number;
          pointDeVenteId: number;
          typeMouvement: string;
          quantite: number;
          stockAvant: number;
          stockApres: number;
          motif: string;
          referenceDoc: string;
          utilisateurId: number | null;
        }> = [];

        for (const item of lignesVente) {
          if (!item.varianteId) continue;
          const v = varianteMap.get(item.varianteId);
          if (!v) continue;

          const stockAvant = v.quantiteStock;
          const stockApres = Math.max(0, stockAvant - item.quantite);

          // Update stock global
          updatePromises.push(
            tx.produitVariante.update({
              where: { id: item.varianteId },
              data: { quantiteStock: stockApres },
            })
          );

          // Update stock spécifique boutique
          const stockPoint = stockPointMap.get(item.varianteId);
          const stockBoutiqueAvant = stockPoint?.quantite ?? stockAvant;
          const stockBoutiqueApres = Math.max(0, stockBoutiqueAvant - item.quantite);

          if (stockPoint) {
            updatePromises.push(
              tx.stockParPoint.update({
                where: { id: stockPoint.id },
                data: { quantite: stockBoutiqueApres },
              })
            );
          }

          // Préparer le mouvement de stock (basé sur le stock de la boutique)
          mouvementsData.push({
            varianteId: item.varianteId,
            pointDeVenteId: pvId,
            typeMouvement: 'VENTE',
            quantite: -item.quantite,
            stockAvant: stockBoutiqueAvant,
            stockApres: stockBoutiqueApres,
            motif: `Vente ${referenceVente}`,
            referenceDoc: referenceVente,
            utilisateurId: actorId,
          });

          // Noter pour alerte stock bas hors transaction
          if (stockBoutiqueApres <= 10) {
            lowStockAlerts.push({
              produitNom: v.produit?.nom || item.nom,
              varianteInfo: `${v.taille || ''} ${v.couleur || ''}`.trim(),
              quantiteRestante: stockBoutiqueApres,
              boutiqueNom: pdv?.nom || `Boutique #${pvId}`,
            });
          }
        }

        // Exécuter toutes les mises à jour de stock en parallèle
        if (updatePromises.length > 0) {
          await Promise.all(updatePromises);
        }

        // Insérer tous les mouvements en une seule commande batch
        if (mouvementsData.length > 0) {
          await tx.stockMouvement.createMany({
            data: mouvementsData,
          });
        }

        // 4. Mettre à jour la dette du client si vente à crédit ou acompte partiel
        if (!estBrouillon && !attenteRemise && finalClientId && restant > 0) {
          await tx.client.update({
            where: { id: finalClientId },
            data: {
              soldeDette: {
                increment: restant,
              },
            },
          });
        }

        // 5. Créer la facture associée
        const facture = await tx.facture.create({
          data: {
            numeroFacture: numeroFacture,
            venteId: vente.id,
            pointDeVenteId: pvId,
            totalFacture: totalVente,
            sousTotal,
            remise,
            statut: estBrouillon
              ? 'BROUILLON'
              : attenteRemise
                ? 'EN_ATTENTE_REMISE'
                : statutPaiement === 'PAYE'
                  ? 'COMMENCER'
                  : 'IMPAYEE',
            lignes: {
              create: lignesVente.map((item) => ({
                varianteId: item.varianteId,
                description: item.nom,
                quantite: item.quantite,
                prixUnitaire: item.prix,
                totalLigne: item.totalLigne,
              })),
            },
          },
        });

        // Règlement par virement : l'argent est versé directement au compte PDG
        // et apparaît dans Banque|Caisse comme un virement validé.
        let virementAuto: { reference: string; soldeReel: number } | null = null;
        let depenseAuto: { id: number; montant: number } | null = null;
        if (!estBrouillon && !attenteRemise && paye > 0) {
          if (modePaiement === 'VIREMENT') {
            const virement = await tx.clotureCaisse.create({
              data: buildAutoVirement({
                pointVenteId: pvId,
                utilisateurId: actorId || 1,
                montant: paye,
                referenceDoc: referenceVente,
                motif: 'Virement client vers le compte PDG',
              }),
            });
            virementAuto = { reference: virement.reference, soldeReel: virement.soldeReel };
          } else if (modePaiement === 'DEPENSE') {
            const depense = await tx.depense.create({
              data: buildAutoDepense({
                pointVenteId: pvId,
                utilisateurId: actorId || 1,
                montant: paye,
                referenceDoc: referenceVente,
                motif: 'Règlement client en caisse boutique',
              }),
            });
            depenseAuto = { id: depense.id, montant: depense.montant };
          }
        }

        return { vente, facture, virementAuto, depenseAuto };
      },
      {
        maxWait: 15000, // Attente max pool de 15 secondes
        timeout: 30000, // Timeout transaction de 30 secondes
      }
    );

    // Déclencher les alertes SMS et Email hors de la transaction DB pour ne pas la bloquer
    for (const alert of lowStockAlerts) {
      notifyAdminLowStock(alert).catch((e) => console.error('Erreur SMS stock bas POS:', e));
      notifyAdminLowStockEmail(alert).catch((e) => console.error('Erreur Email stock bas POS:', e));
    }

    const messageReponse = ruptureStock
      ? `Facture enregistrée en BROUILLON : ${produitsRuptureUniques.slice(0, 5).join(', ')}${
          produitsRuptureUniques.length > 5 ? ` (+${produitsRuptureUniques.length - 5})` : ''
        } ${produitsRuptureUniques.length > 1 ? 'sont' : 'est'} en rupture de stock (0). Réapprovisionnez puis validez le brouillon depuis Ventes/Factures.`
      : estBrouillon
        ? 'Facture enregistrée en brouillon'
        : attenteRemise
          ? `Facture en attente de validation de la remise (${Math.round(remise)} GNF).`
          : result.virementAuto
            ? `Vente validée • ${Math.round(result.virementAuto.soldeReel)} GNF virés au PDG (${result.virementAuto.reference})`
            : result.depenseAuto
              ? `Vente validée • ${Math.round(result.depenseAuto.montant)} GNF enregistrés en dépense (caisse vendeur)`
              : 'Vente validée avec succès';

    return NextResponse.json({
      success: true,
      vente: result.vente,
      facture: result.facture,
      pointDeVente: pdv,
      message: messageReponse,
      brouillonRupture: ruptureStock,
      produitsRupture: produitsRuptureUniques,
      virementAuto: result.virementAuto,
      depenseAuto: result.depenseAuto,
      attenteRemise,
    });
  } catch (error: unknown) {
    console.error('Erreur Checkout POS:', error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Erreur lors du traitement de la vente',
      },
      { status: 500 }
    );
  }
}

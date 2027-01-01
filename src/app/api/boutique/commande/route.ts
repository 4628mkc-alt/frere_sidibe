import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { notifyAdminNewOrder } from '@/lib/sms';
import { notifyAdminNewOrderEmail } from '@/lib/email';
import { readSettings } from '@/lib/settingsStore';
import {
  applyBoutiqueMarkup,
  computeBoutiquePriceBoundaries,
  resolveBoutiquePriceAdjustment,
} from '@/lib/boutiquePricing';

// GET - Lister les commandes en ligne (admin)
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const statut = searchParams.get('statut') || 'EN_ATTENTE';
    const all = searchParams.get('all') === '1';
    const pointVenteId = searchParams.get('pointVenteId');

    const whereClause: Record<string, unknown> = {
      typeVente: 'COMMANDE_EN_LIGNE',
    };

    if (pointVenteId && !isNaN(parseInt(pointVenteId))) {
      whereClause.pointVenteId = parseInt(pointVenteId);
    }

    if (!all) {
      whereClause.statutPaiement = statut;
    } else {
      whereClause.statutPaiement = { not: 'SUPPRIMEE' };
    }

    const commandes = await prisma.vente.findMany({
      where: whereClause,
      include: {
        client: true,
        pointVente: true,
        lignes: {
          include: {
            produit: { select: { id: true, nom: true, imageUrl: true } },
            variante: { select: { id: true, taille: true, couleur: true, prix: true } },
          },
        },
        factures: true,
      },
      orderBy: { dateVente: 'desc' },
      take: 200,
    });

    return NextResponse.json({ success: true, commandes });
  } catch (error) {
    console.error('Erreur GET commandes:', error);
    return NextResponse.json({ success: false, error: 'Erreur chargement commandes' }, { status: 500 });
  }
}

// POST - Créer une nouvelle commande depuis la boutique vitrine
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      items,
      nomClient,
      telephoneClient,
      ville = 'Kankan',
      adresse = '',
      typeLivraison = 'LIVRAISON',
      modePaiement = 'A_LA_LIVRAISON',
      notes = '',
      pointVenteId: pointVenteIdSaisi,
    } = body;

    if (!items || !Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Votre panier est vide' },
        { status: 400 }
      );
    }

    const pvIdChoisi = parseInt(String(pointVenteIdSaisi ?? ''));
    if (!pvIdChoisi || isNaN(pvIdChoisi)) {
      return NextResponse.json(
        { success: false, error: 'Veuillez choisir la boutique avant de commander' },
        { status: 400 }
      );
    }

    if (!nomClient || !telephoneClient) {
      return NextResponse.json(
        { success: false, error: 'Le nom et le numéro de téléphone sont obligatoires' },
        { status: 400 }
      );
    }

    // La commande est rattachée à la boutique choisie par le client
    const pointVente = await prisma.pointDeVente.findFirst({
      where: { id: pvIdChoisi, active: true },
    });

    if (!pointVente) {
      return NextResponse.json(
        { success: false, error: 'Cette boutique n\'est pas disponible pour la commande' },
        { status: 400 }
      );
    }

    const pointVenteId = pointVente.id;
    const pointVenteNom = pointVente.nom;

    // Vérifier que la boutique choisie a bien le stock demandé
    const varianteIds = items
      .map((item: { varianteId?: number | string }) => parseInt(String(item.varianteId ?? '')))
      .filter((id: number) => !isNaN(id));
    const stocksBoutique = await prisma.stockParPoint.findMany({
      where: { pointDeVenteId: pointVenteId, varianteId: { in: varianteIds } },
    });
    for (const item of items as Array<{ varianteId?: number | string; nom?: string; nomProduit?: string; quantite?: number | string }>) {
      const varianteId = parseInt(String(item.varianteId ?? ''));
      const quantite = parseInt(String(item.quantite || 1));
      const disponible = stocksBoutique.find((s) => s.varianteId === varianteId)?.quantite ?? 0;
      if (quantite > disponible) {
        return NextResponse.json(
          {
            success: false,
            error: `Stock insuffisant pour « ${item.nomProduit || item.nom || 'cet article'} » dans ${pointVenteNom} (disponible : ${disponible}). Retirez l'article ou choisissez une autre boutique.`,
          },
          { status: 400 }
        );
      }
    }

    // Prix calculés côté serveur à partir du prix de vente du produit + ajustement de la boutique
    const settings = readSettings();
    const variantesDb = await prisma.produitVariante.findMany({
      where: { id: { in: varianteIds } },
      select: {
        id: true,
        produitId: true,
        prix: true,
        coutAchat: true,
        produit: { select: { nom: true } },
      },
    });
    const variantesMap = new Map(variantesDb.map((v) => [v.id, v]));

    // Groupes de prix automatiques calculés sur tout le catalogue actif
    const toutesVariantesPrix = await prisma.produitVariante.findMany({
      where: { produit: { actif: true } },
      select: { prix: true },
    });
    const priceBoundaries = computeBoutiquePriceBoundaries(
      toutesVariantesPrix.map((variante) => variante.prix)
    );

    const lignesCommande = (items as Array<{
      produitId?: number | string;
      varianteId?: number | string;
      nomProduit?: string;
      nom?: string;
      varianteInfo?: string;
      quantite?: number | string;
      prix?: number | string;
      coutAchat?: number | string;
    }>).map((item) => {
      const varianteId = parseInt(String(item.varianteId ?? ''));
      const variante = !isNaN(varianteId) ? variantesMap.get(varianteId) : undefined;
      const quantite = Math.max(1, parseInt(String(item.quantite || 1)) || 1);
      const basePrice = variante ? variante.prix : parseFloat(String(item.prix || 0));
      const prixUnitaire = applyBoutiqueMarkup(
        basePrice,
        resolveBoutiquePriceAdjustment(
          settings.boutiquePriceAdjustments,
          pointVenteId,
          basePrice,
          settings.boutiquePriceMarkup,
          priceBoundaries
        )
      );
      const coutUnitaire = variante ? variante.coutAchat : parseFloat(String(item.coutAchat || 0)) || 0;
      return {
        produitId: variante?.produitId ?? (item.produitId ? parseInt(String(item.produitId)) : undefined),
        varianteId: !isNaN(varianteId) ? varianteId : undefined,
        nomProduit: item.nomProduit || item.nom || variante?.produit?.nom || 'Article',
        varianteInfo: item.varianteInfo || undefined,
        quantite,
        prixUnitaire,
        coutUnitaire,
        totalLigne: quantite * prixUnitaire,
      };
    });

    const totalCommande = Math.round(
      lignesCommande.reduce((sum, ligne) => sum + ligne.totalLigne, 0)
    );

    // Générer une référence unique
    const refDate = new Date();
    const refSuffix = Math.floor(1000 + Math.random() * 9000);
    const referenceCommande = `CMD-${refDate.getFullYear().toString().slice(-2)}${(refDate.getMonth() + 1)
      .toString()
      .padStart(2, '0')}-${refSuffix}`;

    // Note enrichie
    const noteComplete = [
      `[COMMANDE EN LIGNE]`,
      `Boutique: ${pointVenteNom}`,
      `Livraison: ${typeLivraison === 'RETRAIT_BOUTIQUE' ? 'Retrait en boutique' : 'Livraison à domicile'}`,
      `Ville: ${ville}`,
      adresse ? `Adresse: ${adresse}` : null,
      `Paiement souhaité: ${modePaiement}`,
      notes ? `Précisions client: ${notes}` : null,
    ]
      .filter(Boolean)
      .join(' | ');

    // Enregistrement de la commande SANS toucher au stock
    const commande = await prisma.$transaction(async (tx) => {
      // 1. Chercher ou créer le client
      let client = await tx.client.findFirst({
        where: { telephone: telephoneClient },
      });

      if (!client) {
        client = await tx.client.create({
          data: {
            nom: nomClient,
            telephone: telephoneClient,
            ville: ville,
            adresse: adresse || undefined,
            notes: 'Client issu de la boutique en ligne',
          },
        });
      }

      // 2. Créer la commande avec statut EN_ATTENTE (= IMPAYE, typeVente = COMMANDE_EN_LIGNE)
      //    LE STOCK N'EST PAS DÉCRÉMENTÉ ICI - il le sera uniquement à la validation admin
      const nouvelleCommande = await tx.vente.create({
        data: {
          reference: referenceCommande,
          dateVente: new Date(),
          nomClient: nomClient,
          telephoneClient: telephoneClient,
          total: totalCommande,
          sousTotal: totalCommande,
          remise: 0,
          montantPaye: 0,
          montantRestant: totalCommande,
          modePaiement: modePaiement,
          statutPaiement: 'EN_ATTENTE', // Statut spécifique commande en ligne
          typeVente: 'COMMANDE_EN_LIGNE',
          clientId: client.id,
          pointVenteId: pointVenteId,
          pointVenteNom: pointVenteNom,
          notes: noteComplete,
          lignes: {
            create: lignesCommande,
          },
        },
        include: {
          lignes: true,
          pointVente: true,
        },
      });

      return nouvelleCommande;
    });

    // Envoyer le SMS de notification à l'administrateur (sans bloquer la réponse)
    notifyAdminNewOrder({
      reference: commande.reference,
      clientNom: nomClient,
      telephone: telephoneClient,
      ville,
      adresse,
      total: totalCommande,
      items: lignesCommande.map((i) => ({
        nom: i.nomProduit,
        quantite: i.quantite,
        prix: i.prixUnitaire,
      })),
    }).catch((e) => console.error('Erreur SMS Admin Commande:', e));

    // Envoyer l'Email de notification à l'administrateur (sans bloquer la réponse)
    notifyAdminNewOrderEmail({
      reference: commande.reference,
      clientNom: nomClient,
      telephone: telephoneClient,
      ville,
      adresse,
      total: totalCommande,
      items: lignesCommande.map((i) => ({
        nom: i.nomProduit,
        quantite: i.quantite,
        prix: i.prixUnitaire,
      })),
    }).catch((e) => console.error('Erreur Email Admin Commande:', e));

    return NextResponse.json({
      success: true,
      message: 'Commande enregistrée avec succès. Elle sera traitée par notre équipe.',
      commande: {
        id: commande.id,
        reference: commande.reference,
        total: commande.total,
        nomClient: commande.nomClient,
        telephoneClient: commande.telephoneClient,
        pointVenteNom: commande.pointVenteNom,
        dateVente: commande.dateVente,
        nbArticles: items.length,
        statut: 'EN_ATTENTE',
      },
    });
  } catch (error: unknown) {
    console.error('Erreur lors de la commande vitrine:', error);
    return NextResponse.json(
      {
        success: false,
        error: (error as Error).message || 'Erreur lors de la validation de la commande',
      },
      { status: 500 }
    );
  }
}

// DELETE - Supprimer définitivement une commande en ligne
export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const idParam = searchParams.get('id');
    let id = idParam ? parseInt(idParam) : null;

    if (!id) {
      try {
        const body = await request.json();
        if (body?.id) id = parseInt(String(body.id));
      } catch {
        // ignore
      }
    }

    if (!id || isNaN(id)) {
      return NextResponse.json({ success: false, error: 'ID de la commande requis' }, { status: 400 });
    }

    const commandeId = id;

    const commande = await prisma.vente.findUnique({
      where: { id: commandeId },
      include: {
        lignes: {
          include: {
            variante: { include: { produit: true } },
          },
        },
        factures: {
          include: { lignes: true },
        },
      },
    });

    if (!commande) {
      return NextResponse.json({ success: false, error: 'Commande introuvable' }, { status: 404 });
    }

    if (commande.typeVente !== 'COMMANDE_EN_LIGNE') {
      return NextResponse.json(
        { success: false, error: 'Cet enregistrement n\'est pas une commande en ligne' },
        { status: 400 }
      );
    }

    // Une commande validée (PAYE) a déjà décrémenté le stock : il faut le restaurer.
    const stockADecrementer = commande.statutPaiement === 'PAYE';

    await prisma.$transaction(async (tx) => {
      if (stockADecrementer) {
        for (const ligne of commande.lignes) {
          if (!ligne.varianteId || ligne.quantite <= 0) continue;
          if (!ligne.variante?.produit?.actif) continue;

          const stockPoint = await tx.stockParPoint.findUnique({
            where: {
              varianteId_pointDeVenteId: {
                varianteId: ligne.varianteId,
                pointDeVenteId: commande.pointVenteId,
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
                pointDeVenteId: commande.pointVenteId,
                quantite: ligne.quantite,
              },
            });
          }

          await tx.produitVariante.update({
            where: { id: ligne.varianteId },
            data: { quantiteStock: { increment: ligne.quantite } },
          });
        }

        await tx.stockMouvement.deleteMany({
          where: { referenceDoc: commande.reference },
        });
      }

      await tx.paiementDette.deleteMany({
        where: { venteId: commandeId },
      });

      const factureIds = commande.factures.map((f) => f.id);
      if (factureIds.length > 0) {
        await tx.factureLigne.deleteMany({
          where: { factureId: { in: factureIds } },
        });
        await tx.facture.deleteMany({
          where: { id: { in: factureIds } },
        });
      }

      await tx.venteLigne.deleteMany({
        where: { venteId: commandeId },
      });
      await tx.vente.delete({
        where: { id: commandeId },
      });
    }, {
      maxWait: 20000,
      timeout: 45000,
    });

    return NextResponse.json({
      success: true,
      message: `La commande ${commande.reference} a été supprimée définitivement.${stockADecrementer ? ' Le stock a été restauré.' : ' Le stock n\'a pas été modifié.'}`,
    });
  } catch (error: unknown) {
    console.error('Erreur DELETE commande:', error);
    return NextResponse.json(
      { success: false, error: 'Erreur lors de la suppression de la commande' },
      { status: 500 }
    );
  }
}

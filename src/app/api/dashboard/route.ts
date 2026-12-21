import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const pointVenteIdParam = searchParams.get('pointVenteId');
    const pointVenteId = pointVenteIdParam && !isNaN(parseInt(pointVenteIdParam)) ? parseInt(pointVenteIdParam) : null;

    if (pointVenteId) {
      // =========================================================================
      // VUE BOUTIQUE SPÉCIFIQUE (Pour chaque Vendeur ou Admin filtrant sur 1 boutique)
      // =========================================================================
      const realVenteFilterBoutique = {
        pointVenteId,
        statutPaiement: {
          notIn: ['SUPPRIMEE', 'ANNULEE', 'BROUILLON', 'EN_ATTENTE_REMISE', 'REMISE_A_CORRIGER'],
        },
        OR: [
          { typeVente: { not: 'COMMANDE_EN_LIGNE' } },
          { typeVente: 'COMMANDE_EN_LIGNE', statutPaiement: 'PAYE' },
        ],
      };

      const [pointDeVente, totalProduits, totalVentes, ventesAgg, recentVentes, stockParPointList, depensesAgg, virementsAgg, virementsRecusAgg, virementsAttenteAgg] = await Promise.all([
        prisma.pointDeVente.findUnique({
          where: { id: pointVenteId },
          select: { id: true, nom: true, codeBoutique: true, ville: true },
        }),
        prisma.produit.count({
          where: {
            actif: true,
            variantes: {
              some: {
                stocksParPoint: {
                  some: { pointDeVenteId: pointVenteId },
                },
              },
            },
          },
        }),
        prisma.vente.count({ where: realVenteFilterBoutique }),
        prisma.vente.aggregate({
          where: realVenteFilterBoutique,
          _sum: {
            total: true,
            montantPaye: true,
            montantRestant: true,
          },
        }),
        prisma.vente.findMany({
          where: realVenteFilterBoutique,
          take: 10,
          orderBy: { dateVente: 'desc' },
          include: {
            client: true,
            vendeur: true,
            pointVente: true,
            lignes: true,
            factures: true,
          },
        }),
        prisma.stockParPoint.findMany({
          where: {
            pointDeVenteId: pointVenteId,
            variante: {
              produit: {
                actif: true,
              },
            },
          },
          include: {
            variante: {
              include: {
                produit: true,
              },
            },
          },
        }),
        prisma.depense.aggregate({
          where: { pointDeVenteId: pointVenteId },
          _sum: { montant: true },
        }),
        prisma.clotureCaisse.aggregate({
          where: { pointDeVenteId: pointVenteId, statut: { not: 'ANNULEE' } },
          _sum: { soldeReel: true },
        }),
        prisma.clotureCaisse.aggregate({
          where: { pointDeVenteId: pointVenteId, statut: 'VALIDEE' },
          _sum: { soldeReel: true },
        }),
        prisma.clotureCaisse.aggregate({
          where: { pointDeVenteId: pointVenteId, statut: 'EN_ATTENTE' },
          _sum: { soldeReel: true },
        }),
      ]);

      // Calcul du Montant Total du Stock et Unités pour CETTE boutique
      let montantTotalStockBoutique = 0;
      let totalArticlesStockBoutique = 0;
      // Produits propres à cette boutique = produits avec stock > 0 ou mouvement dans cette boutique
      const stockProduitIds = new Set(
        stockParPointList.filter((sp) => sp.quantite > 0).map((sp) => sp.variante.produitId)
      );
      const mouvementsBoutique = await prisma.stockMouvement.findMany({
        where: { pointDeVenteId: pointVenteId, variante: { produit: { actif: true } } },
        select: { variante: { select: { produitId: true } } },
      });
      const mouvementProduitIds = new Set(mouvementsBoutique.map((m) => m.variante.produitId));
      let scopedTotalProduits = new Set([...stockProduitIds, ...mouvementProduitIds]).size;

      for (const sp of stockParPointList) {
        montantTotalStockBoutique += sp.quantite * sp.variante.prix;
        totalArticlesStockBoutique += sp.quantite;
      }

      // Si aucun StockParPoint n'existe encore pour cette boutique spécifique, fallback sur les variantes globales si boutique 1
      if (stockParPointList.length === 0 && pointVenteId === 1) {
        const allVars = await prisma.produitVariante.findMany({
          where: {
            produit: {
              actif: true,
            },
          },
        });
        for (const v of allVars) {
          montantTotalStockBoutique += v.quantiteStock * v.prix;
          totalArticlesStockBoutique += v.quantiteStock;
        }
        scopedTotalProduits = new Set(allVars.map((v) => v.produitId)).size;
      }

      type LowStockItem = {
        id: number;
        taille: string | null;
        couleur: string | null;
        quantiteStock: number;
        produit: {
          nom: string;
          ref: string | null;
          categorieNom: string | null;
        };
      };

      // Alertes stocks faibles (quantité <= 5)
      const lowStockFromSPP = stockParPointList
        .filter((sp) => sp.quantite <= 5)
        .slice(0, 8);

      let lowStockVariantes: LowStockItem[] = lowStockFromSPP.map((sp) => ({
        id: sp.variante.id,
        taille: sp.variante.taille,
        couleur: sp.variante.couleur,
        quantiteStock: sp.quantite,
        produit: {
          nom: sp.variante.produit.nom,
          ref: sp.variante.produit.ref,
          categorieNom: sp.variante.produit.categorieNom,
        },
      }));

      if (lowStockVariantes.length === 0) {
        const fallbackLow = await prisma.produitVariante.findMany({
          where: { quantiteStock: { lte: 5 } },
          take: 8,
          include: { produit: true },
        });
        lowStockVariantes = fallbackLow.map((v) => ({
          id: v.id,
          taille: v.taille,
          couleur: v.couleur,
          quantiteStock: v.quantiteStock,
          produit: {
            nom: v.produit.nom,
            ref: v.produit.ref,
            categorieNom: v.produit.categorieNom,
          },
        }));
      }

      // Ventes avec dettes de cette boutique (hors commandes en attente)
      const ventesAvecDettes = await prisma.vente.findMany({
        where: {
          pointVenteId,
          typeVente: { not: 'COMMANDE_EN_LIGNE' },
          statutPaiement: { in: ['IMPAYE', 'PARTIEL'] },
          montantRestant: { gt: 0 },
        },
        orderBy: { montantRestant: 'desc' },
        take: 6,
        include: { client: true },
      });

      const clientsDebiteurs = ventesAvecDettes.map((v) => ({
        id: v.clientId || v.id,
        nom: v.client?.nom || v.nomClient || 'Client Comptant',
        telephone: v.client?.telephone || v.telephoneClient || undefined,
        soldeDette: v.montantRestant,
      }));

      // Nombre de clients ayant acheté dans cette boutique
      const distinctClients = await prisma.vente.groupBy({
        by: ['clientId'],
        where: {
          ...realVenteFilterBoutique,
          clientId: { not: null },
        },
      });

      // Trésorerie Caisse réelle = Ventes encaissées - Dépenses - Tous les virements
      const totalDepensesBoutique = depensesAgg._sum.montant || 0;
      const totalVirementsBoutique = virementsAgg._sum.soldeReel || 0;
      const totalVirementsRecusBoutique = virementsRecusAgg._sum.soldeReel || 0;
      const totalVirementsAttenteBoutique = virementsAttenteAgg._sum.soldeReel || 0;
      const tresorerieCaisse = Math.max(0, (ventesAgg._sum.montantPaye || 0) - totalDepensesBoutique - totalVirementsBoutique);

      // Bénéfices (boutique)
      const lignesVentesBoutique = await prisma.venteLigne.findMany({
        where: { vente: realVenteFilterBoutique },
        select: { quantite: true, prixUnitaire: true, coutUnitaire: true },
      });
      const beneficeVentes = lignesVentesBoutique.reduce((sum, l) => {
        const qte = Number(l.quantite) || 0;
        return sum + ((Number(l.prixUnitaire) || 0) - (Number(l.coutUnitaire) || 0)) * qte;
      }, 0);
      const beneficeVentesNet = beneficeVentes - totalDepensesBoutique;

      let beneficeStock = 0;
      let valeurStockAchat = 0;
      for (const sp of stockParPointList) {
        const qte = Number(sp.quantite) || 0;
        const prix = Number(sp.variante?.prix) || 0;
        const cout = Number(sp.variante?.coutAchat) || 0;
        valeurStockAchat += cout * qte;
        beneficeStock += (prix - cout) * qte;
      }
      if (stockParPointList.length === 0 && pointVenteId === 1) {
        const allVarsForProfit = await prisma.produitVariante.findMany({
          where: { produit: { actif: true }, quantiteStock: { gt: 0 } },
          select: { quantiteStock: true, prix: true, coutAchat: true },
        });
        beneficeStock = 0;
        valeurStockAchat = 0;
        for (const v of allVarsForProfit) {
          const qte = Number(v.quantiteStock) || 0;
          beneficeStock += ((Number(v.prix) || 0) - (Number(v.coutAchat) || 0)) * qte;
          valeurStockAchat += (Number(v.coutAchat) || 0) * qte;
        }
      }
      const beneficeGlobal = beneficeStock + beneficeVentesNet;

      return NextResponse.json({
        success: true,
        isFiltered: true,
        pointDeVente,
        stats: {
          totalProduits: scopedTotalProduits,
          totalClients: distinctClients.length,
          totalVentes,
          chiffreAffaires: ventesAgg._sum.total || 0,
          montantEncaisse: tresorerieCaisse,
          totalDettes: Math.max(0, ventesAgg._sum.montantRestant || 0),
          montantTotalStock: montantTotalStockBoutique,
          totalStockArticles: totalArticlesStockBoutique,
          totalDepenses: totalDepensesBoutique,
          totalVirements: totalVirementsBoutique,
          totalVirementsRecus: totalVirementsRecusBoutique,
          totalVirementsAttente: totalVirementsAttenteBoutique,
        },
        benefices: {
          beneficeVentes,
          beneficeVentesNet,
          beneficeStock,
          valeurStockVente: montantTotalStockBoutique,
          valeurStockAchat,
          beneficeGlobal,
        },
        recentVentes,
        lowStockVariantes,
        clientsDebiteurs,
      });
    }

    // =========================================================================
    // VUE GLOBALE CONSOLIDÉE (Pour l'ADMIN - Toutes les Boutiques)
    // =========================================================================
    const realVenteFilterGlobal = {
      statutPaiement: {
          notIn: ['SUPPRIMEE', 'ANNULEE', 'BROUILLON', 'EN_ATTENTE_REMISE', 'REMISE_A_CORRIGER'],
        },
      OR: [
        { typeVente: { not: 'COMMANDE_EN_LIGNE' } },
        { typeVente: 'COMMANDE_EN_LIGNE', statutPaiement: 'PAYE' },
      ],
    };

    const [
      totalProduits,
      totalClients,
      totalVentes,
      ventesAgg,
      clientsDettesAgg,
      recentVentes,
      lowStockVariantesRaw,
      clientsDebiteursRaw,
      allStocksParPoint,
      allVariantes,
      allBoutiques,
      ventesParBoutique,
      depensesGlobalAgg,
      virementsGlobalAgg,
      virementsRecusGlobalAgg,
      virementsAttenteGlobalAgg,
      depensesParPDV,
      virementsParPDV,
      virementsRecusParPDV,
    ] = await Promise.all([
      prisma.produit.count({ where: { actif: true } }),
      prisma.client.count(),
      prisma.vente.count({ where: realVenteFilterGlobal }),
      prisma.vente.aggregate({
        where: realVenteFilterGlobal,
        _sum: {
          total: true,
          montantPaye: true,
          montantRestant: true,
        },
      }),
      prisma.client.aggregate({
        where: { soldeDette: { gt: 0 } },
        _sum: {
          soldeDette: true,
        },
      }),
      prisma.vente.findMany({
        where: realVenteFilterGlobal,
        take: 10,
        orderBy: { dateVente: 'desc' },
        include: {
          client: true,
          vendeur: true,
          pointVente: true,
          lignes: true,
          factures: true,
        },
      }),
      prisma.produitVariante.findMany({
        where: {
          quantiteStock: { lte: 5 },
          produit: {
            actif: true,
          },
        },
        take: 8,
        include: {
          produit: true,
        },
      }),
      prisma.client.findMany({
        where: {
          soldeDette: { gt: 0 },
        },
        orderBy: { soldeDette: 'desc' },
        take: 6,
      }),
      prisma.stockParPoint.findMany({
        where: {
          variante: {
            produit: {
              actif: true,
            },
          },
        },
        include: {
          variante: true,
        },
      }),
      prisma.produitVariante.findMany({
        where: {
          produit: {
            actif: true,
          },
        },
      }),
      prisma.pointDeVente.findMany({
        select: { id: true, nom: true, codeBoutique: true, ville: true, active: true },
        orderBy: { id: 'asc' },
      }),
      prisma.vente.groupBy({
        by: ['pointVenteId'],
        where: realVenteFilterGlobal,
        _sum: {
          total: true,
          montantPaye: true,
          montantRestant: true,
        },
        _count: {
          _all: true,
        },
      }),
      prisma.depense.aggregate({
        _sum: { montant: true },
      }),
      prisma.clotureCaisse.aggregate({
        where: { statut: { not: 'ANNULEE' } },
        _sum: { soldeReel: true },
      }),
      prisma.clotureCaisse.aggregate({
        where: { statut: 'VALIDEE' },
        _sum: { soldeReel: true },
      }),
      prisma.clotureCaisse.aggregate({
        where: { statut: 'EN_ATTENTE' },
        _sum: { soldeReel: true },
      }),
      prisma.depense.groupBy({
        by: ['pointDeVenteId'],
        _sum: { montant: true },
      }),
      prisma.clotureCaisse.groupBy({
        by: ['pointDeVenteId'],
        where: { statut: { not: 'ANNULEE' } },
        _sum: { soldeReel: true },
      }),
      prisma.clotureCaisse.groupBy({
        by: ['pointDeVenteId'],
        where: { statut: 'VALIDEE' },
        _sum: { soldeReel: true },
      }),
    ]);

    // Calcul du stock par boutique
    const stockStatsByPDV: Record<number, { montant: number; quantite: number; references: number }> = {};
    for (const b of allBoutiques) {
      stockStatsByPDV[b.id] = { montant: 0, quantite: 0, references: 0 };
    }

    let montantTotalStockGlobal = 0;
    let totalStockArticlesGlobal = 0;

    if (allStocksParPoint.length > 0) {
      for (const sp of allStocksParPoint) {
        const val = sp.quantite * sp.variante.prix;
        montantTotalStockGlobal += val;
        totalStockArticlesGlobal += sp.quantite;

        if (stockStatsByPDV[sp.pointDeVenteId]) {
          stockStatsByPDV[sp.pointDeVenteId].montant += val;
          stockStatsByPDV[sp.pointDeVenteId].quantite += sp.quantite;
          if (sp.quantite > 0) {
            stockStatsByPDV[sp.pointDeVenteId].references += 1;
          }
        }
      }
    } else {
      // Fallback si aucun StockParPoint
      for (const v of allVariantes) {
        montantTotalStockGlobal += v.quantiteStock * v.prix;
        totalStockArticlesGlobal += v.quantiteStock;
      }
      if (allBoutiques.length > 0) {
        stockStatsByPDV[allBoutiques[0].id] = {
          montant: montantTotalStockGlobal,
          quantite: totalStockArticlesGlobal,
          references: allVariantes.filter((v) => v.quantiteStock > 0).length,
        };
      }
    }

    const ventesMap = Object.fromEntries(ventesParBoutique.map((v) => [v.pointVenteId, v]));
    const depensesMap = Object.fromEntries(depensesParPDV.map((d) => [d.pointDeVenteId, d._sum.montant || 0]));
    const virementsMap = Object.fromEntries(virementsParPDV.map((v) => [v.pointDeVenteId, v._sum.soldeReel || 0]));
    const virementsRecusMap = Object.fromEntries(virementsRecusParPDV.map((v) => [v.pointDeVenteId, v._sum.soldeReel || 0]));

    const totalDepensesGlobal = depensesGlobalAgg._sum.montant || 0;
    const totalVirementsGlobal = virementsGlobalAgg._sum.soldeReel || 0;
    const totalVirementsRecusGlobal = virementsRecusGlobalAgg._sum.soldeReel || 0;
    const totalVirementsAttenteGlobal = virementsAttenteGlobalAgg._sum.soldeReel || 0;
    const tresorerieCaisseGlobale = Math.max(0, (ventesAgg._sum.montantPaye || 0) - totalDepensesGlobal - totalVirementsGlobal);

    // Ventilation complète par boutique pour l'Admin avec le MONTANT DU STOCK et la TRÉSORERIE RÉELLE
    const boutiquesBreakdown = allBoutiques.map((b) => {
      const vStats = ventesMap[b.id];
      const stockInfo = stockStatsByPDV[b.id] || { montant: 0, quantite: 0, references: 0 };
      const depenseBoutique = depensesMap[b.id] || 0;
      const virementBoutique = virementsMap[b.id] || 0;
      const virementRecuBoutique = virementsRecusMap[b.id] || 0;
      const caisseBoutique = Math.max(0, (vStats?._sum?.montantPaye || 0) - depenseBoutique - virementBoutique);

      return {
        pointVenteId: b.id,
        nom: b.nom,
        codeBoutique: b.codeBoutique,
        ville: b.ville,
        active: b.active,
        chiffreAffaires: vStats?._sum?.total || 0,
        montantEncaisse: caisseBoutique,
        totalDettes: Math.max(0, vStats?._sum?.montantRestant || 0),
        nombreVentes: vStats?._count?._all || 0,
        // Montant et quantité du stock de chaque boutique
        montantTotalStock: stockInfo.montant,
        quantiteTotalStock: stockInfo.quantite,
        referencesEnStock: stockInfo.references,
        totalDepenses: depenseBoutique,
        totalVirements: virementBoutique,
        totalVirementsRecus: virementRecuBoutique,
      };
    });

    const lowStockVariantes = lowStockVariantesRaw.map((v) => ({
      id: v.id,
      taille: v.taille,
      couleur: v.couleur,
      quantiteStock: v.quantiteStock,
      produit: {
        nom: v.produit.nom,
        ref: v.produit.ref,
        categorieNom: v.produit.categorieNom,
      },
    }));

    const clientsDebiteurs = clientsDebiteursRaw.map((c) => ({
      id: c.id,
      nom: c.nom,
      telephone: c.telephone || undefined,
      soldeDette: c.soldeDette,
    }));

    // Bénéfices (global)
    const lignesVentesGlobal = await prisma.venteLigne.findMany({
      where: { vente: realVenteFilterGlobal },
      select: { quantite: true, prixUnitaire: true, coutUnitaire: true },
    });
    const beneficeVentes = lignesVentesGlobal.reduce((sum, l) => {
      const qte = Number(l.quantite) || 0;
      return sum + ((Number(l.prixUnitaire) || 0) - (Number(l.coutUnitaire) || 0)) * qte;
    }, 0);
    const beneficeVentesNet = beneficeVentes - totalDepensesGlobal;

    let beneficeStock = 0;
    let valeurStockAchat = 0;
    if (allStocksParPoint.length > 0) {
      for (const sp of allStocksParPoint) {
        const qte = Number(sp.quantite) || 0;
        const prix = Number(sp.variante?.prix) || 0;
        const cout = Number(sp.variante?.coutAchat) || 0;
        valeurStockAchat += cout * qte;
        beneficeStock += (prix - cout) * qte;
      }
    } else {
      for (const v of allVariantes) {
        const qte = Number(v.quantiteStock) || 0;
        const prix = Number(v.prix) || 0;
        const cout = Number(v.coutAchat) || 0;
        valeurStockAchat += cout * qte;
        beneficeStock += (prix - cout) * qte;
      }
    }
    const beneficeGlobal = beneficeStock + beneficeVentesNet;

    return NextResponse.json({
      success: true,
      isFiltered: false,
      stats: {
        totalProduits,
        totalClients,
        totalVentes,
        chiffreAffaires: ventesAgg._sum.total || 0,
        montantEncaisse: tresorerieCaisseGlobale,
        totalDettes: Math.max(0, (ventesAgg._sum.montantRestant || 0)),
        montantTotalStock: montantTotalStockGlobal,
        totalStockArticles: totalStockArticlesGlobal,
        totalDepenses: totalDepensesGlobal,
        totalVirements: totalVirementsGlobal,
        totalVirementsRecus: totalVirementsRecusGlobal,
        totalVirementsAttente: totalVirementsAttenteGlobal,
      },
      benefices: {
        beneficeVentes,
        beneficeVentesNet,
        beneficeStock,
        valeurStockVente: montantTotalStockGlobal,
        valeurStockAchat,
        beneficeGlobal,
      },
      recentVentes,
      lowStockVariantes,
      clientsDebiteurs,
      boutiquesBreakdown,
    });
  } catch (error) {
    console.error('Erreur API Dashboard:', error);
    return NextResponse.json({ success: false, error: 'Erreur chargement dashboard' }, { status: 500 });
  }
}

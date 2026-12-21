import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getActorId } from '@/lib/actor';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get('q') || '';
    const categorieId = searchParams.get('categorieId');

    const whereClause: Record<string, unknown> = {
      actif: true,
    };

    if (search) {
      whereClause.OR = [
        { nom: { contains: search } },
        { ref: { contains: search } },
        { description: { contains: search } },
      ];
    }

    if (categorieId) {
      whereClause.categorieId = parseInt(categorieId);
    }

    const produits = await prisma.produit.findMany({
      where: whereClause,
      include: {
        categorie: true,
        variantes: {
          include: {
            stocksParPoint: true,
            mouvementsStock: {
              select: {
                id: true,
                pointDeVenteId: true,
                typeMouvement: true,
                quantite: true,
                stockAvant: true,
                motif: true,
              },
              orderBy: { id: 'asc' },
            },
          },
        },
        venteLignes: {
          select: {
            quantite: true,
            varianteId: true,
            vente: {
              select: {
                pointVenteId: true,
                statutPaiement: true,
              },
            },
          },
        },
      },
      orderBy: { id: 'desc' },
      take: 500,
    });

    const categories = await prisma.categorie.findMany({
      orderBy: { nom: 'asc' },
    });

    const pointsDeVente = await prisma.pointDeVente.findMany({
      where: { active: true },
      select: { id: true, nom: true, codeBoutique: true, ville: true },
      orderBy: { nom: 'asc' },
    });

    // Calcul précis des quantités par boutique (stock réel, ventes, mouvements)
    const enrichedProduits = produits.map((p) => {
      // Une vente annulée ou mise à la corbeille a déjà restitué son stock :
      // elle ne doit donc jamais entrer dans les quantités vendues / arrivées.
      const venteLignesValides = p.venteLignes.filter(
        (vl) =>
          vl.vente &&
          vl.vente.statutPaiement !== 'ANNULEE' &&
          vl.vente.statutPaiement !== 'SUPPRIMEE'
      );

      const totalVendu = venteLignesValides.reduce((sum, vl) => sum + vl.quantite, 0);
      const totalStockFromPoints = p.variantes.reduce((sum, v) => {
        if (v.stocksParPoint && v.stocksParPoint.length > 0) {
          return sum + v.stocksParPoint.reduce((s, sp) => s + sp.quantite, 0);
        }
        return sum + v.quantiteStock;
      }, 0);
      const totalAjoute = totalStockFromPoints + totalVendu;

      const statsParBoutique: Record<
        number,
        {
          stock: number;
          vendu: number;
          transfere: number;
          ajoute: number;
          qteAjoutee: number;
          dernierAjout: number;
          hasMovement: boolean;
        }
      > = {};

      let totalQteAjoutee = 0;
      let totalDernierAjout = 0;
      let globalLastAjoutMovId = 0;

      for (const pdv of pointsDeVente) {
        let stockBoutique = 0;
        let hasMovement = false;
        let qteAjouteeBoutique = 0;
        let qteTransfereeBoutique = 0;
        let dernierAjoutBoutique = 0;
        let lastAjoutMovId = 0;

        for (const v of p.variantes) {
          const sp = v.stocksParPoint?.find((s) => s.pointDeVenteId === pdv.id);
          if (sp) stockBoutique += sp.quantite;

          const varMovsPdv = (v.mouvementsStock ?? []).filter((m) => m.pointDeVenteId === pdv.id);
          if (varMovsPdv.length > 0) {
            hasMovement = true;
          }
          qteTransfereeBoutique += varMovsPdv
            .filter((m) => m.typeMouvement === 'TRANSFERT_SORTANT')
            .reduce((sum, m) => sum + Math.abs(Number(m.quantite) || 0), 0);

          // Calculer uniquement les quantités ajoutées à un stock existant (hors stock initial de création)
          // Les corrections manuelles négatives (AJUSTEMENT) réduisent la quantité ajoutée nette.
          varMovsPdv.forEach((m, idx) => {
            if (m.quantite === 0) return;

            const motifLower = (m.motif || '').toLowerCase();
            const isInitialEntry =
              motifLower.includes('stock initial') ||
              motifLower.toLowerCase().startsWith('cr') && motifLower.includes('ation produit') ||
              motifLower.includes('crǸation produit') ||
              motifLower.includes('création produit') ||
              (idx === 0 && m.stockAvant === 0 && m.typeMouvement !== 'AJUSTEMENT');

            if (isInitialEntry) return;

            if (m.quantite > 0) {
              qteAjouteeBoutique += m.quantite;
              if (m.id >= lastAjoutMovId) {
                lastAjoutMovId = m.id;
                dernierAjoutBoutique = m.quantite;
              }
              if (m.id >= globalLastAjoutMovId) {
                globalLastAjoutMovId = m.id;
                totalDernierAjout = m.quantite;
              }
            } else if (m.typeMouvement === 'AJUSTEMENT') {
              // Correction manuelle à la baisse : retire du net ajouté
              qteAjouteeBoutique += m.quantite; // quantite négative
              if (qteAjouteeBoutique < 0) qteAjouteeBoutique = 0;
            }
          });
        }

        totalQteAjoutee += qteAjouteeBoutique;

        const venduBoutique = venteLignesValides
          .filter((vl) => vl.vente?.pointVenteId === pdv.id)
          .reduce((sum, vl) => sum + vl.quantite, 0);

        statsParBoutique[pdv.id] = {
          stock: stockBoutique,
          vendu: venduBoutique,
          transfere: qteTransfereeBoutique,
          ajoute: stockBoutique + venduBoutique,
          qteAjoutee: qteAjouteeBoutique,
          dernierAjout: dernierAjoutBoutique,
          hasMovement,
        };
      }

      // Ne pas renvoyer les mouvements bruts pour garder le payload léger
      const cleanVariantes = p.variantes.map(({ mouvementsStock: _m, ...rest }) => {
        void _m;
        return rest;
      });

      return {
        ...p,
        variantes: cleanVariantes,
        totalStock: totalStockFromPoints,
        totalVendu,
        totalAjoute,
        totalQteAjoutee,
        totalDernierAjout,
        statsParBoutique,
      };
    });

    return NextResponse.json({
      success: true,
      produits: enrichedProduits,
      categories,
      pointsDeVente,
    });
  } catch (error) {
    console.error('Erreur API Produits:', error);
    return NextResponse.json({ success: false, error: 'Erreur chargement produits' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      nom,
      ref,
      description,
      imageUrl,
      categorieId,
      categorieNom,
      prix,
      coutAchat,
      quantiteStock,
      stockMin,
      taille,
      couleur,
      pointDeVenteId, // boutique sélectionnée par l'utilisateur
    } = body;

    if (!nom) {
      return NextResponse.json({ success: false, error: 'Le nom du produit est requis' }, { status: 400 });
    }

    const parsedStockRaw = parseFloat(String(quantiteStock ?? 0).replace(',', '.'));
    const parsedStock =
      Number.isFinite(parsedStockRaw) && Math.abs(parsedStockRaw) >= 0.001
        ? Math.round(Math.max(0, parsedStockRaw) * 1000) / 1000
        : 0;
    const uniqueSuffix = `${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 90 + 10)}`;
    const newRef = ref?.trim() || `PRD-${uniqueSuffix}`;

    const pointsDeVente = await prisma.pointDeVente.findMany({
      where: { active: true },
      orderBy: { id: 'asc' },
    });
    const selectedPdvId = pointDeVenteId
      ? parseInt(String(pointDeVenteId))
      : (pointsDeVente[0]?.id ?? null);

    const produit = await prisma.$transaction(async (tx) => {
      const created = await tx.produit.create({
        data: {
          nom: nom.trim(),
          ref: newRef,
          description: description || '',
          imageUrl: imageUrl || null,
          categorieId: categorieId ? parseInt(String(categorieId)) : null,
          categorieNom: categorieNom || 'Général',
          actif: true,
          variantes: {
            create: {
              taille: taille || 'Standard',
              couleur: couleur || 'Classique',
              reference: `${newRef}-VAR1`,
              prix: parseFloat(String(prix)) || 25000,
              coutAchat: parseFloat(String(coutAchat)) || 15000,
              quantiteStock: parsedStock,
            },
          },
        },
        include: {
          variantes: true,
          categorie: true,
        },
      });

      // Créer le stock UNIQUEMENT pour la boutique sélectionnée (isolation stricte par boutique)
      if (created.variantes.length > 0 && selectedPdvId) {
        const v = created.variantes[0];
        await tx.stockParPoint.create({
          data: {
            varianteId: v.id,
            pointDeVenteId: selectedPdvId,
            quantite: parsedStock,
            stockMin: (() => {
              const seuil = parseFloat(String(stockMin ?? 3).replace(',', '.'));
              return Number.isFinite(seuil) && seuil >= 0 ? seuil : 3;
            })(),
          },
        });

        await tx.stockMouvement.create({
          data: {
            varianteId: v.id,
            pointDeVenteId: selectedPdvId,
            typeMouvement: 'AJUSTEMENT',
            quantite: parsedStock,
            stockAvant: 0,
            stockApres: parsedStock,
            motif: 'Création produit — Stock initial boutique',
            referenceDoc: newRef,
            utilisateurId: getActorId(request),
          },
        });
      }

      return created;
    }, {
      maxWait: 20000,
      timeout: 60000,
    });

    return NextResponse.json({ success: true, produit });
  } catch (error) {
    console.error('Erreur création produit:', error);
    return NextResponse.json({ success: false, error: 'Erreur lors de la création du produit' }, { status: 500 });
  }
}

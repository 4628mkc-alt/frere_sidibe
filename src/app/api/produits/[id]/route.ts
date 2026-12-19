import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { notifyAdminLowStock } from '@/lib/sms';
import { getActorId } from '@/lib/actor';

/** Quantité de stock sûre : ignore NaN/Infini et les valeurs dénormalisées corrompues. */
function toSafeQty(value: unknown): number {
  const n = typeof value === 'number' ? value : parseFloat(String(value ?? 0).replace(',', '.'));
  if (!Number.isFinite(n) || Math.abs(n) < 0.001) return 0;
  return Math.round(n * 1000) / 1000;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const produitId = parseInt(id);

    if (isNaN(produitId)) {
      return NextResponse.json({ success: false, error: 'ID invalide' }, { status: 400 });
    }

    const produit = await prisma.produit.findUnique({
      where: { id: produitId },
      include: {
        categorie: true,
        variantes: {
          include: {
            stocksParPoint: true,
          },
        },
      },
    });

    if (!produit) {
      return NextResponse.json({ success: false, error: 'Produit introuvable' }, { status: 404 });
    }

    return NextResponse.json({ success: true, produit });
  } catch (error) {
    console.error('Erreur API Produit GET:', error);
    return NextResponse.json({ success: false, error: 'Erreur récupération produit' }, { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const produitId = parseInt(id);

    if (isNaN(produitId)) {
      return NextResponse.json({ success: false, error: 'ID invalide' }, { status: 400 });
    }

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
      taille,
      couleur,
      actif,
      pointDeVenteId,
    } = body;

    if (!nom || !nom.trim()) {
      return NextResponse.json({ success: false, error: 'Le nom du produit est requis' }, { status: 400 });
    }

    const requestedPdvId =
      pointDeVenteId !== undefined && pointDeVenteId !== null && pointDeVenteId !== ''
        ? parseInt(String(pointDeVenteId))
        : null;

    let lowStockAlertPayload: {
      produitNom: string;
      varianteInfo: string;
      quantiteRestante: number;
      boutiqueNom: string;
    } | null = null;

    const finalProduit = await prisma.$transaction(async (tx) => {
      // 1. Mettre à jour les informations générales du produit
      const updateData: Record<string, unknown> = {
        nom: nom.trim(),
        description: description !== undefined ? description : '',
      };

      if (ref !== undefined) updateData.ref = ref;
      if (imageUrl !== undefined) updateData.imageUrl = imageUrl || null;
      if (categorieNom !== undefined) updateData.categorieNom = categorieNom;
      if (categorieId !== undefined) updateData.categorieId = categorieId ? parseInt(String(categorieId)) : null;
      if (actif !== undefined) updateData.actif = Boolean(actif);

      const updatedProduit = await tx.produit.update({
        where: { id: produitId },
        data: updateData,
        include: {
          variantes: {
            include: {
              stocksParPoint: true,
            },
          },
        },
      });

      // 2. Mettre à jour la variante principale et UNIQUEMENT le stock de la boutique ciblée
      if (updatedProduit.variantes.length > 0) {
        const firstVar = updatedProduit.variantes[0];
        const varUpdateData: Record<string, unknown> = {};

        if (prix !== undefined) varUpdateData.prix = parseFloat(String(prix)) || 0;
        if (coutAchat !== undefined) varUpdateData.coutAchat = parseFloat(String(coutAchat)) || 0;
        if (taille !== undefined) varUpdateData.taille = taille;
        if (couleur !== undefined) varUpdateData.couleur = couleur;

        if (quantiteStock !== undefined && quantiteStock !== '') {
          const newStock = toSafeQty(quantiteStock);

          // Déterminer avec précision quelle boutique est modifiée (ne jamais tomber aléatoirement sur une autre boutique)
          let targetPdvId = requestedPdvId && !isNaN(requestedPdvId) ? requestedPdvId : null;
          if (!targetPdvId) {
            const positiveSpp = firstVar.stocksParPoint.filter((s) => s.quantite > 0);
            if (positiveSpp.length === 1) {
              targetPdvId = positiveSpp[0].pointDeVenteId;
            } else if (firstVar.stocksParPoint.length === 1) {
              targetPdvId = firstVar.stocksParPoint[0].pointDeVenteId;
            } else {
              throw new Error('BOUTIQUE_REQUIRED');
            }
          }

          const existingSpp = await tx.stockParPoint.findUnique({
            where: {
              varianteId_pointDeVenteId: {
                varianteId: firstVar.id,
                pointDeVenteId: targetPdvId,
              },
            },
          });
          const stockAvant = existingSpp ? toSafeQty(existingSpp.quantite) : 0;

          await tx.stockParPoint.upsert({
            where: {
              varianteId_pointDeVenteId: {
                varianteId: firstVar.id,
                pointDeVenteId: targetPdvId,
              },
            },
            update: { quantite: newStock },
            create: {
              varianteId: firstVar.id,
              pointDeVenteId: targetPdvId,
              quantite: newStock,
              stockMin: 3,
            },
          });

          const delta = newStock - stockAvant;
          if (delta !== 0) {
            await tx.stockMouvement.create({
              data: {
                varianteId: firstVar.id,
                pointDeVenteId: targetPdvId,
                typeMouvement: 'AJUSTEMENT',
                quantite: delta,
                stockAvant,
                stockApres: newStock,
                motif: 'Modification manuelle du stock boutique',
                referenceDoc: updatedProduit.ref || `PRD-${updatedProduit.id}`,
                utilisateurId: getActorId(request),
              },
            });
          }

          // Recalculer le stock global réel comme somme de toutes les boutiques
          const sumAgg = await tx.stockParPoint.aggregate({
            where: { varianteId: firstVar.id },
            _sum: { quantite: true },
          });
          varUpdateData.quantiteStock = toSafeQty(sumAgg._sum.quantite ?? newStock);

          if (newStock <= 10) {
            const targetPdv = await tx.pointDeVente.findUnique({
              where: { id: targetPdvId },
              select: { nom: true },
            });
            lowStockAlertPayload = {
              produitNom: updatedProduit.nom,
              varianteInfo: `${taille ?? firstVar.taille ?? ''} ${couleur ?? firstVar.couleur ?? ''}`.trim(),
              quantiteRestante: newStock,
              boutiqueNom: targetPdv?.nom || `Boutique #${targetPdvId}`,
            };
          }
        }

        if (Object.keys(varUpdateData).length > 0) {
          await tx.produitVariante.update({
            where: { id: firstVar.id },
            data: varUpdateData,
          });
        }
      }

      return tx.produit.findUnique({
        where: { id: produitId },
        include: {
          categorie: true,
          variantes: {
            include: {
              stocksParPoint: true,
            },
          },
        },
      });
    }, {
      maxWait: 20000,
      timeout: 60000,
    });

    if (lowStockAlertPayload) {
      notifyAdminLowStock(lowStockAlertPayload).catch((e) =>
        console.error('Erreur SMS stock faible:', e)
      );
    }

    return NextResponse.json({ success: true, produit: finalProduit });
  } catch (error: unknown) {
    if (error instanceof Error && error.message === 'BOUTIQUE_REQUIRED') {
      return NextResponse.json(
        {
          success: false,
          error: 'Veuillez sélectionner la boutique concernée avant de modifier le stock.',
        },
        { status: 400 }
      );
    }
    console.error('Erreur API Produit PUT:', error);
    return NextResponse.json({ success: false, error: 'Erreur lors de la modification du produit' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const produitId = parseInt(id);

    if (isNaN(produitId)) {
      return NextResponse.json({ success: false, error: 'ID invalide' }, { status: 400 });
    }

    // Vérifier si le produit a des lignes de vente associées
    const ventesCount = await prisma.venteLigne.count({
      where: { produitId },
    });

    // 1. Récupérer les variantes du produit
    const variantes = await prisma.produitVariante.findMany({
      where: { produitId },
      select: { id: true },
    });
    const varIds = variantes.map((v) => v.id);

    if (ventesCount > 0) {
      await prisma.$transaction(async (tx) => {
        if (varIds.length > 0) {
          await tx.stockParPoint.deleteMany({
            where: { varianteId: { in: varIds } },
          });
          await tx.stockMouvement.deleteMany({
            where: { varianteId: { in: varIds } },
          });
          await tx.produitVariante.updateMany({
            where: { produitId },
            data: { quantiteStock: 0 },
          });
        }

        await tx.produit.update({
          where: { id: produitId },
          data: { actif: false },
        });
      }, { maxWait: 20000, timeout: 45000 });

      return NextResponse.json({
        success: true,
        message: 'Le produit a été archivé et toutes ses traces de stock (quantités, valeurs en boutique) ont été intégralement remises à zéro.',
      });
    }

    await prisma.$transaction(async (tx) => {
      if (varIds.length > 0) {
        await tx.stockMouvement.deleteMany({
          where: { varianteId: { in: varIds } },
        });
        await tx.stockParPoint.deleteMany({
          where: { varianteId: { in: varIds } },
        });
        await tx.transfertLigne.deleteMany({
          where: { varianteId: { in: varIds } },
        });
        await tx.factureLigne.deleteMany({
          where: { varianteId: { in: varIds } },
        });
        await tx.achatLigne.deleteMany({
          where: { varianteId: { in: varIds } },
        });
        await tx.produitVariante.deleteMany({
          where: { produitId },
        });
      }

      await tx.venteLigne.deleteMany({
        where: { produitId },
      });

      await tx.produit.delete({
        where: { id: produitId },
      });
    }, { maxWait: 20000, timeout: 45000 });

    return NextResponse.json({ success: true, message: 'Produit et toutes ses traces supprimés avec succès (stocks, mouvements, transferts, variantes).' });
  } catch (error) {
    console.error('Erreur API Produit DELETE:', error);
    return NextResponse.json({ success: false, error: 'Erreur lors de la suppression' }, { status: 500 });
  }
}

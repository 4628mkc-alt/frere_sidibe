import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getActorId } from '@/lib/actor';
import { notifyAdminAchatFournisseur } from '@/lib/sms';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const pointVenteId = searchParams.get('pointVenteId');

    const where = pointVenteId ? { pointDeVenteId: parseInt(pointVenteId) } : undefined;

    const achats = await prisma.achat.findMany({
      where,
      include: {
        fournisseur: { select: { id: true, nom: true, telephone: true, adresse: true, ville: true } },
        pointDeVente: { select: { id: true, nom: true, codeBoutique: true } },
        utilisateur: { select: { id: true, nom: true } },
        facture: {
          include: { lignes: true },
        },
        lignes: {
          include: {
            variante: {
              include: { produit: { select: { id: true, nom: true } } },
            },
          },
        },
      },
      orderBy: { dateAchat: 'desc' },
      take: 100,
    });

    const pointsDeVente = await prisma.pointDeVente.findMany({
      where: { active: true },
      select: { id: true, nom: true, codeBoutique: true, ville: true },
      orderBy: { nom: 'asc' },
    });

    const fournisseurs = await prisma.fournisseur.findMany({
      orderBy: { nom: 'asc' },
    });

    const rawProduits = await prisma.produit.findMany({
      where: { actif: true },
      include: {
        variantes: {
          select: {
            id: true,
            taille: true,
            couleur: true,
            reference: true,
            prix: true,
            coutAchat: true,
            stocksParPoint: { select: { pointDeVenteId: true, quantite: true } },
            mouvementsStock: { select: { pointDeVenteId: true } },
            venteLignes: { select: { vente: { select: { pointVenteId: true } } } },
          },
        },
      },
      orderBy: { nom: 'asc' },
      take: 500,
    });

    const produits = rawProduits.map((prod) => {
      const boutiqueSet = new Set<number>();
      for (const v of prod.variantes) {
        for (const sp of v.stocksParPoint) {
          if (sp.quantite > 0) boutiqueSet.add(sp.pointDeVenteId);
        }
        for (const m of v.mouvementsStock) {
          boutiqueSet.add(m.pointDeVenteId);
        }
        for (const vl of v.venteLignes) {
          if (vl.vente?.pointVenteId) boutiqueSet.add(vl.vente.pointVenteId);
        }
      }
      return {
        ...prod,
        boutiqueIds: Array.from(boutiqueSet),
        variantes: prod.variantes.map((v) => ({
          id: v.id,
          taille: v.taille,
          couleur: v.couleur,
          reference: v.reference,
          prix: v.prix,
          coutAchat: v.coutAchat,
          stocksParPoint: v.stocksParPoint,
        })),
      };
    });

    return NextResponse.json({ success: true, achats, pointsDeVente, fournisseurs, produits });
  } catch (error) {
    console.error('Erreur API Achats GET:', error);
    return NextResponse.json({ success: false, error: 'Erreur chargement achats' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      fournisseurNom,
      fournisseurTelephone,
      fournisseurAdresse,
      fournisseurVille,
      fournisseurId,
      pointDeVenteId,
      utilisateurId,
      fraisTransport,
      lignes, // [{ varianteId, produitNom, quantite, prixUnitaireGros, prixVenteDetail }]
    } = body;

    if (!pointDeVenteId || !lignes || lignes.length === 0) {
      return NextResponse.json({ success: false, error: 'Boutique destination et articles requis' }, { status: 400 });
    }

    const ref = `ACH-${Date.now().toString().slice(-8)}`;
    const numeroFacture = `FAC-ACH-${Date.now().toString().slice(-8)}`;
    const frais = parseFloat(fraisTransport ?? '0') || 0;
    const totalLignes = lignes.reduce(
      (sum: number, l: { prixUnitaireGros: string | number; quantite: string | number }) =>
        sum + (parseFloat(String(l.prixUnitaireGros)) || 0) * (parseFloat(String(l.quantite)) || 0),
      0
    );
    const totalAchat = totalLignes + frais;

    // Upsert fournisseur if info provided but no ID
    let fId = fournisseurId ? parseInt(fournisseurId) : null;
    if (!fId && fournisseurNom) {
      const existing = await prisma.fournisseur.findFirst({
        where: { nom: { equals: fournisseurNom } },
      });
      if (existing) {
        fId = existing.id;
        await prisma.fournisseur.update({
          where: { id: existing.id },
          data: {
            telephone: fournisseurTelephone || existing.telephone,
            adresse: fournisseurAdresse || existing.adresse,
            ville: fournisseurVille || existing.ville,
          },
        });
      } else {
        const f = await prisma.fournisseur.create({
          data: {
            nom: fournisseurNom,
            telephone: fournisseurTelephone || null,
            adresse: fournisseurAdresse || null,
            ville: fournisseurVille || 'Kankan',
          },
        });
        fId = f.id;
      }
    }

    const achat = await prisma.$transaction(async (tx) => {
      const newAchat = await tx.achat.create({
        data: {
          reference: ref,
          fournisseurId: fId,
          fournisseurNom: fournisseurNom || null,
          telephone: fournisseurTelephone || null,
          adresse: fournisseurAdresse || null,
          totalAchat,
          statut: 'RECU',
          pointDeVenteId: parseInt(pointDeVenteId),
          utilisateurId: utilisateurId ? parseInt(utilisateurId) : null,
          lignes: {
            create: lignes.map((l: {
              varianteId?: string | number;
              produitNom?: string;
              quantite: string | number;
              prixUnitaireGros: string | number;
            }) => ({
              varianteId: l.varianteId ? parseInt(String(l.varianteId)) : null,
              produitNom: l.produitNom || null,
              quantite: parseFloat(String(l.quantite)),
              prixUnitaire: parseFloat(String(l.prixUnitaireGros)),
              totalLigne: (parseFloat(String(l.prixUnitaireGros)) || 0) * (parseFloat(String(l.quantite)) || 0),
            })),
          },
        },
        include: {
          lignes: true,
          pointDeVente: { select: { nom: true } },
        },
      });

      // Update stocks and prices for each line (catalogue ou nouveau produit)
      for (let idx = 0; idx < lignes.length; idx++) {
        const ligne = lignes[idx];
        let varId = ligne.varianteId ? parseInt(String(ligne.varianteId)) : null;
        const qteRaw = parseFloat(String(ligne.quantite));
        const qte = Number.isFinite(qteRaw) && qteRaw > 0 ? qteRaw : 0;
        const prixGros = parseFloat(String(ligne.prixUnitaireGros));
        const prixVente = ligne.prixVenteDetail ? parseFloat(String(ligne.prixVenteDetail)) : null;
        const pdvId = parseInt(pointDeVenteId);

        // Si aucun varianteId (produit saisi manuellement chez le fournisseur),
        // on cherche uniquement dans la boutique destination pdvId, sinon on crée un produit isolé pour cette boutique !
        if (!varId && ligne.produitNom && ligne.produitNom.trim()) {
          const nomClean = ligne.produitNom.trim();
          let existingProd = await tx.produit.findFirst({
            where: {
              nom: { equals: nomClean, mode: 'insensitive' },
              actif: true,
              OR: [
                {
                  variantes: {
                    some: { stocksParPoint: { some: { pointDeVenteId: pdvId, quantite: { gt: 0 } } } },
                  },
                },
                {
                  variantes: {
                    some: { mouvementsStock: { some: { pointDeVenteId: pdvId } } },
                  },
                },
              ],
            },
            include: { variantes: true },
          });

          if (!existingProd) {
            const newRef = `PRD-${Date.now().toString().slice(-6)}-${idx}-${Math.floor(Math.random() * 90 + 10)}`;
            existingProd = await tx.produit.create({
              data: {
                nom: nomClean,
                ref: newRef,
                categorieNom: ligne.categorieNom || 'Fournisseur',
                actif: true,
                variantes: {
                  create: {
                    taille: ligne.taille || 'Standard',
                    couleur: ligne.couleur || 'Classique',
                    reference: `${newRef}-VAR1`,
                    prix: prixVente && prixVente > 0 ? prixVente : Math.round(prixGros * 1.3),
                    coutAchat: prixGros,
                    quantiteStock: 0, // sera incrémenté ci-dessous
                  },
                },
              },
              include: { variantes: true },
            });
          }

          if (existingProd.variantes.length > 0) {
            varId = existingProd.variantes[0].id;
          }
        }

        if (!varId) continue;

        // Get current stock
        const stockParPoint = await tx.stockParPoint.findUnique({
          where: { varianteId_pointDeVenteId: { varianteId: varId, pointDeVenteId: pdvId } },
        });
        const qteAvant = stockParPoint?.quantite ?? 0;

        // Upsert stock at destination boutique
        await tx.stockParPoint.upsert({
          where: { varianteId_pointDeVenteId: { varianteId: varId, pointDeVenteId: pdvId } },
          update: { quantite: { increment: qte } },
          create: { varianteId: varId, pointDeVenteId: pdvId, quantite: qte },
        });

        // Update global variant stock and pricing
        const updateData: Record<string, unknown> = {
          quantiteStock: { increment: qte },
          coutAchat: prixGros,
        };
        if (prixVente && prixVente > 0) {
          updateData.prix = prixVente;
        }
        await tx.produitVariante.update({
          where: { id: varId },
          data: updateData,
        });

        // Stock movement
        await tx.stockMouvement.create({
          data: {
            varianteId: varId,
            pointDeVenteId: pdvId,
            typeMouvement: 'ACHAT',
            quantite: qte,
            stockAvant: qteAvant,
            stockApres: qteAvant + qte,
            motif: `Achat fournisseur - ${fournisseurNom || 'N/A'} (Réf: ${ref})`,
            referenceDoc: ref,
            utilisateurId: getActorId(req) ?? (utilisateurId ? parseInt(utilisateurId) : null),
          },
        });
      }

      // Facture fournisseur enregistrée automatiquement pour chaque nouvel achat.
      // Les montants affichés utilisent le prix de vente unitaire (pas le prix d'achat gros),
      // et le total inclut les frais de transport.
      const totalVenteLignes = lignes.reduce(
        (
          sum: number,
          l: { quantite: string | number; prixUnitaireGros: string | number; prixVenteDetail?: string | number }
        ) => {
          const qte = parseFloat(String(l.quantite));
          const prixAchat = parseFloat(String(l.prixUnitaireGros));
          const prixVente = parseFloat(String(l.prixVenteDetail ?? '0')) || prixAchat;
          return sum + prixVente * qte;
        },
        0
      );
      const totalFactureVente = totalVenteLignes + frais;

      const facture = await tx.facture.create({
        data: {
          numeroFacture,
          achatId: newAchat.id,
          pointDeVenteId: parseInt(pointDeVenteId),
          utilisateurId: utilisateurId ? parseInt(utilisateurId) : null,
          totalFacture: totalFactureVente,
          sousTotal: totalVenteLignes,
          remise: 0,
          statut: 'RECUE',
          lignes: {
            create: [
              ...lignes.map((l: {
                varianteId?: string | number;
                produitNom?: string;
                quantite: string | number;
                prixUnitaireGros: string | number;
                prixVenteDetail?: string | number;
              }) => {
                const qte = parseFloat(String(l.quantite));
                const prixAchat = parseFloat(String(l.prixUnitaireGros));
                const prixVente = parseFloat(String(l.prixVenteDetail ?? '0')) || prixAchat;
                return {
                  varianteId: l.varianteId ? parseInt(String(l.varianteId)) : null,
                  description: l.produitNom || 'Article',
                  quantite: qte,
                  prixUnitaire: prixVente,
                  totalLigne: prixVente * qte,
                };
              }),
              ...(frais > 0
                ? [
                    {
                      description: 'Frais de transport',
                      quantite: 1,
                      prixUnitaire: frais,
                      totalLigne: frais,
                    },
                  ]
                : []),
            ],
          },
        },
        include: { lignes: true },
      });

      return { ...newAchat, facture };
    }, {
      maxWait: 20000,
      timeout: 45000,
    });

    // Notification SMS Admin lors d'un achat fournisseur
    notifyAdminAchatFournisseur({
      reference: ref,
      fournisseurNom: fournisseurNom || 'Fournisseur Comptant',
      boutiqueNom: achat.pointDeVente?.nom || `Boutique #${pointDeVenteId}`,
      totalAchat,
      articles: lignes.map((l: { produitNom?: string; quantite: string | number; prixUnitaireGros: string | number }) => ({
        nom: l.produitNom || 'Article',
        quantite: Number.isFinite(parseFloat(String(l.quantite))) ? parseFloat(String(l.quantite)) : 1,
        prixUnitaire: parseFloat(String(l.prixUnitaireGros || 0)) || 0,
      })),
    }).catch((e) => console.error('Erreur SMS Achat:', e));

    return NextResponse.json({ success: true, achat, facture: achat.facture });
  } catch (error) {
    console.error('Erreur API Achats POST:', error);
    return NextResponse.json({ success: false, error: 'Erreur lors de la création de l\'achat' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const idParam = searchParams.get('id');
    let id = idParam ? parseInt(idParam) : null;

    if (!id) {
      try {
        const body = await req.json();
        if (body?.id) id = parseInt(String(body.id));
      } catch {
        // ignore
      }
    }

    if (!id || isNaN(id)) {
      return NextResponse.json({ success: false, error: 'ID de l\'achat requis' }, { status: 400 });
    }

    const achatId = id;

    const achat = await prisma.achat.findUnique({
      where: { id: achatId },
      include: {
        lignes: true,
        facture: { include: { lignes: true } },
      },
    });

    if (!achat) {
      return NextResponse.json({ success: false, error: 'Achat fournisseur introuvable' }, { status: 404 });
    }

    await prisma.$transaction(async (tx) => {
      // 1. Inverser le stock ajouté par cet achat (sans jamais passer en négatif)
      for (const ligne of achat.lignes) {
        if (!ligne.varianteId || ligne.quantite <= 0) continue;

        if (achat.pointDeVenteId) {
          const stockPoint = await tx.stockParPoint.findUnique({
            where: {
              varianteId_pointDeVenteId: {
                varianteId: ligne.varianteId,
                pointDeVenteId: achat.pointDeVenteId,
              },
            },
          });

          if (stockPoint) {
            await tx.stockParPoint.update({
              where: { id: stockPoint.id },
              data: { quantite: Math.max(0, stockPoint.quantite - ligne.quantite) },
            });
          }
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
      }

      // 2. Supprimer les mouvements de stock liés à cet achat
      if (achat.reference) {
        await tx.stockMouvement.deleteMany({
          where: { referenceDoc: achat.reference, typeMouvement: 'ACHAT' },
        });
      }

      // 3. Supprimer la facture fournisseur et ses lignes
      if (achat.facture) {
        await tx.factureLigne.deleteMany({
          where: { factureId: achat.facture.id },
        });
        await tx.facture.delete({
          where: { id: achat.facture.id },
        });
      }

      // 4. Supprimer les lignes puis l'achat
      await tx.achatLigne.deleteMany({
        where: { achatId },
      });
      await tx.achat.delete({
        where: { id: achatId },
      });
    }, {
      maxWait: 20000,
      timeout: 45000,
    });

    return NextResponse.json({
      success: true,
      message: `L'achat ${achat.reference || `#${achat.id}`} et sa facture fournisseur ont été supprimés. Le stock correspondant a été retiré.`,
    });
  } catch (error) {
    console.error('Erreur API Achats DELETE:', error);
    return NextResponse.json({ success: false, error: 'Erreur lors de la suppression de l\'achat' }, { status: 500 });
  }
}

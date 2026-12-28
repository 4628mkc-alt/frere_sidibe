import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';

interface DraftItem {
  produitId?: number;
  varianteId?: number;
  nom: string;
  taille?: string;
  couleur?: string;
  quantite: number | string;
  prix: number | string;
  coutAchat?: number | string;
}

function parseAmount(value: unknown): number {
  const nombre = typeof value === 'number' ? value : parseFloat(String(value ?? 0));
  return Number.isFinite(nombre) ? Math.round(nombre) : 0;
}

async function resolvePointVenteId(pointVenteId: unknown, vendeurId: unknown) {
  let pvId = parseInt(String(pointVenteId ?? '')) || null;
  if (!pvId && vendeurId) {
    const user = await prisma.user.findUnique({
      where: { id: parseInt(String(vendeurId)) || 0 },
      select: { pointVenteId: true },
    });
    pvId = user?.pointVenteId || null;
  }
  if (!pvId) {
    const pdv = await prisma.pointDeVente.findFirst({ orderBy: { id: 'asc' }, select: { id: true } });
    pvId = pdv?.id || null;
  }
  return pvId;
}

function buildReference(vendeurId: unknown, pvId: number) {
  const uid = parseInt(String(vendeurId ?? '')) || 0;
  return `AUTO-BRD-${uid}-${pvId}`;
}

async function removeAutoDraft(reference: string) {
  if (!reference) return;
  const existing = await prisma.vente.findFirst({
    where: { reference, statutPaiement: 'BROUILLON' },
  });
  if (!existing) return;
  await prisma.$transaction(async (tx) => {
    await tx.facture.deleteMany({ where: { venteId: existing.id } });
    await tx.vente.delete({ where: { id: existing.id } });
  });
}

export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const { vendeurId, pointVenteId: pvInput, draftReference } = body || {};
    const pvId = await resolvePointVenteId(pvInput, vendeurId);
    const refs = new Set<string>();
    if (typeof draftReference === 'string' && draftReference.trim()) {
      refs.add(draftReference.trim());
    }
    if (pvId) {
      refs.add(buildReference(vendeurId, pvId));
    }
    for (const ref of refs) {
      await removeAutoDraft(ref);
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Erreur suppression brouillon POS:', error);
    return NextResponse.json({ success: false, error: 'Erreur suppression brouillon' }, { status: 500 });
  }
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
      remise: remiseSaisie = 0,
      pointVenteId: pvInput,
      vendeurId,
      draftReference,
    } = body || {};

    const pvId = await resolvePointVenteId(pvInput, vendeurId);
    if (!pvId) {
      return NextResponse.json({ success: false, error: 'Aucune boutique disponible' }, { status: 400 });
    }

    let reference = buildReference(vendeurId, pvId);
    const requestedRef = typeof draftReference === 'string' && draftReference.trim() ? draftReference.trim() : null;
    if (requestedRef) {
      const requested = await prisma.vente.findUnique({ where: { reference: requestedRef } });
      if (requested && requested.statutPaiement === 'BROUILLON') {
        reference = requestedRef;
      }
    }
    const existingRef = await prisma.vente.findUnique({ where: { reference } });
    if (existingRef && existingRef.statutPaiement !== 'BROUILLON') {
      reference = `AUTO-BRD-${parseInt(String(vendeurId ?? '')) || 0}-${pvId}-${Date.now()}`;
    }
    const items: DraftItem[] = Array.isArray(cartItems) ? cartItems : [];
    const lignes = items
      .map((item) => {
        const qRaw = parseFloat(String(item.quantite));
        const quantite = Number.isFinite(qRaw) && qRaw > 0 ? qRaw : 0;
        const prix = Math.max(0, parseAmount(item.prix));
        return {
          produitId: item.produitId ?? null,
          varianteId: item.varianteId ?? null,
          nomProduit: item.nom || 'Article',
          varianteInfo: `${item.taille || ''} ${item.couleur || ''}`.trim() || undefined,
          quantite,
          prixUnitaire: prix,
          coutUnitaire: Math.max(0, parseAmount(item.coutAchat)),
          totalLigne: Math.round(prix * quantite),
        };
      })
      .filter((l) => l.quantite > 0);

    if (lignes.length === 0) {
      await removeAutoDraft(reference);
      return NextResponse.json({ success: true, deleted: true });
    }

    const sousTotal = lignes.reduce((sum, l) => sum + l.totalLigne, 0);
    const remise = Math.min(Math.max(0, parseAmount(remiseSaisie)), sousTotal);
    const totalVente = Math.max(0, sousTotal - remise);

    const pdv = await prisma.pointDeVente.findUnique({
      where: { id: pvId },
      select: { id: true, nom: true },
    });

    let validClientId: number | null = null;
    if (clientId) {
      const parsed = parseInt(String(clientId));
      if (!Number.isNaN(parsed)) {
        const client = await prisma.client.findUnique({ where: { id: parsed }, select: { id: true } });
        validClientId = client?.id ?? null;
      }
    }

    const venteData = {
      nomClient: String(nomClient || '').trim() || 'Client en cours',
      telephoneClient: String(telephoneClient || '').trim() || null,
      total: totalVente,
      sousTotal,
      remise,
      montantPaye: 0,
      montantRestant: totalVente,
      modePaiement: 'BROUILLON',
      statutPaiement: 'BROUILLON',
      clientId: validClientId,
      vendeurId: parseInt(String(vendeurId ?? '')) || null,
      pointVenteId: pvId,
      pointVenteNom: pdv?.nom || `Boutique #${pvId}`,
      notes: 'Panier POS en cours (brouillon automatique)',
    };

    const existing = await prisma.vente.findUnique({ where: { reference } });

    const vente = await prisma.$transaction(async (tx) => {
      let saved;
      if (existing) {
        await tx.venteLigne.deleteMany({ where: { venteId: existing.id } });
        await tx.facture.deleteMany({ where: { venteId: existing.id } });
        saved = await tx.vente.update({
          where: { id: existing.id },
          data: {
            ...venteData,
            lignes: { create: lignes },
          },
          include: { lignes: true, factures: true },
        });
      } else {
        saved = await tx.vente.create({
          data: {
            reference,
            ...venteData,
            lignes: { create: lignes },
          },
          include: { lignes: true, factures: true },
        });
      }

      await tx.facture.create({
        data: {
          numeroFacture: `FAC-${reference}`,
          venteId: saved.id,
          pointDeVenteId: pvId,
          totalFacture: totalVente,
          sousTotal,
          remise,
          statut: 'BROUILLON',
          lignes: {
            create: lignes.map((l) => ({
              varianteId: l.varianteId,
              description: l.nomProduit,
              quantite: l.quantite,
              prixUnitaire: l.prixUnitaire,
              totalLigne: l.totalLigne,
            })),
          },
        },
      });

      return saved;
    }, { maxWait: 15000, timeout: 30000 });

    return NextResponse.json({
      success: true,
      id: vente.id,
      reference: vente.reference,
      total: totalVente,
    });
  } catch (error) {
    console.error('Erreur sauvegarde brouillon POS:', error);
    return NextResponse.json({ success: false, error: 'Erreur sauvegarde brouillon' }, { status: 500 });
  }
}

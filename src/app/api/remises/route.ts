import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getActorId } from '@/lib/actor';
import { validerVente } from '@/lib/validerVente';

const STATUTS_ATTENTE = ['EN_ATTENTE_REMISE', 'REMISE_A_CORRIGER'];

export async function GET() {
  try {
    const ventes = await prisma.vente.findMany({
      where: { statutPaiement: { in: STATUTS_ATTENTE } },
      include: {
        client: { select: { id: true, nom: true, telephone: true } },
        vendeur: { select: { id: true, nom: true } },
        pointVente: { select: { id: true, nom: true, codeBoutique: true } },
        lignes: true,
        factures: true,
      },
      orderBy: { dateVente: 'desc' },
      take: 200,
    });
    return NextResponse.json({ success: true, ventes });
  } catch (error) {
    console.error('Erreur API remises GET:', error);
    return NextResponse.json({ success: false, error: 'Erreur chargement remises' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const id = parseInt(String(body?.id ?? ''), 10);
    const action = String(body?.action ?? '').toUpperCase();

    if (!id) {
      return NextResponse.json({ success: false, error: 'Vente requise' }, { status: 400 });
    }
    if (!['APPROUVER', 'RENVOYER', 'CORRIGER', 'ANNULER'].includes(action)) {
      return NextResponse.json({ success: false, error: 'Action invalide' }, { status: 400 });
    }

    const vente = await prisma.vente.findUnique({
      where: { id },
      include: {
        client: true,
        vendeur: true,
        pointVente: true,
        lignes: true,
        factures: true,
      },
    });
    if (!vente) {
      return NextResponse.json({ success: false, error: 'Vente introuvable' }, { status: 404 });
    }
    if (!STATUTS_ATTENTE.includes(vente.statutPaiement)) {
      return NextResponse.json({ success: false, error: 'Cette vente n\'est pas en attente de remise' }, { status: 400 });
    }

    const acteur = getActorId(request);

    if (action === 'ANNULER') {
      await prisma.vente.update({
        where: { id },
        data: {
          statutPaiement: 'ANNULEE',
          montantRestant: 0,
          notes: `${vente.notes || ''}\n[REMISE REFUSÉE ET VENTE ANNULÉE le ${new Date().toLocaleString('fr-FR')}]`.trim(),
        },
      });
      await prisma.facture.updateMany({
        where: { venteId: id },
        data: { statut: 'ANNULEE' },
      });
      return NextResponse.json({ success: true, message: 'La vente a été annulée.' });
    }

    if (action === 'RENVOYER') {
      await prisma.vente.update({
        where: { id },
        data: {
          statutPaiement: 'REMISE_A_CORRIGER',
          notes: `${vente.notes || ''}\n[REMISE RENVOYÉE AU VENDEUR le ${new Date().toLocaleString('fr-FR')}]`.trim(),
        },
      });
      return NextResponse.json({
        success: true,
        message: 'La vente a été renvoyée au vendeur pour une nouvelle remise.',
      });
    }

    // APPROUVER (admin) ou CORRIGER (vendeur) : recalcul de la remise
    const remiseSaisie = body?.remise !== undefined ? Number(body.remise) : Number(vente.remise);
    const remise = Math.min(
      Math.max(0, Number.isFinite(remiseSaisie) ? Math.round(remiseSaisie) : 0),
      Math.max(0, Number(vente.sousTotal) || 0)
    );
    const total = Math.max(0, Math.round(Number(vente.sousTotal) || 0) - remise);
    const montantPaye = Math.min(Math.max(0, Number(vente.montantPaye) || 0), total);
    const montantRestant = Math.max(0, total - montantPaye);

    const result = await prisma.$transaction(async (tx) => {
      await tx.vente.update({
        where: { id },
        data: {
          remise,
          total,
          montantPaye,
          montantRestant,
          statutPaiement: 'BROUILLON',
          notes: `${vente.notes || ''}\n[REMISE ${action === 'APPROUVER' ? 'VALIDÉE' : 'CORRIGÉE'} le ${new Date().toLocaleString('fr-FR')}]`.trim(),
        },
      });
      const aValider = await tx.vente.findUnique({
        where: { id },
        include: { lignes: true, factures: true },
      });
      if (!aValider) throw new Error('Vente introuvable après mise à jour');
      return validerVente(tx, aValider as never, acteur);
    }, { maxWait: 20000, timeout: 45000 });

    return NextResponse.json({
      success: true,
      message: `Remise de ${remise} GNF enregistrée. Facture validée.${
        result.mouvementCaisse ? ` ${result.mouvementCaisse}` : ''
      }`,
      statutPaiement: result.statutFinal,
    });
  } catch (error: any) {
    console.error('Erreur API remises POST:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Erreur traitement remise' },
      { status: 500 }
    );
  }
}

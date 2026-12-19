import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getActorId } from '@/lib/actor';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { venteId, montant, modePaiement = 'ESPECES', notes = '' } = body;

    const venteIdNum = parseInt(String(venteId ?? ''), 10);
    const montantPaye = parseFloat(String(montant));

    if (!Number.isFinite(venteIdNum) || venteIdNum <= 0) {
      return NextResponse.json({ success: false, error: 'Facture introuvable' }, { status: 400 });
    }
    if (!Number.isFinite(montantPaye) || montantPaye <= 0) {
      return NextResponse.json({ success: false, error: 'Montant du paiement invalide' }, { status: 400 });
    }

    const referenceRecu = `REC-${Date.now().toString().slice(-6)}`;
    const recuParId = getActorId(request);

    const result = await prisma.$transaction(async (tx) => {
      const vente = await tx.vente.findUnique({
        where: { id: venteIdNum },
        include: { factures: true },
      });

      if (!vente) throw new Error('Facture introuvable');
      if (['SUPPRIMEE', 'ANNULEE', 'BROUILLON'].includes(vente.statutPaiement)) {
        throw new Error('Cette facture ne peut pas être payée');
      }

      const restantAvant = Math.max(0, Number(vente.montantRestant) || 0);
      if (restantAvant <= 0) throw new Error('Cette facture est déjà entièrement réglée');

      const montantImpute = Math.min(montantPaye, restantAvant);
      const nouveauPaye = Math.round((Number(vente.montantPaye) || 0) + montantImpute);
      const nouveauRestant = Math.max(0, Math.round(Number(vente.total) || 0) - nouveauPaye);
      const statutPaiement = nouveauRestant <= 0
        ? 'PAYE'
        : nouveauPaye > 0
          ? 'PARTIEL'
          : 'IMPAYE';

      const venteMiseAJour = await tx.vente.update({
        where: { id: vente.id },
        data: {
          montantPaye: nouveauPaye,
          montantRestant: nouveauRestant,
          statutPaiement,
        },
        include: {
          pointVente: { select: { id: true, nom: true } },
          client: { select: { id: true, nom: true } },
          lignes: true,
          factures: true,
        },
      });

      await tx.facture.updateMany({
        where: { venteId: vente.id },
        data: { statut: nouveauRestant <= 0 ? 'PAYEE' : 'IMPAYEE' },
      });

      if (vente.clientId) {
        const client = await tx.client.findUnique({ where: { id: vente.clientId } });
        if (client) {
          await tx.client.update({
            where: { id: client.id },
            data: { soldeDette: Math.max(0, (Number(client.soldeDette) || 0) - montantImpute) },
          });

          await tx.paiementDette.create({
            data: {
              clientId: client.id,
              venteId: vente.id,
              montant: montantImpute,
              modePaiement: String(modePaiement || 'ESPECES'),
              referenceRecu,
              recuParId: recuParId ?? undefined,
              notes: String(notes || '').trim() || `Paiement facture ${vente.reference}`,
            },
          });
        }
      }

      return { vente: venteMiseAJour, montantImpute, nouveauRestant };
    });

    return NextResponse.json({
      success: true,
      message: result.nouveauRestant <= 0
        ? 'Facture entièrement réglée.'
        : 'Paiement enregistré.',
      ...result,
    });
  } catch (error: any) {
    console.error('Erreur API paiement facture:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Erreur lors du paiement' },
      { status: 500 }
    );
  }
}

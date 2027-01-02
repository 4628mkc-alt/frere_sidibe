import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getActorId } from '@/lib/actor';
import { buildAutoVirement } from '@/lib/virementAuto';
import { buildAutoDepense } from '@/lib/depenseAuto';
import { resolvePermissions } from '@/lib/permissions';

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

    // ── Contrôle d'accès à l'encaissement ────────────────────────────────────
    // Les vendeurs sans droit `invoices_pay` peuvent néanmoins enregistrer un
    // remboursement sur leurs factures IMPAYEES / PARTIELLES de leur boutique.
    const actorFromHeader = getActorId(request);
    const actorFromBody = (() => {
      const n = parseInt(String(body?.utilisateurId ?? ''), 10);
      return Number.isFinite(n) && n > 0 ? n : null;
    })();
    const acteurId = actorFromHeader ?? actorFromBody;

    if (acteurId) {
      const acteur = await prisma.user.findUnique({
        where: { id: acteurId },
        select: { role: true, pointVenteId: true, permissions: true },
      });

      if (acteur && acteur.role === 'VENDEUR') {
        const permissionsActeur = resolvePermissions(acteur.role, acteur.permissions);

        if (!permissionsActeur.includes('invoices_pay')) {
          const venteCible = await prisma.vente.findUnique({
            where: { id: venteIdNum },
            select: { statutPaiement: true, pointVenteId: true },
          });

          if (!venteCible) {
            return NextResponse.json({ success: false, error: 'Facture introuvable' }, { status: 404 });
          }

          if (!['IMPAYE', 'PARTIEL'].includes(venteCible.statutPaiement)) {
            return NextResponse.json(
              {
                success: false,
                error:
                  "Vous ne pouvez enregistrer un remboursement que sur une facture impayée ou partiellement payée.",
              },
              { status: 403 }
            );
          }

          if (
            acteur.pointVenteId &&
            venteCible.pointVenteId &&
            Number(acteur.pointVenteId) !== Number(venteCible.pointVenteId)
          ) {
            return NextResponse.json(
              { success: false, error: 'Cette facture appartient à une autre boutique : règlement refusé.' },
              { status: 403 }
            );
          }
        }
      }
    }

    const referenceRecu = `REC-${Date.now().toString().slice(-6)}`;
    const recuParId = acteurId;

    const result = await prisma.$transaction(async (tx) => {
      const vente = await tx.vente.findUnique({
        where: { id: venteIdNum },
        include: { factures: true },
      });

      if (!vente) throw new Error('Facture introuvable');
      if (['SUPPRIMEE', 'ANNULEE'].includes(vente.statutPaiement)) {
        throw new Error('Cette facture ne peut pas être payée');
      }

      const restantAvant = Math.max(0, Number(vente.montantRestant) || 0);
      if (restantAvant <= 0) throw new Error('Cette facture est déjà entièrement réglée');

      const montantImpute = Math.min(montantPaye, restantAvant);
      const nouveauPaye = Math.round((Number(vente.montantPaye) || 0) + montantImpute);
      const nouveauRestant = Math.max(0, Math.round(Number(vente.total) || 0) - nouveauPaye);
      const estBrouillon = vente.statutPaiement === 'BROUILLON';
      const modeReglement = String(modePaiement).toUpperCase();
      const statutPaiement = estBrouillon
        ? 'BROUILLON'
        : nouveauRestant <= 0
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
          modePaiement: modeReglement,
        },
        include: {
          pointVente: { select: { id: true, nom: true } },
          client: { select: { id: true, nom: true } },
          lignes: true,
          factures: true,
        },
      });

      if (!estBrouillon) {
        await tx.facture.updateMany({
          where: { venteId: vente.id },
          data: { statut: nouveauRestant <= 0 ? 'PAYEE' : 'IMPAYEE' },
        });
      }

      if (vente.clientId && !estBrouillon) {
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

      // Règlement par virement : le versement part directement sur le compte PDG
      let virementAuto: { reference: string; soldeReel: number } | null = null;
      let depenseAuto: { id: number; montant: number } | null = null;
      // Un brouillon n'envoie aucun argent dans une caisse : les mouvements
      // ne sont créés qu'après validation de la facture.
      if (!estBrouillon && modeReglement === 'VIREMENT') {
        const virement = await tx.clotureCaisse.create({
          data: buildAutoVirement({
            pointVenteId: vente.pointVenteId,
            utilisateurId: recuParId ?? 1,
            montant: montantImpute,
            referenceDoc: vente.reference,
            motif: 'Règlement facture par virement au PDG',
          }),
        });
        virementAuto = { reference: virement.reference, soldeReel: virement.soldeReel };
      } else if (!estBrouillon && modeReglement === 'DEPENSE') {
        const depense = await tx.depense.create({
          data: buildAutoDepense({
            pointVenteId: vente.pointVenteId,
            utilisateurId: recuParId ?? 1,
            montant: montantImpute,
            referenceDoc: vente.reference,
            motif: 'Règlement facture en caisse boutique',
          }),
        });
        depenseAuto = { id: depense.id, montant: depense.montant };
      }

      return {
        vente: venteMiseAJour,
        montantImpute,
        nouveauRestant,
        virementAuto,
        depenseAuto,
        draftEnAttente: estBrouillon,
      };
    });

    return NextResponse.json({
      success: true,
      message: result.nouveauRestant <= 0
        ? result.virementAuto
          ? `Facture entièrement réglée • ${Math.round(result.virementAuto.soldeReel)} GNF virés au PDG`
          : result.depenseAuto
            ? `Facture entièrement réglée • ${Math.round(result.depenseAuto.montant)} GNF en dépense (caisse vendeur)`
            : result.draftEnAttente
              ? 'Facture entièrement réglée sur le brouillon. Validation requise avant affectation en caisse.'
              : 'Facture entièrement réglée.'
        : result.virementAuto
          ? `Paiement enregistré • ${Math.round(result.virementAuto.soldeReel)} GNF virés au PDG`
          : result.depenseAuto
            ? `Paiement enregistré • ${Math.round(result.depenseAuto.montant)} GNF en dépense (caisse vendeur)`
            : result.draftEnAttente
            ? 'Acompte enregistré sur le brouillon. Aucun montant placé en caisse avant validation.'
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

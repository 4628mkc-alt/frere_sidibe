import type { Prisma } from '@prisma/client';
import { buildAutoVirement } from '@/lib/virementAuto';
import { buildAutoDepense } from '@/lib/depenseAuto';

export function deriveVenteStatus(montantPaye: number, montantRestant: number): string {
  if (montantRestant <= 0) return 'PAYE';
  return montantPaye > 0 ? 'PARTIEL' : 'IMPAYE';
}

type VenteAValider = {
  id: number;
  reference: string;
  clientId: number | null;
  pointVenteId: number;
  montantPaye: number;
  montantRestant: number;
  modePaiement: string;
  notes: string | null;
  lignes: Array<{
    varianteId: number | null;
    quantite: number;
  }>;
  factures: Array<{ id: number }>;
};

/** Valide une vente : stock, dette client, statut et mouvement d'argent éventuel. */
export async function validerVente(
  tx: Prisma.TransactionClient,
  vente: VenteAValider,
  acteurId: number | null
) {
  for (const ligne of vente.lignes) {
    if (!ligne.varianteId || !(ligne.quantite > 0)) continue;

    const stockPoint = await tx.stockParPoint.findUnique({
      where: {
        varianteId_pointDeVenteId: {
          varianteId: ligne.varianteId,
          pointDeVenteId: vente.pointVenteId,
        },
      },
    });
    if (stockPoint) {
      await tx.stockParPoint.update({
        where: { id: stockPoint.id },
        data: { quantite: Math.max(0, stockPoint.quantite - ligne.quantite) },
      });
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

    const stockAvant = stockPoint?.quantite ?? variante?.quantiteStock ?? 0;
    const stockApres = Math.max(0, stockAvant - ligne.quantite);
    await tx.stockMouvement.create({
      data: {
        varianteId: ligne.varianteId,
        pointDeVenteId: vente.pointVenteId,
        typeMouvement: 'VENTE',
        quantite: -ligne.quantite,
        stockAvant,
        stockApres,
        motif: `Validation facture ${vente.reference}`,
        referenceDoc: vente.reference,
        utilisateurId: acteurId,
      },
    });
  }

  if (vente.clientId && vente.montantRestant > 0) {
    await tx.client.update({
      where: { id: vente.clientId },
      data: { soldeDette: { increment: vente.montantRestant } },
    });
  }

  const statutFinal = deriveVenteStatus(vente.montantPaye, vente.montantRestant);
  await tx.vente.update({
    where: { id: vente.id },
    data: {
      statutPaiement: statutFinal,
      notes: vente.notes
        ? `${vente.notes}\n[VALIDÉE le ${new Date().toLocaleString('fr-FR')}]`
        : `[VALIDÉE le ${new Date().toLocaleString('fr-FR')}]`,
    },
  });

  if (vente.factures.length > 0) {
    await tx.facture.updateMany({
      where: { id: { in: vente.factures.map((f) => f.id) } },
      data: { statut: statutFinal === 'PAYE' ? 'PAYEE' : 'IMPAYEE' },
    });
  }

  let mouvementCaisse: string | null = null;
  const montantRegle = Math.max(0, Number(vente.montantPaye) || 0);
  const mode = String(vente.modePaiement || '').toUpperCase();
  if (montantRegle > 0 && mode === 'VIREMENT') {
    const virement = await tx.clotureCaisse.create({
      data: buildAutoVirement({
        pointVenteId: vente.pointVenteId,
        utilisateurId: acteurId || 1,
        montant: montantRegle,
        referenceDoc: vente.reference,
        motif: 'Validation facture — virement au PDG',
      }),
    });
    mouvementCaisse = `${Math.round(virement.soldeReel)} GNF virés au PDG (${virement.reference})`;
  } else if (montantRegle > 0 && mode === 'DEPENSE') {
    const depense = await tx.depense.create({
      data: buildAutoDepense({
        pointVenteId: vente.pointVenteId,
        utilisateurId: acteurId || 1,
        montant: montantRegle,
        referenceDoc: vente.reference,
        motif: 'Validation facture — dépense caisse boutique',
      }),
    });
    mouvementCaisse = `${Math.round(depense.montant)} GNF en dépense (caisse vendeur)`;
  }

  return { statutFinal, mouvementCaisse };
}

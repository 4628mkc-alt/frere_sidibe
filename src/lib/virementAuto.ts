/**
 * Construit un virement « vers le compte PDG » généré automatiquement
 * lors d'un règlement par virement (vente POS ou facture impayée/acompte).
 */
type AutoVirementInput = {
  pointVenteId: number;
  utilisateurId: number;
  montant: number;
  referenceDoc: string;
  motif: string;
};

export function buildAutoVirement({
  pointVenteId,
  utilisateurId,
  montant,
  referenceDoc,
  motif,
}: AutoVirementInput) {
  const montantVirer = Math.max(0, Math.round(Number(montant) || 0));
  const reference = `VIR-${Date.now().toString().slice(-8)}${Math.random().toString(36).slice(2, 5).toUpperCase()}`;

  return {
    reference,
    pointDeVenteId: pointVenteId,
    utilisateurId,
    totalEspeces: 0,
    totalVentes: 0,
    soldeTheorique: 0,
    soldeReel: montantVirer,
    ecart: -montantVirer,
    statut: 'VALIDEE',
    notes: `${motif} — Réf. ${referenceDoc}`,
  };
}

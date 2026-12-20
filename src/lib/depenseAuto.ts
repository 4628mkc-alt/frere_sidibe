/**
 * Construit une dépense enregistrée dans la caisse du vendeur (pas chez le PDG),
 * lorsqu'un client règle avec ce mode de paiement.
 */
type AutoDepenseInput = {
  pointVenteId: number;
  utilisateurId: number;
  montant: number;
  referenceDoc: string;
  motif: string;
};

export function buildAutoDepense({
  pointVenteId,
  utilisateurId,
  montant,
  referenceDoc,
  motif,
}: AutoDepenseInput) {
  return {
    pointDeVenteId: pointVenteId,
    utilisateurId,
    categorie: 'REGLEMENT_CAISSE',
    motif: `${motif} — Réf. ${referenceDoc}`,
    montant: Math.max(0, Math.round(Number(montant) || 0)),
    modePaiement: 'ESPECES',
    beneficiaire: 'Caisse Boutique',
    justificatif: undefined,
  };
}

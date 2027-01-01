// Ajustement des prix de vente appliqué uniquement à la boutique vitrine
// et aux commandes en ligne. Les prix internes (POS, ventes, etc.) restent inchangés.

export type BoutiquePriceAdjustments = Record<string, number>;

/** Options héritées de majoration globale : 0 à +100 % par pas de 5. */
export const BOUTIQUE_MARKUP_OPTIONS = Array.from({ length: 21 }, (_, index) => index * 5);

/** Options d'ajustement par boutique : -100 % à +100 % par pas de 5. */
export const BOUTIQUE_ADJUSTMENT_OPTIONS = Array.from({ length: 41 }, (_, index) => (index - 20) * 5);

/** Borne et arrondit un pourcentage d'ajustement (négatif ou positif) par pas de 5. */
export function normalizeBoutiqueMarkup(value: unknown): number {
  const numeric = typeof value === 'number' ? value : parseFloat(String(value ?? 0));
  if (!Number.isFinite(numeric)) return 0;
  const clamped = Math.min(100, Math.max(-100, numeric));
  return Math.round(clamped / 5) * 5;
}

/** Nettoie la map { [pointVenteId]: pourcentage } en retirant les valeurs nulles ou invalides. */
export function normalizeBoutiquePriceAdjustments(value: unknown): BoutiquePriceAdjustments {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: BoutiquePriceAdjustments = {};
  for (const [rawKey, rawValue] of Object.entries(value as Record<string, unknown>)) {
    const key = String(rawKey).trim();
    if (!key) continue;
    const percent = normalizeBoutiqueMarkup(rawValue);
    if (percent !== 0) result[key] = percent;
  }
  return result;
}

/**
 * Retourne le pourcentage applicable à une boutique donnée.
 * Priorité au réglage par boutique, sinon repli sur l'ancienne majoration globale.
 */
export function resolveBoutiquePriceAdjustment(
  adjustments: unknown,
  pointVenteId: number | string | null | undefined,
  legacyMarkup?: unknown
): number {
  if (pointVenteId !== null && pointVenteId !== undefined && String(pointVenteId).trim() !== '') {
    const normalizedMap = normalizeBoutiquePriceAdjustments(adjustments);
    const key = String(pointVenteId);
    if (Object.prototype.hasOwnProperty.call(normalizedMap, key)) {
      return normalizedMap[key];
    }
  }
  return normalizeBoutiqueMarkup(legacyMarkup);
}

/** Retourne le prix de vente ajusté (arrondi à l'unité de devise, jamais négatif). */
export function applyBoutiqueMarkup(prix: number | string | null | undefined, markupPercent: number): number {
  const base = typeof prix === 'number' ? prix : parseFloat(String(prix ?? 0));
  if (!Number.isFinite(base) || base <= 0) return 0;
  const percent = normalizeBoutiqueMarkup(markupPercent);
  return Math.max(0, Math.round(base * (1 + percent / 100)));
}

// Ajustement des prix de vente appliqué uniquement à la boutique vitrine
// et aux commandes en ligne. Les prix internes (POS, ventes, etc.) restent inchangés.

export interface BoutiquePriceTierConfig {
  /** % appliqué aux produits dont le prix est <= minThreshold. */
  minPercent: number;
  /** % appliqué aux produits situés entre les deux seuils. */
  normalPercent: number;
  /** % appliqué aux produits dont le prix est >= maxThreshold. */
  maxPercent: number;
  /** Seuil de prix bas (GNF). 0 = désactivé. */
  minThreshold: number;
  /** Seuil de prix haut (GNF). 0 = désactivé. */
  maxThreshold: number;
}

export type BoutiquePriceAdjustments = Record<string, BoutiquePriceTierConfig>;

export const DEFAULT_BOUTIQUE_PRICE_CONFIG: BoutiquePriceTierConfig = {
  minPercent: 0,
  normalPercent: 0,
  maxPercent: 0,
  minThreshold: 0,
  maxThreshold: 0,
};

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

/** Normalise un seuil de prix en GNF (entier positif ou nul). */
export function normalizePriceThreshold(value: unknown): number {
  const numeric = typeof value === 'number' ? value : parseFloat(String(value ?? 0));
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;
  return Math.round(numeric);
}

/** Normalise la configuration d'ajustement d'une boutique (compatible ancien format nombre). */
export function normalizeBoutiqueAdjustmentConfig(value: unknown): BoutiquePriceTierConfig {
  // Ancien format : une simple valeur en pourcentage appliquée à tous les produits.
  if (typeof value === 'number' || typeof value === 'string') {
    return {
      ...DEFAULT_BOUTIQUE_PRICE_CONFIG,
      normalPercent: normalizeBoutiqueMarkup(value),
    };
  }

  const raw =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};

  let minThreshold = normalizePriceThreshold(raw.minThreshold);
  let maxThreshold = normalizePriceThreshold(raw.maxThreshold);

  // Si les deux seuils sont renseignés et inversés, on les remet dans le bon ordre.
  if (minThreshold > 0 && maxThreshold > 0) {
    if (maxThreshold < minThreshold) {
      const temp = minThreshold;
      minThreshold = maxThreshold;
      maxThreshold = temp;
    } else if (maxThreshold === minThreshold) {
      maxThreshold = 0;
    }
  }

  return {
    minPercent: normalizeBoutiqueMarkup(raw.minPercent),
    normalPercent: normalizeBoutiqueMarkup(raw.normalPercent),
    maxPercent: normalizeBoutiqueMarkup(raw.maxPercent),
    minThreshold,
    maxThreshold,
  };
}

function hasAdjustmentValue(config: BoutiquePriceTierConfig): boolean {
  return (
    config.minPercent !== 0 ||
    config.normalPercent !== 0 ||
    config.maxPercent !== 0 ||
    config.minThreshold !== 0 ||
    config.maxThreshold !== 0
  );
}

/** Nettoie la map { [pointVenteId]: config } en retirant les configurations vides ou invalides. */
export function normalizeBoutiquePriceAdjustments(value: unknown): BoutiquePriceAdjustments {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: BoutiquePriceAdjustments = {};
  for (const [rawKey, rawValue] of Object.entries(value as Record<string, unknown>)) {
    const key = String(rawKey).trim();
    if (!key) continue;
    const config = normalizeBoutiqueAdjustmentConfig(rawValue);
    if (hasAdjustmentValue(config)) result[key] = config;
  }
  return result;
}

/** Retourne la configuration d'une boutique, ou null si elle n'en a pas. */
export function getBoutiquePriceConfig(
  adjustments: unknown,
  pointVenteId: number | string | null | undefined
): BoutiquePriceTierConfig | null {
  if (pointVenteId === null || pointVenteId === undefined || String(pointVenteId).trim() === '') {
    return null;
  }
  const map = normalizeBoutiquePriceAdjustments(adjustments);
  const config = map[String(pointVenteId)];
  return config ? { ...config } : null;
}

/** Choisit le pourcentage applicable à un produit selon son prix de base et la config boutique. */
export function resolveBoutiqueAdjustmentPercent(
  config: BoutiquePriceTierConfig,
  prixProduit: number | string | null | undefined
): number {
  const price = typeof prixProduit === 'number' ? prixProduit : parseFloat(String(prixProduit ?? 0));
  if (Number.isFinite(price) && price > 0) {
    if (config.minThreshold > 0 && price <= config.minThreshold) {
      return config.minPercent;
    }
    if (config.maxThreshold > 0 && price >= config.maxThreshold) {
      return config.maxPercent;
    }
  }
  return config.normalPercent;
}

/**
 * Retourne le pourcentage applicable à un produit d'une boutique donnée.
 * Priorité au réglage par boutique (selon la fourchette de prix), sinon repli
 * sur l'ancienne majoration globale.
 */
export function resolveBoutiquePriceAdjustment(
  adjustments: unknown,
  pointVenteId: number | string | null | undefined,
  prixProduit: number | string | null | undefined,
  legacyMarkup?: unknown
): number {
  const config = getBoutiquePriceConfig(adjustments, pointVenteId);
  if (config) {
    return resolveBoutiqueAdjustmentPercent(config, prixProduit);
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

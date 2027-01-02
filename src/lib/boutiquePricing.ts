// Ajustement des prix de vente appliqué uniquement à la boutique vitrine
// et aux commandes en ligne. Les prix internes (POS, ventes, etc.) restent inchangés.

export interface BoutiquePriceTierConfig {
  /** % appliqué aux produits du groupe « prix minimal » (les moins chers). Négatif ou nul. */
  minPercent: number;
  /** % appliqué aux produits du groupe « prix normal » (prix intermédiaires). Négatif, nul ou positif. */
  normalPercent: number;
  /** % appliqué aux produits du groupe « prix maximal » (les plus chers). Positif ou nul. */
  maxPercent: number;
}

export type BoutiquePriceAdjustments = Record<string, BoutiquePriceTierConfig>;

export const DEFAULT_BOUTIQUE_PRICE_CONFIG: BoutiquePriceTierConfig = {
  minPercent: 0,
  normalPercent: 0,
  maxPercent: 0,
};

/** Options héritées de majoration globale : 0 à +100 % par pas de 5. */
export const BOUTIQUE_MARKUP_OPTIONS = Array.from({ length: 21 }, (_, index) => index * 5);

/** Options du pourcentage « prix normal » : -100 % à +100 % par pas de 5. */
export const BOUTIQUE_ADJUSTMENT_OPTIONS = Array.from({ length: 41 }, (_, index) => (index - 20) * 5);

/** Options du pourcentage « prix minimal » : 0 % puis -5 % à -100 % (la liste commence à 0). */
export const BOUTIQUE_MIN_ADJUSTMENT_OPTIONS = [
  0,
  ...Array.from({ length: 20 }, (_, index) => -(index + 1) * 5),
];

/** Options du pourcentage « prix maximal » : 0 % puis +5 % à +100 % (la liste commence à 0). */
export const BOUTIQUE_MAX_ADJUSTMENT_OPTIONS = [
  0,
  ...Array.from({ length: 20 }, (_, index) => (index + 1) * 5),
];

/** Borne et arrondit un pourcentage d'ajustement (négatif ou positif) par pas de 5. */
export function normalizeBoutiqueMarkup(value: unknown): number {
  const numeric = typeof value === 'number' ? value : parseFloat(String(value ?? 0));
  if (!Number.isFinite(numeric)) return 0;
  const clamped = Math.min(100, Math.max(-100, numeric));
  return Math.round(clamped / 5) * 5;
}

/** Normalise un pourcentage négatif ou nul (-100 % à 0 %). */
export function normalizeNegativeMarkup(value: unknown): number {
  return Math.min(0, normalizeBoutiqueMarkup(value));
}

/** Normalise un pourcentage positif ou nul (0 % à +100 %). */
export function normalizePositiveMarkup(value: unknown): number {
  return Math.max(0, normalizeBoutiqueMarkup(value));
}

/**
 * Normalise la configuration d'ajustement d'une boutique.
 * Accepte aussi les anciens formats :
 * - nombre (majoration globale -> normalPercent),
 * - objet avec `mode` (mode min/normal/max désormais ignoré),
 * - objet avec `minThreshold`/`maxThreshold` (seuils manuels supprimés).
 */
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

  return {
    minPercent: normalizeNegativeMarkup(raw.minPercent),
    normalPercent: normalizeBoutiqueMarkup(raw.normalPercent),
    maxPercent: normalizePositiveMarkup(raw.maxPercent),
  };
}

function hasAdjustmentValue(config: BoutiquePriceTierConfig): boolean {
  return (
    config.minPercent !== 0 ||
    config.normalPercent !== 0 ||
    config.maxPercent !== 0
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

/** Bornes automatiques (en GNF) des trois groupes de prix du catalogue. */
export interface BoutiquePriceBoundaries {
  /** Borne haute incluse du groupe « prix minimal ». 0 = groupe neutralisé. */
  minThreshold: number;
  /** Borne basse incluse du groupe « prix maximal ». 0 = groupe neutralisé. */
  maxThreshold: number;
}

export const EMPTY_BOUTIQUE_PRICE_BOUNDARIES: BoutiquePriceBoundaries = {
  minThreshold: 0,
  maxThreshold: 0,
};

function toPositivePrice(value: unknown): number | null {
  const numeric = typeof value === 'number' ? value : parseFloat(String(value ?? ''));
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
}

/**
 * Classe automatiquement les prix du catalogue en trois groupes équilibrés
 * (tiers de niveaux de prix distincts) et retourne les deux bornes inclusives :
 * - prix <= minThreshold -> groupe minimal,
 * - prix >= maxThreshold -> groupe maximal,
 * - entre les deux       -> groupe normal.
 *
 * Le classement se fait sur les niveaux de prix distincts (les doublons ne
 * créent pas de faux groupes). Avec moins de deux niveaux distincts, aucune
 * borne n'est retournée et le pourcentage normal s'applique à tous les produits.
 */
export function computeBoutiquePriceBoundaries(
  prices: Array<number | string | null | undefined> | Iterable<number | string | null | undefined>
): BoutiquePriceBoundaries {
  const values: number[] = [];
  if (prices && typeof (prices as Iterable<unknown>)[Symbol.iterator] === 'function') {
    for (const raw of prices as Iterable<unknown>) {
      const price = toPositivePrice(raw);
      if (price !== null) values.push(price);
    }
  }

  if (values.length === 0) return { ...EMPTY_BOUTIQUE_PRICE_BOUNDARIES };

  values.sort((a, b) => a - b);
  const unique = Array.from(new Set(values));

  if (unique.length < 2) return { ...EMPTY_BOUTIQUE_PRICE_BOUNDARIES };

  // Tiers équilibrés sur les niveaux distincts : au moins 1 niveau par groupe extrême.
  const tierSize = Math.max(1, Math.floor(unique.length / 3));
  const low = unique[tierSize - 1];
  const high = unique[unique.length - tierSize];

  if (!(high > low)) return { ...EMPTY_BOUTIQUE_PRICE_BOUNDARIES };

  return {
    minThreshold: Math.round(low),
    maxThreshold: Math.round(high),
  };
}

/**
 * Choisit le pourcentage applicable à un produit selon son prix et les bornes
 * automatiques du catalogue. Sans bornes, c'est le pourcentage normal qui
 * s'applique (comportement de repli).
 */
export function resolveBoutiqueAdjustmentPercent(
  config: BoutiquePriceTierConfig,
  prixProduit?: number | string | null,
  boundaries?: BoutiquePriceBoundaries | null
): number {
  const normalized = normalizeBoutiqueAdjustmentConfig(config);
  const price = toPositivePrice(prixProduit);

  if (price !== null && boundaries) {
    if (boundaries.minThreshold > 0 && price <= boundaries.minThreshold) {
      return normalized.minPercent;
    }
    if (boundaries.maxThreshold > 0 && price >= boundaries.maxThreshold) {
      return normalized.maxPercent;
    }
  }

  return normalized.normalPercent;
}

/**
 * Retourne le pourcentage applicable à un produit d'une boutique donnée.
 * Priorité au réglage par boutique (groupe de prix automatique), sinon repli
 * sur l'ancienne majoration globale.
 */
export function resolveBoutiquePriceAdjustment(
  adjustments: unknown,
  pointVenteId: number | string | null | undefined,
  prixProduit?: number | string | null,
  legacyMarkup?: unknown,
  boundaries?: BoutiquePriceBoundaries | null
): number {
  const config = getBoutiquePriceConfig(adjustments, pointVenteId);
  if (config) {
    return resolveBoutiqueAdjustmentPercent(config, prixProduit, boundaries);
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

/** Prix de vente caisse/POS d'une boutique physique après ajustement auto par gamme. */
export function resolvePrixVenteBoutique(params: {
  adjustments: unknown;
  pointDeVenteId: number | string | null | undefined;
  prixBase: number | string | null | undefined;
  boundaries?: BoutiquePriceBoundaries | null;
}): number {
  const base = typeof params.prixBase === 'number' ? params.prixBase : parseFloat(String(params.prixBase ?? 0));
  if (!Number.isFinite(base) || base <= 0) return Math.round(base) || 0;
  const config = getBoutiquePriceConfig(params.adjustments, params.pointDeVenteId);
  if (!config) return Math.round(base);
  return applyBoutiqueMarkup(base, resolveBoutiqueAdjustmentPercent(config, base, params.boundaries ?? null));
}

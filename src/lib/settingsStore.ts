// src/lib/settingsStore.ts
// Lecture et persistance résiliente des paramètres de l'application (local + fallback tmp)

import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  DEFAULT_UI_THEME_COLORS,
  normalizeHexColor,
  normalizeOptionalHexColor,
} from './themeColors';
import {
  normalizeBoutiqueMarkup,
  normalizeBoutiquePriceAdjustments,
  type BoutiquePriceAdjustments,
} from './boutiquePricing';

export interface StoredCompanySettings {
  companyName: string;
  logoUrl: string;
  description?: string;
  telephone?: string;
  email?: string;
  adresse?: string;
  notifEmailActive?: boolean;
  notifSmsActive?: boolean;
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  smtpPassword?: string;
  smtpFrom?: string;
  adminEmailNotif?: string;
  seuilStockFaible?: number;
  alerteImpayeJours?: number;
  alerteAcompteJours?: number;
  devise?: string;
  symboleDevise?: string;
  tvaTaux?: number;
  tvaActive?: boolean;
  /** Majoration globale en % (0 à 100, par pas de 5), conservée en repli. */
  boutiquePriceMarkup?: number;
  /** Ajustement en % (-100 à +100, par pas de 5) par ID de point de vente pour la vitrine. */
  boutiquePriceAdjustments?: BoutiquePriceAdjustments;
  tentativesConnexionMax?: number;
  dureeSessionHeures?: number;
  tabColor?: string;
  buttonColor?: string;
  accentColor?: string;
  sidebarBgColor?: string;
}

export const defaultSettings: StoredCompanySettings = {
  companyName: 'ETSGFC',
  logoUrl: '/img/logo.jpg',
  description: 'Décoration, rideaux, linge de lit, tapis et mobilier en Guinée',
  telephone: '+224 622 30 87 39',
  email: 'aboubacar622308739@gmail.com',
  adresse: 'Kankan • Siguiri • Conakry — République de Guinée',
  notifEmailActive: false,
  notifSmsActive: true,
  smtpHost: '',
  smtpPort: 587,
  smtpUser: '',
  smtpPassword: '',
  smtpFrom: '',
  adminEmailNotif: '',
  seuilStockFaible: 5,
  alerteImpayeJours: 30,
  alerteAcompteJours: 30,
  devise: 'GNF',
  symboleDevise: 'GNF',
  tvaTaux: 18,
  tvaActive: false,
  boutiquePriceMarkup: 0,
  boutiquePriceAdjustments: {},
  tentativesConnexionMax: 5,
  dureeSessionHeures: 8,
  tabColor: DEFAULT_UI_THEME_COLORS.tabColor,
  buttonColor: DEFAULT_UI_THEME_COLORS.buttonColor,
  accentColor: DEFAULT_UI_THEME_COLORS.accentColor,
  sidebarBgColor: DEFAULT_UI_THEME_COLORS.sidebarBgColor,
};

/** Résout le dossier public réel même si cwd pointe sur le répertoire parent. */
export function resolvePublicDir(): string {
  const direct = path.join(process.cwd(), 'public');
  if (fs.existsSync(direct)) return direct;

  const nested = path.join(process.cwd(), 'app_web_nextjs', 'public');
  if (fs.existsSync(nested)) return nested;

  return direct;
}

export function getPrimarySettingsPath(): string {
  return path.join(resolvePublicDir(), 'settings.json');
}

export function getFallbackSettingsPath(): string {
  return path.join(os.tmpdir(), 'sidibe-settings.json');
}

export function getPrimaryUploadsDir(): string {
  return path.join(resolvePublicDir(), 'uploads');
}

export function getFallbackUploadsDir(): string {
  return path.join(os.tmpdir(), 'sidibe-uploads');
}

/** Lit les paramètres depuis public/settings.json ou le repli tmp si plus récent. */
export function readSettings(): StoredCompanySettings {
  const primaryPath = getPrimarySettingsPath();
  const fallbackPath = getFallbackSettingsPath();

  const candidates = [primaryPath, fallbackPath]
    .filter((p) => fs.existsSync(p))
    .map((p) => ({
      path: p,
      mtime: fs.statSync(p).mtimeMs,
    }))
    .sort((a, b) => b.mtime - a.mtime);

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(fs.readFileSync(candidate.path, 'utf-8'));
      const merged = { ...defaultSettings, ...parsed };
      return {
        ...merged,
        boutiquePriceMarkup: normalizeBoutiqueMarkup(merged.boutiquePriceMarkup),
        boutiquePriceAdjustments: normalizeBoutiquePriceAdjustments(merged.boutiquePriceAdjustments),
      };
    } catch {
      // Essayer le candidat suivant
    }
  }

  return { ...defaultSettings };
}

/** Enregistre les paramètres dans public/settings.json avec repli sur os.tmpdir() si lecture seule. */
export function writeSettings(partial: Partial<StoredCompanySettings>): StoredCompanySettings {
  const current = readSettings();
  const merged: StoredCompanySettings = {
    ...defaultSettings,
    ...current,
    ...partial,
  };

  const updated: StoredCompanySettings = {
    ...merged,
    tabColor: normalizeHexColor(merged.tabColor, DEFAULT_UI_THEME_COLORS.tabColor),
    buttonColor: normalizeHexColor(merged.buttonColor, DEFAULT_UI_THEME_COLORS.buttonColor),
    accentColor: normalizeHexColor(merged.accentColor, DEFAULT_UI_THEME_COLORS.accentColor),
    sidebarBgColor: normalizeOptionalHexColor(merged.sidebarBgColor),
    boutiquePriceMarkup: normalizeBoutiqueMarkup(merged.boutiquePriceMarkup),
    boutiquePriceAdjustments: normalizeBoutiquePriceAdjustments(merged.boutiquePriceAdjustments),
  };

  const payload = JSON.stringify(updated, null, 2);
  const primaryPath = getPrimarySettingsPath();

  try {
    const dir = path.dirname(primaryPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(primaryPath, payload, 'utf-8');
    return updated;
  } catch (primaryErr) {
    // Si le système de fichiers est en lecture seule (ex: Vercel), basculer sur /tmp
    const fallbackPath = getFallbackSettingsPath();
    try {
      fs.writeFileSync(fallbackPath, payload, 'utf-8');
      return updated;
    } catch {
      throw primaryErr;
    }
  }
}

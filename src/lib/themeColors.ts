// src/lib/themeColors.ts
// Gestion centralisée des couleurs personnalisables (onglets, boutons, accents, menu latéral)

export interface UiThemeColors {
  tabColor: string;
  buttonColor: string;
  accentColor: string;
  sidebarBgColor: string;
}

export const DEFAULT_UI_THEME_COLORS: UiThemeColors = {
  tabColor: '#f59e0b',
  buttonColor: '#f59e0b',
  accentColor: '#d97706',
  sidebarBgColor: '',
};

export interface UiColorPreset {
  id: string;
  name: string;
  description: string;
  colors: UiThemeColors;
}

export const UI_COLOR_PRESETS: UiColorPreset[] = [
  {
    id: 'royal-gold',
    name: 'Or Royal (Défaut)',
    description: 'Palette historique dorée & ardoise',
    colors: {
      tabColor: '#f59e0b',
      buttonColor: '#f59e0b',
      accentColor: '#d97706',
      sidebarBgColor: '',
    },
  },
  {
    id: 'sapphire-blue',
    name: 'Bleu Saphir',
    description: 'Professionnel, moderne & épuré',
    colors: {
      tabColor: '#3b82f6',
      buttonColor: '#2563eb',
      accentColor: '#60a5fa',
      sidebarBgColor: '#091229',
    },
  },
  {
    id: 'emerald-pro',
    name: 'Émeraude Business',
    description: 'Dynamique & orienté performance',
    colors: {
      tabColor: '#10b981',
      buttonColor: '#059669',
      accentColor: '#34d399',
      sidebarBgColor: '#041c15',
    },
  },
  {
    id: 'indigo-tech',
    name: 'Indigo Moderne',
    description: 'Élégant avec menu auto Sombre/Clair',
    colors: {
      tabColor: '#6366f1',
      buttonColor: '#4f46e5',
      accentColor: '#818cf8',
      sidebarBgColor: '',
    },
  },
  {
    id: 'violet-amethyst',
    name: 'Violet Améthyste',
    description: 'Luxe & distinction',
    colors: {
      tabColor: '#8b5cf6',
      buttonColor: '#7c3aed',
      accentColor: '#a78bfa',
      sidebarBgColor: '#140d29',
    },
  },
  {
    id: 'ruby-red',
    name: 'Rouge Rubis',
    description: 'Impact fort & haute visibilité',
    colors: {
      tabColor: '#ef4444',
      buttonColor: '#dc2626',
      accentColor: '#f87171',
      sidebarBgColor: '#1f0b10',
    },
  },
  {
    id: 'cyan-ocean',
    name: 'Turquoise Océan',
    description: 'Frais, lumineux & fluide',
    colors: {
      tabColor: '#06b6d4',
      buttonColor: '#0891b2',
      accentColor: '#22d3ee',
      sidebarBgColor: '#061a24',
    },
  },
];

export const UI_THEME_CACHE_KEY = 'sidibe_ui_theme_cache';

const HEX_COLOR_REGEX = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/;

export function normalizeHexColor(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  if (!HEX_COLOR_REGEX.test(trimmed)) return fallback;
  if (trimmed.length === 4) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return trimmed.toLowerCase();
}

export function normalizeOptionalHexColor(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  return HEX_COLOR_REGEX.test(trimmed) ? normalizeHexColor(trimmed, '') : '';
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = normalizeHexColor(hex, '#f59e0b').slice(1);
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('')
  );
}

/** Mélange hex1 avec hex2 selon le ratio t in [0, 1] (0 = hex1, 1 = hex2). */
export function mixHex(hex1: string, hex2: string, t: number): string {
  const c1 = hexToRgb(hex1);
  const c2 = hexToRgb(hex2);
  const ratio = Math.max(0, Math.min(1, t));
  return rgbToHex(
    c1.r + (c2.r - c1.r) * ratio,
    c1.g + (c2.g - c1.g) * ratio,
    c1.b + (c2.b - c1.b) * ratio
  );
}

/** Luminance relative WCAG (0 = noir pur, 1 = blanc pur). */
export function getRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const toLinear = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function isDarkColor(hex: string): boolean {
  return getRelativeLuminance(hex) < 0.36;
}

/** Couleur de texte contrastée lisible sur un fond donné. */
export function getContrastText(hex: string): string {
  return getRelativeLuminance(hex) > 0.36 ? '#090d16' : '#ffffff';
}

export function resolveUiThemeColors(input?: Partial<UiThemeColors>): UiThemeColors {
  return {
    tabColor: normalizeHexColor(input?.tabColor, DEFAULT_UI_THEME_COLORS.tabColor),
    buttonColor: normalizeHexColor(input?.buttonColor, DEFAULT_UI_THEME_COLORS.buttonColor),
    accentColor: normalizeHexColor(input?.accentColor, DEFAULT_UI_THEME_COLORS.accentColor),
    sidebarBgColor: normalizeOptionalHexColor(input?.sidebarBgColor),
  };
}

export function applyUiThemeToDocument(input?: Partial<UiThemeColors>): void {
  if (typeof document === 'undefined') return;
  const resolved = resolveUiThemeColors(input);
  const root = document.documentElement;

  const tabRgb = hexToRgb(resolved.tabColor);
  const tabContrast = getContrastText(resolved.tabColor);
  const tabLightTint =
    getRelativeLuminance(resolved.tabColor) < 0.22
      ? mixHex(resolved.tabColor, '#ffffff', 0.45)
      : mixHex(resolved.tabColor, '#ffffff', 0.28);
  const tabDarkText =
    getRelativeLuminance(resolved.tabColor) > 0.32
      ? mixHex(resolved.tabColor, '#090d16', 0.36)
      : resolved.tabColor;

  const btnRgb = hexToRgb(resolved.buttonColor);
  const btnDark = mixHex(resolved.buttonColor, '#000000', 0.16);
  const btnHover = mixHex(resolved.buttonColor, '#ffffff', 0.14);
  const btnContrast = getContrastText(resolved.buttonColor);

  const accRgb = hexToRgb(resolved.accentColor);
  const accLightTint =
    getRelativeLuminance(resolved.accentColor) < 0.22
      ? mixHex(resolved.accentColor, '#ffffff', 0.42)
      : mixHex(resolved.accentColor, '#ffffff', 0.22);
  const accDarkText =
    getRelativeLuminance(resolved.accentColor) > 0.32
      ? mixHex(resolved.accentColor, '#090d16', 0.34)
      : resolved.accentColor;

  const style = root.style;

  // Variables onglets (Sidebar + filtres/catégories)
  style.setProperty('--ui-tab', resolved.tabColor);
  style.setProperty('--ui-tab-contrast', tabContrast);
  style.setProperty('--ui-tab-text-dark', tabLightTint);
  style.setProperty('--ui-tab-text-light', tabDarkText);
  style.setProperty('--ui-tab-soft-bg', `rgba(${tabRgb.r}, ${tabRgb.g}, ${tabRgb.b}, 0.20)`);
  style.setProperty('--ui-tab-soft-bg2', `rgba(${tabRgb.r}, ${tabRgb.g}, ${tabRgb.b}, 0.05)`);
  style.setProperty('--ui-tab-border', `rgba(${tabRgb.r}, ${tabRgb.g}, ${tabRgb.b}, 0.38)`);
  style.setProperty('--ui-tab-shadow', `rgba(${tabRgb.r}, ${tabRgb.g}, ${tabRgb.b}, 0.26)`);

  // Variables boutons d'action
  style.setProperty('--ui-btn', resolved.buttonColor);
  style.setProperty('--ui-btn-dark', btnDark);
  style.setProperty('--ui-btn-hover', btnHover);
  style.setProperty('--ui-btn-contrast', btnContrast);
  style.setProperty('--ui-btn-shadow', `rgba(${btnRgb.r}, ${btnRgb.g}, ${btnRgb.b}, 0.30)`);
  style.setProperty('--ui-btn-shadow-hover', `rgba(${btnRgb.r}, ${btnRgb.g}, ${btnRgb.b}, 0.46)`);

  // Variables accentuation générale
  style.setProperty('--ui-accent', resolved.accentColor);
  style.setProperty('--ui-accent-text-dark', accLightTint);
  style.setProperty('--ui-accent-text-light', accDarkText);
  style.setProperty('--ui-accent-soft-bg', `rgba(${accRgb.r}, ${accRgb.g}, ${accRgb.b}, 0.16)`);
  style.setProperty('--ui-accent-border', `rgba(${accRgb.r}, ${accRgb.g}, ${accRgb.b}, 0.34)`);
  style.setProperty('--ui-accent-shadow', `rgba(${accRgb.r}, ${accRgb.g}, ${accRgb.b}, 0.22)`);
  style.setProperty('--primary', resolved.buttonColor);
  style.setProperty('--accent', resolved.accentColor);

  // Fond barre latérale (optionnel)
  if (resolved.sidebarBgColor) {
    const sbRgb = hexToRgb(resolved.sidebarBgColor);
    style.setProperty('--ui-sidebar-bg', `rgba(${sbRgb.r}, ${sbRgb.g}, ${sbRgb.b}, 0.96)`);
    root.dataset.uiCustomSidebar = isDarkColor(resolved.sidebarBgColor) ? 'dark' : 'light';
  } else {
    style.removeProperty('--ui-sidebar-bg');
    delete root.dataset.uiCustomSidebar;
  }

  root.dataset.uiCustomBtn =
    resolved.buttonColor !== DEFAULT_UI_THEME_COLORS.buttonColor ? 'true' : 'false';
  root.dataset.uiCustomTab =
    resolved.tabColor !== DEFAULT_UI_THEME_COLORS.tabColor ? 'true' : 'false';
  root.dataset.uiCustomAccent =
    resolved.accentColor !== DEFAULT_UI_THEME_COLORS.accentColor ? 'true' : 'false';
}

export function cacheUiThemeColors(input?: Partial<UiThemeColors>): void {
  if (typeof window === 'undefined') return;
  try {
    const resolved = resolveUiThemeColors(input);
    window.localStorage.setItem(UI_THEME_CACHE_KEY, JSON.stringify(resolved));
  } catch {
    // Ignore localStorage quota/private mode errors
  }
}

export function readCachedUiThemeColors(): UiThemeColors | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(UI_THEME_CACHE_KEY);
    if (!raw) return null;
    return resolveUiThemeColors(JSON.parse(raw) as Partial<UiThemeColors>);
  } catch {
    return null;
  }
}

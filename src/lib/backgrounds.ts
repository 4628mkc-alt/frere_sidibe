/** Fonds d'écran disponibles dans l'application. */
export const APP_BACKGROUNDS = [
  {
    id: 'forest',
    label: 'Vert forêt',
    css: 'radial-gradient(circle at 20% 0%, rgba(6,78,59,0.35), transparent 45%), #090d16',
  },
  {
    id: 'midnight',
    label: 'Minuit bleu',
    css: 'radial-gradient(circle at 15% 10%, rgba(30,58,138,0.4), transparent 50%), #070b17',
  },
  {
    id: 'gold',
    label: 'Ambre',
    css: 'radial-gradient(circle at 20% 0%, rgba(180,83,9,0.35), transparent 50%), #120d08',
  },
  {
    id: 'violet',
    label: 'Violet',
    css: 'radial-gradient(circle at 20% 0%, rgba(109,40,217,0.35), transparent 50%), #0d0a17',
  },
  {
    id: 'slate',
    label: 'Ardoise neutre',
    css: 'linear-gradient(180deg, #111827, #090d16)',
  },
  // Fonds en couleur unique
  {
    id: 'solid-black',
    label: 'Noir profond',
    css: '#05070b',
  },
  {
    id: 'solid-forest',
    label: 'Vert forêt uni',
    css: '#064e3b',
  },
  {
    id: 'solid-navy',
    label: 'Bleu nuit uni',
    css: '#0f172a',
  },
  {
    id: 'solid-burgundy',
    label: 'Bordeaux uni',
    css: '#581c28',
  },
  {
    id: 'solid-indigo',
    label: 'Indigo uni',
    css: '#312e81',
  },
  {
    id: 'solid-slate',
    label: 'Gris ardoise uni',
    css: '#1f2937',
  },
] as const;

export type BackgroundId = (typeof APP_BACKGROUNDS)[number]['id'];

export const DEFAULT_BACKGROUND_ID: BackgroundId = 'forest';

export function resolveBackground(id?: string | null) {
  return APP_BACKGROUNDS.find((b) => b.id === id) || APP_BACKGROUNDS[0];
}

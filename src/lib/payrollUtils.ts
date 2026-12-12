// src/lib/payrollUtils.ts
// Utilitaires partagés (serveur & client) pour les périodes de paie et le parsing des bulletins de salaire.

export const FRENCH_MONTHS = [
  { value: 1, label: 'Janvier' },
  { value: 2, label: 'Février' },
  { value: 3, label: 'Mars' },
  { value: 4, label: 'Avril' },
  { value: 5, label: 'Mai' },
  { value: 6, label: 'Juin' },
  { value: 7, label: 'Juillet' },
  { value: 8, label: 'Août' },
  { value: 9, label: 'Septembre' },
  { value: 10, label: 'Octobre' },
  { value: 11, label: 'Novembre' },
  { value: 12, label: 'Décembre' },
] as const;

export interface PayrollPeriod {
  year: number;
  month: number; // 1..12
  moisKey: string; // YYYY-MM
  label: string; // Ex: Décembre 2026
}

export interface PayslipDetails {
  moisKey: string;
  annee: number;
  moisNum: number;
  periodLabel: string;
  salaireBase: number;
  prime: number;
  deductions: number;
  notes: string;
  montantNet: number;
}

export function getMonthLabel(monthNum: number): string {
  const found = FRENCH_MONTHS.find((m) => m.value === monthNum);
  return found ? found.label : FRENCH_MONTHS[0].label;
}

export function formatPayrollPeriodLabel(year: number, monthNum: number): string {
  return `${getMonthLabel(monthNum)} ${year}`;
}

export function toMoisKey(year: number, monthNum: number): string {
  const safeYear = Number.isFinite(year) && year >= 2000 ? Math.trunc(year) : new Date().getFullYear();
  const safeMonth = Number.isFinite(monthNum) && monthNum >= 1 && monthNum <= 12 ? Math.trunc(monthNum) : 1;
  return `${safeYear}-${String(safeMonth).padStart(2, '0')}`;
}

/**
 * Retourne la période courante en se basant sur la date du jour.
 * Dès que décembre se termine et que janvier commence, l'année bascule automatiquement
 * (2026 -> 2027, puis 2028, etc.).
 */
export function getCurrentPayrollPeriod(now: Date = new Date()): PayrollPeriod {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  return {
    year,
    month,
    moisKey: toMoisKey(year, month),
    label: formatPayrollPeriodLabel(year, month),
  };
}

/**
 * Liste dynamique des années disponibles pour les bulletins de paie.
 * S'actualise automatiquement à chaque nouvelle année (2027, 2028, ...).
 */
export function getAvailablePayrollYears(now: Date = new Date(), existingYears: number[] = []): number[] {
  const currentYear = now.getFullYear();
  const maxYear = currentYear + 1;
  const validExisting = existingYears.filter((y) => Number.isFinite(y) && y >= 2000 && y <= 2100);
  const minYear = Math.min(2024, currentYear - 2, ...(validExisting.length > 0 ? validExisting : [currentYear]));

  const set = new Set<number>();
  for (let y = maxYear; y >= minYear; y--) {
    set.add(y);
  }
  for (const y of validExisting) {
    set.add(y);
  }
  return Array.from(set).sort((a, b) => b - a);
}

/**
 * Génère la liste des 12 mois avec l'année concernée affichée (ex: "Janvier 2026", ..., "Décembre 2026").
 */
export function getMonthOptionsForYear(year: number): Array<{
  month: number;
  year: number;
  moisKey: string;
  label: string;
}> {
  return FRENCH_MONTHS.map((m) => ({
    month: m.value,
    year,
    moisKey: toMoisKey(year, m.value),
    label: `${m.label} ${year}`,
  }));
}

export function buildSalaireMotif(params: {
  annee: number;
  moisNum: number;
  salaireBase: number;
  prime: number;
  deductions: number;
  notes?: string;
}): string {
  const { annee, moisNum, salaireBase, prime, deductions, notes } = params;
  const labelMois = formatPayrollPeriodLabel(annee, moisNum);
  const fmt = (n: number) => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const detailCalcul =
    `Base: ${fmt(salaireBase)} GNF` +
    (prime > 0 ? ` + Prime: ${fmt(prime)} GNF` : '') +
    (deductions > 0 ? ` - Retenues: ${fmt(deductions)} GNF` : '');
  const cleanNotes = (notes || '').trim();
  return `Salaire ${labelMois} (${detailCalcul})${cleanNotes ? ` - ${cleanNotes}` : ''}`;
}

export function buildSalaireJustificatif(params: {
  moisKey: string;
  annee: number;
  moisNum: number;
  salaireBase: number;
  prime: number;
  deductions: number;
  notes?: string;
}): string {
  return JSON.stringify({
    type: 'BULLETIN_PAIE',
    moisKey: params.moisKey,
    annee: params.annee,
    moisNum: params.moisNum,
    salaireBase: params.salaireBase,
    prime: params.prime,
    deductions: params.deductions,
    notes: (params.notes || '').trim(),
  });
}

function normalizeTextForMatch(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function parseNumericToken(raw: string | undefined): number {
  if (!raw) return 0;
  const digits = raw.replace(/[^\d.,-]/g, '').replace(',', '.');
  const val = parseFloat(digits);
  return Number.isFinite(val) ? val : 0;
}

/**
 * Extrait de manière fiable les détails (période, base, prime, retenues, notes) d'un bulletin,
 * qu'il soit récent (JSON dans `justificatif`) ou ancien (chaîne dans `motif`).
 */
export function parseSalaireMetadata(record: {
  justificatif?: string | null;
  motif?: string | null;
  montant: number;
  dateDepense: string | Date;
}): PayslipDetails {
  const fallbackDate = new Date(record.dateDepense);
  const validFallbackDate = Number.isNaN(fallbackDate.getTime()) ? new Date() : fallbackDate;
  let annee = validFallbackDate.getFullYear();
  let moisNum = validFallbackDate.getMonth() + 1;
  let salaireBase = Math.max(0, record.montant || 0);
  let prime = 0;
  let deductions = 0;
  let notes = '';

  if (record.justificatif && record.justificatif.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(record.justificatif) as Partial<PayslipDetails>;
      if (parsed && typeof parsed === 'object') {
        if (typeof parsed.annee === 'number' && parsed.annee >= 2000) annee = Math.trunc(parsed.annee);
        if (typeof parsed.moisNum === 'number' && parsed.moisNum >= 1 && parsed.moisNum <= 12) {
          moisNum = Math.trunc(parsed.moisNum);
        } else if (typeof parsed.moisKey === 'string' && /^\d{4}-\d{2}$/.test(parsed.moisKey)) {
          const [y, m] = parsed.moisKey.split('-').map(Number);
          if (y >= 2000 && m >= 1 && m <= 12) {
            annee = y;
            moisNum = m;
          }
        }
        if (typeof parsed.salaireBase === 'number') salaireBase = Math.max(0, parsed.salaireBase);
        if (typeof parsed.prime === 'number') prime = Math.max(0, parsed.prime);
        if (typeof parsed.deductions === 'number') deductions = Math.max(0, parsed.deductions);
        if (typeof parsed.notes === 'string') notes = parsed.notes;

        return {
          moisKey: toMoisKey(annee, moisNum),
          annee,
          moisNum,
          periodLabel: formatPayrollPeriodLabel(annee, moisNum),
          salaireBase,
          prime,
          deductions,
          notes,
          montantNet: Math.max(0, record.montant || 0),
        };
      }
    } catch {
      // Repli sur l'analyse du champ motif
    }
  }

  const motif = record.motif || '';
  const ymMatch = motif.match(/Salaire\s+(\d{4})-(\d{1,2})/i);
  if (ymMatch) {
    const y = parseInt(ymMatch[1], 10);
    const m = parseInt(ymMatch[2], 10);
    if (y >= 2000 && m >= 1 && m <= 12) {
      annee = y;
      moisNum = m;
    }
  } else {
    const normMotif = normalizeTextForMatch(motif);
    for (const m of FRENCH_MONTHS) {
      const normMonth = normalizeTextForMatch(m.label);
      const regex = new RegExp(`${normMonth}\\s+(\\d{4})`, 'i');
      const match = normMotif.match(regex);
      if (match) {
        moisNum = m.value;
        const y = parseInt(match[1], 10);
        if (y >= 2000) annee = y;
        break;
      }
    }
  }

  const baseMatch = motif.match(/Base:\s*([\d\s\u00A0\u202F.,]+)\s*GNF/i);
  const primeMatch = motif.match(/Prime:\s*([\d\s\u00A0\u202F.,]+)\s*GNF/i);
  const dedMatch = motif.match(/Retenues:\s*([\d\s\u00A0\u202F.,]+)\s*GNF/i);

  if (baseMatch) salaireBase = parseNumericToken(baseMatch[1]);
  if (primeMatch) prime = parseNumericToken(primeMatch[1]);
  if (dedMatch) deductions = parseNumericToken(dedMatch[1]);

  const closingParenIdx = motif.lastIndexOf(')');
  if (closingParenIdx !== -1) {
    const afterParen = motif.slice(closingParenIdx + 1).trim();
    if (afterParen.startsWith('-')) {
      notes = afterParen.slice(1).trim();
    }
  }

  return {
    moisKey: toMoisKey(annee, moisNum),
    annee,
    moisNum,
    periodLabel: formatPayrollPeriodLabel(annee, moisNum),
    salaireBase,
    prime,
    deductions,
    notes,
    montantNet: Math.max(0, record.montant || 0),
  };
}

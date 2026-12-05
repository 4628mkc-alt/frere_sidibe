// src/lib/productsPdf.ts
// Génération PDF professionnelle du catalogue produits & stocks avec mise en forme et logo

import jsPDF from 'jspdf';
import autoTable, { CellHookData } from 'jspdf-autotable';
import { SIDIBE_LOGO_BASE64 } from './logoBase64';

export interface ProductPdfRow {
  nom: string;
  ref?: string;
  imageUrl?: string;
  categorieNom?: string;
  taille?: string;
  couleur?: string;
  prixVente: number;
  coutAchat?: number;
  entrees: number | null;
  vendues: number | null;
  stock: number;
}

export interface ProductsPdfOptions {
  rows: ProductPdfRow[];
  productCount: number;
  boutiqueLabel: string;
  boutiqueCode?: string;
  filterSummary?: string;
  generatedBy?: string;
  showCost?: boolean;
  seuilStockFaible?: number;
  devise?: string;
  company?: {
    companyName?: string;
    logoUrl?: string;
    description?: string;
    telephone?: string;
    email?: string;
    adresse?: string;
  };
}

/** Formate un entier avec espaces simples pour éviter les glyphes incompatibles dans jsPDF Helvetica. */
export function formatIntPdf(value: number | null | undefined): string {
  const num = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 0;
  return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/** Formate un montant avec la devise configurée et espaces simples. */
export function formatMoneyPdf(value: number | null | undefined, devise = 'GNF'): string {
  const cur = safePdfText(devise || 'GNF') || 'GNF';
  return `${formatIntPdf(value)} ${cur}`;
}

/** Normalise une chaîne pour la police standard Helvetica (Latin-1) de jsPDF. */
function safePdfText(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .replace(/[\u2018\u2019\u201A]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\u2022/g, '|')
    .replace(/\u2026/g, '...')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
    .replace(/\u0153/g, 'oe')
    .replace(/\u0152/g, 'OE')
    .replace(/\u00A0|\u202F/g, ' ')
    // Supprime les caractères hors plage Latin-1 imprimable (ex: emojis)
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Charge le logo configuré (paramètres) en base64 compatible jsPDF avec repli sur le logo intégré. */
/** Charge une image (URL distante ou locale) en dataURL compatible jsPDF. */
async function loadImageForPdf(
  imageUrl?: string,
  timeoutMs = 3500
): Promise<{ dataUrl: string; format: 'JPEG' | 'PNG' } | null> {
  if (!imageUrl || typeof window === 'undefined') return null;

  try {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const timer = setTimeout(() => reject(new Error('Image timeout')), timeoutMs);

      img.onload = () => {
        clearTimeout(timer);
        try {
          const canvas = document.createElement('canvas');
          const maxSize = 256;
          const w = img.naturalWidth || img.width || 128;
          const h = img.naturalHeight || img.height || 128;
          const scale = Math.min(1, maxSize / Math.max(w, h));
          canvas.width = Math.max(1, Math.round(w * scale));
          canvas.height = Math.max(1, Math.round(h * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas context unavailable'));
            return;
          }
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.82));
        } catch (err) {
          reject(err);
        }
      };

      img.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Image load error'));
      };

      img.src = imageUrl;
    });

    return { dataUrl, format: 'JPEG' };
  } catch {
    return null;
  }
}

async function resolveLogoForPdf(
  logoUrl?: string
): Promise<{ dataUrl: string; format: 'JPEG' | 'PNG' }> {
  if (!logoUrl || logoUrl === '/img/logo.jpeg' || typeof window === 'undefined') {
    return { dataUrl: SIDIBE_LOGO_BASE64, format: 'JPEG' };
  }

  try {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const timer = setTimeout(() => reject(new Error('Logo timeout')), 3000);

      img.onload = () => {
        clearTimeout(timer);
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth || img.width || 256;
          canvas.height = img.naturalHeight || img.height || 256;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas context unavailable'));
            return;
          }
          ctx.drawImage(img, 0, 0);
          resolve(canvas.toDataURL('image/png'));
        } catch (err) {
          reject(err);
        }
      };

      img.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Logo load error'));
      };

      img.src = logoUrl;
    });

    return { dataUrl, format: 'PNG' };
  } catch {
    return { dataUrl: SIDIBE_LOGO_BASE64, format: 'JPEG' };
  }
}

/** Dessine le bandeau de page et le pied de page sur les pages suivantes. */
function drawRunningChrome(
  doc: jsPDF,
  pageNumber: number,
  marginX: number,
  pageWidth: number,
  pageHeight: number,
  companyName: string,
  boutiqueLabel: string,
  dateTimeLabel: string
) {
  const usableWidth = pageWidth - marginX * 2;

  if (pageNumber > 1) {
    doc.setFillColor(217, 119, 6);
    doc.rect(marginX, 8, usableWidth, 1.4, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(`${companyName} - Catalogue Produits & Stocks`, marginX, 14);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(boutiqueLabel, pageWidth - marginX, 14, { align: 'right' });

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.line(marginX, 16.5, pageWidth - marginX, 16.5);
  }

  const footerLineY = pageHeight - 12;
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.line(marginX, footerLineY, pageWidth - marginX, footerLineY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`${companyName} | ${boutiqueLabel}`, marginX, pageHeight - 7.5);
  doc.text(`Généré le ${dateTimeLabel}`, pageWidth / 2, pageHeight - 7.5, { align: 'center' });
}

/** Génère le document jsPDF formaté du catalogue produits & stocks. */
export async function generateProductsPdfDoc(options: ProductsPdfOptions): Promise<jsPDF> {
  const {
    rows,
    productCount,
    boutiqueLabel,
    filterSummary,
    generatedBy,
    showCost = true,
    seuilStockFaible = 5,
    devise = 'GNF',
    company,
  } = options;

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 297mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 210mm
  const marginX = 14;
  const usableWidth = pageWidth - marginX * 2; // 269mm

  const companyName = safePdfText(company?.companyName) || 'SIDIBE SERVICES';
  const companyDesc =
    safePdfText(company?.description) ||
    "Décoration d'Intérieur | Rideaux | Linge de Lit | Tapis & Mobilier";
  const companyTel = safePdfText(company?.telephone) || '+224 622 48 81 61';
  const companyEmail = safePdfText(company?.email) || '';
  const companyAddr = safePdfText(company?.adresse) || 'République de Guinée';
  const cleanBoutiqueLabel = safePdfText(boutiqueLabel) || 'Toutes les Boutiques (Stock Global)';
  const cleanFilterSummary = safePdfText(filterSummary);
  const cleanGeneratedBy = safePdfText(generatedBy);

  const now = new Date();
  const dateTimeLabel = now.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  // 1. Bandeau supérieur ambre / doré
  doc.setFillColor(217, 119, 6);
  doc.rect(marginX, 10, usableWidth, 2.2, 'F');

  // 2. Logo + Identité de l'entreprise (côté gauche)
  const logo = await resolveLogoForPdf(company?.logoUrl);
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(marginX, 14.5, 19, 19, 2, 2, 'FD');
  try {
    doc.addImage(logo.dataUrl, logo.format, marginX + 1, 15.5, 17, 17);
  } catch {
    // Repli silencieux si addImage échoue
  }

  const brandTextX = marginX + 22.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15.5);

  if (companyName.toUpperCase() === 'SIDIBE SERVICES') {
    doc.setTextColor(15, 23, 42);
    doc.text('SIDIBE', brandTextX, 20.5);
    const w = doc.getTextWidth('SIDIBE ');
    doc.setTextColor(217, 119, 6);
    doc.text('SERVICES', brandTextX + w, 20.5);
  } else {
    doc.setTextColor(15, 23, 42);
    doc.text(companyName, brandTextX, 20.5);
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(companyDesc, brandTextX, 25, { maxWidth: 135 });

  const contactParts = [`Tél : ${companyTel}`];
  if (companyEmail) contactParts.push(`Email : ${companyEmail}`);
  doc.setTextColor(71, 85, 105);
  doc.text(companyAddr, brandTextX, 29.2, { maxWidth: 135 });
  doc.text(contactParts.join('  |  '), brandTextX, 33.2, { maxWidth: 135 });

  // 3. Cartouche d'identification du rapport (côté droit)
  const badgeW = 74;
  const badgeH = 7.5;
  const badgeX = pageWidth - marginX - badgeW;

  doc.setFillColor(15, 23, 42);
  doc.roundedRect(badgeX, 14.5, badgeW, badgeH, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(251, 191, 36);
  doc.text('CATALOGUE PRODUITS & STOCKS', badgeX + badgeW / 2, 19.5, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(cleanBoutiqueLabel, pageWidth - marginX, 26.8, { align: 'right', maxWidth: 108 });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  const metaLine = cleanGeneratedBy
    ? `Édité le ${dateTimeLabel}  |  Par : ${cleanGeneratedBy}`
    : `Édité le ${dateTimeLabel}`;
  doc.text(metaLine, pageWidth - marginX, 31.2, { align: 'right' });

  if (cleanFilterSummary) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(180, 83, 9);
    doc.text(`Filtres : ${cleanFilterSummary}`, pageWidth - marginX, 35, {
      align: 'right',
      maxWidth: 120,
    });
  }

  // Ligne de séparation
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.35);
  doc.line(marginX, 37.5, pageWidth - marginX, 37.5);

  // 4. Calcul des totaux & synthèse KPI
  let totalStock = 0;
  let totalVendu = 0;
  let totalEntrees = 0;
  let totalRetailValue = 0;
  let totalCostValue = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;

  for (const r of rows) {
    const stock = Math.max(0, Math.round(r.stock || 0));
    const prix = Number.isFinite(r.prixVente) ? r.prixVente : 0;
    const cout = Number.isFinite(r.coutAchat) ? Number(r.coutAchat) : 0;

    totalStock += stock;
    if (r.vendues !== null && Number.isFinite(r.vendues)) totalVendu += Math.round(r.vendues);
    if (r.entrees !== null && Number.isFinite(r.entrees)) totalEntrees += Math.round(r.entrees);
    totalRetailValue += stock * prix;
    totalCostValue += stock * cout;

    if (stock === 0) outOfStockCount += 1;
    else if (stock <= seuilStockFaible) lowStockCount += 1;
  }

  // Bande de 4 cartes KPI
  const kpiY = 40.5;
  const kpiGap = 4;
  const kpiW = (usableWidth - kpiGap * 3) / 4;
  const kpiH = 16;

  const kpiCards: Array<{
    label: string;
    value: string;
    sub: string;
    accent: [number, number, number];
  }> = [
    {
      label: 'CATALOGUE EXPORTÉ',
      value: `${formatIntPdf(productCount)} article${productCount > 1 ? 's' : ''}`,
      sub:
        rows.length !== productCount
          ? `${formatIntPdf(rows.length)} variantes détaillées`
          : 'Catalogue complet filtré',
      accent: [217, 119, 6],
    },
    {
      label: 'STOCK DISPONIBLE',
      value: `${formatIntPdf(totalStock)} unités`,
      sub:
        outOfStockCount > 0 || lowStockCount > 0
          ? `${outOfStockCount} rupture(s) | ${lowStockCount} stock faible`
          : 'Tous les niveaux de stock sains',
      accent: [22, 163, 74],
    },
    {
      label: 'MOUVEMENTS CUMULÉS',
      value: `${formatIntPdf(totalVendu)} vendues`,
      sub: `Entrées totales : ${formatIntPdf(totalEntrees)} unités`,
      accent: [2, 132, 199],
    },
    {
      label: 'VALEUR STOCK (VENTE)',
      value: formatMoneyPdf(totalRetailValue, devise),
      sub: showCost
        ? `Valeur d'achat : ${formatMoneyPdf(totalCostValue, devise)}`
        : cleanBoutiqueLabel,
      accent: [15, 23, 42],
    },
  ];

  kpiCards.forEach((card, idx) => {
    const x = marginX + idx * (kpiW + kpiGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, kpiY, kpiW, kpiH, 1.5, 1.5, 'FD');

    // Barre d'accent verticale à gauche
    doc.setFillColor(...card.accent);
    doc.rect(x, kpiY, 1.4, kpiH, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(card.label, x + 4, kpiY + 4.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(card.value, x + 4, kpiY + 10, { maxWidth: kpiW - 6 });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(71, 85, 105);
    doc.text(card.sub, x + 4, kpiY + 14, { maxWidth: kpiW - 6 });
  });

  // 5. Préchargement des images produits (remplace la colonne catégorie)
  const imageCache = new Map<string, { dataUrl: string; format: 'JPEG' | 'PNG' }>();
  const uniqueUrls = Array.from(new Set(rows.map((r) => r.imageUrl).filter((u): u is string => Boolean(u))));
  await Promise.all(
    uniqueUrls.map(async (url) => {
      const img = await loadImageForPdf(url);
      if (img) imageCache.set(url, img);
    })
  );

  // 6. Construction du tableau autoTable
  const head = showCost
    ? [
        [
          'N°',
          'Produit & Référence',
          'Catégorie',
          'Image',
          'Prix Vente',
          'Coût Achat',
          'Entrées',
          'Vendues',
          'Stock',
          'Valeur Stock',
        ],
      ]
    : [
        [
          'N°',
          'Produit & Référence',
          'Catégorie',
          'Image',
          'Prix Vente',
          'Entrées',
          'Vendues',
          'Stock',
          'Valeur Stock',
        ],
      ];
  const stockColIndex = showCost ? 8 : 7;
  const entreesColIndex = showCost ? 6 : 5;
  const venduesColIndex = showCost ? 7 : 6;
  const valeurColIndex = showCost ? 9 : 8;

  const body = rows.map((r, idx) => {
    const nomClean = safePdfText(r.nom) || 'Article';
    const refClean = safePdfText(r.ref);
    const prodLabel = refClean ? `${nomClean}\nRéf: ${refClean}` : nomClean;
    const catClean = safePdfText(r.categorieNom) || 'Général';
    const stock = Math.max(0, Math.round(r.stock || 0));
    const prix = Number.isFinite(r.prixVente) ? r.prixVente : 0;
    const cout = Number.isFinite(r.coutAchat) ? Number(r.coutAchat) : 0;
    const valeurLigne = stock * prix;

    const baseRow = [
      String(idx + 1),
      prodLabel,
      catClean,
      '', // image (dessinée dans didDrawCell)
      formatMoneyPdf(prix, devise),
    ];
    if (showCost) {
      baseRow.push(cout > 0 ? formatMoneyPdf(cout, devise) : '-');
    }

    baseRow.push(
      r.entrees !== null ? formatIntPdf(r.entrees) : '-',
      r.vendues !== null ? formatIntPdf(r.vendues) : '-',
      formatIntPdf(stock),
      formatMoneyPdf(valeurLigne, devise)
    );

    return baseRow;
  });

  const footRow = showCost
    ? [
        '',
        `TOTAL GENERAL (${formatIntPdf(productCount)} article${productCount > 1 ? 's' : ''})`,
        '',
        `${formatIntPdf(rows.length)} ligne(s)`,
        '',
        '',
        formatIntPdf(totalEntrees),
        formatIntPdf(totalVendu),
        formatIntPdf(totalStock),
        formatMoneyPdf(totalRetailValue, devise),
      ]
    : [
        '',
        `TOTAL GENERAL (${formatIntPdf(productCount)} article${productCount > 1 ? 's' : ''})`,
        '',
        `${formatIntPdf(rows.length)} ligne(s)`,
        '',
        formatIntPdf(totalEntrees),
        formatIntPdf(totalVendu),
        formatIntPdf(totalStock),
        formatMoneyPdf(totalRetailValue, devise),
      ];

  const columnStyles: Record<number, Record<string, unknown>> = showCost
    ? {
        0: { cellWidth: 10, halign: 'center' },
        1: { cellWidth: 58, halign: 'left' },
        2: { cellWidth: 30, halign: 'left' },  // Catégorie
        3: { cellWidth: 18, halign: 'center' }, // Image
        4: { cellWidth: 28, halign: 'right', fontStyle: 'bold', textColor: [15, 23, 42] },
        5: { cellWidth: 26, halign: 'right', textColor: [100, 116, 139] },
        6: { cellWidth: 20, halign: 'center' },
        7: { cellWidth: 20, halign: 'center' },
        8: { cellWidth: 20, halign: 'center', fontStyle: 'bold' },
        9: { cellWidth: 39, halign: 'right', fontStyle: 'bold', textColor: [15, 23, 42] },
      }
    : {
        0: { cellWidth: 10, halign: 'center' },
        1: { cellWidth: 70, halign: 'left' },
        2: { cellWidth: 34, halign: 'left' },  // Catégorie
        3: { cellWidth: 18, halign: 'center' }, // Image
        4: { cellWidth: 30, halign: 'right', fontStyle: 'bold', textColor: [15, 23, 42] },
        5: { cellWidth: 24, halign: 'center' },
        6: { cellWidth: 24, halign: 'center' },
        7: { cellWidth: 24, halign: 'center', fontStyle: 'bold' },
        8: { cellWidth: 35, halign: 'right', fontStyle: 'bold', textColor: [15, 23, 42] },
      };

  const runAutoTable =
    typeof autoTable === 'function' ? autoTable : (autoTable as unknown as { default: typeof autoTable }).default;

  runAutoTable(doc, {
    startY: kpiY + kpiH + 4,
    margin: { top: 21, left: marginX, right: marginX, bottom: 16 },
    head,
    body,
    foot: [footRow],
    theme: 'grid',
    showHead: 'everyPage',
    showFoot: 'lastPage',
    styles: {
      font: 'helvetica',
      fontSize: 7.8,
      textColor: [51, 65, 85],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
      valign: 'middle',
      minCellHeight: 14,
      cellPadding: { top: 2.3, right: 2.5, bottom: 2.3, left: 2.5 },
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8,
      cellPadding: { top: 2.8, right: 2.5, bottom: 2.8, left: 2.5 },
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    footStyles: {
      fillColor: [254, 243, 199],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      fontSize: 8.2,
      lineColor: [245, 158, 11],
      lineWidth: 0.3,
    },
    columnStyles,
    didParseCell: (hookData: CellHookData) => {
      if (hookData.section === 'body') {
        if (hookData.column.index === 1) {
          hookData.cell.styles.fontStyle = 'bold';
          hookData.cell.styles.textColor = [15, 23, 42];
        } else if (hookData.column.index === entreesColIndex) {
          hookData.cell.styles.textColor = [2, 132, 199];
          hookData.cell.styles.fontStyle = 'bold';
        } else if (hookData.column.index === venduesColIndex) {
          hookData.cell.styles.textColor = [180, 83, 9];
          hookData.cell.styles.fontStyle = 'bold';
        } else if (hookData.column.index === stockColIndex) {
          const rowItem = rows[hookData.row.index];
          const qty = Math.max(0, Math.round(rowItem?.stock || 0));
          if (qty === 0) {
            hookData.cell.styles.textColor = [220, 38, 38];
            hookData.cell.styles.fillColor = [254, 242, 242];
          } else if (qty <= seuilStockFaible) {
            hookData.cell.styles.textColor = [217, 119, 6];
            hookData.cell.styles.fillColor = [255, 251, 235];
          } else {
            hookData.cell.styles.textColor = [22, 163, 74];
          }
        }
      } else if (hookData.section === 'foot') {
        if (
          hookData.column.index === entreesColIndex ||
          hookData.column.index === venduesColIndex ||
          hookData.column.index === stockColIndex
        ) {
          hookData.cell.styles.halign = 'center';
        } else if (hookData.column.index === valeurColIndex) {
          hookData.cell.styles.halign = 'right';
          hookData.cell.styles.textColor = [180, 83, 9];
        }
      }
    },
    didDrawCell: (hookData) => {
      if (hookData.section === 'body' && hookData.column.index === 3) {
        const rowItem = rows[hookData.row.index];
        const img = rowItem?.imageUrl ? imageCache.get(rowItem.imageUrl) : null;
        if (img) {
          const { x, y, width, height } = hookData.cell;
          const pad = 1.2;
          const maxW = width - pad * 2;
          const maxH = height - pad * 2;
          const size = Math.min(maxW, maxH, 12);
          const imgX = x + (width - size) / 2;
          const imgY = y + (height - size) / 2;
          try {
            doc.addImage(img.dataUrl, img.format, imgX, imgY, size, size);
          } catch {
            // ignore image draw errors
          }
        } else if (!rowItem?.imageUrl) {
          // pas d'image
        }
      }
    },
    didDrawPage: (hookData) => {
      drawRunningChrome(
        doc,
        hookData.pageNumber,
        marginX,
        pageWidth,
        pageHeight,
        companyName,
        cleanBoutiqueLabel,
        dateTimeLabel
      );
    },
  });

  // Numérotation exacte "Page X / Y" sur toutes les pages
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(`Page ${i} / ${totalPages}`, pageWidth - marginX, pageHeight - 7.5, {
      align: 'right',
    });
  }

  return doc;
}

/** Génère un nom de fichier horodaté .pdf propre et lance le téléchargement. */
export async function downloadProductsPdf(options: ProductsPdfOptions): Promise<string> {
  const doc = await generateProductsPdfDoc(options);
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
  const slug = options.boutiqueCode
    ? `_${options.boutiqueCode.replace(/[^a-zA-Z0-9_-]/g, '')}`
    : '';
  const fileName = `Catalogue_Produits${slug}_${stamp}.pdf`;
  doc.save(fileName);
  return fileName;
}

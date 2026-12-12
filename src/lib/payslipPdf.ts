// src/lib/payslipPdf.ts
// Génération PDF professionnelle des bulletins de paie et partage WhatsApp

import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { SIDIBE_LOGO_BASE64 } from './logoBase64';
import { parseSalaireMetadata, PayslipDetails } from './payrollUtils';

export interface PayslipRecordInput {
  id: number;
  pointDeVenteId: number;
  dateDepense: string;
  utilisateurId?: number | null;
  motif: string;
  montant: number;
  modePaiement: string;
  beneficiaire?: string | null;
  justificatif?: string | null;
  details?: PayslipDetails;
  pointDeVente: {
    id: number;
    nom: string;
    codeBoutique?: string;
    ville?: string;
  };
  utilisateur?: {
    id: number;
    nom: string;
    role?: string;
    telephone?: string | null;
  } | null;
}

export interface PayslipPdfOptions {
  devise?: string;
  overridePhone?: string;
  company?: {
    companyName?: string;
    logoUrl?: string;
    description?: string;
    telephone?: string;
    email?: string;
    adresse?: string;
  };
}

function safePdfText(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .replace(/[\u2018\u2019\u201A]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\u2022/g, '|')
    .replace(/\u2026/g, '...')
    .replace(/\u0153/g, 'oe')
    .replace(/\u0152/g, 'OE')
    .replace(/\u00A0|\u202F/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatIntPdf(value: number | null | undefined): string {
  const num = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 0;
  return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function formatMoneyPdf(value: number | null | undefined, devise = 'GNF'): string {
  const cur = safePdfText(devise || 'GNF') || 'GNF';
  return `${formatIntPdf(value)} ${cur}`;
}

function formatModeLabel(mode: string): string {
  const map: Record<string, string> = {
    ESPECES: 'Espèces',
    ORANGE_MONEY: 'Orange Money',
    WAVE: 'Wave',
    VIREMENT: 'Virement Bancaire',
    CHEQUE: 'Chèque',
    CARTE: 'Carte Bancaire',
  };
  return map[mode] || mode || 'Espèces';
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

export function buildPayslipFileName(payslip: PayslipRecordInput): string {
  const details = payslip.details || parseSalaireMetadata(payslip);
  const rawName = payslip.beneficiaire || payslip.utilisateur?.nom || 'Employe';
  const cleanName = rawName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const cleanPeriod = details.periodLabel
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `Bulletin_Paie_${cleanName || 'Employe'}_${cleanPeriod || details.moisKey}.pdf`;
}

export async function generatePayslipPdfDoc(
  payslip: PayslipRecordInput,
  options: PayslipPdfOptions = {}
): Promise<jsPDF> {
  const details = payslip.details || parseSalaireMetadata(payslip);
  const devise = safePdfText(options.devise || 'GNF') || 'GNF';
  const company = options.company;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
  const marginX = 14;
  const usableWidth = pageWidth - marginX * 2; // 182mm

  const companyName = safePdfText(company?.companyName) || 'SIDIBE SERVICES';
  const companyDesc =
    safePdfText(company?.description) ||
    "Décoration d'Intérieur | Rideaux | Linge de Lit | Tapis & Mobilier";
  const companyTel = safePdfText(company?.telephone) || '+224 622 48 81 61';
  const companyEmail = safePdfText(company?.email) || '';
  const companyAddr = safePdfText(company?.adresse) || 'République de Guinée';

  const employeeName =
    safePdfText(payslip.beneficiaire || payslip.utilisateur?.nom) || 'Collaborateur';
  const employeeRole = safePdfText(payslip.utilisateur?.role) || 'Vendeur / Gérant';
  const employeePhone = safePdfText(payslip.utilisateur?.telephone) || 'Non renseigné';
  const boutiqueLabel = safePdfText(
    `${payslip.pointDeVente?.nom || 'Boutique'}${
      payslip.pointDeVente?.codeBoutique ? ` (${payslip.pointDeVente.codeBoutique})` : ''
    }`
  );
  const periodLabel = safePdfText(details.periodLabel);
  const refCode = `BP-${String(payslip.id).padStart(5, '0')}`;
  const datePaiement = new Date(payslip.dateDepense).toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  const modeLabel = safePdfText(formatModeLabel(payslip.modePaiement));

  // 1. Bandeau supérieur ambre/doré
  doc.setFillColor(217, 119, 6);
  doc.rect(marginX, 10, usableWidth, 2, 'F');

  // 2. Logo + En-tête entreprise
  const logo = await resolveLogoForPdf(company?.logoUrl);
  const logoSize = 20;
  const logoX = marginX;
  const logoY = 15;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(logoX, logoY, logoSize, logoSize, 2, 2, 'FD');
  try {
    doc.addImage(logo.dataUrl, logo.format, logoX + 1.2, logoY + 1.2, logoSize - 2.4, logoSize - 2.4);
  } catch {
    // Logo optionnel si invalide
  }

  const brandTextX = logoX + logoSize + 4.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  if (companyName.toUpperCase() === 'SIDIBE SERVICES') {
    doc.setTextColor(15, 23, 42);
    doc.text('SIDIBE', brandTextX, 20.5);
    const w = doc.getTextWidth('SIDIBE ');
    doc.setTextColor(217, 119, 6);
    doc.text('SERVICES', brandTextX + w, 20.5);
  } else {
    doc.setTextColor(15, 23, 42);
    doc.text(companyName, brandTextX, 20.5, { maxWidth: 92 });
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(100, 116, 139);
  doc.text(companyDesc, brandTextX, 25.2, { maxWidth: 95 });

  doc.setTextColor(71, 85, 105);
  doc.text(companyAddr, brandTextX, 29.5, { maxWidth: 95 });
  const contactLine = companyEmail ? `Tél : ${companyTel} | ${companyEmail}` : `Tél : ${companyTel}`;
  doc.text(contactLine, brandTextX, 33.6, { maxWidth: 95 });

  // 3. Cartouche "BULLETIN DE PAIE" à droite
  const badgeW = 60;
  const badgeH = 8;
  const badgeX = pageWidth - marginX - badgeW;

  doc.setFillColor(15, 23, 42);
  doc.roundedRect(badgeX, 15, badgeW, badgeH, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(251, 191, 36);
  doc.text('BULLETIN DE PAIE', badgeX + badgeW / 2, 20.4, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Période : ${periodLabel}`, pageWidth - marginX, 27.8, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(`Réf : ${refCode}  |  Statut : PAYÉ`, pageWidth - marginX, 32.5, { align: 'right' });

  // Ligne de séparation
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.35);
  doc.line(marginX, 39, pageWidth - marginX, 39);

  // 4. Cartes d'information Employé & Paiement
  const cardY = 44;
  const cardGap = 6;
  const cardW = (usableWidth - cardGap) / 2;
  const cardH = 34;

  // Carte gauche : Employé
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(marginX, cardY, cardW, cardH, 2, 2, 'FD');
  doc.setFillColor(217, 119, 6);
  doc.rect(marginX, cardY, 1.5, cardH, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(180, 83, 9);
  doc.text('SALARIÉ / BÉNÉFICIAIRE', marginX + 5, cardY + 6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(employeeName, marginX + 5, cardY + 13, { maxWidth: cardW - 8 });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Fonction : ${employeeRole}`, marginX + 5, cardY + 19.5, { maxWidth: cardW - 8 });
  doc.text(`Téléphone : ${employeePhone}`, marginX + 5, cardY + 25, { maxWidth: cardW - 8 });
  doc.text(`Boutique : ${boutiqueLabel}`, marginX + 5, cardY + 30.5, { maxWidth: cardW - 8 });

  // Carte droite : Règlement
  const rightCardX = marginX + cardW + cardGap;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(rightCardX, cardY, cardW, cardH, 2, 2, 'FD');
  doc.setFillColor(16, 185, 129);
  doc.rect(rightCardX, cardY, 1.5, cardH, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(4, 120, 87);
  doc.text('INFORMATIONS DE PAIEMENT', rightCardX + 5, cardY + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(`Période concernée : ${periodLabel}`, rightCardX + 5, cardY + 13.5, { maxWidth: cardW - 8 });
  doc.text(`Date de versement : ${datePaiement}`, rightCardX + 5, cardY + 19.5, { maxWidth: cardW - 8 });
  doc.text(`Mode de règlement : ${modeLabel}`, rightCardX + 5, cardY + 25, { maxWidth: cardW - 8 });
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(4, 120, 87);
  doc.text(`Statut : RÉGLÉ (${refCode})`, rightCardX + 5, cardY + 30.5, { maxWidth: cardW - 8 });

  // 5. Tableau de ventilation de la paie
  const tableRows: Array<[string, string, string]> = [
    [
      'Salaire de base mensuel',
      'Rémunération principale',
      formatMoneyPdf(details.salaireBase, devise),
    ],
    [
      'Primes, commissions & bonus',
      details.prime > 0 ? 'Complément de rémunération (+)' : 'Aucune prime enregistrée',
      details.prime > 0 ? `+ ${formatMoneyPdf(details.prime, devise)}` : formatMoneyPdf(0, devise),
    ],
    [
      'Retenues, avances ou déductions',
      details.deductions > 0 ? 'Déduit du salaire brut (-)' : 'Aucune retenue appliquée',
      details.deductions > 0
        ? `- ${formatMoneyPdf(details.deductions, devise)}`
        : formatMoneyPdf(0, devise),
    ],
  ];

  const runAutoTable =
    typeof autoTable === 'function' ? autoTable : (autoTable as unknown as { default: typeof autoTable }).default;

  let afterTableY = 140;
  runAutoTable(doc, {
    startY: cardY + cardH + 9,
    margin: { left: marginX, right: marginX },
    head: [['Rubrique de Paie', 'Détails / Observation', 'Montant']],
    body: tableRows,
    foot: [['SALAIRE NET À PAYER', `Versé par ${modeLabel}`, formatMoneyPdf(details.montantNet, devise)]],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 9.5,
      cellPadding: 4,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.25,
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [251, 191, 36],
      fontStyle: 'bold',
      fontSize: 9,
    },
    footStyles: {
      fillColor: [236, 253, 245],
      textColor: [4, 120, 87],
      fontStyle: 'bold',
      fontSize: 10.5,
    },
    columnStyles: {
      0: { cellWidth: 68, fontStyle: 'bold' },
      1: { cellWidth: 66, textColor: [71, 85, 105] },
      2: { cellWidth: 48, halign: 'right', fontStyle: 'bold' },
    },
    didDrawPage: (hook) => {
      if (hook.cursor) {
        afterTableY = hook.cursor.y;
      }
    },
  });

  const finalY =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? afterTableY) + 8;

  // 6. Encadré récapitulatif Net Perçu
  doc.setFillColor(15, 23, 42);
  doc.roundedRect(marginX, finalY, usableWidth, 16, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(226, 232, 240);
  doc.text('MONTANT NET PERÇU POUR LA PÉRIODE :', marginX + 6, finalY + 9.5);
  doc.setFontSize(13);
  doc.setTextColor(52, 211, 153);
  doc.text(formatMoneyPdf(details.montantNet, devise), pageWidth - marginX - 6, finalY + 10, {
    align: 'right',
  });

  let cursorY = finalY + 23;

  // 7. Notes / Observations si présentes
  if (details.notes) {
    const cleanNotes = safePdfText(details.notes);
    if (cleanNotes) {
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(marginX, cursorY, usableWidth, 18, 2, 2, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      doc.text('OBSERVATIONS / RÉFÉRENCE :', marginX + 5, cursorY + 6);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.8);
      doc.setTextColor(30, 41, 59);
      doc.text(cleanNotes, marginX + 5, cursorY + 12, { maxWidth: usableWidth - 10 });
      cursorY += 25;
    }
  }

  // 8. Blocs de signature
  const sigY = Math.max(cursorY + 8, pageHeight - 68);
  const sigW = (usableWidth - 14) / 2;

  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(marginX, sigY, sigW, 34, 2, 2, 'FD');
  doc.roundedRect(marginX + sigW + 14, sigY, sigW, 34, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  doc.text("Signature de l'Employé", marginX + sigW / 2, sigY + 7, { align: 'center' });
  doc.text('Cachet & Signature Direction', marginX + sigW + 14 + sigW / 2, sigY + 7, {
    align: 'center',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text('Lu et approuvé - Pour acquit', marginX + sigW / 2, sigY + 30, { align: 'center' });
  doc.text(companyName, marginX + sigW + 14 + sigW / 2, sigY + 30, { align: 'center' });

  // 9. Pied de page
  const footerY = pageHeight - 14;
  doc.setDrawColor(226, 232, 240);
  doc.line(marginX, footerY - 3, pageWidth - marginX, footerY - 3);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  const generatedStr = new Date().toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  doc.text(`${companyName} • Document justificatif de paie officiel (${refCode})`, marginX, footerY + 2);
  doc.text(`Édité le ${generatedStr}`, pageWidth - marginX, footerY + 2, { align: 'right' });

  return doc;
}

export async function downloadPayslipPdf(
  payslip: PayslipRecordInput,
  options: PayslipPdfOptions = {}
): Promise<string> {
  const doc = await generatePayslipPdfDoc(payslip, options);
  const fileName = buildPayslipFileName(payslip);
  doc.save(fileName);
  return fileName;
}

export function formatPhoneForWhatsApp(rawPhone?: string | null): string {
  let digits = (rawPhone || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (!digits.startsWith('224') && digits.length <= 9) {
    return `224${digits}`;
  }
  return digits;
}

export async function sendPayslipViaWhatsApp(
  payslip: PayslipRecordInput,
  options: PayslipPdfOptions = {}
): Promise<{
  success: boolean;
  mode: 'shared' | 'downloaded_and_opened';
  fileName: string;
  phoneUsed: string;
}> {
  const details = payslip.details || parseSalaireMetadata(payslip);
  const devise = options.devise || 'GNF';
  const companyName = options.company?.companyName || 'SIDIBE SERVICES';
  const doc = await generatePayslipPdfDoc(payslip, options);
  const fileName = buildPayslipFileName(payslip);

  const phoneUsed = formatPhoneForWhatsApp(options.overridePhone || payslip.utilisateur?.telephone);
  const employeeName = payslip.beneficiaire || payslip.utilisateur?.nom || 'Collaborateur';
  const fmt = (val: number) => `${formatIntPdf(val)} ${devise}`;

  const message =
    `Bonjour *${employeeName}*,\n\n` +
    `Veuillez trouver ci-joint votre *Bulletin de Paie* pour la période de *${details.periodLabel}* chez *${companyName}* (${payslip.pointDeVente?.nom || 'Boutique'}).\n\n` +
    `📄 *Réf :* BP-${String(payslip.id).padStart(5, '0')}\n` +
    `📅 *Période :* ${details.periodLabel}\n` +
    `💵 *Salaire de base :* ${fmt(details.salaireBase)}\n` +
    (details.prime > 0 ? `🎁 *Primes :* +${fmt(details.prime)}\n` : '') +
    (details.deductions > 0 ? `➖ *Retenues :* -${fmt(details.deductions)}\n` : '') +
    `✅ *Net payé :* ${fmt(details.montantNet)}\n` +
    `💳 *Mode :* ${formatModeLabel(payslip.modePaiement)}\n` +
    (details.notes ? `📝 *Note :* ${details.notes}\n` : '') +
    `\nMerci pour votre travail et votre engagement !`;

  const waUrl = phoneUsed
    ? `https://wa.me/${phoneUsed}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;

  // Tente le partage natif de fichier PDF (Mobile / PWA)
  try {
    const pdfBlob = doc.output('blob');
    const pdfFile = new File([pdfBlob], fileName, { type: 'application/pdf' });

    if (
      typeof navigator !== 'undefined' &&
      navigator.canShare &&
      navigator.canShare({ files: [pdfFile] })
    ) {
      await navigator.share({
        files: [pdfFile],
        title: `Bulletin de Paie - ${employeeName} (${details.periodLabel})`,
        text: message,
      });
      return { success: true, mode: 'shared', fileName, phoneUsed };
    }
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { success: false, mode: 'shared', fileName, phoneUsed };
    }
  }

  // Repli Desktop / Navigateur standard : télécharge le PDF + ouvre WhatsApp
  doc.save(fileName);
  if (typeof window !== 'undefined') {
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  }

  return { success: true, mode: 'downloaded_and_opened', fileName, phoneUsed };
}

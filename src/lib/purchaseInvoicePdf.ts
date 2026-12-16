// src/lib/purchaseInvoicePdf.ts
// Génération des factures fournisseur (achats) en PDF pour Sidibe Multi-Services.

import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { emitToast } from '@/contexts/ToastContext';
import { SIDIBE_LOGO_BASE64 } from './logoBase64';

export interface PurchaseInvoiceData {
  numeroFacture: string;
  referenceAchat: string;
  dateFacture: string;
  boutique: {
    nom: string;
    ville?: string;
    adresse?: string;
    telephone?: string;
    codeBoutique?: string;
  };
  fournisseur: {
    nom: string;
    telephone?: string;
    adresse?: string;
    ville?: string;
  };
  lignes: Array<{
    designation: string;
    quantite: number;
    prixUnitaire: number;
    totalLigne: number;
  }>;
  sousTotal: number;
  fraisTransport?: number;
  total: number;
  statut?: string;
  acheteurNom?: string;
}

function formatGNF(montant: number | string | null | undefined): string {
  const num = typeof montant === 'number' ? montant : parseFloat(String(montant || 0));
  if (isNaN(num)) return '0 GNF';
  return `${Math.round(num).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} GNF`;
}

/**
 * Construit le document PDF vectoriel d'une facture d'achat fournisseur.
 */
export function generatePurchaseInvoicePdfDoc(data: PurchaseInvoiceData): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;
  const usableWidth = pageWidth - marginX * 2;

  // Bandeau supérieur ambre / doré
  doc.setFillColor(217, 119, 6);
  doc.rect(marginX, 12, usableWidth, 2, 'F');

  let currentY = 20;

  // Logo et identité de l'entreprise
  try {
    doc.addImage(SIDIBE_LOGO_BASE64, 'JPEG', marginX, 15.5, 17, 17);
  } catch {
    // On continue sans logo si l'image n'est pas disponible.
  }

  const textStartX = marginX + 20;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text('SIDIBE', textStartX, currentY);

  const sidibeWidth = doc.getTextWidth('SIDIBE ');
  doc.setTextColor(217, 119, 6);
  doc.text('SERVICES', textStartX + sidibeWidth, currentY);

  currentY += 4.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text("Décoration d'Intérieur • Tapis de Luxe • Rideaux • Panneaux Muraux", textStartX, currentY);

  currentY += 4;
  doc.setTextColor(71, 85, 105);
  const boutiqueVille = data.boutique.ville || 'Guinée';
  const boutiqueAdresse = data.boutique.adresse ? `${data.boutique.adresse} • ` : '';
  doc.text(
    `Boutique : ${data.boutique.nom}${data.boutique.codeBoutique ? ` (${data.boutique.codeBoutique})` : ''} • ${boutiqueAdresse}${boutiqueVille}`,
    textStartX,
    currentY
  );

  currentY += 4;
  doc.text(`Tél : ${data.boutique.telephone || '+224 622 30 87 39'}`, textStartX, currentY);

  // Encadré d'identification de la facture (côté droit)
  const badgeWidth = 46;
  const badgeHeight = 7;
  const rightBoxX = pageWidth - marginX - badgeWidth;

  doc.setFillColor(254, 243, 199);
  doc.setDrawColor(253, 230, 138);
  doc.setTextColor(146, 64, 14);
  doc.roundedRect(rightBoxX, 16.5, badgeWidth, badgeHeight, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text("FACTURE D'ACHAT", rightBoxX + badgeWidth / 2, 21, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text(data.numeroFacture, pageWidth - marginX, 29.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  const dateStr = new Date(data.dateFacture).toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  doc.text(`Date : ${dateStr}`, pageWidth - marginX, 34.5, { align: 'right' });
  doc.text(`Réf. Achat : ${data.referenceAchat}`, pageWidth - marginX, 39, { align: 'right' });

  // Ligne de séparation
  currentY = 44;
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.line(marginX, currentY, pageWidth - marginX, currentY);

  // Cartouches fournisseur / boutique acheteuse
  currentY += 4;
  const colWidth = (usableWidth - 8) / 2;
  const boxHeight = 27;

  // Fournisseur
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(marginX, currentY, colWidth, boxHeight, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text('FOURNISSEUR', marginX + 4, currentY + 5);

  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(data.fournisseur.nom || 'Fournisseur comptant', marginX + 4, currentY + 10);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(`Tél : ${data.fournisseur.telephone || 'Non renseigné'}`, marginX + 4, currentY + 15);
  doc.text(`Ville : ${data.fournisseur.ville || boutiqueVille}`, marginX + 4, currentY + 19.5);
  doc.text(`Adresse : ${data.fournisseur.adresse || 'Non renseignée'}`, marginX + 4, currentY + 24);

  // Boutique acheteuse
  const boutiqueBoxX = marginX + colWidth + 8;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(boutiqueBoxX, currentY, colWidth, boxHeight, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text('ACHETÉ PAR (BOUTIQUE)', boutiqueBoxX + 4, currentY + 5);

  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(data.boutique.nom, boutiqueBoxX + 4, currentY + 10);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(`Ville : ${boutiqueVille}`, boutiqueBoxX + 4, currentY + 15);
  doc.text(`Adresse : ${data.boutique.adresse || 'Quartier Commercial'}`, boutiqueBoxX + 4, currentY + 19.5);
  doc.text(
    data.acheteurNom ? `Enregistré par : ${data.acheteurNom}` : `Contact : ${data.boutique.telephone || '+224 622 30 87 39'}`,
    boutiqueBoxX + 4,
    currentY + 24
  );

  // Tableau des articles
  const tableStartY = currentY + boxHeight + 6;
  const tableHead = [['Désignation Article', 'Qté', 'Prix Vente (U)', 'Total']];
  const tableBody = data.lignes.map((l) => [
    l.designation,
    String(l.quantite),
    formatGNF(l.prixUnitaire),
    formatGNF(l.totalLigne),
  ]);

  const runAutoTable = typeof autoTable === 'function' ? autoTable : (autoTable as unknown as { default: typeof autoTable }).default;
  runAutoTable(doc, {
    startY: tableStartY,
    margin: { left: marginX, right: marginX },
    head: tableHead,
    body: tableBody,
    theme: 'grid',
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.5,
      cellPadding: 3,
    },
    bodyStyles: {
      fontSize: 8.5,
      textColor: [51, 65, 85],
      cellPadding: 3,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: 106 },
      1: { cellWidth: 16, halign: 'center' },
      2: { cellWidth: 32, halign: 'right' },
      3: { cellWidth: 32, halign: 'right', fontStyle: 'bold', textColor: [15, 23, 42] },
    },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || tableStartY + 30;

  // Totaux
  const totalsWidth = 78;
  const totalsX = pageWidth - marginX - totalsWidth;
  let totY = finalY + 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('Sous-total articles :', totalsX, totY);
  doc.text(formatGNF(data.sousTotal), pageWidth - marginX, totY, { align: 'right' });

  const fraisTransport = Math.max(0, Math.round(data.fraisTransport || 0));
  if (fraisTransport > 0) {
    totY += 5;
    doc.text('Frais de transport :', totalsX, totY);
    doc.text(formatGNF(fraisTransport), pageWidth - marginX, totY, { align: 'right' });
  }

  totY += 4;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.4);
  doc.line(totalsX, totY, pageWidth - marginX, totY);

  totY += 6;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text("TOTAL ACHAT :", totalsX, totY);
  doc.setTextColor(217, 119, 6);
  doc.text(formatGNF(data.total), pageWidth - marginX, totY, { align: 'right' });

  // Pied de page
  const pageHeight = doc.internal.pageSize.getHeight();
  const footerY = Math.max(totY + 14, pageHeight - 32);

  doc.setDrawColor(203, 213, 225);
  doc.setLineDashPattern([1.5, 1.5], 0);
  doc.line(marginX, footerY, pageWidth - marginX, footerY);
  doc.setLineDashPattern([], 0);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    "Facture fournisseur générée automatiquement à la validation de l'achat.",
    pageWidth / 2,
    footerY + 5,
    { align: 'center' }
  );

  doc.setFillColor(255, 247, 237);
  doc.setDrawColor(254, 215, 170);
  doc.roundedRect(pageWidth / 2 - 52, footerY + 8, 104, 7, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(194, 65, 12);
  doc.text('Sidibe Multi-Services • Administration centrale', pageWidth / 2, footerY + 12.5, {
    align: 'center',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text(`Document émis le ${new Date().toLocaleDateString('fr-FR')} • Réf. ${data.referenceAchat}`, pageWidth / 2, footerY + 20, {
    align: 'center',
  });

  return doc;
}

/**
 * Télécharge la facture fournisseur au format PDF.
 */
export function downloadPurchaseInvoicePdf(data: PurchaseInvoiceData): void {
  const doc = generatePurchaseInvoicePdfDoc(data);
  const safeNumber = data.numeroFacture.replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `Facture_Achat_${safeNumber}.pdf`;
  doc.save(fileName);
  emitToast(`Facture ${fileName} téléchargée en PDF avec succès.`, 'success', 'PDF généré');
}

/**
 * Ouvre la facture fournisseur dans une fenêtre d'impression PDF.
 */
export function printPurchaseInvoicePdf(data: PurchaseInvoiceData): void {
  const doc = generatePurchaseInvoicePdfDoc(data);
  doc.autoPrint();
  const blobUrl = doc.output('bloburl');
  const printWindow = window.open(blobUrl, '_blank');

  if (!printWindow) {
    emitToast(
      'Veuillez autoriser les fenêtres pop-up pour imprimer la facture.',
      'warning',
      'Pop-up bloqué'
    );
  }
}

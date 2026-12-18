import { emitToast } from '@/contexts/ToastContext';
import { formatCurrency } from '@/lib/utils';

export interface DepenseReceiptData {
  id: number;
  categorie: string;
  motif: string;
  montant: number;
  modePaiement: string;
  beneficiaire?: string | null;
  dateDepense: string;
  pointDeVente: {
    nom: string;
    codeBoutique: string;
  };
  utilisateur?: {
    nom: string;
  } | null;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function printDepenseReceipt(d: DepenseReceiptData) {
  const win = window.open('', '_blank', 'width=700,height=700');
  if (!win) {
    emitToast(
      'Veuillez autoriser les fenêtres pop-up pour imprimer le reçu.',
      'warning',
      'Pop-up bloqué'
    );
    return;
  }

  const dateDepense = new Date(d.dateDepense).toLocaleString('fr-FR');
  const modePaiement = (d.modePaiement || 'ESPECES').replace('_', ' ');

  const html = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8"/>
<title>Reçu Dépense #${d.id}</title>
<style>
  body{font-family:Arial,sans-serif;margin:0;padding:24px;color:#111;background:#fff;}
  .header{text-align:center;border-bottom:2px solid #000;padding-bottom:12px;margin-bottom:16px;}
  .header h2{margin:0;font-size:18px;text-transform:uppercase;letter-spacing:1px;}
  .header p{margin:2px 0;font-size:11px;color:#555;}
  .title-box{background:#f3f4f6;border:1px solid #ccc;text-align:center;padding:8px;margin-bottom:16px;}
  .title-box h3{margin:0;font-size:14px;text-transform:uppercase;font-weight:900;}
  .title-box p{margin:4px 0 0;font-size:11px;color:#555;}
  .info-row{display:flex;justify-content:space-between;font-size:12px;margin-bottom:6px;padding-bottom:4px;border-bottom:1px dashed #eee;}
  .info-row span:first-child{color:#555;}
  .info-row span:last-child{font-weight:bold;}
  .amount-box{background:#fef2f2;border:2px solid #fca5a5;border-radius:8px;text-align:center;padding:16px;margin:16px 0;}
  .amount-box p{margin:0;font-size:11px;color:#991b1b;text-transform:uppercase;font-weight:bold;}
  .amount-box .amount{font-size:28px;font-weight:900;color:#dc2626;}
  .signatures{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:40px;text-align:center;font-size:11px;}
  .sig-line{border-top:1px solid #666;width:80%;margin:0 auto;margin-top:40px;}
  .footer{text-align:center;margin-top:24px;font-size:10px;color:#888;border-top:1px solid #eee;padding-top:10px;}
  @media print{body{padding:0;}}
</style>
</head>
<body>
<div class="header">
  <h2>ETS GFC</h2>
  <p>Commerce Général, Import-Export &amp; Services</p>
</div>
<div class="title-box">
  <h3>REÇU DE DÉPENSE / BON DE SORTIE DE CAISSE</h3>
  <p>N° ${d.id} — ${escapeHtml(d.pointDeVente.nom)} (${escapeHtml(d.pointDeVente.codeBoutique)})</p>
</div>
<div class="info-row"><span>Date :</span><span>${escapeHtml(dateDepense)}</span></div>
<div class="info-row"><span>Catégorie :</span><span>${escapeHtml(d.categorie)}</span></div>
<div class="info-row"><span>Motif / Description :</span><span>${escapeHtml(d.motif)}</span></div>
<div class="info-row"><span>Mode de paiement :</span><span>${escapeHtml(modePaiement)}</span></div>
${d.beneficiaire ? `<div class="info-row"><span>Bénéficiaire :</span><span>${escapeHtml(d.beneficiaire)}</span></div>` : ''}
${d.utilisateur ? `<div class="info-row"><span>Enregistré par :</span><span>${escapeHtml(d.utilisateur.nom)}</span></div>` : ''}
<div class="amount-box">
  <p>Montant de la dépense</p>
  <p class="amount">${escapeHtml(formatCurrency(d.montant))}</p>
</div>
<div class="signatures">
  <div>
    <p style="font-weight:bold">Responsable de Boutique</p>
    <div class="sig-line"></div>
    <p style="margin-top:4px">___________</p>
  </div>
  <div>
    <p style="font-weight:bold">Bénéficiaire / Signature</p>
    <div class="sig-line"></div>
    <p style="margin-top:4px">${escapeHtml(d.beneficiaire || '___________')}</p>
  </div>
</div>
<div class="footer">
  Imprimé le ${escapeHtml(new Date().toLocaleString('fr-FR'))} — ETS GFC v1.0 — Document d'archive officiel
</div>
<script>window.onload=()=>{window.print();setTimeout(()=>window.close(),1000);}</script>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
}

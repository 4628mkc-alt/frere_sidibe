'use client';

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeftRight,
  Plus,
  Search,
  Package,
  Trash2,
  CheckCircle,
  Clock,
  Store,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  ArrowRight,
  Filter,
  FileDown,
  AlertTriangle,
} from 'lucide-react';
import { formatCurrency } from '@/lib/utils';
import AnimatedModal from '@/components/AnimatedModal';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';

interface PointDeVente {
  id: number;
  nom: string;
  codeBoutique?: string;
  ville?: string;
  isMagasin?: boolean;
}

interface Variante {
  id: number;
  taille?: string;
  couleur?: string;
  reference?: string;
  prix: number;
  stocksParPoint?: Array<{ pointDeVenteId: number; quantite: number }>;
}

interface ProduitAvecVariantes {
  id: number;
  nom: string;
  imageUrl?: string;
  variantes: Variante[];
}

interface TransfertLigne {
  id: number;
  nomArticle: string;
  quantite: number;
  variante?: {
    id: number;
    taille?: string;
    couleur?: string;
    produit?: { id: number; nom: string; imageUrl?: string };
  };
}

interface Transfert {
  id: number;
  reference: string;
  dateTransfert: string;
  statut: string;
  notes?: string;
  pointOrigine: PointDeVente;
  pointDestination: PointDeVente;
  initiePar?: { id: number; nom: string; role: string };
  lignes: TransfertLigne[];
}

interface CartLigne {
  varianteId: number;
  produitNom: string;
  varianteInfo: string;
  nomArticle: string;
  quantite: number;
  stockDispo: number;
}

type ProductPick = {
  key: string;
  varianteId: number;
  produitNom: string;
  varianteInfo: string;
  nomArticle: string;
  stockDispo: number;
  selected: boolean;
  quantite: string;
};

export default function TransfertsPage() {
  const { user, isAdmin, isGerant, isMagasinier, activePointVenteId, hasPermission } = useAuth();
  const { showSuccess, showError, showWarning } = useToast();

  const [transferts, setTransferts] = useState<Transfert[]>([]);
  const [pointsDeVente, setPointsDeVente] = useState<PointDeVente[]>([]);
  const [produits, setProduits] = useState<ProduitAvecVariantes[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterPointVente, setFilterPointVente] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [transfertToDelete, setTransfertToDelete] = useState<Transfert | null>(null);
  const [deletingTransfert, setDeletingTransfert] = useState(false);

  const canDeleteTransfert = isAdmin || isGerant;

  const handleConfirmDeleteTransfert = async () => {
    if (!transfertToDelete) return;
    try {
      setDeletingTransfert(true);
      const res = await fetch(`/api/transferts?id=${transfertToDelete.id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (data.success) {
        showSuccess(data.message || 'Transfert supprimé avec succès.', 'Transfert supprimé');
        setTransferts((prev) => prev.filter((t) => t.id !== transfertToDelete.id));
        setTransfertToDelete(null);
      } else {
        showError(data.error || 'Erreur lors de la suppression du transfert.', 'Erreur');
      }
    } catch (err) {
      console.error(err);
      showError('Erreur réseau lors de la suppression du transfert.', 'Erreur réseau');
    } finally {
      setDeletingTransfert(false);
    }
  };

  // New transfer modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [origineId, setOrigineId] = useState('');
  const [destinationId, setDestinationId] = useState('');
  const [notes, setNotes] = useState('');
  const [cartLignes, setCartLignes] = useState<CartLigne[]>([]);
  const [produitSearch, setProduitSearch] = useState('');
  const [productPicks, setProductPicks] = useState<Record<string, ProductPick>>({});
  const [submitting, setSubmitting] = useState(false);

  const fetchData = async () => {
    try {
      setLoading(true);
      const params = filterPointVente ? `?pointVenteId=${filterPointVente}` : '';
      const res = await fetch(`/api/transferts${params}`);
      const json = await res.json();
      if (json.success) {
        setTransferts(json.transferts || []);
        setPointsDeVente(json.pointsDeVente || []);
        setProduits(json.produits || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [filterPointVente]);

  // Default origin to user's point de vente
  useEffect(() => {
    if (pointsDeVente.length > 0 && !origineId) {
      const myPdvId = user?.pointVenteId || activePointVenteId;
      if (myPdvId) {
        setOrigineId(String(myPdvId));
      } else {
        setOrigineId(String(pointsDeVente[0].id));
      }
    }
  }, [pointsDeVente, user]);

  const getStockDispo = (variante: Variante, pdvId: number) => {
    return variante.stocksParPoint?.find((s) => s.pointDeVenteId === pdvId)?.quantite ?? 0;
  };

  const toggleProductPick = (produit: ProduitAvecVariantes, variante: Variante) => {
    if (!origineId) return;
    const stockDispo = getStockDispo(variante, parseInt(origineId));
    const key = String(variante.id);
    const nomArticle = `${produit.nom} - ${variante.taille || ''} ${variante.couleur || ''}`.trim();
    setProductPicks((prev) => {
      const existing = prev[key];
      return {
        ...prev,
        [key]: existing
          ? {
              ...existing,
              selected: !existing.selected,
              stockDispo,
              quantite:
                stockDispo <= 0
                  ? '0'
                  : String(Math.min(stockDispo, Math.max(1, Math.floor(Number(existing.quantite) || 1)))),
            }
          : {
              key,
              varianteId: variante.id,
              produitNom: produit.nom,
              varianteInfo: `${variante.taille || ''} / ${variante.couleur || ''}`.trim(),
              nomArticle,
              stockDispo,
              selected: true,
              quantite: stockDispo <= 0 ? '0' : '1',
            },
      };
    });
  };

  const updateProductPickQty = (varianteId: number, value: string) => {
    const key = String(varianteId);
    setProductPicks((prev) => {
      const existing = prev[key];
      if (!existing) return prev;
      const max = Math.max(0, existing.stockDispo);
      if (max <= 0) {
        return { ...prev, [key]: { ...existing, quantite: '0' } };
      }
      const digits = value.replace(/[^\d]/g, '');
      if (digits === '') {
        return { ...prev, [key]: { ...existing, quantite: '' } };
      }
      const n = Math.floor(Number(digits));
      const clamped = Number.isFinite(n) ? Math.min(max, Math.max(1, n)) : 1;
      return { ...prev, [key]: { ...existing, quantite: String(clamped) } };
    });
  };

  const addSelectedProductsToCart = () => {
    const picks = Object.values(productPicks).filter((p) => p.selected);
    if (picks.length === 0) {
      showWarning('Sélectionnez au moins un produit à ajouter.');
      return;
    }

    let next = [...cartLignes];
    const validKeys: string[] = [];
    const invalidNames: string[] = [];
    let added = 0;

    for (const pick of picks) {
      const stock = Math.max(0, pick.stockDispo);
      let qty = 0;

      if (stock > 0) {
        const parsed = Math.floor(Number(pick.quantite));
        if (!Number.isFinite(parsed) || parsed < 1 || parsed > stock) {
          invalidNames.push(pick.produitNom);
          continue;
        }
        qty = parsed;
      } else {
        // Stock épuisé : la quantité doit rester à 0
        qty = 0;
      }

      const existing = next.find((l) => l.varianteId === pick.varianteId);
      if (existing) {
        const merged = existing.quantite + qty;
        if (stock > 0 && merged > stock) {
          invalidNames.push(pick.produitNom);
          continue;
        }
        next = next.map((l) =>
          l.varianteId === pick.varianteId
            ? { ...l, quantite: merged, stockDispo: stock }
            : l
        );
      } else {
        next.push({
          varianteId: pick.varianteId,
          produitNom: pick.produitNom,
          varianteInfo: pick.varianteInfo,
          nomArticle: pick.nomArticle,
          quantite: qty,
          stockDispo: stock,
        });
      }
      added++;
      validKeys.push(pick.key);
    }

    if (added > 0) {
      setCartLignes(next);
      setProductPicks((prev) => {
        const updated = { ...prev };
        for (const key of validKeys) {
          if (!updated[key]) continue;
          updated[key] = {
            ...updated[key],
            selected: false,
            quantite: updated[key].stockDispo <= 0 ? '0' : '1',
          };
        }
        return updated;
      });
      showSuccess(`${added} produit(s) ajouté(s) au transfert.`, 'Sélection ajoutée');
    }
    if (invalidNames.length > 0) {
      showWarning(
        `Quantité invalide pour : ${invalidNames.join(', ')}. Saisissez une quantité entre 1 et le stock disponible.`,
        'Quantité invalide'
      );
    }
  };

  const updateQte = (varianteId: number, delta: number) => {
    setCartLignes((prev) =>
      prev
        .map((l) => {
          if (l.varianteId === varianteId) {
            if (l.stockDispo <= 0) return { ...l, quantite: 0 };
            const newQty = Math.min(l.stockDispo, l.quantite + delta);
            return newQty > 0 ? { ...l, quantite: newQty } : null;
          }
          return l;
        })
        .filter(Boolean) as CartLigne[]
    );
  };

  const setQte = (varianteId: number, value: string) => {
    const raw = value.replace(/[^\d]/g, '');
    setCartLignes((prev) =>
      prev.map((l) => {
        if (l.varianteId !== varianteId) return l;
        if (l.stockDispo <= 0) return { ...l, quantite: 0 };
        if (raw === '') return { ...l, quantite: 0 };
        const n = Math.floor(Number(raw));
        if (!Number.isFinite(n)) return l;
        return { ...l, quantite: Math.min(l.stockDispo, Math.max(0, n)) };
      })
    );
  };

  const normalizeQte = (varianteId: number) => {
    setCartLignes((prev) =>
      prev.map((l) => {
        if (l.varianteId !== varianteId) return l;
        if (l.stockDispo <= 0) return { ...l, quantite: 0 };
        const n = Math.floor(Number(l.quantite) || 0);
        return { ...l, quantite: Math.min(l.stockDispo, Math.max(1, n)) };
      })
    );
  };

  const handleSubmitTransfert = async () => {
    if (!origineId || !destinationId || cartLignes.length === 0) {
      showWarning('Veuillez renseigner les boutiques et au moins un article.');
      return;
    }
    if (origineId === destinationId) {
      showWarning('La source et la destination doivent être différentes.');
      return;
    }
    const invalidLine = cartLignes.find((l) => {
      if (l.stockDispo <= 0) return l.quantite !== 0;
      return !Number.isInteger(l.quantite) || l.quantite < 1 || l.quantite > l.stockDispo;
    });
    if (invalidLine) {
      showWarning(
        invalidLine.stockDispo <= 0
          ? `${invalidLine.produitNom} : stock épuisé, la quantité doit être 0.`
          : `${invalidLine.produitNom} : la quantité doit être comprise entre 1 et ${invalidLine.stockDispo}.`
      );
      return;
    }
    try {
      setSubmitting(true);
      const res = await fetch('/api/transferts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pointOrigineId: origineId,
          pointDestinationId: destinationId,
          notes,
          initieParId: user?.id,
          lignes: cartLignes.map((l) => ({
            varianteId: l.varianteId,
            nomArticle: l.nomArticle,
            quantite: l.quantite,
          })),
        }),
      });
      let json: { success?: boolean; error?: string } = {};
      try {
        json = await res.json();
      } catch {
        json = { success: false, error: 'Réponse serveur invalide ou délai d\'attente dépassé' };
      }
      if (json.success) {
        setIsModalOpen(false);
        setCartLignes([]);
        setNotes('');
        setDestinationId('');
        fetchData();
        showSuccess('Le transfert de stock a été enregistré.', 'Transfert effectué');
      } else {
        showError(json.error || 'Erreur lors du transfert', 'Erreur transfert');
      }
    } catch (err) {
      console.error(err);
      showError('Erreur réseau', 'Erreur réseau');
    } finally {
      setSubmitting(false);
    }
  };

  const printTransfertPDF = (t: Transfert) => {
    const win = window.open('', '_blank', 'width=700,height=900');
    if (!win) return;
    const html = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8"/>
<title>Reçu Transfert ${t.reference}</title>
<style>
  body{font-family:Arial,sans-serif;margin:0;padding:24px;color:#111;background:#fff;}
  .header{text-align:center;border-bottom:2px solid #000;padding-bottom:12px;margin-bottom:16px;}
  .header h2{margin:0;font-size:18px;text-transform:uppercase;letter-spacing:1px;}
  .header p{margin:2px 0;font-size:11px;color:#555;}
  .title-box{background:#f3f4f6;border:1px solid #ccc;text-align:center;padding:8px;margin-bottom:16px;}
  .title-box h3{margin:0;font-size:14px;text-transform:uppercase;font-weight:900;}
  .title-box p{margin:2px 0;font-size:11px;font-family:monospace;font-weight:bold;}
  .info-row{display:flex;justify-content:space-between;font-size:11px;margin-bottom:4px;}
  .info-row span:first-child{color:#555;}
  .info-row span:last-child{font-weight:bold;}
  .section{border-bottom:1px solid #ddd;padding-bottom:10px;margin-bottom:10px;}
  table{width:100%;border-collapse:collapse;font-size:11px;margin-top:10px;}
  th{background:#f3f4f6;border:1px solid #ccc;padding:6px 8px;text-align:left;text-transform:uppercase;font-size:10px;}
  td{border:1px solid #ddd;padding:6px 8px;}
  .total-row td{font-weight:bold;background:#f9fafb;}
  .route-box{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:bold;margin:12px 0;justify-content:center;}
  .arrow{font-size:18px;color:#d97706;}
  .signatures{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:40px;text-align:center;font-size:11px;}
  .sig-line{border-top:1px solid #666;width:80%;margin:0 auto;margin-top:40px;}
  .badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:10px;font-weight:bold;text-transform:uppercase;}
  .badge-green{background:#dcfce7;border:1px solid #86efac;color:#166534;}
  .badge-yellow{background:#fef9c3;border:1px solid #fde047;color:#854d0e;}
  .footer{text-align:center;margin-top:24px;font-size:10px;color:#888;border-top:1px solid #eee;padding-top:10px;}
  @media print{body{padding:0;} button{display:none;}}
</style>
</head>
<body>
<div class="header">
  <h2>ETS GFC</h2>
  <p>Commerce Général, Import-Export &amp; Services</p>
  <p>Système Multi-Points de Vente</p>
</div>
<div class="title-box">
  <h3>BON DE TRANSFERT DE STOCK</h3>
  <p>Réf: ${t.reference}</p>
</div>
<div class="section">
  <div class="route-box">
    <span>${t.pointOrigine.nom} (${t.pointOrigine.codeBoutique})</span>
    <span class="arrow">➜</span>
    <span>${t.pointDestination.nom} (${t.pointDestination.codeBoutique})</span>
  </div>
  <div class="info-row"><span>Date du transfert :</span><span>${new Date(t.dateTransfert).toLocaleString('fr-FR')}</span></div>
  <div class="info-row"><span>Initié par :</span><span>${t.initiePar?.nom || 'N/A'}</span></div>
  <div class="info-row"><span>Statut :</span><span>${t.statut}</span></div>
  ${t.notes ? `<div class="info-row"><span>Notes :</span><span>${t.notes}</span></div>` : ''}
</div>
<table>
  <thead>
    <tr>
      <th>#</th>
      <th>Article</th>
      <th>Variante</th>
      <th style="text-align:center">Quantité</th>
    </tr>
  </thead>
  <tbody>
    ${t.lignes.map((l, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${l.variante?.produit?.nom || l.nomArticle}</td>
      <td>${l.variante?.taille || ''} ${l.variante?.couleur || ''}</td>
      <td style="text-align:center;font-weight:bold">${l.quantite}</td>
    </tr>`).join('')}
    <tr class="total-row">
      <td colspan="3" style="text-align:right">TOTAL ARTICLES TRANSFÉRÉS :</td>
      <td style="text-align:center">${t.lignes.reduce((s, l) => s + l.quantite, 0)}</td>
    </tr>
  </tbody>
</table>
<div class="signatures">
  <div>
    <p style="font-weight:bold">Expéditeur (${t.pointOrigine.nom})</p>
    <div class="sig-line"></div>
    <p style="margin-top:4px">${t.initiePar?.nom || '___________'}</p>
  </div>
  <div>
    <p style="font-weight:bold">Réceptionnaire (${t.pointDestination.nom})</p>
    <div class="sig-line"></div>
    <p style="margin-top:4px">___________</p>
  </div>
</div>
<div class="footer">
  Imprimé le ${new Date().toLocaleString('fr-FR')} — ETSGFC v1.0 — Document d'archive officiel
</div>
<script>window.onload=()=>{window.print();setTimeout(()=>window.close(),1000);}</script>
</body>
</html>`;
    win.document.write(html);
    win.document.close();
  };

  const visibleTransferts = isMagasinier
    ? transferts.filter(
        (t) => t.pointOrigine?.id === user?.pointVenteId && t.initiePar?.id === user?.id
      )
    : transferts;

  const filtered = visibleTransferts.filter(
    (t) =>
      t.reference.toLowerCase().includes(searchTerm.toLowerCase()) ||
      t.pointOrigine.nom.toLowerCase().includes(searchTerm.toLowerCase()) ||
      t.pointDestination.nom.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const filteredProduits = produits.filter((p) =>
    p.nom.toLowerCase().includes(produitSearch.toLowerCase())
  );

  const statutBadge = (statut: string) => {
    const map: Record<string, { bg: string; text: string; label: string }> = {
      EN_ATTENTE: { bg: 'bg-amber-500/15 border-amber-500/30', text: 'text-amber-400', label: 'En Attente' },
      EXPEDIE: { bg: 'bg-sky-500/15 border-sky-500/30', text: 'text-sky-400', label: 'Expédié' },
      VALIDE: { bg: 'bg-emerald-500/15 border-emerald-500/30', text: 'text-emerald-400', label: 'Validé' },
      REFUSE: { bg: 'bg-rose-500/15 border-rose-500/30', text: 'text-rose-400', label: 'Refusé' },
    };
    const s = map[statut] || map['EN_ATTENTE'];
    return (
      <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${s.bg} ${s.text}`}>
        {s.label}
      </span>
    );
  };

  if (!hasPermission('transfers')) {
    return (
      <div className="glass-panel p-8 rounded-3xl border border-rose-500/30 text-center space-y-2">
        <h1 className="text-xl font-black text-white">Accès réservé</h1>
        <p className="text-sm text-slate-400">
          Vous n&apos;avez pas le droit d&apos;effectuer des transferts de stock. Demandez à l&apos;administrateur de vous accorder l&apos;accès.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-white flex items-center gap-3">
            <span className="p-2 rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
              <ArrowLeftRight className="w-6 h-6" />
            </span>
            Transferts Inter-Boutiques
          </h1>
          <p className="text-slate-400 text-sm mt-1">
            Transférer des stocks d&apos;une boutique à une autre avec traçabilité complète.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={fetchData}
            className="p-3 rounded-2xl bg-slate-900 border border-slate-700 text-slate-300 hover:text-white"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <motion.button
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.97 }}
            onClick={() => setIsModalOpen(true)}
            className="btn-gold px-5 py-3 rounded-2xl flex items-center gap-2 text-sm font-bold shadow-lg"
          >
            <Plus className="w-4 h-4" />
            Nouveau Transfert
          </motion.button>
        </div>
      </div>

      {/* Filters */}
      <div className="glass-panel p-4 rounded-2xl border border-slate-800 flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="Rechercher par référence ou boutique..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
          />
        </div>
        {isMagasinier ? (
          <div className="px-3 py-2.5 rounded-xl bg-sky-500/10 border border-sky-500/30 text-xs font-bold text-sky-300">
            Transferts effectués depuis mon magasin
          </div>
        ) : (
          <div className="relative">
            <Filter className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-amber-400 pointer-events-none" />
            <select
              value={filterPointVente}
              onChange={(e) => setFilterPointVente(e.target.value)}
              className="pl-9 pr-8 py-2.5 rounded-xl bg-slate-900 border border-amber-500/30 text-xs font-bold text-amber-300 focus:outline-none cursor-pointer"
            >
              <option value="">Toutes les Boutiques</option>
              {pointsDeVente.map((pdv) => (
                <option key={pdv.id} value={pdv.id}>
                  {pdv.nom}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Transferts List */}
      <div className="space-y-3">
        {loading ? (
          <div className="glass-panel rounded-3xl p-12 text-center text-slate-500 border border-slate-800">
            Chargement des transferts...
          </div>
        ) : filtered.length === 0 ? (
          <div className="glass-panel rounded-3xl p-12 text-center text-slate-500 border border-slate-800">
            <ArrowLeftRight className="w-12 h-12 mx-auto mb-3 opacity-20" />
            <p>Aucun transfert trouvé.</p>
          </div>
        ) : (
          filtered.map((t) => (
            <motion.div
              key={t.id}
              layout
              className="glass-panel rounded-2xl border border-slate-800 overflow-hidden"
            >
              {/* Row Header */}
              <div
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer hover:bg-slate-800/20"
                onClick={() => setExpandedId(expandedId === t.id ? null : t.id)}
              >
                <div className="flex items-center gap-4 flex-1 min-w-0">
                  <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex-shrink-0">
                    <ArrowLeftRight className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-mono text-amber-400 font-bold">{t.reference}</span>
                      {statutBadge(t.statut)}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-300 mt-1 flex-wrap">
                      <span className="font-semibold text-white">{t.pointOrigine.nom}</span>
                      <ArrowRight className="w-3 h-3 text-amber-400 flex-shrink-0" />
                      <span className="font-semibold text-white">{t.pointDestination.nom}</span>
                      <span className="text-slate-500">•</span>
                      <span className="text-slate-400">
                        {new Date(t.dateTransfert).toLocaleDateString('fr-FR')}
                      </span>
                      <span className="text-slate-500">•</span>
                      <span className="text-slate-400">{t.lignes.length} article(s)</span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  {t.initiePar && (
                    <span className="text-xs text-slate-500 hidden sm:inline">par {t.initiePar.nom}</span>
                  )}
                  <button
                    onClick={(e) => { e.stopPropagation(); printTransfertPDF(t); }}
                    title="Télécharger le reçu PDF"
                    className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 hover:bg-amber-500/20 transition-colors"
                  >
                    <FileDown className="w-4 h-4" />
                  </button>
                  {canDeleteTransfert && (
                    <button
                      onClick={(e) => { e.stopPropagation(); setTransfertToDelete(t); }}
                      title="Supprimer ce transfert et restaurer le stock"
                      className="p-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 hover:bg-rose-500/20 hover:border-rose-500/50 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                  {expandedId === t.id ? (
                    <ChevronUp className="w-4 h-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  )}
                </div>
              </div>

              {/* Expanded Details */}
              <AnimatePresence>
                {expandedId === t.id && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="border-t border-slate-800 p-4 space-y-3"
                  >
                    {t.notes && (
                      <p className="text-xs text-slate-400 italic"> {t.notes}</p>
                    )}
                    <div className="space-y-2">
                      {t.lignes.map((l) => (
                        <div
                          key={l.id}
                          className="flex items-center justify-between p-3 rounded-xl bg-slate-900/80 border border-slate-800 text-xs"
                        >
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-500 flex-shrink-0">
                              <Package className="w-3.5 h-3.5" />
                            </div>
                            <div>
                              <p className="font-semibold text-white">{l.nomArticle}</p>
                              {l.variante && (
                                <p className="text-slate-500 text-[11px]">
                                  {l.variante.taille} / {l.variante.couleur}
                                </p>
                              )}
                            </div>
                          </div>
                          <span className="font-black text-amber-400 text-sm">{l.quantite} u.</span>
                        </div>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          ))
        )}
      </div>

      {/* MODAL: NEW TRANSFER */}
      <AnimatedModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Nouveau Transfert de Stock"
        subtitle="Déplacer des articles entre boutiques"
      >
        <div className="space-y-5">
          {/* Source & Destination */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-amber-400 uppercase tracking-wider block mb-2 flex items-center gap-1.5">
                <Store className="w-3.5 h-3.5" />
                Boutique Source (Expéditeur)
              </label>
              {isMagasinier ? (
                <div className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white flex items-center gap-2">
                  <Store className="w-4 h-4 text-amber-400" />
                  <span className="font-bold">
                    {pointsDeVente.find((p) => String(p.id) === origineId)?.nom ||
                      user?.pointVenteNom ||
                      'Mon Magasin'}
                  </span>
                  <input type="hidden" value={origineId} readOnly />
                </div>
              ) : (
                <select
                  value={origineId}
                  onChange={(e) => {
                    setOrigineId(e.target.value);
                    setCartLignes([]);
                    setProductPicks({});
                  }}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white focus:outline-none focus:border-amber-400"
                >
                  <option value="">-- Choisir source --</option>
                  {pointsDeVente.map((pdv) => (
                    <option key={pdv.id} value={pdv.id}>
                      {pdv.nom} {pdv.ville ? `(${pdv.ville})` : ''}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label className="text-xs font-bold text-sky-400 uppercase tracking-wider block mb-2 flex items-center gap-1.5">
                <Store className="w-3.5 h-3.5" />
                Boutique Destination (Récepteur)
              </label>
              <select
                value={destinationId}
                onChange={(e) => setDestinationId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white focus:outline-none focus:border-sky-400"
              >
                <option value="">-- Choisir destination --</option>
                {pointsDeVente
                  .filter((p) => String(p.id) !== origineId && (!isMagasinier || !p.isMagasin))
                  .map((pdv) => (
                    <option key={pdv.id} value={pdv.id}>
                      {pdv.nom} {pdv.ville ? `(${pdv.ville})` : ''}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          {/* Product search & add */}
          {origineId && (
            <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-3">
              <p className="text-xs font-bold text-amber-400 uppercase tracking-wider">
                Sélectionner les articles à transférer :
              </p>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  placeholder="Rechercher un produit..."
                  value={produitSearch}
                  onChange={(e) => setProduitSearch(e.target.value)}
                  className="w-full pl-9 pr-4 py-2 rounded-xl bg-slate-800 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
                />
              </div>
              <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                {filteredProduits.slice(0, 30).map((p) =>
                  p.variantes.map((v) => {
                    const dispo = Math.max(0, getStockDispo(v, parseInt(origineId)));
                    const pick = productPicks[String(v.id)];
                    const selected = !!pick?.selected;
                    return (
                      <div
                        key={v.id}
                        className={`w-full px-3 py-2 rounded-xl border text-xs flex items-center justify-between gap-2 transition-all ${
                          selected
                            ? 'bg-amber-500/10 border-amber-400/50'
                            : dispo > 0
                              ? 'bg-slate-800/80 border-slate-700 hover:border-amber-400/40'
                              : 'bg-slate-800/50 border-slate-700 hover:border-amber-400/40'
                        }`}
                      >
                        <label className="flex items-center gap-2 flex-1 min-w-0 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() => toggleProductPick(p, v)}
                            className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 text-amber-500 focus:ring-amber-500/30"
                          />
                          <div className="min-w-0">
                            <span className="font-semibold text-white truncate">{p.nom}</span>
                            <span className="text-slate-400 ml-1.5">{v.taille} / {v.couleur}</span>
                          </div>
                        </label>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          <input
                            type="number"
                            min={dispo <= 0 ? 0 : 1}
                            max={dispo}
                            disabled={!selected}
                            readOnly={dispo <= 0}
                            value={pick?.quantite ?? (dispo <= 0 ? '0' : '1')}
                            onChange={(e) => updateProductPickQty(v.id, e.target.value)}
                            onClick={(e) => e.stopPropagation()}
                            className="w-16 px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 text-white text-[11px] text-center disabled:opacity-40"
                            title={dispo <= 0 ? 'Stock épuisé : quantité bloquée à 0' : `Quantité à transférer (max ${dispo})`}
                          />
                          <span className={`font-bold min-w-[52px] text-right ${dispo <= 5 ? 'text-amber-400' : 'text-emerald-400'}`}>
                            {dispo} dispo
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <p className="text-[11px] text-slate-400">
                  {Object.values(productPicks).filter((x) => x.selected).length} produit(s) sélectionné(s)
                </p>
                <button
                  type="button"
                  onClick={addSelectedProductsToCart}
                  className="px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25 text-[11px] font-bold"
                >
                  Ajouter la sélection au transfert
                </button>
              </div>
            </div>
          )}

          {/* Cart */}
          {cartLignes.length > 0 && (
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-2">
              <p className="text-xs font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                <Package className="w-3.5 h-3.5" />
                Articles à transférer ({cartLignes.length}) :
              </p>
              {cartLignes.map((l) => (
                <div
                  key={l.varianteId}
                  className="flex items-center justify-between p-2.5 rounded-xl bg-slate-900/90 border border-slate-800 text-xs"
                >
                  <div>
                    <p className="font-semibold text-white">{l.produitNom}</p>
                    <p className="text-slate-400">
                      {l.varianteInfo} • stock actuel : {l.stockDispo}
                    </p>
                    {l.stockDispo <= 0 && (
                      <p className="text-amber-400/80 mt-0.5">
                        Stock épuisé : quantité bloquée à 0
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {l.stockDispo > 0 && (
                      <button
                        onClick={() => updateQte(l.varianteId, -1)}
                        className="w-6 h-6 rounded-lg bg-slate-800 border border-slate-700 text-white flex items-center justify-center hover:bg-slate-700"
                      >
                        -
                      </button>
                    )}
                    <input
                      type="text"
                      inputMode="numeric"
                      min={l.stockDispo <= 0 ? 0 : 1}
                      max={Math.max(0, l.stockDispo)}
                      disabled={l.stockDispo <= 0}
                      value={l.stockDispo <= 0 ? '0' : (l.quantite === 0 ? '' : l.quantite)}
                      onChange={(e) => setQte(l.varianteId, e.target.value)}
                      onBlur={() => normalizeQte(l.varianteId)}
                      className="w-14 px-1 py-1 rounded-lg bg-slate-950 border border-slate-700 text-amber-400 font-black text-center text-xs focus:outline-none focus:border-amber-400 disabled:opacity-60"
                    />
                    {l.stockDispo > 0 && (
                      <button
                        onClick={() => updateQte(l.varianteId, 1)}
                        disabled={l.quantite >= l.stockDispo}
                        className="w-6 h-6 rounded-lg bg-slate-800 border border-slate-700 text-white flex items-center justify-center hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        +
                      </button>
                    )}
                    <button
                      onClick={() => setCartLignes((prev) => prev.filter((x) => x.varianteId !== l.varianteId))}
                      className="p-1 rounded-lg text-rose-400 hover:bg-rose-500/10"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Notes */}
          <div>
            <label className="text-xs font-semibold text-slate-300 block mb-1.5">
              Notes / Motif du transfert (Facultatif) :
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex: Réappro urgente pour commande client..."
              className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400 resize-none"
            />
          </div>

          {/* Recap */}
          {origineId && destinationId && (
            <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 text-slate-300">
                <Store className="w-4 h-4 text-amber-400" />
                <span className="font-bold text-white">
                  {pointsDeVente.find((p) => String(p.id) === origineId)?.nom}
                </span>
                <ArrowRight className="w-3 h-3 text-amber-400" />
                <span className="font-bold text-white">
                  {pointsDeVente.find((p) => String(p.id) === destinationId)?.nom}
                </span>
              </div>
              <span className="font-black text-amber-400">{cartLignes.length} article(s)</span>
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-800">
            <button
              onClick={() => setIsModalOpen(false)}
              className="px-5 py-2.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white text-xs font-semibold"
            >
              Annuler
            </button>
            <motion.button
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.97 }}
              disabled={submitting || cartLignes.length === 0 || !origineId || !destinationId}
              onClick={handleSubmitTransfert}
              className="btn-gold px-6 py-2.5 rounded-xl text-xs font-black shadow-lg flex items-center gap-2 disabled:opacity-50"
            >
              {submitting ? (
                <span>Transfert en cours...</span>
              ) : (
                <>
                  <CheckCircle className="w-4 h-4" />
                  <span>Valider le Transfert</span>
                </>
              )}
            </motion.button>
          </div>
        </div>
      </AnimatedModal>

      {/* MODAL CONFIRMATION SUPPRESSION TRANSFERT */}
      <AnimatedModal
        isOpen={Boolean(transfertToDelete)}
        onClose={() => !deletingTransfert && setTransfertToDelete(null)}
        title="Supprimer le Transfert de Stock"
        subtitle={`Réf: ${transfertToDelete?.reference || ''}`}
      >
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-3 text-rose-300 text-sm">
            <AlertTriangle className="w-5 h-5 text-rose-400 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-white">Attention : Annulation du transfert</p>
              <p className="text-xs text-rose-200/90 mt-1">
                Êtes-vous sûr de vouloir supprimer définitivement le transfert{' '}
                <strong className="text-white font-mono">{transfertToDelete?.reference}</strong> ?
              </p>
              <ul className="text-xs text-slate-300 list-disc list-inside mt-2 space-y-1">
                <li>Origine : <strong>{transfertToDelete?.pointOrigine.nom}</strong></li>
                <li>Destination : <strong>{transfertToDelete?.pointDestination.nom}</strong></li>
                <li>Nombre d&apos;articles : <strong>{transfertToDelete?.lignes.length} article(s)</strong></li>
                <li className="text-emerald-400 font-medium">Les stocks transférés seront automatiquement réintégrés dans la boutique d&apos;origine ({transfertToDelete?.pointOrigine.nom}) et déduits de la boutique de destination.</li>
              </ul>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
            <button
              type="button"
              disabled={deletingTransfert}
              onClick={() => setTransfertToDelete(null)}
              className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition-colors disabled:opacity-50"
            >
              Annuler
            </button>
            <button
              type="button"
              disabled={deletingTransfert}
              onClick={handleConfirmDeleteTransfert}
              className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black shadow-lg shadow-rose-600/30 flex items-center gap-2 transition-all disabled:opacity-50"
            >
              <Trash2 className="w-4 h-4" />
              {deletingTransfert ? 'Suppression en cours...' : 'Oui, supprimer le transfert'}
            </button>
          </div>
        </div>
      </AnimatedModal>
    </div>
  );
}

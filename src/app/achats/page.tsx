'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Truck,
  Plus,
  Search,
  Package,
  Trash2,
  CheckCircle,
  RefreshCw,
  Filter,
  ChevronDown,
  ChevronUp,
  Store,
  User,
  Phone,
  MapPin,
  DollarSign,
  X,
  FileText,
  Download,
  Printer,
  AlertTriangle,
} from 'lucide-react';
import { formatCurrency } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { useRecentValues } from '@/hooks/useRecentValues';
import { useToast } from '@/contexts/ToastContext';
import {
  downloadPurchaseInvoicePdf,
  printPurchaseInvoicePdf,
  type PurchaseInvoiceData,
} from '@/lib/purchaseInvoicePdf';
import { clearDraft, fetchWithTimeout, loadDraft, saveDraft } from '@/lib/draftStorage';

interface PointDeVente {
  id: number;
  nom: string;
  codeBoutique: string;
  ville?: string;
}

interface Fournisseur {
  id: number;
  nom: string;
  telephone?: string;
  adresse?: string;
  ville?: string;
}

interface Variante {
  id: number;
  taille?: string;
  couleur?: string;
  reference?: string;
  prix: number;
  coutAchat: number;
  stocksParPoint?: Array<{ pointDeVenteId: number; quantite: number }>;
}

interface ProduitAvecVariantes {
  id: number;
  nom: string;
  boutiqueIds?: number[];
  variantes: Variante[];
}

interface AchatLigne {
  id: number;
  produitNom?: string;
  quantite: number;
  prixUnitaire: number;
  totalLigne: number;
  variante?: {
    id: number;
    taille?: string;
    couleur?: string;
    produit?: { id: number; nom: string };
  };
}

interface FactureAchatLigne {
  id: number;
  description?: string;
  quantite: number;
  prixUnitaire: number;
  totalLigne: number;
}

interface FactureAchat {
  id: number;
  numeroFacture: string;
  dateFacture: string;
  totalFacture: number;
  sousTotal: number;
  statut: string;
  lignes?: FactureAchatLigne[];
}

interface Achat {
  id: number;
  reference?: string;
  dateAchat: string;
  fournisseurNom?: string;
  telephone?: string;
  adresse?: string;
  totalAchat: number;
  statut: string;
  pointDeVente?: PointDeVente;
  utilisateur?: { id: number; nom: string };
  facture?: FactureAchat | null;
  lignes: AchatLigne[];
}

interface CartLigne {
  varianteId?: number;
  produitNom: string;
  varianteInfo: string;
  quantite: number;
  prixUnitaireGros: number;
  prixVenteDetail: number;
}

interface CatalogPickDraft {
  key: string;
  varianteId: number;
  produitId: number;
  produitNom: string;
  varianteInfo: string;
  selected: boolean;
  quantite: string;
  prixGros: string;
  prixDetail: string;
}

interface AchatDraft {
  selectedFournisseur: string;
  fournisseurNom: string;
  fournisseurTelephone: string;
  fournisseurAdresse: string;
  fournisseurVille: string;
  pointDeVenteId: string;
  fraisTransport: string;
  cartLignes: CartLigne[];
  catalogPicks: Record<string, CatalogPickDraft>;
  ajoutMode: 'catalogue' | 'manuel';
  produitSearch: string;
  manualNom: string;
  manualQte: string;
  manualPrixGros: string;
  manualPrixDetail: string;
}

export default function AchatsPage() {
  const { user, isAdmin, isGerant, activePointVenteId } = useAuth();
  const { showSuccess, showError, showWarning } = useToast();

  const [achats, setAchats] = useState<Achat[]>([]);
  const [pointsDeVente, setPointsDeVente] = useState<PointDeVente[]>([]);
  const [fournisseurs, setFournisseurs] = useState<Fournisseur[]>([]);
  const [produits, setProduits] = useState<ProduitAvecVariantes[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterPointVente, setFilterPointVente] = useState('');
  const [expandedId, setExpandedId] = useState<number | null>(null);

  // Suppression d'un achat / facture fournisseur
  const [achatToDelete, setAchatToDelete] = useState<Achat | null>(null);
  const [deletingAchat, setDeletingAchat] = useState(false);

  // New achat modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedFournisseur, setSelectedFournisseur] = useState('');
  const [fournisseurNom, setFournisseurNom] = useState('');
  const [fournisseurTelephone, setFournisseurTelephone] = useState('');
  const [fournisseurAdresse, setFournisseurAdresse] = useState('');
  const [fournisseurVille, setFournisseurVille] = useState('');
  const [pointDeVenteId, setPointDeVenteId] = useState('');
  const [fraisTransport, setFraisTransport] = useState('');
  const [cartLignes, setCartLignes] = useState<CartLigne[]>([]);
  const [produitSearch, setProduitSearch] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Mode d'ajout d'article : 'catalogue' (anciens produits) ou 'manuel' (nouveau produit)
  const [ajoutMode, setAjoutMode] = useState<'catalogue' | 'manuel'>('catalogue');

  // Sélection multiple produits existants (Catalogue)
  type CatalogPick = {
    key: string; varianteId: number; produitId: number; produitNom: string; varianteInfo: string;
    selected: boolean; quantite: string; prixGros: string; prixDetail: string;
  };
  const [catalogPicks, setCatalogPicks] = useState<Record<string, CatalogPick>>({});

  const toggleCatalogPick = (p: ProduitAvecVariantes, v: Variante) => {
    const key = String(v.id);
    setCatalogPicks((prev) => {
      const existing = prev[key];
      if (existing) return { ...prev, [key]: { ...existing, selected: !existing.selected } };
      return { ...prev, [key]: { key, varianteId: v.id, produitId: p.id, produitNom: p.nom, varianteInfo: `${v.taille || 'Standard'} / ${v.couleur || 'Classique'}`.trim(), selected: true, quantite: '1', prixGros: String(v.coutAchat ?? ''), prixDetail: String(v.prix ?? '') } };
    });
  };

  const updateCatalogPick = (key: string, field: 'quantite' | 'prixGros' | 'prixDetail' | 'selected', value: string | boolean) => {
    setCatalogPicks((prev) => { const cur = prev[key]; if (!cur) return prev; return { ...prev, [key]: { ...cur, [field]: value } }; });
  };

  const addSelectedCatalogProducts = () => {
    const selected = Object.values(catalogPicks).filter((x) => x.selected);
    if (selected.length === 0) { showWarning('Sélectionnez au moins un produit dans la liste.'); return; }
    const invalid = selected.find((x) => {
      const q = parseFloat(String(x.quantite).replace(',', '.'));
      const pg = parseFloat(String(x.prixGros).replace(',', '.'));
      return isNaN(q) || q <= 0 || isNaN(pg) || pg < 0;
    });
    if (invalid) { showWarning(`Vérifiez la quantité/prix pour "${invalid.produitNom}".`); return; }
    setCartLignes((prev) => {
      let next = [...prev];
      for (const item of selected) {
        const qte = parseFloat(String(item.quantite).replace(',', '.'));
        const prixGros = parseFloat(String(item.prixGros).replace(',', '.'));
        const prixDetail = parseFloat(String(item.prixDetail).replace(',', '.')) || 0;
        const existingIdx = next.findIndex((l) => l.varianteId === item.varianteId);
        if (existingIdx >= 0) {
          const ex = next[existingIdx];
          next[existingIdx] = { ...ex, quantite: ex.quantite + qte, prixUnitaireGros: prixGros, prixVenteDetail: prixDetail > 0 ? prixDetail : ex.prixVenteDetail };
        } else {
          next.push({ varianteId: item.varianteId, produitNom: item.produitNom, varianteInfo: item.varianteInfo, quantite: qte, prixUnitaireGros: prixGros, prixVenteDetail: prixDetail });
        }
      }
      return next;
    });
    setCatalogPicks((prev) => { const copy = { ...prev }; for (const k of Object.keys(copy)) { if (copy[k].selected) copy[k] = { ...copy[k], selected: false, quantite: '1' }; } return copy; });
    showSuccess(`${selected.length} produit(s) ajout?(s) au bon d'achat.`);
  };

  // Manual line (si produit pas encore dans le catalogue)
  const [manualNom, setManualNom] = useState('');
  const [manualQte, setManualQte] = useState('');
  const [manualPrixGros, setManualPrixGros] = useState('');
  const [manualPrixDetail, setManualPrixDetail] = useState('');

  // Suggestions / m?moire de saisie (localStorage)
  const recentFournisseurNom = useRecentValues('achats_fournisseur_nom');
  const recentFournisseurTel = useRecentValues('achats_fournisseur_tel');
  const recentFournisseurAdresse = useRecentValues('achats_fournisseur_adresse');
  const recentProduitNom = useRecentValues('achats_produit_nom');

  const [draftHydrated, setDraftHydrated] = useState(false);
  const draftKey = `sidibe_achats_draft_v1_${user?.id ?? 'anon'}`;

  // Restauration du brouillon d'achat (connexion coupée / rechargement)
  useEffect(() => {
    const draft = loadDraft<AchatDraft>(draftKey);
    if (draft) {
      setSelectedFournisseur(draft.selectedFournisseur ?? '');
      setFournisseurNom(draft.fournisseurNom ?? '');
      setFournisseurTelephone(draft.fournisseurTelephone ?? '');
      setFournisseurAdresse(draft.fournisseurAdresse ?? '');
      setFournisseurVille(draft.fournisseurVille ?? '');
      setPointDeVenteId(draft.pointDeVenteId ?? '');
      setFraisTransport(draft.fraisTransport ?? '');
      setCartLignes(Array.isArray(draft.cartLignes) ? draft.cartLignes : []);
      setCatalogPicks(draft.catalogPicks && typeof draft.catalogPicks === 'object' ? draft.catalogPicks : {});
      setAjoutMode(draft.ajoutMode === 'manuel' ? 'manuel' : 'catalogue');
      setProduitSearch(draft.produitSearch ?? '');
      setManualNom(draft.manualNom ?? '');
      setManualQte(draft.manualQte ?? '');
      setManualPrixGros(draft.manualPrixGros ?? '');
      setManualPrixDetail(draft.manualPrixDetail ?? '');
    }
    setDraftHydrated(true);
  }, [draftKey]);

  // Sauvegarde automatique du brouillon d'achat
  useEffect(() => {
    if (!draftHydrated) return;
    const timer = setTimeout(() => {
      saveDraft<AchatDraft>(draftKey, {
        selectedFournisseur,
        fournisseurNom,
        fournisseurTelephone,
        fournisseurAdresse,
        fournisseurVille,
        pointDeVenteId,
        fraisTransport,
        cartLignes,
        catalogPicks,
        ajoutMode,
        produitSearch,
        manualNom,
        manualQte,
        manualPrixGros,
        manualPrixDetail,
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [
    draftHydrated,
    draftKey,
    selectedFournisseur,
    fournisseurNom,
    fournisseurTelephone,
    fournisseurAdresse,
    fournisseurVille,
    pointDeVenteId,
    fraisTransport,
    cartLignes,
    catalogPicks,
    ajoutMode,
    produitSearch,
    manualNom,
    manualQte,
    manualPrixGros,
    manualPrixDetail,
  ]);

  const fetchData = async () => {
    try {
      setLoading(true);
      const params = filterPointVente ? `?pointVenteId=${filterPointVente}` : '';
      const res = await fetch(`/api/achats${params}`);
      const json = await res.json();
      if (json.success) {
        setAchats(json.achats || []);
        setPointsDeVente(json.pointsDeVente || []);
        setFournisseurs(json.fournisseurs || []);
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

  useEffect(() => {
    if (pointsDeVente.length > 0 && !pointDeVenteId) {
      const myPdv = user?.pointVenteId || activePointVenteId;
      setPointDeVenteId(myPdv ? String(myPdv) : String(pointsDeVente[0].id));
    }
  }, [pointsDeVente, user]);

  const handleSelectFournisseur = (id: string) => {
    setSelectedFournisseur(id);
    const f = fournisseurs.find((x) => x.id === parseInt(id));
    if (f) {
      setFournisseurNom(f.nom);
      setFournisseurTelephone(f.telephone || '');
      setFournisseurAdresse(f.adresse || '');
      setFournisseurVille(f.ville || '');
    }
  };

  const addProduitToCart = (produit: ProduitAvecVariantes, variante: Variante) => {
    setCartLignes((prev) => {
      const existing = prev.find((l) => l.varianteId === variante.id);
      if (existing) {
        return prev.map((l) =>
          l.varianteId === variante.id ? { ...l, quantite: l.quantite + 1 } : l
        );
      }
      return [
        ...prev,
        {
          varianteId: variante.id,
          produitNom: produit.nom,
          varianteInfo: `${variante.taille || ''} / ${variante.couleur || ''}`.trim(),
          quantite: 1,
          prixUnitaireGros: variante.coutAchat || 0,
          prixVenteDetail: variante.prix || 0,
        },
      ];
    });
    setProduitSearch('');
  };

  const addManualLine = () => {
    if (!manualNom || !manualQte || !manualPrixGros) { showWarning('Renseignez le nom, la quantit? et le prix de gros.'); return; }
    const qte = parseFloat(String(manualQte).replace(',', '.'));
    const prixGros = parseFloat(String(manualPrixGros).replace(',', '.'));
    const prixDetail = parseFloat(String(manualPrixDetail).replace(',', '.')) || 0;
    if (isNaN(qte) || qte <= 0) { showWarning('Quantit? invalide (ex: 2 ou 2,6).'); return; }
    if (isNaN(prixGros) || prixGros < 0) { showWarning('Prix de gros invalide.'); return; }
    recentProduitNom.remember(manualNom);
    setCartLignes((prev) => [...prev, { produitNom: manualNom, varianteInfo: 'Nouveau produit fournisseur', quantite: qte, prixUnitaireGros: prixGros, prixVenteDetail: prixDetail }]);
    setManualNom(''); setManualQte(''); setManualPrixGros(''); setManualPrixDetail('');
    showSuccess(`Article "${manualNom}" ajout? au bon d'achat.`);
  };

  const updateCartLine = (index: number, field: keyof CartLigne, value: string | number) => {
    setCartLignes((prev) => prev.map((l, i) => {
      if (i !== index) return l;
      if (typeof value === 'number') return { ...l, [field]: value };
      const normalized = value.replace(',', '.');
      const parsed = parseFloat(normalized);
      return { ...l, [field]: isNaN(parsed) ? 0 : parsed };
    }));
  };

  const removeLine = (index: number) => {
    setCartLignes((prev) => prev.filter((_, i) => i !== index));
  };

  const totalGros = cartLignes.reduce((s, l) => s + l.prixUnitaireGros * l.quantite, 0);
  const totalTransport = parseFloat(fraisTransport) || 0;
  const totalGeneral = totalGros + totalTransport;

  const handleSubmitAchat = async () => {
    if (cartLignes.length === 0 || !pointDeVenteId) {
      showWarning('Ajoutez des articles et sélectionnez la boutique.');
      return;
    }
    try {
      setSubmitting(true);
      const res = await fetchWithTimeout(
        '/api/achats',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fournisseurId: selectedFournisseur || null,
            fournisseurNom,
            fournisseurTelephone,
            fournisseurAdresse,
            fournisseurVille,
            pointDeVenteId,
            utilisateurId: user?.id,
            fraisTransport: fraisTransport || '0',
            lignes: cartLignes.map((l) => ({
              varianteId: l.varianteId || null,
              produitNom: l.produitNom,
              quantite: l.quantite,
              prixUnitaireGros: l.prixUnitaireGros,
              prixVenteDetail: l.prixVenteDetail,
            })),
          }),
        },
        60000
      );
      let json: {
        success?: boolean;
        error?: string;
        facture?: { numeroFacture?: string };
      } = {};
      try {
        json = await res.json();
      } catch {
        json = { success: false, error: 'Réponse serveur invalide ou délai d\'attente dépassé' };
      }
      if (json.success) {
        recentFournisseurNom.remember(fournisseurNom);
        recentFournisseurTel.remember(fournisseurTelephone);
        recentFournisseurAdresse.remember(fournisseurAdresse);
        cartLignes.forEach((l) => recentProduitNom.remember(l.produitNom));
        setIsModalOpen(false);
        resetForm();
        fetchData();
        showSuccess(
          `L'achat a été enregistré${json.facture?.numeroFacture ? ` avec la facture ${json.facture.numeroFacture}` : ''} et le stock mise à jour.`,
          'Achat créé'
        );
      } else {
        showError(
          json.error || 'Erreur lors de l\'enregistrement. Vos sélections sont conservées pour un nouvel essai.',
          'Erreur achat'
        );
      }
    } catch (err) {
      console.error(err);
      showError(
        "Connexion instable ou expirée : votre bon d'achat, le fournisseur et tous les articles sélectionnés sont conservés. Réessayez quand la connexion revient.",
        'Sélection conservée'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const resetForm = () => {
    setCartLignes([]);
    setFournisseurNom('');
    setFournisseurTelephone('');
    setFournisseurAdresse('');
    setFournisseurVille('');
    setSelectedFournisseur('');
    setFraisTransport('');
    setCatalogPicks({});
    setAjoutMode('catalogue');
    setProduitSearch('');
    setManualNom('');
    setManualQte('');
    setManualPrixGros('');
    setManualPrixDetail('');
    clearDraft(draftKey);
  };

  const filteredAchats = achats.filter(
    (a) =>
      (a.reference || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (a.fournisseurNom || '').toLowerCase().includes(searchTerm.toLowerCase())
  );

  const selectedPdvNum = pointDeVenteId ? parseInt(pointDeVenteId) : null;
  const catalogProduitsBoutique = selectedPdvNum
    ? produits.filter((p) => p.boutiqueIds?.includes(selectedPdvNum))
    : produits;

  const filteredProduits = catalogProduitsBoutique.filter((p) =>
    p.nom.toLowerCase().includes(produitSearch.toLowerCase())
  );

  const buildPurchaseInvoiceData = (achat: Achat): PurchaseInvoiceData | null => {
    if (!achat.facture) return null;

    const factureLignes = (achat.facture.lignes || []).filter(
      (l) => (l.description || '').toLowerCase() !== 'frais de transport'
    );
    const transportLine = (achat.facture.lignes || []).find(
      (l) => (l.description || '').toLowerCase() === 'frais de transport'
    );

    const lignes =
      factureLignes.length > 0
        ? factureLignes.map((l) => ({
          designation: l.description || 'Article',
          quantite: l.quantite,
          prixUnitaire: l.prixUnitaire,
          totalLigne: l.totalLigne,
        }))
        : achat.lignes.map((l) => ({
          designation: l.variante?.produit?.nom || l.produitNom || 'Article',
          quantite: l.quantite,
          prixUnitaire: l.prixUnitaire,
          totalLigne: l.totalLigne,
        }));

    const sousTotal =
      factureLignes.length > 0
        ? factureLignes.reduce((sum, l) => sum + l.totalLigne, 0)
        : lignes.reduce((sum, l) => sum + l.totalLigne, 0);
    const fraisTransport =
      transportLine?.totalLigne ??
      Math.max(0, Math.round(achat.totalAchat - achat.lignes.reduce((sum, l) => sum + l.totalLigne, 0)));

    return {
      numeroFacture: achat.facture.numeroFacture,
      referenceAchat: achat.reference || `ACH-${achat.id}`,
      dateFacture: achat.facture.dateFacture,
      boutique: {
        nom: achat.pointDeVente?.nom || 'ETS GFC',
        ville: achat.pointDeVente?.ville,
        codeBoutique: achat.pointDeVente?.codeBoutique,
      },
      fournisseur: {
        nom: achat.fournisseurNom || 'Fournisseur comptant',
        telephone: achat.telephone,
        adresse: achat.adresse,
      },
      lignes,
      sousTotal,
      fraisTransport,
      total: sousTotal + fraisTransport,
      statut: achat.statut,
      acheteurNom: achat.utilisateur?.nom,
    };
  };

  const handleDownloadFacture = (achat: Achat) => {
    const invoice = buildPurchaseInvoiceData(achat);
    if (!invoice) {
      showWarning('La facture de cet achat n\'est pas disponible.', 'Facture indisponible');
      return;
    }
    downloadPurchaseInvoicePdf(invoice);
  };

  const handlePrintFacture = (achat: Achat) => {
    const invoice = buildPurchaseInvoiceData(achat);
    if (!invoice) {
      showWarning('La facture de cet achat n\'est pas disponible.', 'Facture indisponible');
      return;
    }
    printPurchaseInvoicePdf(invoice);
  };

  const handleDeleteAchat = async () => {
    if (!achatToDelete) return;
    try {
      setDeletingAchat(true);
      const res = await fetch(`/api/achats?id=${achatToDelete.id}`, { method: 'DELETE' });
      const json = await res.json();

      if (json.success) {
        showSuccess(json.message || 'L\'achat et sa facture ont été supprimés.', 'Achat supprimé');
        setAchatToDelete(null);
        setExpandedId(null);
        fetchData();
      } else {
        showError(json.error || 'Erreur lors de la suppression', 'Erreur achat');
      }
    } catch (err) {
      console.error(err);
      showError('Erreur réseau lors de la suppression', 'Erreur réseau');
    } finally {
      setDeletingAchat(false);
    }
  };

  // Accès strictement réservé à l'Admin et aux Gérants
  if (user && !isAdmin && !isGerant) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center p-6 text-center animate-fadeIn">
        <div className="w-16 h-16 rounded-3xl bg-rose-500/10 border border-rose-500/20 text-rose-400 flex items-center justify-center mb-4 shadow-lg shadow-rose-500/5">
          <Truck className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold text-white mb-2">Accès non autorisé</h2>
        <p className="text-slate-400 text-sm max-w-md mb-6">
          Le module des achats fournisseurs est réservé à l&apos;administration centrale et aux gérants.
        </p>
        <Link
          href="/pos"
          className="px-5 py-2.5 rounded-xl ui-btn-primary font-bold text-sm transition-colors"
        >
          Retour à la Caisse (POS)
        </Link>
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
              <Truck className="w-6 h-6" />
            </span>
            Achats Fournisseurs
          </h1>
          <p className="text-slate-400 text-sm mt-1">
            Enregistrement des approvisionnements avec prix de gros et prix de vente détail.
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
            Nouvel Achat
          </motion.button>
        </div>
      </div>

      {/* KPI */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="glass-panel p-4 rounded-2xl border border-slate-800 text-center">
          <p className="text-[10px] font-bold text-slate-400 uppercase">Total Achats</p>
          <p className="text-xl font-black text-amber-400 mt-1">{achats.length}</p>
        </div>
        <div className="glass-panel p-4 rounded-2xl border border-slate-800 text-center">
          <p className="text-[10px] font-bold text-slate-400 uppercase">Valeur Totale</p>
          <p className="text-xl font-black text-white mt-1">
            {formatCurrency(achats.reduce((s, a) => s + a.totalAchat, 0))}
          </p>
        </div>
        <div className="glass-panel p-4 rounded-2xl border border-slate-800 text-center">
          <p className="text-[10px] font-bold text-slate-400 uppercase">Fournisseurs</p>
          <p className="text-xl font-black text-sky-400 mt-1">{fournisseurs.length}</p>
        </div>
        <div className="glass-panel p-4 rounded-2xl border border-slate-800 text-center">
          <p className="text-[10px] font-bold text-slate-400 uppercase">Dernier Achat</p>
          <p className="text-sm font-bold text-slate-300 mt-1">
            {achats[0] ? new Date(achats[0].dateAchat).toLocaleDateString('fr-FR') : ''}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="glass-panel p-4 rounded-2xl border border-slate-800 flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="Rechercher par référence ou fournisseur..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
          />
        </div>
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
      </div>

      {/* Achats List */}
      <div className="space-y-3">
        {loading ? (
          <div className="glass-panel rounded-3xl p-12 text-center text-slate-500 border border-slate-800">
            Chargement des achats...
          </div>
        ) : filteredAchats.length === 0 ? (
          <div className="glass-panel rounded-3xl p-12 text-center text-slate-500 border border-slate-800">
            <Truck className="w-12 h-12 mx-auto mb-3 opacity-20" />
            <p>Aucun achat fournisseur enregistré.</p>
          </div>
        ) : (
          filteredAchats.map((a) => (
            <motion.div
              key={a.id}
              layout
              className="glass-panel rounded-2xl border border-slate-800 overflow-hidden"
            >
              <div
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer hover:bg-slate-800/20"
                onClick={() => setExpandedId(expandedId === a.id ? null : a.id)}
              >
                <div className="flex items-center gap-4 flex-1 min-w-0">
                  <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex-shrink-0">
                    <Truck className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-mono text-amber-400 font-bold">{a.reference || 'N/A'}</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                        {a.statut}
                      </span>
                      {a.facture && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/15 text-sky-300 border border-sky-500/30">
                          <FileText className="w-3 h-3" />
                          {a.facture.numeroFacture}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-300 mt-1 flex-wrap">
                      {a.fournisseurNom && (
                        <>
                          <span className="text-slate-500">Fournisseur : </span>
                          <span className="font-semibold text-white">{a.fournisseurNom}</span>
                        </>
                      )}
                      {a.pointDeVente && (
                        <>
                          <span className="text-slate-500">Point de vente : </span>
                          <span className="text-slate-300">{a.pointDeVente.nom}</span>
                        </>
                      )}
                      <span className="text-slate-500">Date : </span>
                      <span className="text-slate-400">
                        {new Date(a.dateAchat).toLocaleDateString('fr-FR')}
                      </span>
                      <span className="text-slate-500">Produit : </span>
                      <span className="text-slate-400">{a.lignes.length} article(s)</span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-3 flex-shrink-0">
                  <span className="text-lg font-black text-amber-400">{formatCurrency(a.totalAchat)}</span>
                  {expandedId === a.id ? (
                    <ChevronUp className="w-4 h-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  )}
                </div>
              </div>

              <AnimatePresence>
                {expandedId === a.id && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="border-t border-slate-800 p-4 space-y-3"
                  >
                    {/* Fournisseur details */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                      {a.fournisseurNom && (
                        <div className="flex items-center gap-1.5 text-slate-400">
                          <User className="w-3 h-3" /> {a.fournisseurNom}
                        </div>
                      )}
                      {a.telephone && (
                        <div className="flex items-center gap-1.5 text-slate-400">
                          <Phone className="w-3 h-3" /> {a.telephone}
                        </div>
                      )}
                      {a.adresse && (
                        <div className="flex items-center gap-1.5 text-slate-400">
                          <MapPin className="w-3 h-3" /> {a.adresse}
                        </div>
                      )}
                    </div>

                    {/* Lines table */}
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-slate-800 text-slate-400">
                            <th className="text-left py-2 px-2">Produit</th>
                            <th className="text-right py-2 px-2">Qté</th>
                            <th className="text-right py-2 px-2">Prix Gros (U)</th>
                            <th className="text-right py-2 px-2">Total Ligne</th>
                          </tr>
                        </thead>
                        <tbody>
                          {a.lignes.map((l) => (
                            <tr key={l.id} className="border-b border-slate-800/50">
                              <td className="py-2 px-2 text-white font-semibold">
                                {l.variante?.produit?.nom || l.produitNom || 'N/A'}
                                {l.variante && (
                                  <span className="text-slate-400 ml-1">
                                    ({l.variante.taille} / {l.variante.couleur})
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-2 text-right text-slate-300">{l.quantite}</td>
                              <td className="py-2 px-2 text-right text-slate-300">
                                {formatCurrency(l.prixUnitaire)}
                              </td>
                              <td className="py-2 px-2 text-right font-bold text-amber-400">
                                {formatCurrency(l.totalLigne)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="border-t border-slate-700">
                            <td colSpan={3} className="py-2 px-2 text-right font-bold text-white">
                              TOTAL
                            </td>
                            <td className="py-2 px-2 text-right font-black text-amber-400">
                              {formatCurrency(a.totalAchat)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    {/* Facture fournisseur générée automatiquement */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl bg-sky-500/5 border border-sky-500/25">
                      <div className="flex items-start gap-2.5">
                        <div className="p-2 rounded-lg bg-sky-500/15 text-sky-300 border border-sky-500/25">
                          <FileText className="w-4 h-4" />
                        </div>
                        <div>
                          <p className="text-xs font-bold text-sky-300">
                            {a.facture
                              ? `Facture fournisseur ${a.facture.numeroFacture}`
                              : 'Facture fournisseur non disponible'}
                          </p>
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            {a.facture
                              ? `Enregistrée le ${new Date(a.facture.dateFacture).toLocaleDateString('fr-FR')} ÔÇó Téléchargeable et imprimable en PDF`
                              : 'Cet achat a été enregistré avant la génération automatique des factures fournisseur.'}
                          </p>
                        </div>
                      </div>
                      {a.facture && (
                        <div className="flex items-center gap-2 flex-shrink-0">
                          <button
                            type="button"
                            onClick={() => handleDownloadFacture(a)}
                            className="px-3 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-black flex items-center gap-1.5 transition-colors"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Télécharger PDF
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePrintFacture(a)}
                            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 transition-colors border border-slate-700"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            Imprimer
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Zone dangereuse : suppression de l'achat et de sa facture */}
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => setAchatToDelete(a)}
                        className="px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 hover:bg-rose-500/20 text-xs font-bold flex items-center gap-1.5 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Supprimer l&apos;achat et sa facture
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          ))
        )}
      </div>

      {/* MODAL CONFIRMATION SUPPRESSION ACHAT */}
      <AnimatePresence>
        {achatToDelete && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => !deletingAchat && setAchatToDelete(null)}
              className="absolute inset-0 bg-black/80 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="relative z-10 w-full max-w-md bg-slate-900 rounded-3xl border border-rose-500/30 p-6 shadow-2xl space-y-5"
            >
              <div className="flex items-center gap-3 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30">
                <AlertTriangle className="w-6 h-6 text-rose-400 flex-shrink-0" />
                <div>
                  <p className="text-sm font-black text-white">Supprimer l&apos;achat fournisseur</p>
                  <p className="text-xs text-slate-400 font-mono mt-0.5">
                    {achatToDelete.reference || `ACH-${achatToDelete.id}`}
                    {achatToDelete.facture ? ` ┬À ${achatToDelete.facture.numeroFacture}` : ''}
                  </p>
                </div>
              </div>

              <div className="text-sm text-slate-300 space-y-2">
                <p>Cette action est <strong className="text-rose-400">définitive</strong>.</p>
                <ul className="space-y-1.5 text-xs text-slate-400 list-disc list-inside">
                  <li>L&apos;achat et sa facture fournisseur seront supprimés.</li>
                  <li>Les quantités reçues seront retirées du stock de la boutique.</li>
                  <li>Les mouvements de stock liés à cet achat seront effacés.</li>
                  <li>Montant concerné : <strong className="text-amber-400">{formatCurrency(achatToDelete.totalAchat)}</strong></li>
                </ul>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-800">
                <button
                  disabled={deletingAchat}
                  onClick={() => setAchatToDelete(null)}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold disabled:opacity-50"
                >
                  Annuler
                </button>
                <button
                  disabled={deletingAchat}
                  onClick={handleDeleteAchat}
                  className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black flex items-center gap-2 shadow-lg shadow-rose-600/25 transition-all disabled:opacity-50"
                >
                  <Trash2 className="w-4 h-4" />
                  {deletingAchat ? 'Suppression...' : 'Supprimer définitivement'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* MODAL NEW PURCHASE */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 z-50 flex items-start justify-center p-4 overflow-y-auto">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/70 backdrop-blur-sm"
              onClick={() => setIsModalOpen(false)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-3xl p-6 shadow-2xl z-10 my-8"
            >
              <div className="flex items-center justify-between mb-5">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                    <Truck className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-xl font-black text-white">Nouvel Achat Fournisseur</h2>
                    <p className="text-xs text-slate-400">Approvisionner le stock depuis un fournisseur</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsModalOpen(false)}
                  className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-5 max-h-[70vh] overflow-y-auto pr-2">
                {/* Fournisseur */}
                <div className="p-4 rounded-2xl bg-slate-800/50 border border-slate-700 space-y-3">
                  <p className="text-xs font-bold text-amber-400 uppercase tracking-wider">
                    Informations Fournisseur
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-slate-400 block mb-1">Fournisseur existant</label>
                      <select
                        value={selectedFournisseur}
                        onChange={(e) => handleSelectFournisseur(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white focus:outline-none focus:border-amber-400"
                      >
                        <option value="">-- Nouveau fournisseur --</option>
                        {fournisseurs.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.nom}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs text-slate-400 block mb-1">Nom du Fournisseur *</label>
                      <input
                        type="text"
                        value={fournisseurNom}
                        onChange={(e) => setFournisseurNom(e.target.value)}
                        placeholder="Ex: Ets Diallo Import"
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-slate-400 block mb-1">Téléphone</label>
                      <input
                        type="tel"
                        value={fournisseurTelephone}
                        onChange={(e) => setFournisseurTelephone(e.target.value)}
                        placeholder="6XX XX XX XX"
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-slate-400 block mb-1">Adresse</label>
                      <input
                        type="text"
                        value={fournisseurAdresse}
                        onChange={(e) => setFournisseurAdresse(e.target.value)}
                        placeholder="Marché, Quartier..."
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
                      />
                    </div>
                  </div>
                </div>

                {/* Boutique destination + Transport */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-amber-400 uppercase tracking-wider block mb-2 flex items-center gap-1.5">
                      <Store className="w-3.5 h-3.5" /> Boutique Destination *
                    </label>
                    <select
                      value={pointDeVenteId}
                      onChange={(e) => {
                        setPointDeVenteId(e.target.value);
                        setCatalogPicks({});
                        setProduitSearch('');
                      }}
                      className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white focus:outline-none focus:border-amber-400"
                    >
                      {pointsDeVente.map((pdv) => (
                        <option key={pdv.id} value={pdv.id}>
                          {pdv.nom} ({pdv.codeBoutique})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-bold text-sky-400 uppercase tracking-wider block mb-2 flex items-center gap-1.5">
                      <Truck className="w-3.5 h-3.5" /> Frais de Transport (GNF)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={fraisTransport}
                      onChange={(e) => setFraisTransport(e.target.value)}
                      placeholder="0"
                      className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
                    />
                  </div>
                </div>

                {/* =========================================================================
                    CHOIX DU MODE : ANCIEN PRODUIT (CATALOGUE) OU NOUVEAU PRODUIT (MANUEL)
                ========================================================================= */}
                <div className="space-y-3">
                  <div className="flex rounded-2xl bg-slate-900 p-1 border border-slate-700">
                    <button
                      type="button"
                      onClick={() => setAjoutMode('catalogue')}
                      className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all ${ajoutMode === 'catalogue'
                        ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20'
                        : 'text-slate-400 hover:text-white'
                        }`}
                    >
                      <Package className="w-4 h-4" />
                      <span>Sélectionner un ancien produit (Catalogue)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAjoutMode('manuel')}
                      className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all ${ajoutMode === 'manuel'
                        ? 'bg-sky-500 text-slate-950 shadow-md shadow-sky-500/20'
                        : 'text-slate-400 hover:text-white'
                        }`}
                    >
                      <Plus className="w-4 h-4" />
                      <span>Saisir un nouveau produit</span>
                    </button>
                  </div>

                  {/* OPTION 1 : SELECTIONNER PLUSIEURS ANCIENS PRODUITS DU CATALOGUE */}
                  {ajoutMode === 'catalogue' && (
                    <div className="p-4 rounded-2xl bg-emerald-500/5 border border-emerald-500/30 space-y-3">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <p className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                          <Package className="w-3.5 h-3.5" />
                          Sélectionner des anciens produits (plusieurs à la fois)
                        </p>
                        <span className="text-[11px] text-slate-400">
                          {catalogProduitsBoutique.length} produit(s) disponible(s)
                        </span>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2">
                        <div className="relative flex-1">
                          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                          <input
                            type="text"
                            placeholder="Rechercher un ancien produit..."
                            value={produitSearch}
                            onChange={(e) => setProduitSearch(e.target.value)}
                            className="w-full pl-9 pr-4 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400"
                          />
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const list = filteredProduits.flatMap((p) => p.variantes.map((v) => ({ p, v })));
                              setCatalogPicks((prev) => {
                                const next = { ...prev };
                                for (const { p, v } of list) {
                                  const key = String(v.id);
                                  const existing = next[key];
                                  next[key] = existing
                                    ? { ...existing, selected: true }
                                    : { key, varianteId: v.id, produitId: p.id, produitNom: p.nom, varianteInfo: `${v.taille || 'Standard'} / ${v.couleur || 'Classique'}`.trim(), selected: true, quantite: '1', prixGros: String(v.coutAchat ?? ''), prixDetail: String(v.prix ?? '') };
                                }
                                return next;
                              });
                            }}
                            className="px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-[11px] text-slate-200 hover:border-emerald-400/50"
                          >
                            Tout sélectionner
                          </button>
                          <button
                            type="button"
                            onClick={() => setCatalogPicks((prev) => {
                              const next = { ...prev };
                              for (const k of Object.keys(next)) next[k] = { ...next[k], selected: false };
                              return next;
                            })}
                            className="px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-[11px] text-slate-200 hover:border-slate-500"
                          >
                            Vider
                          </button>
                        </div>
                      </div>

                      {catalogProduitsBoutique.length === 0 && (
                        <p className="text-xs text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2">
                          Aucun produit n&apos;est encore enregistré dans cette boutique. Utilisez l&apos;option &laquo; Saisir un nouveau produit &raquo; pour l&apos;ajouter à cette boutique.
                        </p>
                      )}

                      <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-800 divide-y divide-slate-800/80">
                        {filteredProduits.length === 0 ? (
                          <p className="text-xs text-slate-500 p-3 text-center">Aucun produit trouvé.</p>
                        ) : (
                          filteredProduits.flatMap((p) => p.variantes.map((v) => ({ p, v }))).map(({ p, v }) => {
                            const key = String(v.id);
                            const pick = catalogPicks[key];
                            const checked = !!pick?.selected;
                            return (
                              <div key={key} className={`p-2.5 ${checked ? 'bg-emerald-500/10' : 'bg-slate-900/40'}`}>
                                <div className="flex items-start gap-2">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleCatalogPick(p, v)}
                                    className="mt-1 h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500 focus:ring-emerald-500"
                                  />
                                  <div className="flex-1 min-w-0">
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="min-w-0">
                                        <p className="text-xs font-semibold text-white truncate">{p.nom}</p>
                                        <p className="text-[11px] text-slate-400 truncate">{v.taille || 'Standard'} / {v.couleur || 'Classique'} ? Stock: {(v.stocksParPoint?.find(sp => sp.pointDeVenteId === (selectedPdvNum || 0))?.quantite ?? 0)}</p>
                                      </div>
                                      <span className="text-[11px] text-emerald-400 font-semibold whitespace-nowrap">Achat: {formatCurrency(v.coutAchat || 0)}</span>
                                    </div>

                                    {checked && (
                                      <div className="grid grid-cols-3 gap-2 mt-2">
                                        <div>
                                          <label className="text-[10px] text-slate-400 block mb-0.5">Qté (décimal)</label>
                                          <input
                                            type="text"
                                            inputMode="decimal"
                                            value={pick?.quantite ?? '1'}
                                            onChange={(e) => updateCatalogPick(key, 'quantite', e.target.value)}
                                            placeholder="Ex: 2.6"
                                            className="w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white font-bold focus:outline-none focus:border-emerald-400"
                                          />
                                        </div>
                                        <div>
                                          <label className="text-[10px] text-slate-400 block mb-0.5">Prix achat (GNF)</label>
                                          <input
                                            type="text"
                                            inputMode="decimal"
                                            value={pick?.prixGros ?? ''}
                                            onChange={(e) => updateCatalogPick(key, 'prixGros', e.target.value)}
                                            placeholder="Prix achat"
                                            className="w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-amber-400 font-bold focus:outline-none focus:border-emerald-400"
                                          />
                                        </div>
                                        <div>
                                          <label className="text-[10px] text-slate-400 block mb-0.5">Prix vente (GNF)</label>
                                          <input
                                            type="text"
                                            inputMode="decimal"
                                            value={pick?.prixDetail ?? ''}
                                            onChange={(e) => updateCatalogPick(key, 'prixDetail', e.target.value)}
                                            placeholder="Prix vente"
                                            className="w-full px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-emerald-400"
                                          />
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <p className="text-[11px] text-slate-400">
                          {Object.values(catalogPicks).filter(x => x.selected).length} produit(s) sélectionné(s). Les quantités acceptent les décimales (ex: 2,6).
                        </p>
                        <button
                          type="button"
                          onClick={addSelectedCatalogProducts}
                          className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-1.5 transition-all"
                        >
                          <Plus className="w-4 h-4" />
                          <span>Ajouter les produits sélectionnés au bon d&apos;achat</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* OPTION 2 : SAISIR UN NOUVEAU PRODUIT MANUELLEMENT */}
                  {ajoutMode === 'manuel' && (
                    <div className="p-4 rounded-2xl bg-sky-500/5 border border-sky-500/30 space-y-3">
                      <p className="text-xs font-bold text-sky-400 uppercase tracking-wider flex items-center gap-1.5">
                        <Plus className="w-3.5 h-3.5" />
                        Saisir un nouveau produit (pas encore au catalogue)
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                        <div className="sm:col-span-1">
                          <label className="text-[11px] text-slate-400 block mb-1">Nom du produit *</label>
                          <input
                            type="text"
                            list="recent-produit-nom"
                            placeholder="Ex: Tapis Royal 3x4"
                            value={manualNom}
                            onChange={(e) => setManualNom(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
                          />
                          <datalist id="recent-produit-nom">
                            {recentProduitNom.suggestions.map((v) => <option key={v} value={v} />)}
                          </datalist>
                        </div>
                        <div>
                          <label className="text-[11px] text-slate-400 block mb-1">Quantité * (décimal)</label>
                          <input
                            type="text"
                            inputMode="decimal"
                            placeholder="Ex: 10 ou 2,6"
                            value={manualQte}
                            onChange={(e) => setManualQte(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-slate-400 block mb-1">Prix Gros unitaire *</label>
                          <input
                            type="number"
                            min="0"
                            placeholder="Ex: 50000"
                            value={manualPrixGros}
                            onChange={(e) => setManualPrixGros(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-amber-400 font-bold placeholder-slate-500 focus:outline-none focus:border-sky-400"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-slate-400 block mb-1">Prix Vente Détail</label>
                          <input
                            type="number"
                            min="0"
                            placeholder="Ex: 75000"
                            value={manualPrixDetail}
                            onChange={(e) => setManualPrixDetail(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
                          />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={addManualLine}
                        disabled={!manualNom || !manualQte || !manualPrixGros}
                        className="px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-black shadow-lg shadow-sky-500/20 flex items-center gap-1.5 transition-all disabled:opacity-40"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Ajouter ce nouveau produit au bon d&apos;achat</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Cart / Articles list */}
                {cartLignes.length > 0 && (
                  <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-2">
                    <p className="text-xs font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                      <Package className="w-3.5 h-3.5" />
                      Articles achetés ({cartLignes.length}) :
                    </p>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-amber-500/30 text-amber-300/70">
                            <th className="text-left py-1.5 px-1">Produit</th>
                            <th className="text-right py-1.5 px-1 w-16">Qté</th>
                            <th className="text-right py-1.5 px-1">Gros (U)</th>
                            <th className="text-right py-1.5 px-1">Détail (U)</th>
                            <th className="text-right py-1.5 px-1">Total</th>
                            <th className="py-1.5 px-1 w-8"></th>
                          </tr>
                        </thead>
                        <tbody>
                          {cartLignes.map((l, idx) => (
                            <tr key={idx} className="border-b border-slate-800/50">
                              <td className="py-1.5 px-1 text-white font-semibold">
                                {l.produitNom}
                                <span className="text-slate-400 ml-1 text-[10px]">{l.varianteInfo}</span>
                              </td>
                              <td className="py-1.5 px-1">
                                <input
                                  type="number"
                                  step="any"
                                  min="0"
                                  inputMode="decimal"
                                  value={l.quantite}
                                  onChange={(e) => updateCartLine(idx, 'quantite', e.target.value)}
                                  className="w-20 px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white text-right focus:outline-none focus:border-amber-400"
                                />
                              </td>
                              <td className="py-1.5 px-1">
                                <input
                                  type="number"
                                  min="0"
                                  value={l.prixUnitaireGros}
                                  onChange={(e) => updateCartLine(idx, 'prixUnitaireGros', e.target.value)}
                                  className="w-20 px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white text-right focus:outline-none focus:border-amber-400"
                                />
                              </td>
                              <td className="py-1.5 px-1">
                                <input
                                  type="number"
                                  min="0"
                                  value={l.prixVenteDetail}
                                  onChange={(e) => updateCartLine(idx, 'prixVenteDetail', e.target.value)}
                                  className="w-20 px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-xs text-emerald-400 text-right focus:outline-none focus:border-emerald-400"
                                />
                              </td>
                              <td className="py-1.5 px-1 text-right font-bold text-amber-400">
                                {formatCurrency(l.prixUnitaireGros * l.quantite)}
                              </td>
                              <td className="py-1.5 px-1 text-center">
                                <button
                                  onClick={() => removeLine(idx)}
                                  className="p-1 rounded-lg text-rose-400 hover:bg-rose-500/10"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Totals */}
                    <div className="pt-3 border-t border-amber-500/30 space-y-1.5 text-xs">
                      <div className="flex justify-between text-slate-300">
                        <span>Sous-total Articles :</span>
                        <span className="font-bold">{formatCurrency(totalGros)}</span>
                      </div>
                      {totalTransport > 0 && (
                        <div className="flex justify-between text-sky-300">
                          <span>Frais de Transport :</span>
                          <span className="font-bold">{formatCurrency(totalTransport)}</span>
                        </div>
                      )}
                      <div className="flex justify-between text-white text-sm font-black pt-1 border-t border-slate-700">
                        <span>TOTAL ACHAT :</span>
                        <span className="text-amber-400">{formatCurrency(totalGeneral)}</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Actions */}
                <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-800">
                  <p className="mr-auto text-[11px] text-emerald-400/80 hidden sm:block">
                    Brouillon et sélections conservés automatiquement en cas de coupure réseau.
                  </p>
                  <button
                    onClick={() => setIsModalOpen(false)}
                    className="px-5 py-2.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white text-xs font-semibold"
                  >
                    Annuler
                  </button>
                  <motion.button
                    whileHover={{ scale: 1.03 }}
                    whileTap={{ scale: 0.97 }}
                    disabled={submitting || cartLignes.length === 0 || !pointDeVenteId}
                    onClick={handleSubmitAchat}
                    className="btn-gold px-6 py-2.5 rounded-xl text-xs font-black shadow-lg flex items-center gap-2 disabled:opacity-50"
                  >
                    {submitting ? (
                      <span>Enregistrement...</span>
                    ) : (
                      <>
                        <CheckCircle className="w-4 h-4" />
                        <span>Enregistrer l&apos;Achat</span>
                      </>
                    )}
                  </motion.button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

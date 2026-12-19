'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Banknote,
  Ban,
  ArrowDownToLine,
  ArrowUpRight,
  Plus,
  Search,
  CheckCircle,
  Clock,
  Building2,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
  Printer,
  Store,
  Trash2,
  TrendingDown,
  Receipt,
} from 'lucide-react';
import { formatCurrency, formatDate } from '@/lib/utils';
import { printVirementReceipt } from '@/lib/invoicePdf';
import { printDepenseReceipt } from '@/lib/depenseReceipt';
import AnimatedModal from '@/components/AnimatedModal';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';

interface PointDeVente {
  id: number;
  nom: string;
  codeBoutique: string;
  ville?: string;
  telephone?: string;
}

interface VirementRecord {
  id: number;
  reference: string;
  pointDeVenteId: number;
  dateCloture: string;
  utilisateurId: number;
  totalEspeces: number;
  soldeTheorique: number;
  soldeReel: number;
  ecart: number;
  statut: string;
  notes?: string;
  pointDeVente: PointDeVente;
  utilisateur: { id: number; nom: string; telephone?: string };
}

interface DepenseRecord {
  id: number;
  categorie: string;
  motif: string;
  montant: number;
  modePaiement: string;
  beneficiaire?: string | null;
  dateDepense: string;
  pointDeVente: { id: number; nom: string; codeBoutique: string };
  utilisateur?: { id: number; nom: string } | null;
}

interface VenteRecord {
  id: number;
  reference: string;
  dateVente: string;
  total: number;
  montantPaye: number;
  montantRestant: number;
  modePaiement: string;
  statutPaiement: string;
  nomClient?: string | null;
  pointVenteId: number;
  pointVente: { id: number; nom: string; codeBoutique: string };
  client?: { nom?: string } | null;
  vendeur?: { nom?: string } | null;
}

interface SyntheseBoutique {
  pointDeVente: PointDeVente;
  venduEsp: number;
  depEsp: number;
  virValide: number;
  virAttente: number;
  ecartRestant: number;
}

interface Stats {
  totalVenduEspeces: number;
  totalVenduGlobal: number;
  totalDepensesEspeces: number;
  totalVireValide: number;
  totalVireEnAttente: number;
  totalVireAnnule: number;
  differenceCaisse: number;
  soldeCaisseCentrale: number;
}

type OperationType = 'VIREMENT' | 'DEPENSE';
type HistoryFilter = 'TOUS' | 'VIREMENT' | 'DEPENSE' | 'VENTE';

type HistoryItem =
  | { kind: 'VIREMENT'; id: number; date: string; virement: VirementRecord }
  | { kind: 'DEPENSE'; id: number; date: string; depense: DepenseRecord }
  | { kind: 'VENTE'; id: number; date: string; vente: VenteRecord };

const EMPTY_STATS: Stats = {
  totalVenduEspeces: 0,
  totalVenduGlobal: 0,
  totalDepensesEspeces: 0,
  totalVireValide: 0,
  totalVireEnAttente: 0,
  totalVireAnnule: 0,
  differenceCaisse: 0,
  soldeCaisseCentrale: 0,
};

export default function BanqueCaissePage() {
  return (
    <Suspense
      fallback={
        <div className="glass-panel rounded-3xl p-12 text-center text-slate-500 border border-slate-800">
          Chargement de Banque|Caisse...
        </div>
      }
    >
      <BanqueCaisseContent />
    </Suspense>
  );
}

function BanqueCaisseContent() {
  const { user, isAdmin, isVendeur, activePointVenteId } = useAuth();
  const { showSuccess, showError, showWarning } = useToast();
  const searchParams = useSearchParams();

  const initialType: OperationType =
    searchParams?.get('type')?.toUpperCase() === 'DEPENSE' ? 'DEPENSE' : 'VIREMENT';

  const [virements, setVirements] = useState<VirementRecord[]>([]);
  const [depenses, setDepenses] = useState<DepenseRecord[]>([]);
  const [ventes, setVentes] = useState<VenteRecord[]>([]);
  const [pointsDeVente, setPointsDeVente] = useState<PointDeVente[]>([]);
  const [synthese, setSynthese] = useState<SyntheseBoutique[]>([]);
  const [stats, setStats] = useState<Stats>({ ...EMPTY_STATS });
  const [loading, setLoading] = useState(true);

  // Formulaire d'opération
  const [operationType, setOperationType] = useState<OperationType>(initialType);
  const [selectedPdvId, setSelectedPdvId] = useState('');
  const [motif, setMotif] = useState('');
  const [montant, setMontant] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const formRef = useRef<HTMLDivElement>(null);
  const motifInputRef = useRef<HTMLInputElement>(null);

  // Filtres historique
  const [search, setSearch] = useState('');
  const [filterPdv, setFilterPdv] = useState('');
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('TOUS');

  // Actions admin / validation
  const [validatingId, setValidatingId] = useState<number | null>(null);
  const [confirmingId, setConfirmingId] = useState<number | null>(null);
  const [cancellingId, setCancellingId] = useState<number | null>(null);
  const [virementToDelete, setVirementToDelete] = useState<VirementRecord | null>(null);
  const [deletingVirement, setDeletingVirement] = useState(false);

  // Sécurisation : un non-admin est limité à la boutique qui lui est affectée
  const isRestricted = !isAdmin && !!(user?.pointVenteId || activePointVenteId);
  const userAssignedPdvId = user?.pointVenteId ?? activePointVenteId ?? null;
  const effectiveSelectedPdvId =
    isRestricted && userAssignedPdvId ? String(userAssignedPdvId) : selectedPdvId;

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      const restrictedPdvId = !isAdmin && userAssignedPdvId ? userAssignedPdvId : null;
      const params = restrictedPdvId ? `?pointVenteId=${restrictedPdvId}` : '';
      const [vRes, dRes, sRes] = await Promise.all([
        fetch(`/api/virements${params}`),
        fetch(`/api/depenses${params}`),
        fetch(`/api/ventes${params}`),
      ]);
      const [vJson, dJson, sJson] = await Promise.all([
        vRes.json().catch(() => null),
        dRes.json().catch(() => null),
        sRes.json().catch(() => null),
      ]);

      if (vJson?.success) {
        setVirements(vJson.virements || []);
        setPointsDeVente(vJson.pointsDeVente || []);
        setStats({ ...EMPTY_STATS, ...(vJson.statistiques || {}) });
        setSynthese(vJson.syntheseParBoutique || []);
      }
      if (dJson?.success) {
        setDepenses(dJson.depenses || []);
      }
      if (sJson?.success) {
        setVentes(sJson.ventes || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [isAdmin, userAssignedPdvId]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Boutique par défaut : boutique affectée pour les boutiques, sinon pour l'admin
  // la boutique active si valide, sinon la première boutique active.
  useEffect(() => {
    if (isRestricted) {
      if (userAssignedPdvId) setSelectedPdvId(String(userAssignedPdvId));
      return;
    }
    if (pointsDeVente.length === 0) return;
    setSelectedPdvId((prev) => {
      if (prev && pointsDeVente.some((p) => String(p.id) === prev)) return prev;
      const active = activePointVenteId
        ? pointsDeVente.find((p) => p.id === activePointVenteId)
        : undefined;
      return String(active ? active.id : pointsDeVente[0].id);
    });
  }, [pointsDeVente, activePointVenteId, isRestricted, userAssignedPdvId]);

  const currentBoutiqueSynth = synthese.find(
    (s) => String(s.pointDeVente.id) === String(effectiveSelectedPdvId)
  );
  const soldeDisponibleBoutique = currentBoutiqueSynth
    ? Math.max(0, currentBoutiqueSynth.ecartRestant)
    : 0;

  const visibleSynthese = synthese.filter((s) => {
    if (isRestricted && userAssignedPdvId) return s.pointDeVente.id === userAssignedPdvId;
    if (isAdmin && filterPdv) return String(s.pointDeVente.id) === filterPdv;
    return true;
  });

  const historyItems = useMemo<HistoryItem[]>(() => {
    const q = search.trim().toLowerCase();
    const items: HistoryItem[] = [];

    if (historyFilter === 'TOUS' || historyFilter === 'VIREMENT') {
      for (const v of virements) {
        if (isAdmin && filterPdv && String(v.pointDeVenteId) !== filterPdv) continue;
        const matches =
          !q ||
          v.reference.toLowerCase().includes(q) ||
          v.pointDeVente.nom.toLowerCase().includes(q) ||
          (v.utilisateur?.nom || '').toLowerCase().includes(q) ||
          (v.notes || '').toLowerCase().includes(q);
        if (matches) {
          items.push({ kind: 'VIREMENT', id: v.id, date: v.dateCloture, virement: v });
        }
      }
    }

    if (historyFilter === 'TOUS' || historyFilter === 'DEPENSE') {
      for (const d of depenses) {
        if (isAdmin && filterPdv && String(d.pointDeVente.id) !== filterPdv) continue;
        const matches =
          !q ||
          d.motif.toLowerCase().includes(q) ||
          d.pointDeVente.nom.toLowerCase().includes(q) ||
          (d.utilisateur?.nom || '').toLowerCase().includes(q) ||
          (d.beneficiaire || '').toLowerCase().includes(q);
        if (matches) {
          items.push({ kind: 'DEPENSE', id: d.id, date: d.dateDepense, depense: d });
        }
      }
    }

    if (historyFilter === 'TOUS' || historyFilter === 'VENTE') {
      for (const v of ventes) {
        if (['BROUILLON', 'ANNULEE', 'SUPPRIMEE'].includes(v.statutPaiement)) continue;
        if (isAdmin && filterPdv && String(v.pointVenteId) !== filterPdv) continue;
        const matches =
          !q ||
          v.reference.toLowerCase().includes(q) ||
          (v.nomClient || v.client?.nom || '').toLowerCase().includes(q) ||
          (v.vendeur?.nom || '').toLowerCase().includes(q) ||
          (v.pointVente?.nom || '').toLowerCase().includes(q) ||
          v.modePaiement.toLowerCase().includes(q);
        if (matches) {
          items.push({ kind: 'VENTE', id: v.id, date: v.dateVente, vente: v });
        }
      }
    }

    return items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [virements, depenses, ventes, historyFilter, search, filterPdv, isAdmin]);

  const handleTypeChange = (nextType: OperationType) => {
    setOperationType(nextType);
    setFormError('');
  };

  const prefillVirement = (pdvId: number, montantValue: number) => {
    setOperationType('VIREMENT');
    setSelectedPdvId(String(pdvId));
    setMontant(String(Math.round(montantValue)));
    setFormError('');
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    motifInputRef.current?.focus({ preventScroll: true });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const targetPdvId = isRestricted
      ? userAssignedPdvId
      : selectedPdvId
        ? Number(selectedPdvId)
        : null;
    const numericMontant = parseFloat(montant);

    if (!targetPdvId) {
      showWarning('Veuillez sélectionner une boutique.');
      return;
    }
    if (!motif.trim()) {
      setFormError('Veuillez saisir le motif de l\'opération.');
      showWarning('Veuillez saisir le motif de l\'opération.');
      return;
    }
    if (isNaN(numericMontant) || numericMontant <= 0) {
      setFormError('Veuillez saisir un montant valide supérieur à 0.');
      showWarning('Veuillez saisir un montant valide.');
      return;
    }
    if (!user?.id) {
      setFormError('Session utilisateur introuvable. Veuillez vous reconnecter.');
      showError('Session utilisateur introuvable.', 'Erreur session');
      return;
    }

    try {
      setSubmitting(true);
      const isVirement = operationType === 'VIREMENT';
      const res = await fetch(isVirement ? '/api/virements' : '/api/depenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          isVirement
            ? {
              pointDeVenteId: targetPdvId,
              utilisateurId: user.id,
              montant: numericMontant,
              notes: motif.trim(),
              statut: 'VALIDEE',
            }
            : {
              pointDeVenteId: targetPdvId,
              utilisateurId: user.id,
              categorie: 'DIVERS',
              motif: motif.trim(),
              montant: numericMontant,
              modePaiement: 'ESPECES',
            }
        ),
      });
      const json = await res.json().catch(() => null);

      if (json?.success) {
        setMotif('');
        setMontant('');
        await fetchData();
        showSuccess(
          isVirement
            ? 'Virement enregistré et validé automatiquement.'
            : 'La dépense a été enregistrée avec succès.',
          isVirement ? 'Virement créé' : 'Dépense créée'
        );
      } else {
        const msg =
          json?.error ||
          (isVirement
            ? 'Erreur lors de l\'enregistrement du virement.'
            : 'Erreur lors de l\'enregistrement de la dépense.');
        setFormError(msg);
        showError(msg, isVirement ? 'Erreur virement' : 'Erreur dépense');
      }
    } catch (err) {
      console.error(err);
      setFormError('Erreur réseau lors de l\'enregistrement.');
      showError('Erreur réseau lors de l\'enregistrement.', 'Erreur réseau');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDeleteVirement = async () => {
    if (!virementToDelete) return;
    try {
      setDeletingVirement(true);
      const res = await fetch(`/api/virements?id=${virementToDelete.id}&definitif=1`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (data.success) {
        showSuccess(data.message || 'Virement supprimé avec succès.', 'Virement supprimé');
        setVirements((prev) => prev.filter((v) => v.id !== virementToDelete.id));
        setVirementToDelete(null);
        fetchData();
      } else {
        showError(data.error || 'Erreur lors de la suppression du virement.', 'Erreur');
      }
    } catch (err) {
      console.error(err);
      showError('Erreur réseau lors de la suppression du virement.', 'Erreur réseau');
    } finally {
      setDeletingVirement(false);
    }
  };

  const handleValiderReception = async (id: number) => {
    if (confirmingId !== id) {
      setConfirmingId(id);
      return;
    }
    setConfirmingId(null);

    try {
      setValidatingId(id);
      const res = await fetch('/api/virements', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, statut: 'VALIDEE' }),
      });
      const json = await res.json();
      if (json.success) {
        fetchData();
        showSuccess('Réception d\'espèces confirmée et enregistrée.', 'Virement validé');
      } else {
        showError(json.error || 'Erreur', 'Erreur validation');
      }
    } catch (err) {
      console.error(err);
      showError('Erreur réseau', 'Erreur réseau');
    } finally {
      setValidatingId(null);
    }
  };

  const handleAnnulerVirement = async (id: number) => {
    setConfirmingId(null);
    try {
      setCancellingId(id);
      const res = await fetch(`/api/virements?id=${id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (data.success) {
        showSuccess(data.message || 'Virement annulé avec succès.', 'Virement annulé');
        setVirements((prev) => prev.filter((v) => v.id !== id));
        fetchData();
      } else {
        showError(data.error || 'Erreur lors de l\'annulation du virement.', 'Erreur');
      }
    } catch (err) {
      console.error(err);
      showError('Erreur réseau lors de l\'annulation du virement.', 'Erreur réseau');
    } finally {
      setCancellingId(null);
    }
  };

  const handlePrintVirement = (item: VirementRecord) => {
    printVirementReceipt({
      reference: item.reference,
      dateCloture: item.dateCloture,
      boutique: {
        nom: item.pointDeVente.nom,
        codeBoutique: item.pointDeVente.codeBoutique,
        ville: item.pointDeVente.ville,
        telephone: item.pointDeVente.telephone,
      },
      vendeur: {
        nom: item.utilisateur?.nom || 'Vendeur',
        telephone: item.utilisateur?.telephone,
      },
      montant: item.soldeReel,
      statut: item.statut,
      notes: item.notes,
      soldeTheorique: item.soldeTheorique,
    });
  };

  const handlePrintDepense = (item: DepenseRecord) => {
    printDepenseReceipt({
      id: item.id,
      categorie: item.categorie,
      motif: item.motif,
      montant: item.montant,
      modePaiement: item.modePaiement,
      beneficiaire: item.beneficiaire,
      dateDepense: item.dateDepense,
      pointDeVente: {
        nom: item.pointDeVente.nom,
        codeBoutique: item.pointDeVente.codeBoutique,
      },
      utilisateur: item.utilisateur ? { nom: item.utilisateur.nom } : null,
    });
  };

  const selectedBoutiqueInfo = pointsDeVente.find(
    (p) => String(p.id) === String(effectiveSelectedPdvId)
  );
  const restrictedBoutiqueName =
    user?.pointVenteNom || selectedBoutiqueInfo?.nom || 'Ma Boutique';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-white flex items-center gap-3">
            <span className="p-2 rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
              <Banknote className="w-6 h-6" />
            </span>
            Banque|Caisse
          </h1>
          <p className="text-slate-400 text-sm mt-1">
            Effectuez les virements et les dépenses par boutique, suivez la caisse et rapprochez les espèces.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={fetchData}
            className="p-3 rounded-2xl bg-slate-900 border border-slate-700 text-slate-300 hover:text-white"
            title="Actualiser les données"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Formulaire unifié : Virement ou Dépense */}
      <div
        ref={formRef}
        className="glass-panel rounded-3xl border border-slate-800 p-5 sm:p-6 scroll-mt-24"
      >
        <div className="flex items-center gap-3 mb-5">
          <span className="p-2.5 rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
            <Plus className="w-5 h-5" />
          </span>
          <div>
            <h2 className="text-lg font-black text-white">Nouvelle opération de caisse</h2>
            <p className="text-xs text-slate-400">
              Sélectionnez la boutique, le type d&apos;opération, le motif puis le montant.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Compte / Boutique */}
          <div className="lg:col-span-3">
            <label className="text-xs font-bold text-slate-300 block mb-1">
              Compte / Boutique *
            </label>
            {isRestricted ? (
              <div className="w-full px-3 py-2.5 rounded-xl bg-slate-950/80 border border-slate-700 text-sm text-amber-300 font-bold flex items-center gap-2 min-h-[44px]">
                <Store className="w-4 h-4 text-amber-400 flex-shrink-0" />
                <span className="truncate">{restrictedBoutiqueName}</span>
              </div>
            ) : (
              <select
                value={selectedPdvId}
                onChange={(e) => setSelectedPdvId(e.target.value)}
                required
                className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-amber-400 min-h-[44px]"
              >
                {pointsDeVente.length === 0 && <option value="">Chargement...</option>}
                {pointsDeVente.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nom} ({p.codeBoutique})
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Type d'opération */}
          <div className="lg:col-span-3">
            <label className="text-xs font-bold text-slate-300 block mb-1">
              Type d&apos;opération *
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleTypeChange('VIREMENT')}
                className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${operationType === 'VIREMENT'
                    ? 'bg-amber-500/20 border-amber-400 text-amber-300 shadow-sm'
                    : 'bg-slate-950 border-slate-700 text-slate-400 hover:text-white hover:border-slate-600'
                  }`}
              >
                {/*<ArrowUpRight className="w-4 h-4" />*/}
                <span>PDG</span>
              </button>
              <button
                type="button"
                onClick={() => handleTypeChange('DEPENSE')}
                className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${operationType === 'DEPENSE'
                    ? 'bg-rose-500/20 border-rose-400 text-rose-300 shadow-sm'
                    : 'bg-slate-950 border-slate-700 text-slate-400 hover:text-white hover:border-slate-600'
                  }`}
              >
                {/*<TrendingDown className="w-4 h-4" />*/}
                <span>DEPENSE</span>
              </button>
            </div>
          </div>

          {/* Motif */}
          <div className="lg:col-span-3">
            <label htmlFor="operation-motif" className="text-xs font-bold text-slate-300 block mb-1">
              Motif *
            </label>
            <input
              ref={motifInputRef}
              id="operation-motif"
              type="text"
              value={motif}
              onChange={(e) => setMotif(e.target.value)}
              placeholder={
                operationType === 'VIREMENT'
                  ? 'Ex: Versement recettes de la journée'
                  : 'Ex: Achat fournitures boutique'
              }
              required
              className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400 min-h-[44px]"
            />
          </div>

          {/* Montant */}
          <div className="lg:col-span-3">
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="operation-montant" className="text-xs font-bold text-slate-300">
                Montant (GNF) *
              </label>
              {operationType === 'VIREMENT' && soldeDisponibleBoutique > 0 && (
                <button
                  type="button"
                  onClick={() => setMontant(String(Math.round(soldeDisponibleBoutique)))}
                  className="text-[11px] text-amber-400 underline hover:text-amber-300 font-bold"
                >
                  Virer la totalité
                </button>
              )}
            </div>
            <input
              id="operation-montant"
              type="number"
              min="1"
              step="1"
              value={montant}
              onChange={(e) => setMontant(e.target.value)}
              placeholder="0"
              required
              className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white font-bold focus:outline-none focus:border-amber-400 min-h-[44px]"
            />
          </div>

          {formError && (
            <div className="lg:col-span-12 flex items-center gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div className="lg:col-span-12 flex flex-col md:flex-row md:items-center justify-between gap-3 pt-3 border-t border-slate-800">
            <div className="text-xs text-slate-400 flex flex-wrap items-center gap-x-4 gap-y-1">
              {effectiveSelectedPdvId && (
                <span>
                  Espèces disponibles en boutique :{' '}
                  <strong className="text-amber-400">
                    {formatCurrency(soldeDisponibleBoutique)}
                  </strong>
                </span>
              )}
              <span className="text-[11px] text-slate-500">
                {operationType === 'VIREMENT'
                  ? 'Virement validé automatiquement. Il reste annulable depuis l\'historique.'
                  : 'La dépense est enregistrée en espèces sur la boutique sélectionnée.'}
              </span>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className={`px-6 py-3 rounded-2xl text-sm font-bold shadow-lg flex items-center justify-center gap-2 disabled:opacity-50 transition-all ${operationType === 'VIREMENT'
                  ? 'btn-gold'
                  : 'bg-rose-500 hover:bg-rose-400 text-white'
                }`}
            >
              {submitting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Enregistrement...</span>
                </>
              ) : operationType === 'VIREMENT' ? (
                <>
                  <ArrowUpRight className="w-4 h-4" />
                  <span>Effectuer le virement</span>
                </>
              ) : (
                <>
                  <TrendingDown className="w-4 h-4" />
                  <span>Enregistrer la dépense</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      {/* KPI Cards */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 gap-4 ${isVendeur ? 'lg:grid-cols-2' : 'lg:grid-cols-5'}`}>
        {!isVendeur && (
          <>
            {/* KPI Cards admin */}
        <div className="glass-panel p-5 rounded-3xl border border-slate-800 relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
              Total Vendu (Espèces)
            </span>
            <div className="p-2 rounded-xl bg-blue-500/10 text-blue-400 border border-blue-500/20">
              <Banknote className="w-4 h-4" />
            </div>
          </div>
          <p className="text-xl font-black text-white mt-2">
            {formatCurrency(stats.totalVenduEspeces)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">Recettes en liquide générées</p>
        </div>

        <div className="glass-panel p-5 rounded-3xl border border-emerald-500/30 bg-emerald-500/5 relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider">
              Montant Viré PDG
            </span>
            <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
              <ShieldCheck className="w-4 h-4" />
            </div>
          </div>
          <p className="text-xl font-black text-emerald-400 mt-2">
            {formatCurrency(stats.totalVireValide)}
          </p>
          <p className="text-[11px] text-emerald-300/70 mt-1">
            Reçu dans la caisse centrale Admin
          </p>
        </div>  

        <div className="glass-panel p-5 rounded-3xl border border-slate-500/30 bg-slate-500/5 relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-300 uppercase tracking-wider">
              Virements Annulés
            </span>
            <div className="p-2 rounded-xl bg-slate-500/20 text-slate-300 border border-slate-500/30">
              <Ban className="w-4 h-4" />
            </div>
          </div>
          <p className="text-xl font-black text-slate-300 mt-2">
            {formatCurrency(stats.totalVireAnnule)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            Virements annulés, exclus des soldes
          </p>
        </div>
          </>
      )}

        <div className="glass-panel p-5 rounded-3xl border border-rose-500/30 bg-rose-500/5 relative overflow-hidden">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-rose-400 uppercase tracking-wider">
              Dépenses Espèces
            </span>
            <div className="p-2 rounded-xl bg-rose-500/20 text-rose-400 border border-rose-500/30">
              <TrendingDown className="w-4 h-4" />
            </div>
          </div>
          <p className="text-xl font-black text-rose-400 mt-2">
            {formatCurrency(stats.totalDepensesEspeces)}
          </p>
          <p className="text-[11px] text-rose-300/70 mt-1">Charges payées en liquide</p>
        </div>

        <div
          className={`glass-panel p-5 rounded-3xl border relative overflow-hidden ${stats.differenceCaisse > 0
              ? 'border-amber-500/40 bg-gradient-to-br from-amber-500/10 to-transparent'
              : 'border-slate-800'
            }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-amber-300 uppercase tracking-wider">
              Différence / Reste Boutique
            </span>
            <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <p className="text-xl font-black text-amber-400 mt-2">
            {formatCurrency(stats.differenceCaisse)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            Espèces en tiroir non encore virées
          </p>
        </div>
      </div>

      {!isVendeur && (
      /* Rapprochement administrateur */
      <div className="space-y-3">
        <h2 className="text-lg font-bold text-white flex items-center gap-2">
          <Store className="w-5 h-5 text-amber-400" />
          {isRestricted
            ? `Caisse & Rapprochement de votre Boutique (${restrictedBoutiqueName})`
            : 'Rapprochement par Boutique'}
        </h2>
        {visibleSynthese.length === 0 ? (
          <div className="glass-panel rounded-2xl p-8 text-center text-slate-500 border border-slate-800 text-sm">
            Aucune donnée de rapprochement disponible pour cette sélection.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleSynthese.map((s) => (
              <div
                key={s.pointDeVente.id}
                className="glass-panel p-4 rounded-2xl border border-slate-800 space-y-3 hover:border-slate-700 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-bold text-white text-sm">{s.pointDeVente.nom}</h3>
                    <p className="text-[11px] text-slate-400">
                      {s.pointDeVente.codeBoutique}
                      {s.pointDeVente.ville ? ` • ${s.pointDeVente.ville}` : ''}
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      s.ecartRestant > 0
                        ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                        : 'bg-emerald-500/15 text-emerald-400'
                    }`}
                  >
                    {s.ecartRestant > 0 ? 'À Virer' : 'Équilibré'}
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800/80 space-y-1.5 text-xs">
                  <div className="flex justify-between text-slate-400">
                    <span>Ventes Espèces :</span>
                    <span className="font-semibold text-white">{formatCurrency(s.venduEsp)}</span>
                  </div>
                  {s.depEsp > 0 && (
                    <div className="flex justify-between text-rose-400">
                      <span>Dépenses Espèces :</span>
                      <span className="font-semibold">-{formatCurrency(s.depEsp)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-emerald-400">
                    <span>Viré à l&apos;Admin :</span>
                    <span className="font-semibold">{formatCurrency(s.virValide)}</span>
                  </div>
                  {s.virAttente > 0 && (
                    <div className="flex justify-between text-amber-400">
                      <span>En attente validation :</span>
                      <span className="font-semibold">{formatCurrency(s.virAttente)}</span>
                    </div>
                  )}
                  <div className="flex justify-between pt-1.5 border-t border-slate-800 font-bold">
                    <span className="text-slate-300">Reste en Caisse :</span>
                    <span className={s.ecartRestant > 0 ? 'text-amber-400 font-black' : 'text-emerald-400'}>
                      {formatCurrency(s.ecartRestant)}
                    </span>
                  </div>
                </div>

                {s.ecartRestant > 0 && (
                  <button
                    type="button"
                    onClick={() => prefillVirement(s.pointDeVente.id, s.ecartRestant)}
                    className="w-full py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs font-bold hover:bg-amber-500/20 flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    Virer ce solde vers Admin
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      )}

      {/* Filtres & Recherche */}
      <div className="glass-panel p-4 rounded-2xl border border-slate-800 flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="Rechercher par référence, boutique, motif, vendeur, client..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
          />
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-950 border border-slate-800 self-start lg:self-auto">
          {([
            { key: 'TOUS', label: 'Tous' },
            { key: 'VIREMENT', label: 'PDG' },
            { key: 'DEPENSE', label: 'DEPENSE' },
            { key: 'VENTE', label: 'VENTE' },
          ] as const).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setHistoryFilter(tab.key)}
              className={`px-3 py-2 rounded-lg text-xs font-bold transition-colors ${historyFilter === tab.key
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                  : 'text-slate-400 hover:text-white border border-transparent'
                }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {isAdmin ? (
          <div className="relative">
            <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-amber-400 pointer-events-none" />
            <select
              value={filterPdv}
              onChange={(e) => setFilterPdv(e.target.value)}
              className="w-full sm:w-auto pl-9 pr-8 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-amber-300 focus:outline-none cursor-pointer"
            >
              <option value="">Toutes les Boutiques</option>
              {pointsDeVente.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nom}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 border border-amber-500/30 text-xs font-bold text-amber-300 shadow-sm">
            <Store className="w-4 h-4 text-amber-400" />
            <span>Boutique : {restrictedBoutiqueName}</span>
          </div>
        )}
      </div>

      {/* Historique combiné Virements, Dépenses & Ventes */}
      <div className="space-y-3">
        <h2 className="text-lg font-bold text-white flex items-center gap-2">
          <ArrowDownToLine className="w-5 h-5 text-emerald-400" />
          Historique des opérations
          <span className="text-xs font-semibold text-slate-500">
            ({historyItems.length})
          </span>
        </h2>

        {loading ? (
          <div className="glass-panel rounded-3xl p-12 text-center text-slate-500 border border-slate-800">
            Chargement des opérations...
          </div>
        ) : historyItems.length === 0 ? (
          <div className="glass-panel rounded-3xl p-12 text-center text-slate-500 border border-slate-800">
            <Receipt className="w-12 h-12 mx-auto mb-3 opacity-20" />
            <p>Aucune opération enregistrée pour cette sélection.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {historyItems.map((item) => {
              if (item.kind === 'VIREMENT') {
                const v = item.virement;
                const isAttente = v.statut === 'EN_ATTENTE';
                const isAnnule = v.statut === 'ANNULEE';
                return (
                  <motion.div
                    key={`vir-${v.id}`}
                    layout
                    className="glass-panel rounded-2xl border border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                      <div
                        className={`p-3 rounded-xl border flex-shrink-0 ${isAnnule
                            ? 'bg-slate-500/15 border-slate-500/30 text-slate-300'
                            : isAttente
                              ? 'bg-amber-500/15 border-amber-500/30 text-amber-400'
                              : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                          }`}
                      >
                        {isAnnule ? <Ban className="w-5 h-5" /> : isAttente ? <Clock className="w-5 h-5" /> : <CheckCircle className="w-5 h-5" />}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border bg-amber-500/10 text-amber-300 border-amber-500/30">
                            VIREMENT
                          </span>
                          <span className="font-mono text-xs font-bold text-amber-400">
                            {v.reference}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${isAnnule
                                ? 'bg-slate-500/15 text-slate-300 border-slate-500/30'
                                : isAttente
                                  ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                                  : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                              }`}
                          >
                            {isAnnule ? 'ANNULÉ' : isAttente ? 'EN ATTENTE RÉCEPTION' : 'REÇU & ENCAISSÉ ADMIN'}
                          </span>
                        </div>
                        <p className="text-xs text-white font-semibold mt-1">
                          {v.pointDeVente.nom} • {v.utilisateur?.nom || 'Vendeur'}
                        </p>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {formatDate(v.dateCloture)} {v.notes && `• ${v.notes}`}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 border-t sm:border-t-0 pt-3 sm:pt-0 border-slate-800">
                      <div className="text-right">
                        <p className="text-[11px] text-slate-400">Montant Espèces Viré</p>
                        <p className="text-lg font-black text-amber-400">
                          {formatCurrency(v.soldeReel)}
                        </p>
                      </div>

                      {isAdmin &&
                        isAttente &&
                        (confirmingId === v.id ? (
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-amber-300 font-bold whitespace-nowrap">
                              Confirmer réception ?
                            </span>
                            <button
                              type="button"
                              onClick={() => handleValiderReception(v.id)}
                              disabled={validatingId === v.id}
                              className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-bold shadow-lg flex items-center gap-1 transition-colors disabled:opacity-50"
                            >
                              <CheckCircle className="w-3.5 h-3.5" />
                              <span>Oui</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAnnulerVirement(v.id)}
                              disabled={cancellingId === v.id || validatingId === v.id}
                              className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition-colors disabled:opacity-50 shadow-md shadow-rose-600/30"
                              title="Annuler et supprimer ce versement"
                            >
                              <span>
                                {cancellingId === v.id ? 'Annulation...' : 'Non (Annuler)'}
                              </span>
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleValiderReception(v.id)}
                            disabled={validatingId === v.id}
                            className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-bold shadow-lg flex items-center gap-1.5 transition-colors disabled:opacity-50"
                          >
                            <CheckCircle className="w-3.5 h-3.5" />
                            <span>{validatingId === v.id ? 'Validation...' : 'Valider Réception'}</span>
                          </button>
                        ))}

                      <button
                        type="button"
                        onClick={() => handlePrintVirement(v)}
                        className="p-2.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-700 transition-colors"
                        title="Imprimer décharge / reçu"
                      >
                        <Printer className="w-4 h-4" />
                      </button>

                      {isAdmin &&
                        !isAttente &&
                        !isAnnule &&
                        (confirmingId === v.id ? (
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-rose-300 font-bold whitespace-nowrap">
                              Annuler ce virement ?
                            </span>
                            <button
                              type="button"
                              onClick={() => handleAnnulerVirement(v.id)}
                              disabled={cancellingId === v.id}
                              className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow-md shadow-rose-600/30 transition-colors disabled:opacity-50"
                            >
                              <span>{cancellingId === v.id ? 'Annulation...' : 'Oui, annuler'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmingId(null)}
                              className="px-3 py-1.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 hover:text-white text-xs font-bold transition-colors"
                            >
                              Non
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmingId(v.id)}
                            className="px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 hover:bg-rose-500/20 text-xs font-bold flex items-center gap-1.5 transition-colors"
                            title="Annuler ce virement"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            <span>Annuler</span>
                          </button>
                        ))}

                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => setVirementToDelete(v)}
                          className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 hover:bg-rose-500/20 hover:border-rose-500/50 transition-colors"
                          title="Supprimer définitivement ce virement"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </motion.div>
                );
              }

              if (item.kind === 'VENTE') {
                const v = item.vente;
                const estPaye = v.statutPaiement === 'PAYE' || (v.montantRestant || 0) <= 0;
                const estPartiel = v.statutPaiement === 'PARTIEL';
                return (
                  <motion.div
                    key={`vte-${v.id}`}
                    layout
                    className="glass-panel rounded-2xl border border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                      <div className={`p-3 rounded-xl border flex-shrink-0 ${estPaye
                          ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                          : estPartiel
                            ? 'bg-amber-500/15 border-amber-500/30 text-amber-400'
                            : 'bg-rose-500/15 border-rose-500/30 text-rose-400'
                        }`}
                      >
                        <Receipt className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border bg-blue-500/10 text-blue-300 border-blue-500/30">
                            VENTE
                          </span>
                          <span className="font-mono text-xs font-bold text-amber-400">{v.reference}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${estPaye
                              ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                              : estPartiel
                                ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                                : 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                            }`}
                          >
                            {estPaye ? 'PAYÉE' : estPartiel ? 'COMMENCER' : 'IMPAYÉE'}
                          </span>
                        </div>
                        <p className="text-sm text-white font-semibold mt-1">
                          {v.nomClient || v.client?.nom || 'Client Comptant'}
                        </p>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {v.pointVente?.nom} {v.pointVente?.codeBoutique ? `(${v.pointVente.codeBoutique})` : ''}
                          {v.vendeur?.nom ? ` • ${v.vendeur.nom}` : ''} • {v.modePaiement}
                        </p>
                        <p className="text-xs text-slate-400 mt-0.5">{formatDate(v.dateVente)}</p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 border-t sm:border-t-0 pt-3 sm:pt-0 border-slate-800">
                      <div className="text-right">
                        <p className="text-[11px] text-slate-400">Montant de la vente</p>
                        <p className="text-lg font-black text-amber-400">{formatCurrency(v.total)}</p>
                        {(v.montantRestant || 0) > 0 && (
                          <p className="text-[11px] text-rose-400 font-semibold">
                            Reste : {formatCurrency(v.montantRestant)}
                          </p>
                        )}
                      </div>
                    </div>
                  </motion.div>
                );
              }

              const d = item.depense;
              return (
                <motion.div
                  key={`dep-${d.id}`}
                  layout
                  className="glass-panel rounded-2xl border border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                    <div className="p-3 rounded-xl border flex-shrink-0 bg-rose-500/15 border-rose-500/30 text-rose-400">
                      <TrendingDown className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border bg-rose-500/10 text-rose-300 border-rose-500/30">
                          DÉPENSE
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border bg-slate-800 text-slate-300 border-slate-700">
                          {d.categorie || 'DIVERS'}
                        </span>
                      </div>
                      <p className="text-sm text-white font-semibold mt-1">{d.motif}</p>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {d.pointDeVente.nom} ({d.pointDeVente.codeBoutique})
                        {d.utilisateur?.nom ? ` • ${d.utilisateur.nom}` : ''}
                        {d.beneficiaire ? ` • ${d.beneficiaire}` : ''}
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5">{formatDate(d.dateDepense)}</p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 border-t sm:border-t-0 pt-3 sm:pt-0 border-slate-800">
                    <div className="text-right">
                      <p className="text-[11px] text-slate-400">Montant de la dépense</p>
                      <p className="text-lg font-black text-rose-400">
                        -{formatCurrency(d.montant)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handlePrintDepense(d)}
                      className="p-2.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-700 transition-colors"
                      title="Imprimer le reçu de dépense"
                    >
                      <Printer className="w-4 h-4" />
                    </button>
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}
      </div>

      {/* MODAL CONFIRMATION SUPPRESSION VIREMENT */}
      <AnimatePresence>
        {virementToDelete && (
          <AnimatedModal
            isOpen={Boolean(virementToDelete)}
            onClose={() => !deletingVirement && setVirementToDelete(null)}
            title="Supprimer le Virement d'Espèces"
            subtitle={`Réf: ${virementToDelete?.reference || ''}`}
          >
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-3 text-rose-300 text-sm">
                <AlertTriangle className="w-5 h-5 text-rose-400 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-white">Attention : Annulation définitive</p>
                  <p className="text-xs text-rose-200/90 mt-1">
                    Êtes-vous sûr de vouloir supprimer définitivement le virement{' '}
                    <strong className="text-white font-mono">{virementToDelete.reference}</strong> ?
                  </p>
                  <ul className="text-xs text-slate-300 list-disc list-inside mt-2 space-y-1">
                    <li>
                      Boutique : <strong>{virementToDelete.pointDeVente.nom}</strong>
                    </li>
                    <li>
                      Montant :{' '}
                      <strong className="text-amber-400">
                        {formatCurrency(virementToDelete.soldeReel || 0)}
                      </strong>
                    </li>
                    <li>
                      Statut : <strong className="uppercase">{virementToDelete.statut}</strong>
                    </li>
                    <li>
                      Émetteur : <strong>{virementToDelete.utilisateur?.nom || 'Vendeur'}</strong>
                    </li>
                    <li className="text-slate-400">
                      Ce versement sera retiré des totaux virés et réajustera la caisse.
                    </li>
                  </ul>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  disabled={deletingVirement}
                  onClick={() => setVirementToDelete(null)}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition-colors disabled:opacity-50"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={deletingVirement}
                  onClick={handleConfirmDeleteVirement}
                  className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black shadow-lg shadow-rose-600/30 flex items-center gap-2 transition-all disabled:opacity-50"
                >
                  <Trash2 className="w-4 h-4" />
                  {deletingVirement ? 'Suppression en cours...' : 'Oui, supprimer le virement'}
                </button>
              </div>
            </div>
          </AnimatedModal>
        )}
      </AnimatePresence>
    </div>
  );
}

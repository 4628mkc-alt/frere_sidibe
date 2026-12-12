'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Wallet,
  Plus,
  Search,
  UserCheck,
  Building2,
  Calendar,
  Printer,
  CheckCircle,
  RefreshCw,
  Phone,
  X,
  User,
  Edit,
  Trash2,
  FileDown,
  MessageCircle,
  AlertTriangle,
} from 'lucide-react';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useSettings } from '@/contexts/SettingsContext';
import { useToast } from '@/contexts/ToastContext';
import {
  FRENCH_MONTHS,
  getAvailablePayrollYears,
  getCurrentPayrollPeriod,
  getMonthOptionsForYear,
  parseSalaireMetadata,
  PayslipDetails,
  toMoisKey,
} from '@/lib/payrollUtils';
import {
  downloadPayslipPdf,
  sendPayslipViaWhatsApp,
} from '@/lib/payslipPdf';

interface PointDeVente {
  id: number;
  nom: string;
  codeBoutique: string;
  ville?: string;
}

interface Vendeur {
  id: number;
  nom: string;
  telephone?: string;
  role: string;
  pointVenteDefaut?: { id: number; nom: string; codeBoutique: string };
}

interface SalaireRecord {
  id: number;
  pointDeVenteId: number;
  dateDepense: string;
  utilisateurId?: number;
  motif: string;
  montant: number;
  modePaiement: string;
  beneficiaire?: string;
  justificatif?: string | null;
  details?: PayslipDetails;
  pointDeVente: PointDeVente;
  utilisateur?: { id: number; nom: string; role: string; telephone?: string };
}

export default function SalairesPage() {
  const { settings } = useSettings();
  const { showSuccess, showError, showWarning } = useToast();

  const [salaires, setSalaires] = useState<SalaireRecord[]>([]);
  const [vendeurs, setVendeurs] = useState<Vendeur[]>([]);
  const [pointsDeVente, setPointsDeVente] = useState<PointDeVente[]>([]);
  const [loading, setLoading] = useState(true);
  const [totalMontant, setTotalMontant] = useState(0);

  // Date système pour mise à jour automatique de la période (décembre -> janvier => +1 an automatiquement)
  const [currentPeriod, setCurrentPeriod] = useState(() => getCurrentPayrollPeriod());
  const [serverYears, setServerYears] = useState<number[]>([]);

  // Filtres
  const [filterPdv, setFilterPdv] = useState('');
  const [filterVendeur, setFilterVendeur] = useState('');
  const [filterAnnee, setFilterAnnee] = useState('');
  const [filterMoisNum, setFilterMoisNum] = useState('');
  const [search, setSearch] = useState('');

  // Modal Création / Modification Bulletin de Paie
  const [showModal, setShowModal] = useState(false);
  const [editingItem, setEditingItem] = useState<SalaireRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [selectedVendeurId, setSelectedVendeurId] = useState('');
  const [selectedPdvId, setSelectedPdvId] = useState('');
  const [formAnnee, setFormAnnee] = useState<number>(() => getCurrentPayrollPeriod().year);
  const [formMoisNum, setFormMoisNum] = useState<number>(() => getCurrentPayrollPeriod().month);
  const [salaireBase, setSalaireBase] = useState('');
  const [prime, setPrime] = useState('');
  const [deductions, setDeductions] = useState('');
  const [modePaiement, setModePaiement] = useState('ESPECES');
  const [notes, setNotes] = useState('');

  // Modal Suppression
  const [deletingItem, setDeletingItem] = useState<SalaireRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Modal WhatsApp si téléphone manquant
  const [whatsappTarget, setWhatsappTarget] = useState<SalaireRecord | null>(null);
  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [sendingWhatsAppId, setSendingWhatsAppId] = useState<number | null>(null);
  const [generatingPdfId, setGeneratingPdfId] = useState<number | null>(null);

  // Impression directe
  const [receiptItem, setReceiptItem] = useState<SalaireRecord | null>(null);

  // Actualisation automatique lors du passage à un nouveau mois/nouvelle année (ex: 31 déc -> 1er janv 2027/2028)
  useEffect(() => {
    const syncClock = () => {
      const latest = getCurrentPayrollPeriod();
      setCurrentPeriod((prev) => {
        if (prev.year !== latest.year || prev.month !== latest.month) {
          return latest;
        }
        return prev;
      });
    };

    window.addEventListener('focus', syncClock);
    const intervalId = window.setInterval(syncClock, 60_000);
    return () => {
      window.removeEventListener('focus', syncClock);
      window.clearInterval(intervalId);
    };
  }, []);

  const availableYears = useMemo(() => {
    const recordYears = salaires.map((s) => (s.details || parseSalaireMetadata(s)).annee);
    return getAvailablePayrollYears(new Date(), [...serverYears, ...recordYears, formAnnee]);
  }, [salaires, serverYears, formAnnee]);

  const formMonthOptions = useMemo(() => getMonthOptionsForYear(formAnnee), [formAnnee]);

  const filterMonthOptions = useMemo(() => {
    const targetYear = filterAnnee ? parseInt(filterAnnee, 10) : currentPeriod.year;
    return getMonthOptionsForYear(targetYear);
  }, [filterAnnee, currentPeriod.year]);

  const buildSalairesUrl = useCallback(() => {
    const params = new URLSearchParams();
    if (filterPdv) params.append('pointVenteId', filterPdv);
    if (filterVendeur) params.append('utilisateurId', filterVendeur);
    if (filterAnnee) params.append('annee', filterAnnee);
    if (filterMoisNum) params.append('mois', filterMoisNum);
    return `/api/salaires?${params.toString()}`;
  }, [filterPdv, filterVendeur, filterAnnee, filterMoisNum]);

  const applySalairesResponse = useCallback(
    (json: {
      success?: boolean;
      salaires?: SalaireRecord[];
      vendeurs?: Vendeur[];
      pointsDeVente?: PointDeVente[];
      totalMontant?: number;
      availableYears?: number[];
      currentPeriod?: { year: number; month: number; moisKey: string; label: string };
    }) => {
      if (!json?.success) return;
      setSalaires(json.salaires || []);
      setVendeurs(json.vendeurs || []);
      setPointsDeVente(json.pointsDeVente || []);
      setTotalMontant(json.totalMontant || 0);
      if (Array.isArray(json.availableYears)) {
        setServerYears(json.availableYears);
      }
      if (json.currentPeriod?.year && json.currentPeriod?.month) {
        setCurrentPeriod(json.currentPeriod);
      }
    },
    []
  );

  const fetchSalaires = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch(buildSalairesUrl());
      const json = await res.json();
      applySalairesResponse(json);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [buildSalairesUrl, applySalairesResponse]);

  useEffect(() => {
    const controller = new AbortController();
    fetch(buildSalairesUrl(), { signal: controller.signal })
      .then((res) => res.json())
      .then((json) => applySalairesResponse(json))
      .catch((err) => {
        if (err instanceof Error && err.name === 'AbortError') return;
        console.error(err);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [buildSalairesUrl, applySalairesResponse]);

  // Auto-remplir la boutique du vendeur
  const handleSelectVendeur = (id: string) => {
    setSelectedVendeurId(id);
    const v = vendeurs.find((x) => String(x.id) === id);
    if (v?.pointVenteDefaut) {
      setSelectedPdvId(String(v.pointVenteDefaut.id));
    }
  };

  const resetForm = () => {
    const latest = getCurrentPayrollPeriod();
    setCurrentPeriod(latest);
    setEditingItem(null);
    setSelectedVendeurId('');
    setSelectedPdvId('');
    setFormAnnee(latest.year);
    setFormMoisNum(latest.month);
    setSalaireBase('');
    setPrime('');
    setDeductions('');
    setModePaiement('ESPECES');
    setNotes('');
  };

  const openCreateModal = () => {
    resetForm();
    setShowModal(true);
  };

  const openEditModal = (item: SalaireRecord) => {
    const details = item.details || parseSalaireMetadata(item);
    setEditingItem(item);
    setSelectedVendeurId(item.utilisateurId ? String(item.utilisateurId) : '');
    setSelectedPdvId(String(item.pointDeVenteId));
    setFormAnnee(details.annee);
    setFormMoisNum(details.moisNum);
    setSalaireBase(String(details.salaireBase || item.montant));
    setPrime(details.prime > 0 ? String(details.prime) : '');
    setDeductions(details.deductions > 0 ? String(details.deductions) : '');
    setModePaiement(item.modePaiement || 'ESPECES');
    setNotes(details.notes || '');
    setShowModal(true);
  };

  // Calcul Net dynamique
  const baseNum = parseFloat(salaireBase) || 0;
  const primeNum = parseFloat(prime) || 0;
  const deducNum = parseFloat(deductions) || 0;
  const netCalcule = Math.max(0, baseNum + primeNum - deducNum);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVendeurId || !selectedPdvId || baseNum <= 0) {
      showWarning('Veuillez sélectionner un vendeur, une boutique et saisir le salaire de base.');
      return;
    }

    const v = vendeurs.find((x) => String(x.id) === selectedVendeurId);
    const moisKey = toMoisKey(formAnnee, formMoisNum);

    try {
      setSubmitting(true);
      const isEdit = Boolean(editingItem);
      const url = isEdit ? `/api/salaires/${editingItem!.id}` : '/api/salaires';
      const method = isEdit ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          utilisateurId: selectedVendeurId,
          pointDeVenteId: selectedPdvId,
          mois: moisKey,
          annee: formAnnee,
          moisNum: formMoisNum,
          salaireBase: baseNum,
          prime: primeNum,
          deductions: deducNum,
          modePaiement,
          beneficiaire: v?.nom || editingItem?.beneficiaire || '',
          notes,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setShowModal(false);
        resetForm();
        fetchSalaires();
        showSuccess(
          isEdit
            ? 'Le bulletin de paie a été modifié avec succès.'
            : 'Le bulletin de paie a été enregistré.',
          isEdit ? 'Bulletin modifié' : 'Salaire enregistré'
        );
      } else {
        showError(json.error || "Erreur lors de l'enregistrement", 'Erreur bulletin');
      }
    } catch (err) {
      console.error(err);
      showError('Erreur réseau lors de la sauvegarde', 'Erreur réseau');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingItem) return;
    try {
      setDeleting(true);
      const res = await fetch(`/api/salaires/${deletingItem.id}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (json.success) {
        setDeletingItem(null);
        fetchSalaires();
        showSuccess('Le bulletin de paie a été supprimé.', 'Bulletin supprimé');
      } else {
        showError(json.error || 'Erreur lors de la suppression', 'Erreur suppression');
      }
    } catch (err) {
      console.error(err);
      showError('Erreur réseau lors de la suppression', 'Erreur réseau');
    } finally {
      setDeleting(false);
    }
  };

  const handleDownloadPdf = async (item: SalaireRecord) => {
    try {
      setGeneratingPdfId(item.id);
      const devise = settings.symboleDevise || settings.devise || 'GNF';
      const fileName = await downloadPayslipPdf(item, {
        devise,
        company: {
          companyName: settings.companyName,
          logoUrl: settings.logoUrl,
          description: settings.description,
          telephone: settings.telephone,
          email: settings.email,
          adresse: settings.adresse,
        },
      });
      showSuccess(`Bulletin "${fileName}" téléchargé en PDF.`, 'PDF généré');
    } catch (err) {
      console.error('Erreur génération PDF bulletin:', err);
      showError('Impossible de générer le bulletin PDF.', 'Erreur PDF');
    } finally {
      setGeneratingPdfId(null);
    }
  };

  const executeWhatsAppSend = async (item: SalaireRecord, overridePhone?: string) => {
    try {
      setSendingWhatsAppId(item.id);
      const devise = settings.symboleDevise || settings.devise || 'GNF';
      const result = await sendPayslipViaWhatsApp(item, {
        devise,
        overridePhone,
        company: {
          companyName: settings.companyName,
          logoUrl: settings.logoUrl,
          description: settings.description,
          telephone: settings.telephone,
          email: settings.email,
          adresse: settings.adresse,
        },
      });
      if (!result.success) return;

      if (result.mode === 'shared') {
        showSuccess('Bulletin de paie PDF transmis via WhatsApp.', 'WhatsApp');
      } else {
        showSuccess(
          `Le bulletin PDF "${result.fileName}" a été téléchargé et WhatsApp s'est ouvert : joignez le PDF dans la discussion.`,
          'Prêt pour WhatsApp'
        );
      }
    } catch (err) {
      console.error('Erreur partage WhatsApp:', err);
      showError("Impossible d'ouvrir WhatsApp pour ce bulletin.", 'Erreur WhatsApp');
    } finally {
      setSendingWhatsAppId(null);
    }
  };

  const handleWhatsAppClick = (item: SalaireRecord) => {
    if (item.utilisateur?.telephone && item.utilisateur.telephone.trim()) {
      executeWhatsAppSend(item);
      return;
    }
    setWhatsappPhone('');
    setWhatsappTarget(item);
  };

  const handlePrint = (item: SalaireRecord) => {
    setReceiptItem(item);
    setTimeout(() => {
      window.print();
    }, 300);
  };

  const filtered = salaires.filter((s) => {
    const q = search.toLowerCase();
    const details = s.details || parseSalaireMetadata(s);
    return (
      (s.beneficiaire || '').toLowerCase().includes(q) ||
      (s.utilisateur?.nom || '').toLowerCase().includes(q) ||
      (s.motif || '').toLowerCase().includes(q) ||
      (s.pointDeVente?.nom || '').toLowerCase().includes(q) ||
      details.periodLabel.toLowerCase().includes(q)
    );
  });

  const filteredTotalMontant = useMemo(
    () => (search.trim() ? filtered.reduce((sum, s) => sum + s.montant, 0) : totalMontant),
    [search, filtered, totalMontant]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-white flex items-center gap-3">
            <span className="p-2 rounded-2xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
              <Wallet className="w-6 h-6" />
            </span>
            Paiement des Salaires Vendeurs
          </h1>
          <p className="text-slate-400 text-sm mt-1">
            Gestion des bulletins de paie, téléchargement PDF, envoi WhatsApp • Période en cours :{' '}
            <span className="text-amber-400 font-bold">{currentPeriod.label}</span>
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={fetchSalaires}
            title="Actualiser"
            className="p-3 rounded-2xl bg-slate-900 border border-slate-700 text-slate-300 hover:text-white"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <motion.button
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.97 }}
            onClick={openCreateModal}
            className="btn-gold px-5 py-3 rounded-2xl flex items-center gap-2 text-sm font-bold shadow-lg"
          >
            <Plus className="w-4 h-4" />
            Payer un Salaire
          </motion.button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="glass-panel p-4 rounded-2xl border border-slate-800 text-center">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Masse Salariale Versée</p>
          <p className="text-xl font-black text-emerald-400 mt-1">{formatCurrency(filteredTotalMontant)}</p>
        </div>
        <div className="glass-panel p-4 rounded-2xl border border-slate-800 text-center">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Bulletins Affichés</p>
          <p className="text-xl font-black text-white mt-1">{filtered.length}</p>
        </div>
        <div className="glass-panel p-4 rounded-2xl border border-slate-800 text-center">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Vendeurs & Gérants</p>
          <p className="text-xl font-black text-sky-400 mt-1">{vendeurs.length}</p>
        </div>
        <div className="glass-panel p-4 rounded-2xl border border-slate-800 text-center">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Boutiques Couvertes</p>
          <p className="text-xl font-black text-amber-400 mt-1">{pointsDeVente.length}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="glass-panel p-4 rounded-2xl border border-slate-800 flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="Rechercher par vendeur, boutique, mois..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Année filter */}
          <div className="relative">
            <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-purple-400 pointer-events-none" />
            <select
              value={filterAnnee}
              onChange={(e) => setFilterAnnee(e.target.value)}
              className="pl-9 pr-7 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-purple-300 focus:outline-none cursor-pointer"
            >
              <option value="">Toutes les Années</option>
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  Année {yr}
                </option>
              ))}
            </select>
          </div>

          {/* Mois list filter */}
          <div className="relative">
            <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-emerald-400 pointer-events-none" />
            <select
              value={filterMoisNum}
              onChange={(e) => setFilterMoisNum(e.target.value)}
              className="pl-9 pr-7 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-emerald-300 focus:outline-none cursor-pointer"
            >
              <option value="">Tous les Mois</option>
              {filterMonthOptions.map((m) => (
                <option key={m.month} value={m.month}>
                  {filterAnnee ? m.label : `${FRENCH_MONTHS[m.month - 1].label}`}
                </option>
              ))}
            </select>
          </div>

          {/* Boutique filter */}
          <div className="relative">
            <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-amber-400 pointer-events-none" />
            <select
              value={filterPdv}
              onChange={(e) => setFilterPdv(e.target.value)}
              className="pl-9 pr-7 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-amber-300 focus:outline-none cursor-pointer"
            >
              <option value="">Toutes les Boutiques</option>
              {pointsDeVente.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nom}
                </option>
              ))}
            </select>
          </div>

          {/* Vendeur filter */}
          <div className="relative">
            <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-sky-400 pointer-events-none" />
            <select
              value={filterVendeur}
              onChange={(e) => setFilterVendeur(e.target.value)}
              className="pl-9 pr-7 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-sky-300 focus:outline-none cursor-pointer"
            >
              <option value="">Tous les Vendeurs</option>
              {vendeurs.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.nom} ({v.role})
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Table list */}
      <div className="space-y-3">
        {loading ? (
          <div className="glass-panel rounded-3xl p-12 text-center text-slate-500 border border-slate-800">
            Chargement des salaires...
          </div>
        ) : filtered.length === 0 ? (
          <div className="glass-panel rounded-3xl p-12 text-center text-slate-500 border border-slate-800">
            <Wallet className="w-12 h-12 mx-auto mb-3 opacity-20" />
            <p>Aucun bulletin de paie enregistré pour ces critères.</p>
          </div>
        ) : (
          filtered.map((s) => {
            const details = s.details || parseSalaireMetadata(s);
            return (
              <motion.div
                key={s.id}
                layout
                className="glass-panel rounded-2xl border border-slate-800 p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4"
              >
                <div className="flex items-start sm:items-center gap-3 min-w-0">
                  <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex-shrink-0">
                    <UserCheck className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-white text-base">
                        {s.beneficiaire || s.utilisateur?.nom || 'Vendeur'}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-purple-500/15 text-purple-300 border border-purple-500/30">
                        {details.periodLabel}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                        PAYÉ
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-300">
                        {s.modePaiement}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 mt-1 line-clamp-1">{s.motif}</p>
                    <div className="flex items-center gap-2 text-xs text-slate-400 mt-1 flex-wrap">
                      <span className="text-amber-400 font-semibold">{s.pointDeVente.nom}</span>
                      <span>•</span>
                      <span>Payé le {formatDate(s.dateDepense)}</span>
                      {s.utilisateur?.telephone && (
                        <>
                          <span>•</span>
                          <span className="flex items-center gap-1">
                            <Phone className="w-3 h-3 text-slate-400" /> {s.utilisateur.telephone}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between xl:justify-end gap-2.5 border-t xl:border-t-0 pt-3 xl:pt-0 border-slate-800">
                  <div className="text-left xl:text-right mr-1 sm:mr-2">
                    <p className="text-[11px] text-slate-400">Montant Net</p>
                    <p className="text-lg font-black text-emerald-400">{formatCurrency(s.montant)}</p>
                  </div>

                  {/* Action PDF */}
                  <button
                    type="button"
                    onClick={() => handleDownloadPdf(s)}
                    disabled={generatingPdfId === s.id}
                    title="Télécharger le bulletin en PDF"
                    className="px-3 py-2 rounded-xl bg-sky-500/15 border border-sky-500/30 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 flex items-center gap-1.5 transition-colors disabled:opacity-50"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    <span>{generatingPdfId === s.id ? 'PDF...' : 'PDF'}</span>
                  </button>

                  {/* Action WhatsApp */}
                  <button
                    type="button"
                    onClick={() => handleWhatsAppClick(s)}
                    disabled={sendingWhatsAppId === s.id}
                    title="Envoyer le bulletin via WhatsApp"
                    className="px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 flex items-center gap-1.5 transition-colors disabled:opacity-50"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>{sendingWhatsAppId === s.id ? 'Envoi...' : 'WhatsApp'}</span>
                  </button>

                  {/* Action Imprimer */}
                  <button
                    type="button"
                    onClick={() => handlePrint(s)}
                    title="Imprimer le bulletin"
                    className="px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-700 flex items-center gap-1.5 transition-colors"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Imprimer</span>
                  </button>

                  {/* Action Modifier */}
                  <button
                    type="button"
                    onClick={() => openEditModal(s)}
                    title="Modifier ce bulletin de paie"
                    className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 hover:bg-amber-500/20 transition-colors"
                  >
                    <Edit className="w-4 h-4" />
                  </button>

                  {/* Action Supprimer */}
                  <button
                    type="button"
                    onClick={() => setDeletingItem(s)}
                    title="Supprimer ce bulletin de paie"
                    className="p-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 hover:bg-rose-500/20 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </motion.div>
            );
          })
        )}
      </div>

      {/* MODAL CRÉATION / MODIFICATION BULLETIN DE PAIE */}
      <AnimatePresence>
        {showModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/70 backdrop-blur-sm"
              onClick={() => setShowModal(false)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative w-full max-w-lg bg-slate-900 border border-slate-700 rounded-3xl p-6 shadow-2xl z-10 max-h-[92vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between mb-5">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                    <Wallet className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-xl font-black text-white">
                      {editingItem ? 'Modifier le Bulletin de Paie' : 'Paiement de Salaire'}
                    </h2>
                    <p className="text-xs text-slate-400">
                      {editingItem
                        ? `Modification du bulletin BP-${String(editingItem.id).padStart(5, '0')}`
                        : 'Rémunération vendeur ou gérant de boutique'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                {/* Vendeur & Boutique */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-slate-300 block mb-1">Vendeur / Gérant *</label>
                    <select
                      value={selectedVendeurId}
                      onChange={(e) => handleSelectVendeur(e.target.value)}
                      required
                      className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-400"
                    >
                      <option value="">-- Sélectionner --</option>
                      {vendeurs.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.nom} ({v.role})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-300 block mb-1">Boutique Rattachée *</label>
                    <select
                      value={selectedPdvId}
                      onChange={(e) => setSelectedPdvId(e.target.value)}
                      required
                      className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-400"
                    >
                      <option value="">-- Sélectionner --</option>
                      {pointsDeVente.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nom}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Liste des mois avec l'année concernée (auto-mise à jour chaque nouvelle année) */}
                <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5" />
                      Période de Paie Concernée *
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Actuel : <strong className="text-white">{currentPeriod.label}</strong>
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="text-[11px] font-semibold text-slate-400 block mb-1">
                        Liste des Mois ({formAnnee}) *
                      </label>
                      <select
                        value={formMoisNum}
                        onChange={(e) => setFormMoisNum(parseInt(e.target.value, 10))}
                        required
                        className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white font-semibold focus:outline-none focus:border-emerald-400"
                      >
                        {formMonthOptions.map((opt) => (
                          <option key={opt.moisKey} value={opt.month}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-[11px] font-semibold text-slate-400 block mb-1">
                        Année *
                      </label>
                      <select
                        value={formAnnee}
                        onChange={(e) => setFormAnnee(parseInt(e.target.value, 10))}
                        required
                        className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-amber-500/40 text-sm text-amber-300 font-bold focus:outline-none focus:border-amber-400"
                      >
                        {availableYears.map((yr) => (
                          <option key={yr} value={yr}>
                            {yr}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {/* Mode de Paiement */}
                <div>
                  <label className="text-xs font-bold text-slate-300 block mb-1">Mode de Paiement</label>
                  <select
                    value={modePaiement}
                    onChange={(e) => setModePaiement(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-400"
                  >
                    <option value="ESPECES">Espèces</option>
                    <option value="ORANGE_MONEY">Orange Money Guinée</option>
                    <option value="WAVE">Wave</option>
                    <option value="VIREMENT">Virement Bancaire</option>
                    <option value="CHEQUE">Chèque</option>
                  </select>
                </div>

                {/* Salaire Base, Primes, Déductions */}
                <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-3">
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-[11px] font-bold text-slate-400 block mb-1">Salaire Base *</label>
                      <input
                        type="number"
                        min="1"
                        value={salaireBase}
                        onChange={(e) => setSalaireBase(e.target.value)}
                        placeholder="0"
                        required
                        className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-emerald-400"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-emerald-400 block mb-1">+ Primes</label>
                      <input
                        type="number"
                        min="0"
                        value={prime}
                        onChange={(e) => setPrime(e.target.value)}
                        placeholder="0"
                        className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-emerald-400 focus:outline-none focus:border-emerald-400"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-rose-400 block mb-1">- Retenues</label>
                      <input
                        type="number"
                        min="0"
                        value={deductions}
                        onChange={(e) => setDeductions(e.target.value)}
                        placeholder="0"
                        className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-rose-400 focus:outline-none focus:border-rose-400"
                      />
                    </div>
                  </div>

                  {/* Dynamic Net */}
                  <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-between">
                    <span className="text-xs font-bold text-emerald-300">Salaire Net à Payer :</span>
                    <span className="text-base font-black text-emerald-400">{formatCurrency(netCalcule)}</span>
                  </div>
                </div>

                {/* Notes */}
                <div>
                  <label className="text-xs font-bold text-slate-300 block mb-1">Notes / Référence Reçu</label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Ex: Prime d'objectif incluse..."
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400"
                  />
                </div>

                <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setShowModal(false)}
                    className="px-4 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold hover:text-white"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || baseNum <= 0}
                    className="btn-gold px-6 py-2.5 rounded-xl text-xs font-black shadow-lg flex items-center gap-2 disabled:opacity-50"
                  >
                    {submitting ? (
                      <span>Enregistrement...</span>
                    ) : (
                      <>
                        <CheckCircle className="w-4 h-4" />
                        <span>{editingItem ? 'Enregistrer les Modifications' : 'Valider le Paiement'}</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* MODAL CONFIRMATION SUPPRESSION BULLETIN */}
      <AnimatePresence>
        {deletingItem && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/75 backdrop-blur-sm"
              onClick={() => !deleting && setDeletingItem(null)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 16 }}
              className="relative w-full max-w-md bg-slate-900 border border-slate-700 rounded-3xl p-6 shadow-2xl z-10 space-y-4"
            >
              <div className="flex items-start gap-3 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30">
                <AlertTriangle className="w-5 h-5 text-rose-400 flex-shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h3 className="font-bold text-white text-sm">
                    Supprimer ce bulletin de paie ?
                  </h3>
                  <p className="text-xs text-slate-300">
                    Salarié :{' '}
                    <strong>{deletingItem.beneficiaire || deletingItem.utilisateur?.nom || 'Vendeur'}</strong>
                  </p>
                  <p className="text-xs text-slate-300">
                    Période :{' '}
                    <strong>{(deletingItem.details || parseSalaireMetadata(deletingItem)).periodLabel}</strong>
                    {' '}• Net : <strong className="text-emerald-400">{formatCurrency(deletingItem.montant)}</strong>
                  </p>
                  <p className="text-[11px] text-slate-400 pt-1">
                    Cette action supprimera définitivement ce bulletin de paie et retirera ce montant de la masse salariale.
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeletingItem(null)}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold hover:text-white"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleConfirmDelete}
                  className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow-lg shadow-rose-600/30 flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{deleting ? 'Suppression...' : 'Confirmer la Suppression'}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* MODAL NUMÉRO WHATSAPP SI NON RENSEIGNÉ */}
      <AnimatePresence>
        {whatsappTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/75 backdrop-blur-sm"
              onClick={() => setWhatsappTarget(null)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 16 }}
              className="relative w-full max-w-md bg-slate-900 border border-slate-700 rounded-3xl p-6 shadow-2xl z-10 space-y-4"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                    <MessageCircle className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-white">Envoyer via WhatsApp</h3>
                    <p className="text-xs text-slate-400">
                      {whatsappTarget.beneficiaire || whatsappTarget.utilisateur?.nom || 'Vendeur'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setWhatsappTarget(null)}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-300 block mb-1">
                  Numéro WhatsApp du destinataire (optionnel)
                </label>
                <input
                  type="tel"
                  value={whatsappPhone}
                  onChange={(e) => setWhatsappPhone(e.target.value)}
                  placeholder="Ex: 622 00 00 00"
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400"
                />
                <p className="text-[11px] text-slate-400 mt-1.5">
                  Aucun téléphone n&apos;est enregistré sur le profil de ce salarié. Saisissez un numéro ou laissez vide pour choisir le contact directement dans WhatsApp.
                </p>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setWhatsappTarget(null)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold hover:text-white"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = whatsappTarget;
                    const phone = whatsappPhone;
                    setWhatsappTarget(null);
                    executeWhatsAppSend(target, phone);
                  }}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>Ouvrir WhatsApp</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Printable Bulletin de Paie Section */}
      {receiptItem && (
        <div id="print-bulletin-container" className="hidden print:block fixed inset-0 bg-white text-black p-8 font-sans z-50">
          <div className="max-w-md mx-auto border-2 border-black p-6 space-y-4">
            <div className="text-center border-b pb-3">
              <h2 className="text-xl font-bold uppercase tracking-wider">
                {settings.companyName || 'SIDIBÉ MULTI-SERVICES'}
              </h2>
              <p className="text-xs text-gray-600">
                {settings.description || 'Commerce Général, Import-Export & Services'}
              </p>
              <p className="text-xs font-bold text-gray-800 mt-1">Boutique: {receiptItem.pointDeVente.nom}</p>
            </div>

            <div className="text-center py-1 bg-gray-100 border">
              <h3 className="text-sm font-black uppercase">
                BULLETIN / REÇU DE SALAIRE • {(receiptItem.details || parseSalaireMetadata(receiptItem)).periodLabel}
              </h3>
            </div>

            <div className="text-xs space-y-1.5 border-b pb-3">
              <div className="flex justify-between">
                <span className="text-gray-600">Date de paiement :</span>
                <span className="font-bold">{new Date(receiptItem.dateDepense).toLocaleDateString('fr-FR')}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-600">Bénéficiaire :</span>
                <span className="font-bold">{receiptItem.beneficiaire || receiptItem.utilisateur?.nom}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-600">Téléphone :</span>
                <span>{receiptItem.utilisateur?.telephone || '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-600">Mode de règlement :</span>
                <span className="font-bold">{receiptItem.modePaiement}</span>
              </div>
            </div>

            <div className="text-xs space-y-2 border-b pb-3">
              <p className="font-semibold text-gray-700">Détails :</p>
              <p className="text-gray-800 bg-gray-50 p-2 rounded border">{receiptItem.motif}</p>
            </div>

            <div className="flex justify-between items-center text-sm font-black pt-1">
              <span>MONTANT NET PERÇU :</span>
              <span className="text-base">{formatCurrency(receiptItem.montant)}</span>
            </div>

            <div className="grid grid-cols-2 gap-4 pt-6 text-[11px] text-center">
              <div>
                <p className="font-semibold mb-8">Signature de l&apos;Employé</p>
                <div className="border-t border-gray-400 w-24 mx-auto"></div>
              </div>
              <div>
                <p className="font-semibold mb-8">Cachet &amp; Signature Admin</p>
                <div className="border-t border-gray-400 w-24 mx-auto"></div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

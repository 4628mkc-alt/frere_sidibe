'use client';

import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import Link from 'next/link';
import {
  Receipt,
  Plus,
  Search,
  Printer,
  Eye,
  Filter,
  RefreshCw,
  Calendar,
  User,
  CreditCard,
  Banknote,
  Wallet,
  FileText,
  Store,
  Lock,
  MessageCircle,
  Trash2,
  Ban,
  AlertTriangle,
  RotateCcw,
  CheckCircle,
  Pencil,
} from 'lucide-react';
import { formatCurrency, formatDate } from '@/lib/utils';
import AnimatedModal from '@/components/AnimatedModal';
import EditFactureModal from '@/components/EditFactureModal';
import Pagination from '@/components/Pagination';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { useSettings } from '@/contexts/SettingsContext';
import { factureEstNonPayee } from '@/lib/permissions';
import {
  sendInvoiceViaWhatsApp,
  downloadInvoicePdf,
  printInvoice,
  InvoiceData,
} from '@/lib/invoicePdf';

interface Vente {
  id: number;
  reference: string;
  dateVente: string;
  typeVente?: string;
  pointVenteId?: number;
  nomClient?: string | null;
  telephoneClient?: string | null;
  clientId?: number | null;
  total: number;
  sousTotal?: number | null;
  remise?: number | null;
  montantPaye: number;
  montantRestant: number;
  modePaiement: string;
  statutPaiement: string;
  notes?: string | null;
  pointVenteNom?: string;
  pointVente?: {
    id: number;
    nom: string;
    ville?: string;
    adresse?: string;
    telephone?: string;
    codeBoutique?: string;
  } | null;
  client?: {
    id?: number;
    nom: string;
    telephone?: string | null;
    adresse?: string;
    email?: string;
    ville?: string;
  } | null;
  vendeur?: {
    id: number;
    nom: string;
  } | null;
  lignes: Array<{
    id: number;
    produitId?: number | null;
    varianteId?: number | null;
    nomProduit: string;
    varianteInfo?: string | null;
    quantite: number;
    prixUnitaire: number;
    coutUnitaire?: number | null;
    totalLigne: number;
  }>;
  factures: Array<{
    numeroFacture: string;
  }>;
}

interface BoutiqueItem {
  id: number;
  nom: string;
  ville: string;
}

export default function VentesPage() {
  const { user, isAdmin, isGerant, isVendeur, activePointVenteId, hasPermission } = useAuth();
  const { showError, showSuccess, showWarning } = useToast();
  const { settings } = useSettings();

  const [ventes, setVentes] = useState<Vente[]>([]);
  const [boutiquesList, setBoutiquesList] = useState<BoutiqueItem[]>([]);
  const [selectedBoutiqueId, setSelectedBoutiqueId] = useState<string>(
    isVendeur && user?.pointVenteId ? String(user.pointVenteId) : (activePointVenteId ? String(activePointVenteId) : '')
  );
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statutFilter, setStatutFilter] = useState('');
  const [selectedVente, setSelectedVente] = useState<Vente | null>(null);
  const [venteToDelete, setVenteToDelete] = useState<Vente | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [venteToCancel, setVenteToCancel] = useState<Vente | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [venteToRestore, setVenteToRestore] = useState<Vente | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [venteToValidate, setVenteToValidate] = useState<Vente | null>(null);
  const [validatingDraft, setValidatingDraft] = useState(false);
  const [venteToEdit, setVenteToEdit] = useState<Vente | null>(null);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState('ESPECES');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [paying, setPaying] = useState(false);
  const [remiseCorrection, setRemiseCorrection] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const canDeleteInvoice = hasPermission('invoices_manage');
  const canCancelSale = hasPermission('invoices_manage');
  const canValidateDraft = hasPermission('invoices_validate');
  const canEditInvoice = hasPermission('invoices_manage');
  const canEditDraft = hasPermission('invoices_view') || hasPermission('invoices_validate') || hasPermission('invoices_manage');
  const canPayInvoice = hasPermission('invoices_pay');

  const estFactureModifiable = (statut: string) =>
    statut === 'BROUILLON' || statut === 'PAYE' || statut === 'PARTIEL' || statut === 'IMPAYE';

  // La modification des factures est réservée aux comptes ayant le droit
  // `invoices_manage` (admin / gérant). Les vendeurs, eux, encaissent les
  // règlements et acomptes via `peutEncaisserFacture` (pas de modification).
  const peutEditerFacture = (vente: Vente | null): boolean => {
    if (!vente) return false;
    if (vente.statutPaiement === 'BROUILLON') return false; // flux dédié « Modifier dans le panier »
    if (!estFactureModifiable(vente.statutPaiement)) return false;
    return canEditInvoice;
  };

  // Les vendeurs peuvent enregistrer un remboursement sur leurs factures impayées/partielles.
  // Le droit `invoices_pay` conserve le règlement de tous les statuts éligibles (y compris brouillon).
  const peutEncaisserFacture = (vente: Vente | null): boolean => {
    if (!vente || (vente.montantRestant || 0) <= 0) return false;
    if (canPayInvoice) {
      return ['IMPAYE', 'PARTIEL', 'BROUILLON'].includes(vente.statutPaiement);
    }
    return isVendeur && factureEstNonPayee(vente.statutPaiement);
  };

  const reprendreBrouillonDansPanier = (vente: Vente) => {
    if (!vente || vente.statutPaiement !== 'BROUILLON') return;
    const payload = {
      venteId: vente.id,
      reference: vente.reference,
      pointVenteId: vente.pointVenteId ?? vente.pointVente?.id ?? null,
      pointVenteNom: vente.pointVente?.nom || vente.pointVenteNom || null,
      clientId: vente.clientId ?? vente.client?.id ?? null,
      nomClient: vente.nomClient || vente.client?.nom || '',
      telephoneClient: vente.telephoneClient || vente.client?.telephone || '',
      remise: Number(vente.remise) || 0,
      modePaiement: vente.modePaiement || 'ESPECES',
      lignes: (vente.lignes || []).map((l) => ({
        produitId: l.produitId ?? null,
        varianteId: l.varianteId ?? null,
        nomProduit: l.nomProduit,
        varianteInfo: l.varianteInfo ?? null,
        quantite: l.quantite,
        prixUnitaire: l.prixUnitaire,
        coutUnitaire: l.coutUnitaire ?? 0,
      })),
    };
    try {
      window.sessionStorage.setItem('sidibe_pos_draft_to_load', JSON.stringify(payload));
    } catch {
      showError('Impossible de préparer le brouillon pour le panier.', 'Erreur');
      return;
    }
    setSelectedVente(null);
    setVenteToValidate(null);
    window.location.href = '/pos';
  };

  const handleConfirmValidateDraft = async () => {
    if (!venteToValidate) return;
    try {
      setValidatingDraft(true);
      const res = await fetch('/api/ventes', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: venteToValidate.id, action: 'VALIDER_BROUILLON' }),
      });
      const data = await res.json();
      if (data.success) {
        showSuccess(data.message || 'Facture brouillon validée.', 'Facture validée');
        setVentes((prev) =>
          prev.map((v) =>
            v.id === venteToValidate.id ? { ...v, statutPaiement: data.statutPaiement || 'PAYE' } : v
          )
        );
        if (selectedVente?.id === venteToValidate.id) {
          setSelectedVente({ ...selectedVente, statutPaiement: data.statutPaiement || 'PAYE' });
        }
        setVenteToValidate(null);
      } else {
        showError(data.error || 'Erreur lors de la validation du brouillon.', 'Erreur');
      }
    } catch (err) {
      console.error('Erreur validation brouillon:', err);
      showError('Erreur réseau lors de la validation du brouillon.', 'Erreur réseau');
    } finally {
      setValidatingDraft(false);
    }
  };

  /** Montant saisi dans le champ de règlement (0 si invalide/vide). */
  const getMontantPaiementSaisi = (): number => {
    const n = parseFloat(String(paymentAmount).replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
  };

  const handlePayInvoice = async (modeOverride?: string, montantOverride?: number) => {
    if (!selectedVente) return;
    const reste = Math.max(0, Number(selectedVente.montantRestant) || 0);
    const montantSaisi = getMontantPaiementSaisi();
    // Le bouton de solde total passe explicitement le reste à payer ; sinon on
    // utilise le montant saisi (acompte partiel). Le serveur écrête au besoin.
    const montant =
      typeof montantOverride === 'number' && Number.isFinite(montantOverride) && montantOverride > 0
        ? Math.min(Math.round(montantOverride), reste > 0 ? reste : Math.round(montantOverride))
        : montantSaisi;
    if (!Number.isFinite(montant) || montant <= 0) {
      showWarning('Saisissez un montant de paiement valide.', 'Montant invalide');
      return;
    }
    try {
      setPaying(true);
      const res = await fetch('/api/ventes/payer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          venteId: selectedVente.id,
          montant,
          modePaiement: modeOverride || paymentMode,
          notes: paymentNotes,
        }),
      });
      const data = await res.json();
      if (!data.success) {
        showError(data.error || 'Paiement impossible.', 'Erreur paiement');
        return;
      }
      showSuccess(data.message || 'Paiement enregistré.', 'Facture réglée');

      let venteFinale: Vente = data.vente || selectedVente;
      if (selectedVente.statutPaiement === 'BROUILLON') {
        const valRes = await fetch('/api/ventes', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: selectedVente.id, action: 'VALIDER_BROUILLON' }),
        });
        const valJson = await valRes.json();
        if (valJson.success) {
          venteFinale = {
            ...venteFinale,
            statutPaiement: valJson.statutPaiement || venteFinale.statutPaiement,
          };
          showSuccess(valJson.message || 'Facture validée.', 'Facture validée');
        } else {
          showError(valJson.error || 'Validation impossible après le paiement.', 'Erreur validation');
        }
      }

      setSelectedVente(venteFinale);
      setPaymentAmount('');
      setPaymentNotes('');
      await fetchVentes();
    } catch (err) {
      console.error('Erreur paiement facture:', err);
      showError('Erreur réseau lors du paiement.', 'Erreur réseau');
    } finally {
      setPaying(false);
    }
  };

  const handleCorrigerRemise = async () => {
    if (!selectedVente) return;
    try {
      setPaying(true);
      const res = await fetch('/api/remises', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: selectedVente.id,
          action: 'CORRIGER',
          remise: Number(remiseCorrection) || 0,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        showError(json.error || 'Remise impossible.', 'Erreur remise');
        return;
      }
      showSuccess(json.message || 'Remise envoyée à l’administrateur.', 'Remise transmise');
      setSelectedVente(null);
      await fetchVentes();
    } catch {
      showError('Erreur réseau lors de l’envoi de la remise.', 'Erreur réseau');
    } finally {
      setPaying(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!venteToDelete) return;
    try {
      setDeleting(true);
      const res = await fetch(`/api/ventes?id=${venteToDelete.id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (data.success) {
        showSuccess(data.message || 'Facture supprimée avec succès.', 'Facture supprimée');
        setVentes((prev) => prev.filter((v) => v.id !== venteToDelete.id));
        if (selectedVente?.id === venteToDelete.id) {
          setSelectedVente(null);
        }
        setVenteToDelete(null);
      } else {
        showError(data.error || 'Erreur lors de la suppression de la facture.', 'Erreur');
      }
    } catch (err) {
      console.error(err);
      showError('Erreur réseau lors de la suppression de la facture.', 'Erreur réseau');
    } finally {
      setDeleting(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!venteToCancel) return;
    try {
      setCancelling(true);
      const res = await fetch('/api/ventes', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: venteToCancel.id, action: 'ANNULER' }),
      });
      const data = await res.json();
      if (data.success) {
        showSuccess(data.message || 'Vente annulée.', 'Vente annulée');
        setVentes((prev) =>
          prev.map((v) =>
            v.id === venteToCancel.id ? { ...v, statutPaiement: 'ANNULEE', montantRestant: 0 } : v
          )
        );
        if (selectedVente?.id === venteToCancel.id) {
          setSelectedVente({ ...selectedVente, statutPaiement: 'ANNULEE', montantRestant: 0 });
        }
        setVenteToCancel(null);
      } else {
        showError(data.error || "Erreur lors de l'annulation de la vente.", 'Erreur');
      }
    } catch (err) {
      console.error('Erreur annulation vente:', err);
      showError("Erreur réseau lors de l'annulation de la vente.", 'Erreur réseau');
    } finally {
      setCancelling(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!venteToRestore) return;
    try {
      setRestoring(true);
      const res = await fetch('/api/ventes', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: venteToRestore.id, action: 'RESTAURER' }),
      });
      const data = await res.json();
      if (data.success) {
        showSuccess(data.message || 'Facture restaurée.', 'Facture restaurée');
        if (statutFilter === 'SUPPRIMEE') {
          setVentes((prev) => prev.filter((v) => v.id !== venteToRestore.id));
        } else {
          await fetchVentes();
        }
        if (selectedVente?.id === venteToRestore.id) {
          setSelectedVente(null);
        }
        setVenteToRestore(null);
      } else {
        showError(data.error || 'Erreur lors de la restauration de la facture.', 'Erreur');
      }
    } catch (err) {
      console.error('Erreur restauration vente:', err);
      showError('Erreur réseau lors de la restauration de la facture.', 'Erreur réseau');
    } finally {
      setRestoring(false);
    }
  };

  // Charger la liste des boutiques si admin
  useEffect(() => {
    if (isAdmin) {
      fetch('/api/points-de-vente')
        .then((res) => res.json())
        .then((json) => {
          if (json.success && json.pointsDeVente) {
            setBoutiquesList(
              json.pointsDeVente.map((p: any) => ({
                id: p.id,
                nom: p.nom,
                ville: p.ville,
              }))
            );
          }
        })
        .catch(console.error);
    }
  }, [isAdmin]);

  const fetchVentes = async () => {
    try {
      setLoading(true);
      let url = `/api/ventes?q=${encodeURIComponent(searchTerm)}&statut=${statutFilter}`;

      if (isVendeur && user?.pointVenteId) {
        url += `&pointVenteId=${user.pointVenteId}`;
      } else if (isAdmin && selectedBoutiqueId) {
        url += `&pointVenteId=${selectedBoutiqueId}`;
      }

      const res = await fetch(url);
      const json = await res.json();
      if (json.success) {
        setVentes(json.ventes || []);
      } else {
        showError(json.error || 'Impossible de charger les ventes.', 'Erreur ventes');
      }
    } catch (err) {
      console.error(err);
      showError('Erreur réseau lors du chargement des ventes.', 'Erreur réseau');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchVentes();
  }, [statutFilter, selectedBoutiqueId, isVendeur, user?.pointVenteId]);

  // Recherche automatique (après une courte pause pour éviter les appels à chaque frappe)
  useEffect(() => {
    const timer = setTimeout(() => {
      fetchVentes();
    }, 350);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const handlePrint = () => {
    if (selectedVente) {
      const inv = buildVenteInvoiceData(selectedVente);
      printInvoice(inv);
    } else {
      window.print();
    }
  };

  const buildVenteInvoiceData = (vente: Vente): InvoiceData => {
    const numFacture =
      vente.factures && vente.factures.length > 0
        ? vente.factures[0].numeroFacture
        : `FAC-${vente.reference.replace(/^VTE-/, '')}`;

    const bVille = vente.pointVente?.ville || 'Guinée';
    const bAdresse = vente.pointVente?.adresse || '';
    const bTel = vente.pointVente?.telephone || '+224 622 30 87 39';
    const remise = Math.max(0, Math.round(vente.remise || 0));
    const sousTotal = Math.round(
      (vente.sousTotal || 0) > 0 ? vente.sousTotal! : vente.total + remise
    );

    return {
      numeroFacture: numFacture,
      referenceVente: vente.reference,
      dateFacture: vente.dateVente,
      boutique: {
        nom: vente.pointVente?.nom || vente.pointVenteNom || 'ETSGFC',
        ville: bVille,
        adresse: bAdresse,
        telephone: bTel,
        codeBoutique: vente.pointVente?.codeBoutique,
      },
      client: {
        nom: vente.nomClient || vente.client?.nom || 'Client Comptant',
        telephone: vente.telephoneClient || vente.client?.telephone || undefined,
        adresse: vente.client?.adresse || undefined,
        email: vente.client?.email || undefined,
        ville: vente.client?.ville || bVille,
      },
      lignes:
        vente.lignes && vente.lignes.length > 0
          ? vente.lignes.map((l) => ({
            designation: l.nomProduit,
            varianteInfo: l.varianteInfo || undefined,
            quantite: l.quantite,
            prixUnitaire: l.prixUnitaire,
            totalLigne: l.totalLigne,
          }))
          : [
            {
              designation: 'Achat divers',
              quantite: 1,
              prixUnitaire: vente.total,
              totalLigne: vente.total,
            },
          ],
      sousTotal,
      remise,
      total: vente.total,
      montantPaye: vente.montantPaye,
      montantRestant: vente.montantRestant,
      modePaiement: vente.modePaiement,
      vendeurNom: vente.vendeur?.nom,
    };
  };

  const handleDownloadPdf = (vente: Vente) => {
    const inv = buildVenteInvoiceData(vente);
    downloadInvoicePdf(inv);
  };

  const handleWhatsAppPdf = async (vente: Vente) => {
    const inv = buildVenteInvoiceData(vente);
    await sendInvoiceViaWhatsApp(inv);
  };

  const totalMontantVentes = ventes.reduce((sum, v) => sum + v.total, 0);
  const visibleVentes = ventes.slice((page - 1) * pageSize, page * pageSize);

  useEffect(() => {
    setPage(1);
  }, [searchTerm, statutFilter, selectedBoutiqueId]);
  const selectedRemise = Math.max(0, Math.round(selectedVente?.remise || 0));
  const selectedSousTotal = Math.round(
    (selectedVente?.sousTotal || 0) > 0 ? selectedVente!.sousTotal! : (selectedVente?.total || 0) + selectedRemise
  );

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-white flex items-center gap-3">
            <span className="p-2 rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
              <Receipt className="w-6 h-6" />
            </span>
            Historique des Ventes & Factures
          </h1>
          <p className="text-slate-400 text-sm mt-1">
            {isVendeur
              ? `Factures et ventes exclusives de votre boutique (${user?.pointVenteNom || 'Ma Boutique'}).`
              : 'Consultation consolidée de toutes les factures et réimpression.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 self-start sm:self-auto">
          <Link
            href="/pos"
            className="btn-gold px-5 py-3 rounded-2xl flex items-center gap-2 text-sm font-bold shadow-lg"
          >
            <Plus className="w-4 h-4" />
            Nouvelle Facture
          </Link>
          {/* <Link
            href="/dettes"
            className="px-5 py-3 rounded-2xl flex items-center gap-2 text-sm font-bold bg-rose-500/10 border border-rose-500/30 text-rose-400 hover:bg-rose-500/20 transition-colors"
          >
            <CreditCard className="w-4 h-4" />
            Impayé
          </Link>*/} 
          <button
            onClick={fetchVentes}
            className="p-3 rounded-2xl bg-slate-900 border border-slate-700 text-slate-300 hover:text-white transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Boutique notice / filter */}
      {isVendeur ? (
        <div className="p-3.5 rounded-2xl bg-slate-900/80 border border-slate-800 text-xs text-slate-300 flex items-center gap-2.5">
          <Lock className="w-4 h-4 text-amber-400 flex-shrink-0" />
          <span>
            Boutique Affectée : <strong className="text-amber-400 font-bold">{user?.pointVenteNom || 'Boutique Principale'}</strong>. Seules les factures enregistrées dans votre boutique sont affichées.
          </span>
        </div>
      ) : (
        isAdmin && (
          <div className="p-3.5 rounded-2xl bg-slate-900/60 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <Store className="w-4 h-4 text-amber-400" />
              <span className="text-slate-300 font-semibold">Filtrer par Boutique :</span>
              <select
                value={selectedBoutiqueId}
                onChange={(e) => setSelectedBoutiqueId(e.target.value)}
                className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-400 font-medium"
              >
                <option value="">Toutes les Boutiques</option>
                {boutiquesList.map((b) => (
                  <option key={b.id} value={b.id}>
                    🏬 {b.nom} ({b.ville})
                  </option>
                ))}
              </select>
            </div>
            <div className="text-slate-400">
              Total affiché : <strong className="text-amber-400">{formatCurrency(totalMontantVentes)}</strong> ({ventes.length} facture{ventes.length > 1 ? 's' : ''})
            </div>
          </div>
        )
      )}

      {/* Filter and Search */}
      <div className="glass-panel p-4 rounded-2xl border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="Rechercher par référence, client, téléphone, montant ou statut..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
          />
        </div>

        {/* Status filters */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {[
            { id: '', label: 'LISTE' },
            { id: 'PAYE', label: 'PAYEE' },
            { id: 'PARTIEL', label: 'COMMENCER' },
            { id: 'IMPAYE', label: 'IMPAYEE' },
            { id: 'BROUILLON', label: 'BR0UILLON' },
            { id: 'ANNULEE', label: 'ANNULEE' },
            { id: 'SUPPRIMEE', label: 'SUPPRIMEE' },
          ].map((s) => (
            <button
              key={s.id}
              onClick={() => setStatutFilter(s.id)}
              data-ui-tab={statutFilter === s.id ? 'active' : 'idle'}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${statutFilter === s.id
                ? 'bg-amber-500 text-slate-950 font-bold shadow-md shadow-amber-500/20'
                : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
                }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* Sales Table */}
      <div className="glass-panel rounded-3xl overflow-hidden border border-slate-800 shadow-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-900/90 text-slate-400 text-xs uppercase tracking-wider border-b border-slate-800">
              <tr>
                <th className="px-6 py-4">Réf. Facture / Vente</th>
                <th className="px-6 py-4">Client</th>
                {isAdmin && !selectedBoutiqueId && <th className="px-6 py-4">Boutique</th>}
                <th className="px-6 py-4">Créer par</th>
                <th className="px-6 py-4">Date & Heure</th>
                <th className="px-6 py-4">Règlement</th>
                <th className="px-6 py-4">Montant Total</th>
                <th className="px-6 py-4">Statut</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-slate-300">
              {loading ? (
                <tr>
                  <td colSpan={isAdmin && !selectedBoutiqueId ? 9 : 8} className="px-6 py-12 text-center text-slate-500">
                    Chargement des ventes...
                  </td>
                </tr>
              ) : ventes.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin && !selectedBoutiqueId ? 9 : 8} className="px-6 py-12 text-center text-slate-500">
                    Aucune vente trouvée pour ces critères.
                  </td>
                </tr>
              ) : (
                visibleVentes.map((v) => (
                  <tr key={v.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="px-6 py-4 font-bold text-white">
                      <button
                        type="button"
                        onClick={() => {
                          setPaymentAmount(String(Math.round(v.montantRestant || 0)));
                          setPaymentNotes('');
                          setRemiseCorrection(String(Math.round(v.remise || 0)));
                          setSelectedVente(v);
                        }}
                        className="text-amber-400 hover:text-amber-300 hover:underline font-mono transition-colors"
                        title="Ouvrir la facture"
                      >
                        {v.reference}
                      </button>
                    </td>
                    <td className="px-6 py-4 text-slate-300">
                      {v.nomClient || v.client?.nom || 'Client Comptant'}
                    </td>
                    {isAdmin && !selectedBoutiqueId && (
                      <td className="px-6 py-4 text-xs text-slate-400">
                        {v.pointVente?.nom || v.pointVenteNom || 'Boutique'}
                      </td>
                    )}
                    <td className="px-6 py-4 text-xs text-slate-300">
                      {v.vendeur?.nom || '—'}
                    </td>
                    <td className="px-6 py-4 text-xs text-slate-400">
                      {formatDate(v.dateVente)}
                    </td>
                    <td className="px-6 py-4 text-xs font-semibold text-slate-300">
                      {v.modePaiement}
                    </td>
                    <td className="px-6 py-4 font-black text-amber-400">
                      {formatCurrency(v.total)}
                    </td>
                    <td className="px-6 py-4">
                      <span
                        className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold ${v.statutPaiement === 'SUPPRIMEE'
                          ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                          : v.statutPaiement === 'ANNULEE'
                            ? 'bg-slate-500/20 text-slate-300 border border-slate-500/30'
                            : v.statutPaiement === 'EN_ATTENTE_REMISE'
                            ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                            : v.statutPaiement === 'REMISE_A_CORRIGER'
                              ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                              : v.statutPaiement === 'BROUILLON'
                                ? 'bg-sky-500/15 text-sky-400 border border-sky-500/30'
                                : v.statutPaiement === 'PAYE'
                              ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                              : v.statutPaiement === 'PARTIEL'
                                ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                                : 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                          }`}
                      >
                        {v.statutPaiement === 'SUPPRIMEE'
                          ? 'Supprimée'
                          : v.statutPaiement === 'ANNULEE'
                            ? 'Annulée'
                            : v.statutPaiement === 'EN_ATTENTE_REMISE'
                              ? 'Remise en attente'
                              : v.statutPaiement === 'REMISE_A_CORRIGER'
                                ? 'Remise à corriger'
                                : v.statutPaiement === 'BROUILLON'
                                  ? 'Brouillon'
                                  : v.statutPaiement === 'PAYE'
                              ? 'Payé'
                              : v.statutPaiement === 'PARTIEL'
                                ? 'Commencer'
                                : 'Impayé'}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {!loading && ventes.length > 0 && (
          <Pagination
            total={ventes.length}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        )}
      </div>

      {/* MODAL: VALIDATION BROUILLON */}
      <AnimatedModal
        isOpen={Boolean(venteToValidate)}
        onClose={() => setVenteToValidate(null)}
        title="Valider la facture en brouillon"
        subtitle={`Facture N° ${venteToValidate?.reference || ''}`}
      >
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-sky-500/10 border border-sky-500/30 text-xs text-sky-100">
            La validation mettra à jour le stock des produits et intégrera le montant de cette facture aux ventes.
          </div>
          <div className="rounded-2xl border border-slate-800 overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-900 text-slate-400 uppercase">
                <tr>
                  <th className="px-3 py-2">Produit</th>
                  <th className="px-3 py-2 text-center">Qté</th>
                  <th className="px-3 py-2 text-right">P.U</th>
                  <th className="px-3 py-2 text-right">Montant</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 text-slate-300">
                {venteToValidate?.lignes?.map((l) => (
                  <tr key={l.id}>
                    <td className="px-3 py-2 font-semibold text-white">
                      {l.nomProduit}
                      {l.varianteInfo ? <span className="text-slate-400 font-normal"> ({l.varianteInfo})</span> : null}
                    </td>
                    <td className="px-3 py-2 text-center">{l.quantite}</td>
                    <td className="px-3 py-2 text-right">{formatCurrency(l.prixUnitaire)}</td>
                    <td className="px-3 py-2 text-right font-bold text-amber-400">{formatCurrency(l.totalLigne)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between p-3 rounded-xl bg-slate-900 border border-slate-800 text-sm">
            <span className="text-slate-400">Montant total de la facture</span>
            <span className="font-black text-amber-400">{formatCurrency(venteToValidate?.total || 0)}</span>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button
              onClick={() => setVenteToValidate(null)}
              className="px-5 py-2.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white text-xs font-semibold"
            >
              Annuler
            </button>
            <button
              onClick={handleConfirmValidateDraft}
              disabled={validatingDraft}
              className="px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold disabled:opacity-60"
            >
              {validatingDraft ? 'Validation...' : 'Valider la facture'}
            </button>
          </div>
        </div>
      </AnimatedModal>

      {/* MODAL: FACTURE COMPLETE */}
      <AnimatedModal
        isOpen={Boolean(selectedVente)}
        onClose={() => setSelectedVente(null)}
        title="Facture de Vente"
        subtitle={`Facture N° ${selectedVente?.reference || ''}`}
      >
        <div className="space-y-4">
          <div id="printable-area" className="p-6 rounded-2xl bg-white text-slate-900 shadow-xl space-y-4">
            {/* Header avec Logo officiel */}
            <div className="flex justify-between items-start border-b border-slate-200 pb-4">
              <div className="flex items-center gap-3.5">
                <img
                  src={settings.logoUrl || '/img/logo.jpg'}
                  alt={settings.companyName || 'Logo ETSGFC'}
                  className="w-12 h-12 rounded-xl object-cover border border-amber-500/30 shadow-sm"
                />
                <div>
                  <h2 className="text-xl font-black text-slate-900 tracking-wide flex items-center gap-1.5">
                    {settings.companyName || 'ETSGFC'}
                  </h2>
                  <p className="text-xs font-bold text-slate-700">
                    {selectedVente?.pointVente?.nom || selectedVente?.pointVenteNom || 'Boutique'}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {selectedVente?.pointVente?.adresse ? `${selectedVente.pointVente.adresse} • ` : ''}
                    {selectedVente?.pointVente?.ville || 'Guinée'} • Tél: {selectedVente?.pointVente?.telephone || '+224 622 30 87 39'}
                  </p>
                </div>
              </div>
              <div className="text-right">
                <span className={`text-xs px-2.5 py-1 rounded font-black uppercase ${selectedVente?.statutPaiement === 'SUPPRIMEE'
                  ? 'bg-rose-100 text-rose-800'
                  : selectedVente?.statutPaiement === 'ANNULEE'
                    ? 'bg-slate-200 text-slate-700'
                    : selectedVente?.statutPaiement === 'BROUILLON'
                      ? 'bg-sky-100 text-sky-800'
                      : (selectedVente?.montantRestant || 0) <= 0
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}>
                  {selectedVente?.statutPaiement === 'SUPPRIMEE'
                    ? 'FACTURE SUPPRIMÉE'
                    : selectedVente?.statutPaiement === 'ANNULEE'
                      ? 'FACTURE ANNULÉE'
                      : selectedVente?.statutPaiement === 'BROUILLON'
                        ? 'FACTURE BROUILLON'
                        : (selectedVente?.montantRestant || 0) <= 0
                        ? 'FACTURE PAYÉE'
                        : 'AVOIR / CRÉDIT'}
                </span>
                <p className="text-xs font-bold text-slate-900 mt-1">{selectedVente?.reference}</p>
                <p className="text-[11px] text-slate-500">{formatDate(selectedVente?.dateVente)}</p>
              </div>
            </div>

            {/* Cartouches Vendeur et Client */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Émise par (Boutique)</p>
                <p className="font-bold text-slate-900">{selectedVente?.pointVente?.nom || selectedVente?.pointVenteNom || 'Boutique'}</p>
                <p className="text-slate-600">Ville : <strong className="text-slate-900">{selectedVente?.pointVente?.ville || 'Guinée'}</strong></p>
                {selectedVente?.pointVente?.adresse && (
                  <p className="text-slate-600">Adresse : {selectedVente.pointVente.adresse}</p>
                )}
                <p className="text-slate-600">Tél : {selectedVente?.pointVente?.telephone || '+224 622 30 87 39'}</p>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Client Facturé</p>
                <p className="font-bold text-slate-900">{selectedVente?.nomClient || selectedVente?.client?.nom || 'Client Comptant'}</p>
                <p className="text-slate-600">
                  Ville : <strong className="text-slate-900">{selectedVente?.client?.ville || selectedVente?.pointVente?.ville || 'Guinée'}</strong>
                </p>
                {selectedVente?.telephoneClient && (
                  <p className="text-slate-600">Tél : {selectedVente.telephoneClient}</p>
                )}
                {selectedVente?.client?.adresse && (
                  <p className="text-slate-600">Adresse : {selectedVente.client.adresse}</p>
                )}
              </div>
            </div>

            {/* Articles Table */}
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[10px]">
                  <th className="py-2 text-left">Désignation</th>
                  <th className="py-2 text-center">Qté</th>
                  <th className="py-2 text-right">Prix Unitaire</th>
                  <th className="py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {selectedVente?.lignes?.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2">
                      <p className="font-bold text-slate-900">{l.nomProduit}</p>
                      {l.varianteInfo && (
                        <p className="text-[10px] text-slate-500">{l.varianteInfo}</p>
                      )}
                    </td>
                    <td className="py-2 text-center font-bold">{l.quantite}</td>
                    <td className="py-2 text-right">{formatCurrency(l.prixUnitaire)}</td>
                    <td className="py-2 text-right font-bold">{formatCurrency(l.totalLigne)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Totals */}
            <div className="pt-3 border-t border-slate-200 space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Sous-total</span>
                <span>{formatCurrency(selectedSousTotal)}</span>
              </div>
              {selectedRemise > 0 && (
                <div className="flex justify-between font-bold text-emerald-600">
                  <span>Remise accordée</span>
                  <span>-{formatCurrency(selectedRemise)}</span>
                </div>
              )}
              <div className="flex justify-between font-black text-sm text-slate-900">
                <span>TOTAL FACTURE NET</span>
                <span>{formatCurrency(selectedVente?.total || 0)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Créer par</span>
                <span className="font-bold text-slate-900">{selectedVente?.vendeur?.nom || '—'}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Montant Réglé ({selectedVente?.modePaiement})</span>
                <span className="font-bold text-emerald-600">{formatCurrency(selectedVente?.montantPaye || 0)}</span>
              </div>
              {(selectedVente?.montantRestant || 0) > 0 && (
                <div className="flex justify-between text-rose-600 font-bold">
                  <span>Reste à Payer (Créance)</span>
                  <span>{formatCurrency(selectedVente?.montantRestant || 0)}</span>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="pt-4 border-t border-slate-200 text-center text-[10px] text-slate-400">
              <p>Merci pour votre fidélité • ETSGFC Guinée</p>
            </div>
          </div>

          {selectedVente &&
            ['EN_ATTENTE_REMISE', 'REMISE_A_CORRIGER'].includes(selectedVente.statutPaiement) && (
              <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-2">
                <p className="text-xs font-bold text-amber-300">
                  {selectedVente.statutPaiement === 'REMISE_A_CORRIGER'
                    ? 'L’administrateur a renvoyé la remise. Saisissez une nouvelle remise.'
                    : 'Remise en attente de validation de l’administrateur. Vous pouvez la modifier.'}
                </p>
                <div className="flex flex-wrap items-end gap-2">
                  <input
                    type="number"
                    min={0}
                    max={Math.round(selectedVente.sousTotal || 0)}
                    value={remiseCorrection}
                    onChange={(e) => setRemiseCorrection(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-amber-400"
                  />
                  <button
                    type="button"
                    onClick={handleCorrigerRemise}
                    disabled={paying}
                    className="px-4 py-2.5 rounded-xl btn-gold text-xs font-bold disabled:opacity-50"
                  >
                    Envoyer la remise
                  </button>
                </div>
              </div>
            )}

          {peutEncaisserFacture(selectedVente) && selectedVente && (
              <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-emerald-300 flex items-center gap-2">
                    <CreditCard className="w-4 h-4" />
                    {selectedVente.statutPaiement === 'BROUILLON'
                      ? 'Commencer le règlement (puis valider)'
                      : canPayInvoice
                        ? 'Régler cette facture'
                        : 'Enregistrer un remboursement'}
                  </h3>
                  <span className="text-xs text-slate-400">
                    Reste à payer :{' '}
                    <strong className="text-rose-400">
                      {formatCurrency(selectedVente.montantRestant)}
                    </strong>
                  </span>
                </div>
                {!canPayInvoice && isVendeur && (
                  <p className="text-[11px] leading-relaxed text-emerald-200/80">
                    Le vendeur encaisse les règlements : utilisez{' '}
                    <strong>« Payer la totalité »</strong> pour le solde, ou saisissez un montant
                    partiel puis <strong>« Commencer par un acompte »</strong>. La facture passe
                    automatiquement d&apos;<strong>Impayée</strong> à <strong>Partielle (Commencée)</strong>{' '}
                    ou <strong>Payée</strong>, et la dette du client est mise à jour.
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="number"
                    min="1"
                    max={selectedVente.montantRestant}
                    value={paymentAmount}
                    onChange={(e) => setPaymentAmount(e.target.value)}
                    placeholder={`Ex : ${Math.round(selectedVente.montantRestant)}`}
                    className="px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-400"
                  />
                  <select
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value)}
                    className="px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-400"
                  >
                    <option value="ESPECES">Espèces</option>
                    <option value="VIREMENT">Virement PDG</option>
                    <option value="DEPENSE">Dépense (Caisse vendeur)</option>
                  </select>
                  <input
                    type="text"
                    value={paymentNotes}
                    onChange={(e) => setPaymentNotes(e.target.value)}
                    placeholder="Note (facultatif)"
                    className="px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-emerald-400"
                  />
                </div>
                {selectedVente?.statutPaiement === 'BROUILLON' && (
                  <p className="text-[11px] text-sky-300">
                    Facture brouillon : le montant est enregistré comme acompte (« Commencer »), puis la facture est validée automatiquement.
                  </p>
                )}
                {(paymentMode === 'VIREMENT' || paymentMode === 'DEPENSE') && (
                  <p className="text-[11px] text-emerald-300">
                    {paymentMode === 'VIREMENT'
                      ? 'Le montant sera versé directement sur le compte du PDG et enregistré dans Banque|Caisse.'
                      : 'Le montant sera enregistré comme dépense dans la caisse du vendeur (Banque|Caisse).'}
                  </p>
                )}
                {/* Actions principales : paiement du solde total ou acompte partiel */}
                <div className="flex flex-col sm:flex-row flex-wrap items-stretch gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handlePayInvoice(undefined, Number(selectedVente.montantRestant) || 0)
                    }
                    disabled={paying}
                    className="flex-1 min-w-[220px] px-4 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-black flex items-center justify-center gap-2 shadow-lg disabled:opacity-50"
                  >
                    {paying ? (
                      <RefreshCw className="w-5 h-5 animate-spin" />
                    ) : (
                      <Banknote className="w-5 h-5" />
                    )}
                    {paying
                      ? 'Traitement…'
                      : `Payer la totalité · ${formatCurrency(Number(selectedVente.montantRestant) || 0)}`}
                  </button>

                  {(() => {
                    const acompte = getMontantPaiementSaisi();
                    const reste = Math.max(0, Number(selectedVente.montantRestant) || 0);
                    const acompteValide = acompte > 0 && acompte < reste;
                    return (
                      <button
                        type="button"
                        onClick={() => handlePayInvoice()}
                        disabled={paying || !acompteValide}
                        title={
                          acompteValide
                            ? "Enregistrer l'acompte : la facture passe en Partielle (Commencée), le reste reste à payer."
                            : 'Saisissez dans le champ un montant partiel strictement inférieur au reste à payer.'
                        }
                        className="flex-1 min-w-[220px] px-4 py-3 rounded-xl bg-amber-500/15 border-2 border-amber-500/50 text-amber-300 hover:bg-amber-500/25 text-sm font-black flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <Wallet className="w-5 h-5" />
                        {acompte > 0 && acompte < reste
                          ? `Enregistrer Commencer · ${formatCurrency(acompte)}`
                          : 'Commencer'}
                      </button>
                    );
                  })()}
                </div>

                {/* Méthodes d'encaissement rapides (sur le montant saisi dans le champ) */}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Méthode :
                  </span>
                  <button
                    type="button"
                    onClick={() => handlePayInvoice('VIREMENT')}
                    disabled={paying}
                    className="px-3.5 py-2 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-300 hover:bg-amber-500/25 text-[11px] font-bold flex items-center gap-1.5 disabled:opacity-50"
                    title="Le montant saisi part sur le compte du PDG"
                  >
                    <CreditCard className="w-4 h-4" />
                    CAISSE PDG
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePayInvoice('DEPENSE')}
                    disabled={paying}
                    className="px-3.5 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 hover:bg-rose-500/20 text-[11px] font-bold flex items-center gap-1.5 disabled:opacity-50"
                    title="Le montant saisi est enregistré dans la caisse du vendeur"
                  >
                    <Receipt className="w-4 h-4" />
                    DÉPENSE
                  </button>
                </div>
              </div>
            )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-slate-800">
            {selectedVente && (
              <>
                <button
                  type="button"
                  onClick={() => handleDownloadPdf(selectedVente)}
                  className="px-4 py-2 rounded-xl bg-amber-500/20 text-amber-300 border border-amber-500/40 text-xs font-bold flex items-center gap-2 hover:bg-amber-500/30 transition-colors cursor-pointer"
                  title="Télécharger le fichier PDF officiel"
                >
                  <FileText className="w-4 h-4" />
                  Télécharger PDF
                </button>

                <button
                  type="button"
                  onClick={() => handleWhatsAppPdf(selectedVente)}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-2 transition-colors shadow-md cursor-pointer"
                  title="Envoyer la facture en format PDF sur WhatsApp"
                >
                  <MessageCircle className="w-4 h-4" />
                  WhatsApp (PDF)
                </button>
              </>
            )}

            <button
              onClick={handlePrint}
              className="btn-gold px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 shadow-lg"
            >
              <Printer className="w-4 h-4" />
              Imprimer
            </button>

            {canValidateDraft && selectedVente?.statutPaiement === 'BROUILLON' && (
              <button
                type="button"
                onClick={() => {
                  setVenteToValidate(selectedVente);
                  setSelectedVente(null);
                }}
                className="px-4 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/40 text-xs font-bold flex items-center gap-2 transition-colors"
              >
                <CheckCircle className="w-4 h-4" />
                Valider la facture
              </button>
            )}

            {selectedVente &&
              selectedVente.statutPaiement === 'BROUILLON' &&
              canEditDraft && (
                <button
                  type="button"
                  onClick={() => reprendreBrouillonDansPanier(selectedVente)}
                  className="px-4 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/40 text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer"
                  title="Reprendre cette facture en brouillon dans le panier POS"
                >
                  <Pencil className="w-4 h-4" />
                  Modifier dans le panier
                </button>
              )}

            {peutEditerFacture(selectedVente) && (
                <button
                  type="button"
                  onClick={() => {
                    const v = selectedVente;
                    setSelectedVente(null);
                    setVenteToEdit(v);
                  }}
                  className="px-4 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/40 text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer"
                  title={
                    canEditInvoice
                      ? 'Modifier cette facture (correction)'
                      : 'Corriger cette facture non payée (articles, quantités, prix, remise, client)'
                  }
                >
                  <Pencil className="w-4 h-4" />
                  Modifier
                </button>
              )}

            {selectedVente?.statutPaiement === 'SUPPRIMEE' ? (
              canDeleteInvoice && (
                <button
                  onClick={() => setVenteToRestore(selectedVente)}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-sm font-bold flex items-center justify-center gap-2 transition-all"
                  title="Restaurer cette facture"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Restaurer la facture</span>
                </button>
              )
            ) : (
              <>
                {canCancelSale && selectedVente && selectedVente.statutPaiement !== 'ANNULEE' && (
                  <button
                    onClick={() => setVenteToCancel(selectedVente)}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-orange-500/10 hover:bg-orange-500/20 text-orange-400 border border-orange-500/30 text-sm font-bold flex items-center justify-center gap-2 transition-all"
                    title="Annuler cette vente"
                  >
                    <Ban className="w-4 h-4" />
                    <span>Annuler la vente</span>
                  </button>
                )}
                {canDeleteInvoice && selectedVente && (
                  <button
                    onClick={() => setVenteToDelete(selectedVente)}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 text-sm font-bold flex items-center justify-center gap-2 transition-all"
                    title="Mettre cette facture à la corbeille"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Supprimer</span>
                  </button>
                )}
              </>
            )}

            <button
              onClick={() => setSelectedVente(null)}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold cursor-pointer"
            >
              Fermer
            </button>
          </div>
        </div>
      </AnimatedModal>

      {/* MODAL CONFIRMATION ANNULATION VENTE */}
      <AnimatedModal
        isOpen={Boolean(venteToCancel)}
        onClose={() => !cancelling && setVenteToCancel(null)}
        title="Annuler la Vente"
        subtitle="La vente sera marquée comme annulée"
      >
        <div className="space-y-5">
          <div className="flex items-start gap-3 p-4 rounded-2xl bg-orange-500/10 border border-orange-500/30">
            <Ban className="w-6 h-6 text-orange-400 flex-shrink-0 mt-0.5" />
            <div className="text-sm text-slate-300">
              <p>
                Voulez-vous annuler la vente{' '}
                <strong className="text-white font-mono">{venteToCancel?.reference}</strong> ?
              </p>
              <ul className="mt-2 text-xs text-slate-400 space-y-1 list-disc list-inside">
                <li>Le stock des produits vendus sera restauré.</li>
                <li>La dette client liée à cette vente sera ajustée.</li>
                <li>La vente restera visible dans l&apos;historique avec le statut <strong className="text-slate-200">Annulée</strong>.</li>
                <li>Montant : <strong>{formatCurrency(venteToCancel?.total || 0)}</strong></li>
                <li>Client : <strong>{venteToCancel?.nomClient || venteToCancel?.client?.nom || 'Client Comptant'}</strong></li>
              </ul>
            </div>
          </div>
          <div className="flex justify-end gap-3">
            <button
              disabled={cancelling}
              onClick={() => setVenteToCancel(null)}
              className="px-5 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-sm font-semibold hover:bg-slate-700 disabled:opacity-50"
            >
              Retour
            </button>
            <button
              disabled={cancelling}
              onClick={handleConfirmCancel}
              className="px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-sm font-bold shadow-lg transition-colors disabled:opacity-50"
            >
              {cancelling ? 'Annulation en cours...' : 'Oui, annuler la vente'}
            </button>
          </div>
        </div>
      </AnimatedModal>

      {/* MODAL CONFIRMATION SUPPRESSION FACTURE */}
      <AnimatedModal
        isOpen={Boolean(venteToDelete)}
        onClose={() => !deleting && setVenteToDelete(null)}
        title="Mettre la Facture à la Corbeille"
        subtitle="La facture pourra être restaurée depuis l'onglet Supprimées"
      >
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-3 text-rose-300 text-sm">
            <AlertTriangle className="w-5 h-5 text-rose-400 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-white">Mise à la corbeille</p>
              <p className="text-xs text-rose-200/90 mt-1">
                Êtes-vous sûr de vouloir mettre à la corbeille la facture{' '}
                <strong className="text-white font-mono">{venteToDelete?.reference}</strong> ?
              </p>
              <ul className="text-xs text-slate-300 list-disc list-inside mt-2 space-y-1">
                <li>Montant : <strong>{formatCurrency(venteToDelete?.total || 0)}</strong></li>
                <li>Client : <strong>{venteToDelete?.nomClient || venteToDelete?.client?.nom || 'Client Comptant'}</strong></li>
                <li>Les articles de cette vente seront automatiquement réintégrés dans le stock de la boutique.</li>
                <li>Si ce client avait une créance sur cette vente, elle sera également déduite de son solde dette.</li>
                <li className="text-emerald-300">La facture restera visible dans l&apos;onglet <strong>« Supprimées »</strong> et pourra être restaurée à tout moment.</li>
              </ul>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
            <button
              type="button"
              disabled={deleting}
              onClick={() => setVenteToDelete(null)}
              className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition-colors disabled:opacity-50"
            >
              Annuler
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={handleConfirmDelete}
              className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black shadow-lg shadow-rose-600/30 flex items-center gap-2 transition-all disabled:opacity-50"
            >
              <Trash2 className="w-4 h-4" />
              {deleting ? 'Mise à la corbeille...' : 'Oui, mettre à la corbeille'}
            </button>
          </div>
        </div>
      </AnimatedModal>

      {/* MODAL CONFIRMATION RESTAURATION FACTURE */}
      <AnimatedModal
        isOpen={Boolean(venteToRestore)}
        onClose={() => !restoring && setVenteToRestore(null)}
        title="Restaurer la Facture"
        subtitle="La facture sera retirée de la corbeille"
      >
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-start gap-3 text-emerald-200 text-sm">
            <RotateCcw className="w-5 h-5 text-emerald-400 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-white">Restaurer cette facture</p>
              <p className="text-xs text-emerald-100/90 mt-1">
                Voulez-vous restaurer la facture{' '}
                <strong className="text-white font-mono">{venteToRestore?.reference}</strong> ?
              </p>
              <ul className="text-xs text-slate-300 list-disc list-inside mt-2 space-y-1">
                <li>Montant : <strong>{formatCurrency(venteToRestore?.total || 0)}</strong></li>
                <li>Client : <strong>{venteToRestore?.nomClient || venteToRestore?.client?.nom || 'Client Comptant'}</strong></li>
                <li>Les articles vendus seront de nouveau déduits du stock de la boutique.</li>
                <li>La créance éventuelle du client sera de nouveau enregistrée.</li>
                <li>La facture réapparaîtra dans l&apos;historique normal.</li>
              </ul>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
            <button
              type="button"
              disabled={restoring}
              onClick={() => setVenteToRestore(null)}
              className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold transition-colors disabled:opacity-50"
            >
              Annuler
            </button>
            <button
              type="button"
              disabled={restoring}
              onClick={handleConfirmRestore}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black shadow-lg shadow-emerald-600/30 flex items-center gap-2 transition-all disabled:opacity-50"
            >
              <RotateCcw className="w-4 h-4" />
              {restoring ? 'Restauration en cours...' : 'Oui, restaurer la facture'}
            </button>
          </div>
        </div>
      </AnimatedModal>
      {/* MODAL MODIFICATION FACTURE (CORRECTION) */}
      <EditFactureModal
        vente={venteToEdit}
        onClose={() => setVenteToEdit(null)}
        onSaved={() => {
          fetchVentes();
        }}
      />
    </div>
  );
}

'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle,
  CreditCard,
  Package,
  Plus,
  RefreshCw,
  Store,
  Trash2,
  User,
} from 'lucide-react';
import AnimatedModal from '@/components/AnimatedModal';
import { formatCurrency } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';

export interface LigneFactureEditable {
  id?: number;
  produitId?: number | null;
  varianteId?: number | null;
  nomProduit: string;
  varianteInfo?: string | null;
  quantite: number;
  prixUnitaire: number;
  coutUnitaire?: number | null;
  totalLigne: number;
}

export interface VenteEditable {
  id: number;
  reference: string;
  typeVente?: string | null;
  dateVente: string;
  pointVenteId?: number;
  pointVente?: { id: number; nom: string; ville?: string | null } | null;
  nomClient?: string | null;
  telephoneClient?: string | null;
  clientId?: number | null;
  client?: { id?: number; nom: string; telephone?: string | null } | null;
  total: number;
  sousTotal?: number | null;
  remise?: number | null;
  montantPaye: number;
  montantRestant: number;
  modePaiement: string;
  statutPaiement: string;
  notes?: string | null;
  lignes: LigneFactureEditable[];
}

interface EditFactureModalProps {
  vente: VenteEditable | null;
  onClose: () => void;
  onSaved?: (vente: unknown) => void;
}

interface OptionVariante {
  varianteId: number;
  produitId: number;
  produitNom: string;
  taille?: string | null;
  couleur?: string | null;
  reference?: string | null;
  prix: number;
  coutAchat: number;
  stockBoutique: number;
}

interface ClientOption {
  id: number;
  nom: string;
  telephone?: string | null;
  soldeDette?: number | null;
}

interface LigneForm {
  key: string;
  varianteId: number | null;
  produitId: number | null;
  nomProduit: string;
  varianteInfo: string;
  quantite: string;
  prixUnitaire: string;
  coutUnitaire: number;
}

const MODES_PAIEMENT = ['ESPECES', 'ORANGE_MONEY', 'WAVE', 'CARTE', 'CREDIT', 'A_LA_LIVRAISON'];

const inputClass =
  'w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-400 focus:ring-1 focus:ring-amber-400/20 transition-all placeholder:text-slate-600';
const labelClass = 'text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1 block';

function toDatetimeLocal(date: string | Date | null | undefined): string {
  if (!date) return '';
  const d = new Date(date);
  if (isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function parseNombre(value: string | number): number {
  const n = typeof value === 'number' ? value : parseFloat(String(value).replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

function nomCompletVariante(opt: OptionVariante): string {
  const infos = [opt.taille, opt.couleur].filter(Boolean).join(' ');
  return infos || 'Standard';
}

export default function EditFactureModal({ vente, onClose, onSaved }: EditFactureModalProps) {
  const { user, hasPermission } = useAuth();
  const { showError, showSuccess } = useToast();

  // La correction d'une facture n'autorise pas à encaisser un paiement :
  // le montant réglé reste verrouillé tant que le droit `invoices_pay` n'est pas accordé.
  const peutEncaisser = hasPermission('invoices_pay');

  const [variantes, setVariantes] = useState<OptionVariante[]>([]);
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [chargementOptions, setChargementOptions] = useState(false);
  const [enregistrement, setEnregistrement] = useState(false);
  const [erreur, setErreur] = useState('');

  const [nomClient, setNomClient] = useState('');
  const [telephoneClient, setTelephoneClient] = useState('');
  const [clientId, setClientId] = useState('');
  const [dateVente, setDateVente] = useState('');
  const [modePaiement, setModePaiement] = useState('ESPECES');
  const [remise, setRemise] = useState('0');
  const [montantPaye, setMontantPaye] = useState('0');
  const [notes, setNotes] = useState('');
  const [lignes, setLignes] = useState<LigneForm[]>([]);

  const keyRef = useRef(0);
  const nextKey = () => {
    keyRef.current += 1;
    return `ligne-${keyRef.current}`;
  };

  // Initialiser le formulaire à l'ouverture / changement de facture
  useEffect(() => {
    if (!vente) return;
    keyRef.current = 0;
    setNomClient(vente.nomClient || vente.client?.nom || '');
    setTelephoneClient(vente.telephoneClient || vente.client?.telephone || '');
    setClientId(vente.clientId ? String(vente.clientId) : '');
    setDateVente(toDatetimeLocal(vente.dateVente));
    setModePaiement(vente.modePaiement || 'ESPECES');
    setRemise(String(Math.round(Number(vente.remise) || 0)));
    setMontantPaye(String(Math.round(Number(vente.montantPaye) || 0)));
    setNotes(vente.notes || '');
    setErreur('');
    setLignes(
      (vente.lignes || []).map((l) => ({
        key: nextKey(),
        varianteId: l.varianteId ?? null,
        produitId: l.produitId ?? null,
        nomProduit: l.nomProduit || '',
        varianteInfo: l.varianteInfo || '',
        quantite: String(l.quantite ?? 1),
        prixUnitaire: String(Math.round(Number(l.prixUnitaire) || 0)),
        coutUnitaire: Number(l.coutUnitaire) || 0,
      }))
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vente?.id]);

  // Charger le catalogue produits/variantes et les clients
  useEffect(() => {
    if (!vente) return;
    const boutiqueId = vente.pointVenteId ?? vente.pointVente?.id;
    let cancelled = false;

    const chargerOptions = async () => {
      setChargementOptions(true);
      try {
        const [prodRes, cliRes] = await Promise.all([
          fetch('/api/produits'),
          fetch(`/api/clients?simple=1${boutiqueId ? `&pointVenteId=${boutiqueId}` : ''}`),
        ]);
        const prodJson = await prodRes.json().catch(() => null);
        const cliJson = await cliRes.json().catch(() => null);
        if (cancelled) return;

        if (prodJson?.success && Array.isArray(prodJson.produits)) {
          const options: OptionVariante[] = [];
          for (const p of prodJson.produits) {
            for (const v of p.variantes || []) {
              const sp = (v.stocksParPoint || []).find(
                (s: { pointDeVenteId: number; quantite: number }) =>
                  Number(s.pointDeVenteId) === Number(boutiqueId)
              );
              options.push({
                varianteId: v.id,
                produitId: p.id,
                produitNom: p.nom,
                taille: v.taille,
                couleur: v.couleur,
                reference: v.reference,
                prix: Number(v.prix) || 0,
                coutAchat: Number(v.coutAchat) || 0,
                stockBoutique: Number(sp?.quantite) || 0,
              });
            }
          }
          options.sort(
            (a, b) =>
              a.produitNom.localeCompare(b.produitNom) ||
              String(a.taille || '').localeCompare(String(b.taille || '')) ||
              String(a.couleur || '').localeCompare(String(b.couleur || ''))
          );
          setVariantes(options);
        }

        if (cliJson?.success && Array.isArray(cliJson.clients)) {
          setClients(cliJson.clients);
        }
      } catch (err) {
        console.error('Erreur chargement options modification facture:', err);
      } finally {
        if (!cancelled) setChargementOptions(false);
      }
    };

    chargerOptions();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vente?.id]);

  const anciennesQuantites = useMemo(() => {
    const map = new Map<number, number>();
    if (!vente) return map;
    for (const l of vente.lignes || []) {
      if (l.varianteId && l.quantite > 0) {
        map.set(l.varianteId, (map.get(l.varianteId) || 0) + l.quantite);
      }
    }
    return map;
  }, [vente]);

  const estBrouillon = vente?.statutPaiement === 'BROUILLON';

  const lignesCalculees = lignes.map((l) => {
    const quantite = Math.max(0, parseNombre(l.quantite));
    const prixUnitaire = Math.max(0, Math.round(parseNombre(l.prixUnitaire)));
    return {
      ...l,
      quantiteNum: quantite,
      prixNum: prixUnitaire,
      totalLigne: Math.round(quantite * prixUnitaire),
    };
  });

  const sousTotal = lignesCalculees.reduce((sum, l) => sum + l.totalLigne, 0);
  const remiseNum = Math.min(Math.max(0, Math.round(parseNombre(remise))), sousTotal);
  const totalNet = Math.max(0, sousTotal - remiseNum);
  const montantPayeNum = Math.max(0, Math.round(parseNombre(montantPaye)));
  const montantRestant = Math.max(0, totalNet - montantPayeNum);
  const statutPrevu = estBrouillon
    ? 'BROUILLON'
    : montantRestant <= 0
      ? 'PAYE'
      : montantPayeNum > 0
        ? 'PARTIEL'
        : 'IMPAYE';

  const modifierLigne = (key: string, patch: Partial<LigneForm>) => {
    setLignes((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const ajouterLigneLibre = () => {
    setLignes((prev) => [
      ...prev,
      {
        key: nextKey(),
        varianteId: null,
        produitId: null,
        nomProduit: '',
        varianteInfo: '',
        quantite: '1',
        prixUnitaire: '0',
        coutUnitaire: 0,
      },
    ]);
  };

  const supprimerLigne = (key: string) => {
    setLignes((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== key) : prev));
  };

  const changerVariante = (key: string, valeur: string) => {
    if (valeur === 'free') {
      modifierLigne(key, { varianteId: null, produitId: null, coutUnitaire: 0 });
      return;
    }
    const varianteId = parseInt(valeur, 10);
    const option = variantes.find((v) => v.varianteId === varianteId);
    if (!option) {
      modifierLigne(key, { varianteId });
      return;
    }
    modifierLigne(key, {
      varianteId: option.varianteId,
      produitId: option.produitId,
      nomProduit: option.produitNom,
      varianteInfo: [option.taille, option.couleur].filter(Boolean).join(' '),
      prixUnitaire: String(Math.round(option.prix)),
      coutUnitaire: option.coutAchat,
    });
  };

  const changerClient = (valeur: string) => {
    setClientId(valeur);
    if (!valeur) return;
    const client = clients.find((c) => String(c.id) === valeur);
    if (client) {
      setNomClient(client.nom || '');
      setTelephoneClient(client.telephone || '');
    }
  };

  const enregistrer = async () => {
    if (!vente) return;
    setErreur('');

    if (lignesCalculees.length === 0) {
      setErreur('La facture doit contenir au moins un article.');
      return;
    }
    for (let i = 0; i < lignesCalculees.length; i += 1) {
      const l = lignesCalculees[i];
      if (!l.varianteId && !l.nomProduit.trim()) {
        setErreur(`Ligne ${i + 1} : renseignez la désignation de l'article.`);
        return;
      }
      if (!(l.quantiteNum > 0)) {
        setErreur(`Ligne ${i + 1} : la quantité doit être supérieure à 0.`);
        return;
      }
      if (l.prixNum < 0) {
        setErreur(`Ligne ${i + 1} : le prix unitaire est invalide.`);
        return;
      }
    }

    let dateIso: string | undefined;
    if (dateVente) {
      const d = new Date(dateVente);
      if (isNaN(d.getTime())) {
        setErreur('Date de facture invalide.');
        return;
      }
      dateIso = d.toISOString();
    }

    try {
      setEnregistrement(true);
      const res = await fetch('/api/ventes', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: vente.id,
          clientId: clientId ? parseInt(clientId, 10) : null,
          nomClient: nomClient.trim() || null,
          telephoneClient: telephoneClient.trim() || null,
          dateVente: dateIso,
          modePaiement,
          remise: remiseNum,
          montantPaye: montantPayeNum,
          notes: notes.trim() || null,
          lignes: lignesCalculees.map((l) => ({
            varianteId: l.varianteId,
            nomProduit: l.nomProduit.trim(),
            varianteInfo: l.varianteInfo.trim() || null,
            quantite: l.quantiteNum,
            prixUnitaire: l.prixNum,
            coutUnitaire: l.coutUnitaire,
          })),
          utilisateurId: user?.id,
        }),
      });
      const data = await res.json().catch(() => null);
      if (data?.success) {
        showSuccess(data.message || 'Facture modifiée avec succès.', 'Facture modifiée');
        onSaved?.(data.vente);
        onClose();
      } else {
        const message = data?.error || 'Erreur lors de la modification de la facture.';
        setErreur(message);
        showError(message, 'Erreur');
      }
    } catch (err) {
      console.error('Erreur modification facture:', err);
      const message = 'Erreur réseau lors de la modification de la facture.';
      setErreur(message);
      showError(message, 'Erreur réseau');
    } finally {
      setEnregistrement(false);
    }
  };

  const clientActuelAbsent =
    Boolean(clientId) && !clients.some((c) => String(c.id) === clientId);
  const modesPaiementDisponibles = MODES_PAIEMENT.includes(modePaiement)
    ? MODES_PAIEMENT
    : [...MODES_PAIEMENT, modePaiement];

  const badgeStatut =
    statutPrevu === 'BROUILLON'
      ? 'bg-sky-500/15 text-sky-400 border-sky-500/30'
      : statutPrevu === 'PAYE'
        ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
        : statutPrevu === 'PARTIEL'
          ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
          : 'bg-rose-500/15 text-rose-400 border-rose-500/30';
  const libelleStatut =
    statutPrevu === 'BROUILLON'
      ? 'Brouillon'
      : statutPrevu === 'PAYE'
        ? 'Payé'
        : statutPrevu === 'PARTIEL'
          ? 'Commencer / Partiel'
          : 'Impayé';

  return (
    <AnimatedModal
      isOpen={Boolean(vente)}
      onClose={() => {
        if (!enregistrement) onClose();
      }}
      title="Modifier la facture"
      subtitle={`Facture N° ${vente?.reference || ''}`}
      maxWidth="max-w-4xl"
    >
      <div className="space-y-5">
        {estBrouillon ? (
          <div className="p-3.5 rounded-2xl bg-sky-500/10 border border-sky-500/30 text-xs text-sky-100 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-sky-400 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-white">Facture en brouillon</p>
              <p className="text-sky-200/90 mt-0.5">
                La modification ne touche ni au stock ni à la dette client. Ces mises à jour seront
                appliquées lors de la validation du brouillon.
              </p>
            </div>
          </div>
        ) : (
          <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-100 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-white">Correction d&apos;une facture validée</p>
              <p className="text-amber-100/90 mt-0.5">
                Le stock de la boutique et le solde de dette du client seront automatiquement ajustés
                selon les nouvelles lignes et le nouveau montant. Chaque correction sera tracée dans
                l&apos;historique des mouvements de stock.
              </p>
            </div>
          </div>
        )}

        {/* Client & informations générales */}
        <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-300">
            <User className="w-4 h-4 text-amber-400" />
            Client & informations de la facture
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Client enregistré (dette / historique)</label>
              <select
                value={clientId}
                onChange={(e) => changerClient(e.target.value)}
                className={inputClass}
              >
                <option value="">— Aucun client lié (vente comptant) —</option>
                {clients.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.nom}
                    {c.telephone ? ` · ${c.telephone}` : ''}
                    {typeof c.soldeDette === 'number' && c.soldeDette > 0
                      ? ` · Dette : ${formatCurrency(c.soldeDette)}`
                      : ''}
                  </option>
                ))}
                {clientActuelAbsent && (
                  <option value={clientId}>
                    {vente?.client?.nom || `Client #${clientId}`} (client actuel)
                  </option>
                )}
              </select>
            </div>
            <div>
              <label className={labelClass}>Nom du client sur la facture</label>
              <input
                type="text"
                value={nomClient}
                onChange={(e) => setNomClient(e.target.value)}
                placeholder="Client Comptant"
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Téléphone du client</label>
              <input
                type="tel"
                value={telephoneClient}
                onChange={(e) => setTelephoneClient(e.target.value)}
                placeholder="+224 ..."
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Date & heure de la vente</label>
              <div className="relative">
                <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
                <input
                  type="datetime-local"
                  value={dateVente}
                  onChange={(e) => setDateVente(e.target.value)}
                  className={`${inputClass} pl-9`}
                />
              </div>
            </div>
            <div>
              <label className={labelClass}>Mode de paiement</label>
              <div className="relative">
                <CreditCard className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
                <select
                  value={modePaiement}
                  onChange={(e) => setModePaiement(e.target.value)}
                  disabled={!peutEncaisser}
                  title={!peutEncaisser ? "Le mode de paiement est lié à l'encaissement (droit de règlement requis)." : undefined}
                  className={`${inputClass} pl-9 disabled:opacity-60 disabled:cursor-not-allowed`}
                >
                  {modesPaiementDisponibles.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex items-end">
              <div className="w-full px-3 py-2 rounded-xl bg-slate-900/60 border border-slate-800 text-xs text-slate-400 flex items-center gap-2">
                <Store className="w-4 h-4 text-amber-400 flex-shrink-0" />
                <span className="truncate">
                  Boutique :{' '}
                  <strong className="text-slate-200">
                    {vente?.pointVente?.nom || 'Boutique'}
                  </strong>
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Articles */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-300">
              <Package className="w-4 h-4 text-amber-400" />
              Articles de la facture ({lignes.length})
              {chargementOptions && (
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500">
                  <RefreshCw className="w-3 h-3 animate-spin" />
                  Chargement du catalogue...
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={ajouterLigneLibre}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25 text-xs font-bold transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Ajouter une ligne
            </button>
          </div>

          <div className="space-y-3">
            {lignesCalculees.map((ligne, index) => {
              const optionCourante =
                ligne.varianteId !== null
                  ? variantes.find((v) => v.varianteId === ligne.varianteId)
                  : undefined;
              const varianteAbsente = ligne.varianteId !== null && !optionCourante;
              const ancienneQte =
                ligne.varianteId !== null ? anciennesQuantites.get(ligne.varianteId) || 0 : 0;

              return (
                <div
                  key={ligne.key}
                  className="p-3.5 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <label className={labelClass}>Ligne {index + 1} — Article / Variante</label>
                      <select
                        value={ligne.varianteId !== null ? String(ligne.varianteId) : 'free'}
                        onChange={(e) => changerVariante(ligne.key, e.target.value)}
                        className={inputClass}
                      >
                        <option value="free">— Article libre (sans gestion de stock) —</option>
                        {variantes.map((v) => (
                          <option key={v.varianteId} value={String(v.varianteId)}>
                            {v.produitNom} — {nomCompletVariante(v)}
                            {v.reference ? ` · ${v.reference}` : ''} · Stock : {v.stockBoutique}
                          </option>
                        ))}
                        {varianteAbsente && (
                          <option value={String(ligne.varianteId)}>
                            {ligne.nomProduit}
                            {ligne.varianteInfo ? ` (${ligne.varianteInfo})` : ''} — article actuel
                          </option>
                        )}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() => supprimerLigne(ligne.key)}
                      disabled={lignes.length <= 1}
                      className="mt-5 p-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 hover:bg-rose-500/20 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                      title="Supprimer cette ligne"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {ligne.varianteId === null && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className={labelClass}>Désignation de l&apos;article</label>
                        <input
                          type="text"
                          value={ligne.nomProduit}
                          onChange={(e) => modifierLigne(ligne.key, { nomProduit: e.target.value })}
                          placeholder="Ex : Service retouche, Article divers..."
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label className={labelClass}>Détails / variante (optionnel)</label>
                        <input
                          type="text"
                          value={ligne.varianteInfo}
                          onChange={(e) =>
                            modifierLigne(ligne.key, { varianteInfo: e.target.value })
                          }
                          placeholder="Taille, couleur, précision..."
                          className={inputClass}
                        />
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2 sm:gap-3">
                    <div>
                      <label className={labelClass}>Quantité</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={ligne.quantite}
                        onChange={(e) => modifierLigne(ligne.key, { quantite: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Prix unitaire (GNF)</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={ligne.prixUnitaire}
                        onChange={(e) => modifierLigne(ligne.key, { prixUnitaire: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Total ligne</label>
                      <div className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-sm font-black text-amber-400 truncate">
                        {formatCurrency(ligne.totalLigne)}
                      </div>
                    </div>
                  </div>

                  {ligne.varianteId !== null && (
                    <p className="text-[11px] text-slate-500">
                      {optionCourante ? (
                        <>
                          Stock boutique actuel :{' '}
                          <strong
                            className={
                              optionCourante.stockBoutique > 0
                                ? 'text-slate-300'
                                : 'text-rose-400'
                            }
                          >
                            {optionCourante.stockBoutique}
                          </strong>
                        </>
                      ) : (
                        'Variante hors catalogue actif'
                      )}
                      {ancienneQte > 0 && (
                        <>
                          {' '}
                          · Quantité déjà facturée (ancienne) :{' '}
                          <strong className="text-slate-300">{ancienneQte}</strong>
                        </>
                      )}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Totaux & paiement */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Sous-total articles</span>
              <span className="font-bold text-slate-200">{formatCurrency(sousTotal)}</span>
            </div>
            <div>
              <label className={labelClass}>Remise globale (GNF)</label>
              <input
                type="number"
                min="0"
                step="any"
                value={remise}
                onChange={(e) => setRemise(e.target.value)}
                className={inputClass}
              />
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-slate-800">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Total net
              </span>
              <span className="text-xl font-black text-amber-400">{formatCurrency(totalNet)}</span>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800 space-y-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className={`${labelClass} mb-0`}>Montant payé / reçu (GNF)</label>
                {peutEncaisser && (
                  <button
                    type="button"
                    onClick={() => setMontantPaye(String(totalNet))}
                    className="text-[10px] font-bold text-amber-400 hover:text-amber-300"
                  >
                    Tout payer ({formatCurrency(totalNet)})
                  </button>
                )}
              </div>
              <input
                type="number"
                min="0"
                step="any"
                value={montantPaye}
                onChange={(e) => setMontantPaye(e.target.value)}
                disabled={!peutEncaisser}
                title={!peutEncaisser ? "Le montant encaissé se règle via l'action de règlement de facture." : undefined}
                className={`${inputClass} disabled:opacity-60 disabled:cursor-not-allowed`}
              />
              {!peutEncaisser && (
                <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500">
                  Montant déjà réglé verrouillé : vous corrigez les articles, quantités, prix, remise et client.
                  L&apos;encaissement d&apos;un paiement passe par le bouton de règlement (droit dédié).
                </p>
              )}
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">Reste à payer</span>
              <span
                className={
                  montantRestant > 0 ? 'font-bold text-rose-400' : 'font-bold text-emerald-400'
                }
              >
                {formatCurrency(montantRestant)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-400">Statut après modification</span>
              <span
                className={`text-[10px] font-black uppercase px-2.5 py-1 rounded-full border ${badgeStatut}`}
              >
                {libelleStatut}
              </span>
            </div>
          </div>
        </div>

        {/* Notes */}
        <div>
          <label className={labelClass}>Notes (optionnel)</label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ex : erreur de quantité ou de prix corrigée..."
            className={inputClass}
          />
        </div>

        {erreur && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <span>{erreur}</span>
          </div>
        )}

        <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-3 border-t border-slate-800">
          <button
            type="button"
            disabled={enregistrement}
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white text-sm font-semibold transition-colors disabled:opacity-50"
          >
            Annuler
          </button>
          <button
            type="button"
            disabled={enregistrement}
            onClick={enregistrer}
            className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-black shadow-lg shadow-amber-500/20 flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
          >
            {enregistrement ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCircle className="w-4 h-4" />
            )}
            {enregistrement ? 'Enregistrement...' : 'Enregistrer les modifications'}
          </button>
        </div>
      </div>
    </AnimatedModal>
  );
}

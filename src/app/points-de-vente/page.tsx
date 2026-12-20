'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Building2,
  MapPin,
  Phone,
  Mail,
  TrendingUp,
  Users,
  Package,
  Plus,
  RefreshCw,
  CheckCircle,
  XCircle,
  X,
  ChevronRight,
  ShoppingCart,
  Banknote,
  Edit3,
  UserPlus,
  Store,
  Globe,
  Pause,
  Play,
  Power,
  AlertTriangle,
  Boxes,
  Trash2,
} from 'lucide-react';
import { formatCurrency } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';

interface Vendeur {
  id: number;
  nom: string;
  login: string;
  role: string;
  active: boolean;
}

interface CaisseInfo {
  soldeCaisse: number;
  totalEncaisseEspeces: number;
  totalDepensesEspeces: number;
  totalVireAdmin: number;
  totalVireAttente: number;
}

interface PointDeVente {
  id: number;
  nom: string;
  codeBoutique: string;
  ville: string;
  adresse?: string;
  telephone?: string;
  email?: string;
  active: boolean;
  isMagasin?: boolean;
  gerant?: { id: number; nom: string; login: string } | null;
  vendeurs: Vendeur[];
  _count: { ventes: number; stocks: number; vendeurs: number };
  stats30j: {
    _sum: { total: number | null; montantPaye: number | null };
    _count: { _all: number };
  };
  stockInfo?: {
    montant: number;
    quantite: number;
    references: number;
  };
  caisseInfo?: CaisseInfo;
}

const VILLES_GUINEE = [
  'Kankan','Siguiri','Kouroussa','Mandiana'
];

const VILLE_COLORS: Record<string, string> = {
  Conakry: 'from-amber-500/20 to-amber-600/10 border-amber-500/30 text-amber-300',
  Siguiri: 'from-yellow-500/20 to-yellow-600/10 border-yellow-500/30 text-yellow-300',
  Kouroussa: 'from-emerald-500/20 to-emerald-600/10 border-emerald-500/30 text-emerald-300',
  Mandiana: 'from-blue-500/20 to-blue-600/10 border-blue-500/30 text-blue-300',
};

function InputField({ label, id, ...props }: { label: string; id: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-semibold text-slate-400 mb-1">{label}</label>
      <input
        id={id}
        {...props}
        className="w-full bg-slate-900/80 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-amber-500/60 focus:ring-1 focus:ring-amber-500/20 transition-all placeholder:text-slate-600"
      />
    </div>
  );
}

function SelectField({ label, id, children, ...props }: { label: string; id: string; children: React.ReactNode } & React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-semibold text-slate-400 mb-1">{label}</label>
      <select
        id={id}
        {...props}
        className="w-full bg-slate-900/80 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-amber-500/60 focus:ring-1 focus:ring-amber-500/20 transition-all"
      >
        {children}
      </select>
    </div>
  );
}

// Modal de création d'un point de vente
// Modal de création ou modification d'un point de vente
interface UtilisateurBoutique {
  id: number;
  nom: string;
  login: string;
  role: string;
  active: boolean;
  pointVenteId?: number | null;
  pointVenteDefaut?: { nom: string } | null;
}

// Équipe d'une boutique : ajout et retrait d'un ou plusieurs utilisateurs
function EquipeBoutique({ pointVenteId, onChange }: { pointVenteId: number; onChange: () => void }) {
  const { showSuccess, showError } = useToast();
  const [utilisateurs, setUtilisateurs] = useState<UtilisateurBoutique[]>([]);
  const [selection, setSelection] = useState<number[]>([]);
  const [chargement, setChargement] = useState(true);
  const [enCours, setEnCours] = useState(false);
  const [creationOuverte, setCreationOuverte] = useState(false);
  const [nouveau, setNouveau] = useState({
    nom: '',
    login: '',
    telephone: '',
    role: 'VENDEUR',
    motDePasse: '',
  });

  const chargerUtilisateurs = async () => {
    try {
      const res = await fetch('/api/users');
      const json = await res.json();
      if (json.success) setUtilisateurs(json.users || []);
    } catch {
      showError('Impossible de charger les utilisateurs.', 'Erreur réseau');
    } finally {
      setChargement(false);
    }
  };

  useEffect(() => {
    chargerUtilisateurs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const membres = utilisateurs.filter((u) => u.pointVenteId === pointVenteId && u.role !== 'ADMIN');
  const disponibles = utilisateurs.filter((u) => u.pointVenteId !== pointVenteId && u.role !== 'ADMIN' && u.active);

  const toggleSelection = (id: number) =>
    setSelection((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const appliquer = async (action: 'AJOUTER' | 'RETIRER', ids: number[]) => {
    if (ids.length === 0) return;
    setEnCours(true);
    try {
      const res = await fetch('/api/points-de-vente/equipe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pointVenteId, action, userIds: ids }),
      });
      const json = await res.json();
      if (json.success) {
        showSuccess(json.message, 'Équipe mise à jour');
        setSelection([]);
        await chargerUtilisateurs();
        onChange();
      } else {
        showError(json.error || 'Erreur lors de la mise à jour de l\'équipe', 'Équipe');
      }
    } catch {
      showError('Erreur réseau lors de la mise à jour de l\'équipe', 'Erreur réseau');
    } finally {
      setEnCours(false);
    }
  };

  const creerUtilisateur = async () => {
    if (!nouveau.nom.trim() || !nouveau.login.trim()) {
      showError('Le nom et l\'identifiant (login) sont obligatoires.', 'Création utilisateur');
      return;
    }
    setEnCours(true);
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nom: nouveau.nom.trim(),
          login: nouveau.login.trim(),
          telephone: nouveau.telephone.trim() || null,
          role: nouveau.role,
          pointVenteId,
          motDePasse: nouveau.motDePasse.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (json.success) {
        showSuccess(
          nouveau.motDePasse.trim()
            ? `${json.user.nom} a été créé et rattaché à cette boutique.`
            : `${json.user.nom} a été créé et rattaché à cette boutique (mot de passe par défaut : 123456).`,
          'Utilisateur créé'
        );
        setNouveau({ nom: '', login: '', telephone: '', role: 'VENDEUR', motDePasse: '' });
        setCreationOuverte(false);
        await chargerUtilisateurs();
        onChange();
      } else {
        showError(json.error || 'Erreur lors de la création de l\'utilisateur', 'Création utilisateur');
      }
    } catch {
      showError('Erreur réseau lors de la création de l\'utilisateur', 'Erreur réseau');
    } finally {
      setEnCours(false);
    }
  };

  const champ = 'w-full bg-slate-950/80 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-amber-500/60';

  return (
    <div className="space-y-3 p-4 rounded-2xl bg-slate-950/60 border border-slate-800">
      <div className="flex items-center justify-between">
        <p className="text-xs font-black text-white uppercase tracking-wider flex items-center gap-2">
          <Users className="w-4 h-4 text-amber-400" />
          Équipe de la boutique
        </p>
        <span className="text-[11px] text-slate-400">{membres.length} membre(s)</span>
      </div>

      {chargement ? (
        <p className="text-xs text-slate-500">Chargement...</p>
      ) : (
        <>
          {membres.length === 0 ? (
            <p className="text-xs text-slate-500">Aucun utilisateur affecté à cette boutique.</p>
          ) : (
            <div className="space-y-1.5">
              {membres.map((u) => (
                <div key={u.id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-white truncate">{u.nom}</p>
                    <p className="text-[10px] text-slate-400">
                      @{u.login} • {u.role}{!u.active ? ' • inactif' : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={enCours}
                    onClick={() => appliquer('RETIRER', [u.id])}
                    className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/10 disabled:opacity-50"
                    title="Retirer de la boutique"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Création directe d'un utilisateur rattaché à cette boutique */}
          <div className="pt-2 border-t border-slate-800 space-y-2">
            <button
              type="button"
              onClick={() => setCreationOuverte((v) => !v)}
              className="flex items-center gap-1.5 text-[11px] font-bold text-amber-400 hover:text-amber-300"
            >
              <UserPlus className="w-3.5 h-3.5" />
              {creationOuverte ? 'Fermer la création' : 'Créer un nouvel utilisateur'}
            </button>

            {creationOuverte && (
              <div className="space-y-2 p-3 rounded-xl bg-slate-900 border border-amber-500/30">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-400 mb-0.5">Nom complet *</label>
                    <input
                      type="text"
                      value={nouveau.nom}
                      onChange={(e) => setNouveau((f) => ({ ...f, nom: e.target.value }))}
                      placeholder="Ex. Mamadou Camara"
                      className={champ}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-400 mb-0.5">Identifiant (login) *</label>
                    <input
                      type="text"
                      value={nouveau.login}
                      onChange={(e) => setNouveau((f) => ({ ...f, login: e.target.value }))}
                      placeholder="Ex. mamadou.kankan"
                      className={champ}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-400 mb-0.5">Téléphone</label>
                    <input
                      type="tel"
                      value={nouveau.telephone}
                      onChange={(e) => setNouveau((f) => ({ ...f, telephone: e.target.value }))}
                      placeholder="Optionnel"
                      className={champ}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-400 mb-0.5">Rôle</label>
                    <select
                      value={nouveau.role}
                      onChange={(e) => setNouveau((f) => ({ ...f, role: e.target.value }))}
                      className={champ}
                    >
                      <option value="VENDEUR">Vendeur</option>
                      <option value="GERANT">Gérant</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-semibold text-slate-400 mb-0.5">Mot de passe</label>
                    <input
                      type="text"
                      value={nouveau.motDePasse}
                      onChange={(e) => setNouveau((f) => ({ ...f, motDePasse: e.target.value }))}
                      placeholder="Laisser vide pour 123456"
                      className={champ}
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <p className="text-[10px] text-slate-500">Le compte sera automatiquement rattaché à cette boutique.</p>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setCreationOuverte(false)}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-bold hover:bg-slate-700"
                    >
                      Annuler
                    </button>
                    <button
                      type="button"
                      disabled={enCours}
                      onClick={creerUtilisateur}
                      className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold disabled:opacity-50 flex items-center gap-1.5"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Créer et ajouter
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-slate-800 space-y-2">
            <p className="text-[11px] font-semibold text-slate-300">Ajouter des utilisateurs existants</p>
            {disponibles.length === 0 ? (
              <p className="text-xs text-slate-500">Tous les utilisateurs actifs sont déjà dans cette boutique.</p>
            ) : (
              <>
                <div className="max-h-40 overflow-y-auto space-y-1 pr-1">
                  {disponibles.map((u) => (
                    <label
                      key={u.id}
                      className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 cursor-pointer hover:border-amber-500/40"
                    >
                      <input
                        type="checkbox"
                        checked={selection.includes(u.id)}
                        onChange={() => toggleSelection(u.id)}
                        className="accent-amber-500"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-white truncate">{u.nom}</p>
                        <p className="text-[10px] text-slate-400">
                          @{u.login} • {u.role} • {u.pointVenteDefaut ? `actuellement : ${u.pointVenteDefaut.nom}` : 'sans boutique'}
                        </p>
                      </div>
                    </label>
                  ))}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] text-slate-500">Un utilisateur ajouté quitte sa boutique actuelle.</p>
                  <button
                    type="button"
                    disabled={enCours || selection.length === 0}
                    onClick={() => appliquer('AJOUTER', selection)}
                    className="px-3 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold disabled:opacity-50 flex items-center gap-1.5 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Ajouter{selection.length > 0 ? ` (${selection.length})` : ''}
                  </button>
                </div>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function PDVFormModal({
  pdv,
  estDepot = false,
  onClose,
  onSuccess,
}: {
  pdv?: PointDeVente | null;
  estDepot?: boolean;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const isEdit = !!pdv;
  const [form, setForm] = useState({
    nom: pdv?.nom || '',
    codeBoutique: pdv?.codeBoutique || (estDepot ? 'MAG-' : ''),
    ville: pdv?.ville || 'Conakry',
    adresse: pdv?.adresse || '',
    telephone: pdv?.telephone || '',
    email: pdv?.email || '',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [depotUser, setDepotUser] = useState({ nom: '', login: '', motDePasse: '' });
  const { showSuccess, showError } = useToast();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    if (estDepot && !isEdit && (!depotUser.nom.trim() || !depotUser.login.trim() || !depotUser.motDePasse.trim())) {
      setError('Renseignez le nom, le login et le mot de passe de l’utilisateur du dépôt.');
      setLoading(false);
      return;
    }
    try {
      const payload = isEdit ? { id: pdv!.id, ...form } : { ...form, isMagasin: estDepot };
      const res = await fetch('/api/points-de-vente', {
        method: isEdit ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (json.success) {
        if (estDepot && !isEdit) {
          const pointVenteId = json.pointDeVente?.id;
          const uRes = await fetch('/api/users', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              nom: depotUser.nom.trim(),
              login: depotUser.login.trim(),
              motDePasse: depotUser.motDePasse.trim(),
              role: 'MAGASINIER',
              pointVenteId,
              telephone: form.telephone || null,
              email: form.email || null,
              ville: form.ville,
              profil: 'Gestionnaire Dépôt',
            }),
          });
          const uJson = await uRes.json().catch(() => null);
          if (uJson?.success) {
            await fetch('/api/points-de-vente', {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ id: pointVenteId, gerantId: uJson.user.id }),
            }).catch(() => undefined);
            showSuccess('Dépôt et utilisateur créés.', 'Dépôt créé');
          } else {
            showError(
              uJson?.error || 'Dépôt créé mais utilisateur non créé',
              'Dépôt créé sans utilisateur'
            );
          }
        } else {
          showSuccess(
            isEdit ? 'La boutique a été mise à jour.' : 'Le point de vente a été créé.',
            isEdit ? 'Boutique modifiée' : 'Boutique créée'
          );
        }
        onSuccess();
        onClose();
      } else {
        const msg = json.error || 'Erreur lors de l\'enregistrement';
        setError(msg);
        showError(msg, 'Erreur boutique');
      }
    } catch {
      setError('Erreur réseau');
      showError('Erreur réseau lors de l\'enregistrement', 'Erreur réseau');
    } finally {
      setLoading(false);
    }
  };

  // Auto-generate code boutique (uniquement en création)
  const handleVilleChange = (ville: string) => {
    if (!isEdit) {
      const prefix = estDepot ? 'MAG' : ville.substring(0, 3).toUpperCase();
      const code = form.codeBoutique.match(/^[A-Z]{3}-/) ? form.codeBoutique.replace(/^[A-Z]{3}/, prefix) : `${prefix}-`;
      setForm((f) => ({ ...f, ville, codeBoutique: code }));
    } else {
      setForm((f) => ({ ...f, ville }));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        onClick={onClose}
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="relative w-full max-w-lg bg-slate-900 border border-slate-700 rounded-3xl p-6 shadow-2xl z-10 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
              {isEdit ? <Edit3 className="w-5 h-5" /> : estDepot ? <Boxes className="w-5 h-5" /> : <Store className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="text-xl font-black text-white">
                {isEdit ? 'Modifier le Point de Vente' : estDepot ? 'Nouveau Dépôt' : 'Nouveau Point de Vente'}
              </h2>
              <p className="text-xs text-slate-400">
                {isEdit
                  ? `Édition de ${pdv!.nom} (${pdv!.codeBoutique})`
                  : estDepot
                    ? 'Créer un dépôt central de stock'
                    : 'Créer une boutique ou agence'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <InputField
            label="Nom du dépot *"
            id="nom"
            placeholder="Ex: Dépot Kankan Mohamed"
            value={form.nom}
            onChange={(e) => setForm((f) => ({ ...f, nom: e.target.value }))}
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <SelectField
              label="Ville *"
              id="ville"
              value={form.ville}
              onChange={(e) => handleVilleChange(e.target.value)}
            >
              {VILLES_GUINEE.map((v) => <option key={v} value={v}>{v}</option>)}
            </SelectField>
            <InputField
              label="Code Boutique *"
              id="codeBoutique"
              placeholder="Ex: BAM-02"
              value={form.codeBoutique}
              onChange={(e) => setForm((f) => ({ ...f, codeBoutique: e.target.value.toUpperCase() }))}
              required
            />
          </div>
          <InputField
            label="Adresse"
            id="adresse"
            placeholder="Quartier, Rue..."
            value={form.adresse}
            onChange={(e) => setForm((f) => ({ ...f, adresse: e.target.value }))}
          />
          <div className="grid grid-cols-2 gap-3">
            <InputField
              label="Téléphone"
              id="telephone"
              placeholder="Ex :622 30 87 39"
              value={form.telephone}
              onChange={(e) => setForm((f) => ({ ...f, telephone: e.target.value }))}
            />
            <InputField
              label="Email"
              id="email"
              type="email"
              placeholder="boutique@sidibe.ml"
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            />
          </div>

          {estDepot && !isEdit && (
            <div className="space-y-3 p-4 rounded-2xl bg-sky-500/10 border border-sky-500/30">
              <p className="text-xs font-bold text-sky-300 uppercase tracking-wider">
                Utilisateur du dépôt
              </p>
              <InputField
                label="Nom de l'utilisateur *"
                id="depotUserNom"
                placeholder="Ex : Mohamed Camara"
                value={depotUser.nom}
                onChange={(e) => setDepotUser((u) => ({ ...u, nom: e.target.value }))}
                required
              />
              <div className="grid grid-cols-2 gap-3">
                <InputField
                  label="Login *"
                  id="depotUserLogin"
                  placeholder="Ex : depot.kankan"
                  value={depotUser.login}
                  onChange={(e) => setDepotUser((u) => ({ ...u, login: e.target.value.toLowerCase() }))}
                  required
                />
                <InputField
                  label="Mot de passe *"
                  id="depotUserPassword"
                  type="password"
                  placeholder="Mot de passe de connexion"
                  value={depotUser.motDePasse}
                  onChange={(e) => setDepotUser((u) => ({ ...u, motDePasse: e.target.value }))}
                  required
                />
              </div>
              <p className="text-[11px] text-slate-400">
                Cet utilisateur sera créé avec le rôle Magasinier : réception des produits et transferts uniquement.
              </p>
            </div>
          )}

          {isEdit && (
            <EquipeBoutique pointVenteId={pdv!.id} onChange={onSuccess} />
          )}

          {error && (
            <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-sm">
              <XCircle className="w-4 h-4 flex-shrink-0" />
              {error}
            </div>
          )}

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 rounded-2xl bg-slate-800 border border-slate-700 text-slate-300 font-bold hover:text-white transition-colors"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 py-3 rounded-2xl btn-gold font-bold flex items-center justify-center gap-2"
            >
              {loading ? (
                <><RefreshCw className="w-4 h-4 animate-spin" />Enregistrement...</>
              ) : isEdit ? (
                <><Edit3 className="w-4 h-4" />Enregistrer</>
              ) : (
                <><Plus className="w-4 h-4" />{estDepot ? 'Créer le Dépôt' : 'Créer la Boutique'}</>
              )}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}

// Modal de détails d'un point de vente
function PDVDetailModal({
  pdv,
  onClose,
  onEdit,
  onTogglePause,
  onDelete,
  isAdmin,
}: {
  pdv: PointDeVente;
  onClose: () => void;
  onEdit: (pdv: PointDeVente) => void;
  onTogglePause: (pdv: PointDeVente) => void;
  onDelete: (pdv: PointDeVente) => void;
  isAdmin: boolean;
}) {
  const villeColor = VILLE_COLORS[pdv.ville] || 'from-slate-500/20 to-slate-600/10 border-slate-500/30 text-slate-300';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        onClick={onClose}
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="relative w-full max-w-lg bg-slate-900 border border-slate-700 rounded-3xl overflow-hidden shadow-2xl z-10 max-h-[90vh] overflow-y-auto"
      >
        {/* Header */}
        <div className={`p-6 bg-gradient-to-br ${villeColor} border-b border-slate-800`}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="p-3 rounded-2xl bg-black/30 border border-white/10">
                <Building2 className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-xl font-black text-white">{pdv.nom}</h2>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="text-xs font-bold opacity-80 font-mono">{pdv.codeBoutique}</span>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${pdv.active ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' : 'bg-rose-500/20 text-rose-300 border-rose-500/30'}`}>
                    {pdv.active ? '● Boutique Active' : '⏸ En Pause (Suspendue)'}
                  </span>
                </div>
              </div>
            </div>
            <button onClick={onClose} className="p-2 rounded-xl bg-black/30 text-white/70 hover:text-white transition-colors">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {/* Alerte si le point de vente est en pause */}
          {!pdv.active && (
            <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs">
              <AlertTriangle className="w-5 h-5 flex-shrink-0 text-amber-400" />
              <div>
                <p className="font-bold">Boutique en pause</p>
                <p className="text-slate-400">Les opérations et ventes de cette boutique sont temporairement suspendues.</p>
              </div>
            </div>
          )}

          {/* Infos */}
          <div className="space-y-2">
            {pdv.ville && (
              <div className="flex items-center gap-2 text-sm text-slate-300">
                <Globe className="w-4 h-4 text-amber-400" />
                <span>{pdv.ville}, Guinée</span>
              </div>
            )}
            {pdv.adresse && (
              <div className="flex items-center gap-2 text-sm text-slate-300">
                <MapPin className="w-4 h-4 text-amber-400" />
                <span>{pdv.adresse}</span>
              </div>
            )}
            {pdv.telephone && (
              <div className="flex items-center gap-2 text-sm text-slate-300">
                <Phone className="w-4 h-4 text-amber-400" />
                <span>{pdv.telephone}</span>
              </div>
            )}
            {pdv.email && (
              <div className="flex items-center gap-2 text-sm text-slate-300">
                <Mail className="w-4 h-4 text-amber-400" />
                <span>{pdv.email}</span>
              </div>
            )}
          </div>

          {/* Section Valeur Totale du Stock */}
          <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-emerald-500/20 text-emerald-400">
                <Boxes className="w-5 h-5" />
              </div>
              <div>
                <p className="text-[11px] font-bold text-emerald-300 uppercase tracking-wide">
                  Valeur Totale du Stock en Magasin
                </p>
                <p className="text-xl font-black text-emerald-400">
                  {formatCurrency(pdv.stockInfo?.montant || 0)}
                </p>
              </div>
            </div>
            <div className="text-right">
              <span className="text-xs font-bold text-white bg-slate-800 px-3 py-1 rounded-xl border border-slate-700 block">
                {pdv.stockInfo?.quantite || 0} articles
              </span>
              <span className="text-[10px] text-slate-400 mt-0.5 block">
                {pdv.stockInfo?.references || pdv._count.stocks} référence(s)
              </span>
            </div>
          </div>

          {/* Section Montant de la Caisse (Espèces en Tiroir) */}
          <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-500/15 via-slate-800/80 to-slate-800/80 border border-amber-500/30 flex items-center justify-between shadow-lg shadow-amber-500/5">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
                <Banknote className="w-5 h-5" />
              </div>
              <div>
                <p className="text-[11px] font-bold text-amber-300 uppercase tracking-wide flex items-center gap-1.5">
                  <span>Montant de la Caisse (Espèces en Tiroir)</span>
                  {pdv.caisseInfo && pdv.caisseInfo.totalVireAttente > 0 && (
                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-semibold border border-amber-500/30">
                      {formatCurrency(pdv.caisseInfo.totalVireAttente)} en attente
                    </span>
                  )}
                </p>
                <p className="text-xl font-black text-amber-400">
                  {formatCurrency(pdv.caisseInfo?.soldeCaisse || 0)}
                </p>
              </div>
            </div>
            <div className="text-right">
              <span className={`text-xs font-bold px-3 py-1 rounded-xl border block ${(pdv.caisseInfo?.soldeCaisse || 0) > 0 ? 'bg-amber-500/20 text-amber-300 border-amber-500/30' : 'bg-slate-800 text-slate-400 border-slate-700'}`}>
                {(pdv.caisseInfo?.soldeCaisse || 0) > 0 ? 'À virer vers Admin' : 'Caisse Équilibrée'}
              </span>
              <span className="text-[10px] text-slate-400 mt-0.5 block">
                Viré Admin : {formatCurrency(pdv.caisseInfo?.totalVireAdmin || 0)}
              </span>
            </div>
          </div>

          {/* Grille détaillée Caisse & Virement */}
          {pdv.caisseInfo && (
            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <div className="p-2.5 rounded-xl bg-slate-800/60 border border-slate-700/60">
                <span className="text-[10px] text-slate-400 block uppercase font-medium">Recettes Espèces</span>
                <span className="font-bold text-white text-xs mt-0.5 block">
                  {formatCurrency(pdv.caisseInfo.totalEncaisseEspeces)}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-800/60 border border-slate-700/60">
                <span className="text-[10px] text-slate-400 block uppercase font-medium">Dépenses Déduites</span>
                <span className="font-bold text-rose-400 text-xs mt-0.5 block">
                  {formatCurrency(pdv.caisseInfo.totalDepensesEspeces)}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-800/60 border border-slate-700/60">
                <span className="text-[10px] text-slate-400 block uppercase font-medium">Viré à l&apos;Admin</span>
                <span className="font-bold text-emerald-400 text-xs mt-0.5 block">
                  {formatCurrency(pdv.caisseInfo.totalVireAdmin)}
                </span>
              </div>
            </div>
          )}

          {/* Stats 30j */}
          <div className="grid grid-cols-2 gap-3">
            <div className="p-4 rounded-2xl bg-slate-800/80 border border-slate-700 text-center">
              <ShoppingCart className="w-4 h-4 text-blue-400 mx-auto mb-1" />
              <p className="text-lg font-black text-white">{pdv.stats30j._count._all}</p>
              <p className="text-[10px] text-slate-400">Ventes / 30j</p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-800/80 border border-slate-700 text-center">
              <Banknote className="w-4 h-4 text-amber-400 mx-auto mb-1" />
              <p className="text-sm font-black text-amber-400">{formatCurrency(pdv.stats30j._sum.total)}</p>
              <p className="text-[10px] text-slate-400">CA / 30j</p>
            </div>
          </div>

          {/* Équipe */}
          <div>
            <h3 className="text-sm font-bold text-white mb-3 flex items-center gap-2">
              <Users className="w-4 h-4 text-amber-400" />
              Équipe ({pdv._count.vendeurs} vendeur(s))
            </h3>
            {pdv.gerant && (
              <div className="flex items-center gap-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 mb-2">
                <div className="w-8 h-8 rounded-full bg-amber-500/30 flex items-center justify-center text-amber-400 font-bold text-sm">
                  {pdv.gerant.nom[0]}
                </div>
                <div>
                  <p className="text-sm font-bold text-white">{pdv.gerant.nom}</p>
                  <p className="text-xs text-amber-400">Gérant</p>
                </div>
              </div>
            )}
            {pdv.vendeurs.filter((v) => v.id !== pdv.gerant?.id).map((v) => (
              <div key={v.id} className="flex items-center gap-3 p-3 rounded-xl bg-slate-800/60 border border-slate-700 mb-1.5">
                <div className="w-8 h-8 rounded-full bg-slate-700 flex items-center justify-center text-slate-300 font-bold text-sm">
                  {v.nom[0]}
                </div>
                <div className="flex-1">
                  <p className="text-sm font-medium text-white">{v.nom}</p>
                  <p className="text-xs text-slate-400">@{v.login}</p>
                </div>
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${v.active ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'}`}>
                  {v.active ? 'Actif' : 'Inactif'}
                </span>
              </div>
            ))}
            {pdv.vendeurs.length === 0 && (
              <p className="text-xs text-slate-500 text-center py-4">Aucun vendeur affecté à cette boutique</p>
            )}
          </div>

          {/* Boutons d'actions d'administration — Admin uniquement */}
          {isAdmin && (
            <div className="pt-4 border-t border-slate-800 space-y-3">
              <div className="flex gap-3">
                <button
                  onClick={() => onEdit(pdv)}
                  className="flex-1 py-3 rounded-2xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 text-sm font-bold flex items-center justify-center gap-2 transition-all shadow-lg shadow-amber-500/5"
                >
                  <Edit3 className="w-4 h-4" />
                  <span>Modifier</span>
                </button>
                <button
                  onClick={() => onTogglePause(pdv)}
                  className={`flex-1 py-3 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 transition-all border shadow-lg ${pdv.active
                    ? 'bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border-amber-500/30 shadow-amber-500/5'
                    : 'bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border-emerald-500/30 shadow-emerald-500/5'
                    }`}
                >
                  {pdv.active ? (
                    <>
                      <Pause className="w-4 h-4" />
                      <span>Mettre en pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4" />
                      <span>Réactiver</span>
                    </>
                  )}
                </button>
              </div>
              <button
                onClick={() => onDelete(pdv)}
                className="w-full py-3 rounded-2xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 text-sm font-bold flex items-center justify-center gap-2 transition-all shadow-lg shadow-rose-500/5"
              >
                <Trash2 className="w-4 h-4" />
                <span>Supprimer cette boutique</span>
              </button>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}

// Modal de confirmation suppression boutique
function DeletePDVModal({
  pdv,
  onClose,
  onConfirm,
  onTogglePause,
  loading,
}: {
  pdv: PointDeVente;
  onClose: () => void;
  onConfirm: () => void;
  onTogglePause: (pdv: PointDeVente) => Promise<void>;
  loading: boolean;
}) {
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [pauseLoading, setPauseLoading] = useState(false);

  const handlePauseClick = async () => {
    try {
      setPauseLoading(true);
      await onTogglePause(pdv);
      onClose();
    } finally {
      setPauseLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="absolute inset-0 bg-black/80 backdrop-blur-sm"
        onClick={() => !loading && !pauseLoading && onClose()}
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.92, y: 24 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.92, y: 24 }}
        className="relative w-full max-w-lg bg-slate-900 border border-slate-700 rounded-3xl p-6 shadow-2xl z-10 space-y-5"
      >
        {/* Header */}
        <div className="flex items-start justify-between">
          <div className="flex items-start gap-3.5">
            <div className="p-3 rounded-2xl bg-rose-500/20 text-rose-400 border border-rose-500/30 flex-shrink-0">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-lg font-black text-white">Gestion & Suppression</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Boutique : <strong className="text-white">{pdv.nom}</strong>
                <span className="text-amber-400 font-mono font-bold"> ({pdv.codeBoutique})</span> • {pdv.ville}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={loading || pauseLoading}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Data summary stats */}
        <div className="grid grid-cols-3 gap-2 text-center text-xs">
          <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
            <span className="text-[10px] text-slate-400 block uppercase">Statut</span>
            <span className={`font-bold ${pdv.active ? 'text-emerald-400' : 'text-amber-400'}`}>
              {pdv.active ? '🟢 Active' : '⏸️ En pause'}
            </span>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
            <span className="text-[10px] text-slate-400 block uppercase">Stock</span>
            <span className="font-bold text-white">{pdv.stockInfo?.quantite || 0} articles</span>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
            <span className="text-[10px] text-slate-400 block uppercase">Vendeurs</span>
            <span className="font-bold text-sky-400">{pdv._count.vendeurs} affecté(s)</span>
          </div>
        </div>

        {/* Option 1 : Suspendre / Réactiver (Sans suppression) */}
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-amber-400 font-bold text-xs uppercase tracking-wider flex items-center gap-1.5">
                {pdv.active ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                Option 1 : {pdv.active ? 'Suspendre la boutique' : 'Réactiver la boutique'}
              </span>
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300">
              Recommandé
            </span>
          </div>
          <p className="text-xs text-slate-300">
            {pdv.active
              ? 'Met la boutique en pause temporaire : les nouvelles ventes sont bloquées, mais toutes vos données (historique des factures, stocks, créances) sont conservées intactes.'
              : 'La boutique est actuellement suspendue. Cliquez ci-dessous pour la réactiver et reprendre immédiatement les ventes.'}
          </p>
          <button
            type="button"
            disabled={loading || pauseLoading}
            onClick={handlePauseClick}
            className="w-full py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs transition-colors flex items-center justify-center gap-2 shadow-lg shadow-amber-500/10"
          >
            {pauseLoading ? (
              <span>Mise à jour...</span>
            ) : pdv.active ? (
              <>
                <Pause className="w-3.5 h-3.5" />
                <span>Mettre en pause (Suspendre sans supprimer)</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                <span>Réactiver la boutique maintenant</span>
              </>
            )}
          </button>
        </div>

        {/* Option 2 : Supprimer Définitivement (Cascade delete) */}
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 space-y-3">
          <span className="text-rose-400 font-bold text-xs uppercase tracking-wider flex items-center gap-1.5">
            <Trash2 className="w-3.5 h-3.5" />
            Option 2 : Suppression Définitive
          </span>
          <p className="text-xs text-slate-300">
            ⚠️ <strong>Action irréversible :</strong> La boutique sera entièrement effacée de la base de données, <strong className="text-rose-400">même si elle contient des données</strong> (ventes, stocks, factures, transferts). Les vendeurs rattachés seront détachés.
          </p>

          <label className="flex items-start gap-2.5 cursor-pointer select-none pt-1">
            <input
              type="checkbox"
              checked={confirmChecked}
              onChange={(e) => setConfirmChecked(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded border-slate-700 bg-slate-950 text-rose-500 focus:ring-rose-500/30"
            />
            <span className="text-xs text-rose-200">
              Je confirme vouloir supprimer définitivement <strong>{pdv.nom}</strong> et effacer toutes ses données associées.
            </span>
          </label>

          <button
            type="button"
            disabled={!confirmChecked || loading || pauseLoading}
            onClick={onConfirm}
            className="w-full py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-black text-xs transition-colors flex items-center justify-center gap-2 shadow-lg shadow-rose-600/20 disabled:shadow-none"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{loading ? 'Suppression définitive en cours...' : 'Supprimer Définitivement cette Boutique'}</span>
          </button>
        </div>

        {/* Cancel button */}
        <div className="flex justify-end pt-1 border-t border-slate-800">
          <button
            type="button"
            disabled={loading || pauseLoading}
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold hover:bg-slate-700 transition-colors"
          >
            Fermer
          </button>
        </div>
      </motion.div>
    </div>
  );
}

export default function PointsDeVentePage() {
  const { user, isAdmin, isGerant } = useAuth();
  const { showSuccess, showError } = useToast();
  const [points, setPoints] = useState<PointDeVente[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [showCreateDepot, setShowCreateDepot] = useState(false);
  const [editingPDV, setEditingPDV] = useState<PointDeVente | null>(null);
  const [selectedPDV, setSelectedPDV] = useState<PointDeVente | null>(null);
  const [deletingPDV, setDeletingPDV] = useState<PointDeVente | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [filterVille, setFilterVille] = useState<string>('all');

  const handleTogglePause = async (pdv: PointDeVente, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    try {
      const res = await fetch('/api/points-de-vente', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: pdv.id, active: !pdv.active }),
      });
      const data = await res.json();
      if (data.success) {
        await fetchPoints();
        if (selectedPDV && selectedPDV.id === pdv.id) {
          setSelectedPDV((prev) => prev ? { ...prev, active: !prev.active } : null);
        }
        showSuccess(
          pdv.active ? `${pdv.nom} est maintenant en pause.` : `${pdv.nom} a été réactivée.`,
          pdv.active ? 'Boutique en pause' : 'Boutique activée'
        );
      } else {
        showError(data.error || 'Impossible de modifier le statut', 'Erreur boutique');
      }
    } catch (err) {
      console.error(err);
      showError('Erreur réseau lors du changement de statut', 'Erreur réseau');
    }
  };

  const handleConfirmDeletePDV = async () => {
    if (!deletingPDV) return;
    setDeleteLoading(true);
    try {
      const res = await fetch(`/api/points-de-vente?id=${deletingPDV.id}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (json.success) {
        setDeletingPDV(null);
        if (selectedPDV?.id === deletingPDV.id) setSelectedPDV(null);
        await fetchPoints();
        showSuccess(
          json.message || 'La boutique a été définitivement supprimée.',
          'Boutique supprimée'
        );
      } else {
        showError(json.error || 'Erreur lors de la suppression', 'Erreur suppression');
      }
    } catch (err) {
      console.error('Erreur suppression boutique:', err);
      showError('Erreur réseau lors de la suppression', 'Erreur réseau');
    } finally {
      setDeleteLoading(false);
    }
  };

  const fetchPoints = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/points-de-vente?includeMagasins=1');
      const json = await res.json();
      if (json.success) setPoints(json.pointsDeVente || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPoints();
  }, [fetchPoints]);

  const villes = ['all', ...Array.from(new Set(points.map((p) => p.ville))).sort()];
  const filtered = filterVille === 'all' ? points : points.filter((p) => p.ville === filterVille);

  // Summary stats
  const totalCA = points.reduce((s, p) => s + (p.stats30j._sum.total || 0), 0);
  const totalCaisse = points.reduce((s, p) => s + (p.caisseInfo?.soldeCaisse || 0), 0);
  const totalVentes = points.reduce((s, p) => s + p.stats30j._count._all, 0);
  const totalVendeurs = points.reduce((s, p) => s + p._count.vendeurs, 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-white flex items-center gap-3">
            <span className="p-2 rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
              <Building2 className="w-6 h-6" />
            </span>
            Points de Vente
          </h1>
          <p className="text-slate-400 text-sm mt-1">
            {points.length} boutique(s) actives — Vue multi-villes ETS GFC
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={fetchPoints}
            className="p-2.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 hover:text-white transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          {isAdmin && (
            <button
              onClick={() => setShowCreate(true)}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl btn-gold text-sm font-bold"
            >
              <Plus className="w-4 h-4" />
              Nouvelle Boutique
            </button>
          )}
          {isAdmin && (
            <button
              onClick={() => setShowCreateDepot(true)}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-sky-500/10 border border-sky-500/30 text-sky-300 hover:bg-sky-500/20 text-sm font-bold"
            >
              <Boxes className="w-4 h-4" />
              Nouveau Dépôt
            </button>
          )}
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {[
          { label: 'Boutiques', value: points.length, icon: Store, color: 'text-amber-400' },
          { label: 'CA Total 30j', value: formatCurrency(totalCA), icon: TrendingUp, color: 'text-emerald-400' },
          { label: 'Caisse Espèces Totale', value: formatCurrency(totalCaisse), icon: Banknote, color: 'text-amber-400' },
          { label: 'Ventes 30j', value: totalVentes, icon: ShoppingCart, color: 'text-blue-400' },
          { label: 'Vendeurs', value: totalVendeurs, icon: Users, color: 'text-purple-400' },
        ].map((card) => (
          <div key={card.label} className="glass-card p-4 rounded-2xl border border-slate-800">
            <div className="flex items-center justify-between mb-1">
              <p className="text-[10px] text-slate-400 uppercase tracking-wide font-semibold">{card.label}</p>
              <card.icon className={`w-4 h-4 ${card.color}`} />
            </div>
            {loading ? (
              <div className="h-6 w-3/4 rounded bg-slate-800 animate-pulse" />
            ) : (
              <p className={`text-xl font-black ${card.color}`}>{card.value}</p>
            )}
          </div>
        ))}
      </div>

      {/* Ville Filter */}
      {villes.length > 2 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {villes.map((v) => (
            <button
              key={v}
              onClick={() => setFilterVille(v)}
              data-ui-tab={filterVille === v ? 'active' : 'idle'}
              className={`px-4 py-2 rounded-xl text-sm font-semibold whitespace-nowrap transition-all ${filterVille === v
                ? 'bg-amber-500 text-black shadow-lg shadow-amber-500/20'
                : 'bg-slate-900 border border-slate-700 text-slate-300 hover:text-white'
                }`}
            >
              {v === 'all' ? ' Toutes les villes' : ` ${v}`}
            </button>
          ))}
        </div>
      )}

      {/* Grid of Points of Sale */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {loading ? (
          [...Array(6)].map((_, i) => (
            <div key={i} className="h-56 rounded-3xl bg-slate-900/60 border border-slate-800 animate-pulse" />
          ))
        ) : filtered.length === 0 ? (
          <div className="col-span-full py-20 text-center text-slate-500">
            <Building2 className="w-12 h-12 mx-auto mb-3 opacity-30" />
            <p>Aucun point de vente trouvé.</p>
            {isAdmin && (
              <button
                onClick={() => setShowCreate(true)}
                className="mt-4 px-5 py-2.5 rounded-xl btn-gold text-sm font-bold inline-flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                Créer la première boutique
              </button>
            )}
          </div>
        ) : (
          filtered.map((p, i) => {
            const villeColor = VILLE_COLORS[p.ville] || 'from-slate-500/20 to-slate-600/10 border-slate-500/30 text-slate-300';
            const tauxEncaissement = (p.stats30j._sum.total || 0) > 0
              ? Math.round(((p.stats30j._sum.montantPaye || 0) / (p.stats30j._sum.total || 1)) * 100)
              : 0;

            return (
              <motion.div
                key={p.id}
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.06 }}
                className="glass-card rounded-3xl border border-slate-800 overflow-hidden flex flex-col cursor-pointer"
                onClick={() => setSelectedPDV(p)}
                whileHover={{ y: -3 }}
              >
                {/* Card Header */}
                <div className={`p-5 bg-gradient-to-br ${villeColor}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <div className="p-2.5 rounded-xl bg-black/20 border border-white/10">
                        <Building2 className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="font-black text-white text-base leading-tight">{p.nom}</h3>
                        <span className="text-[10px] font-bold font-mono opacity-70 bg-black/20 px-2 py-0.5 rounded-full">
                          {p.codeBoutique}
                        </span>
                        {p.isMagasin && (
                          <span className="ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-200 border border-sky-400/30">
                            DÉPÔT / MAGASIN
                          </span>
                        )}
                      </div>
                    </div>
                    <span className={`flex items-center gap-1 text-[10px] font-bold px-2.5 py-1 rounded-full border ${p.active ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' : 'bg-rose-500/20 text-rose-300 border-rose-500/30'}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${p.active ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                      {p.active ? 'Active' : 'Inactive'}
                    </span>
                  </div>
                </div>

                {/* Card Body */}
                <div className="p-5 flex-1 flex flex-col gap-4">
                  {/* Location */}
                  <div className="flex items-center gap-1.5 text-xs text-slate-400">
                    <MapPin className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                    <span>{p.adresse ? `${p.adresse}, ` : ''}{p.ville}, Guinée</span>
                  </div>

                  {/* Stock Highlight Card */}
                  <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Boxes className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                      <div>
                        <p className="text-[9px] font-bold text-emerald-300 uppercase tracking-wide">
                          Valeur Stock Magasin
                        </p>
                        <p className="text-sm font-black text-emerald-400">
                          {formatCurrency(p.stockInfo?.montant || 0)}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-[11px] font-bold text-white bg-slate-900/90 px-2 py-0.5 rounded-lg border border-slate-700">
                        {p.stockInfo?.quantite || 0} unités
                      </span>
                    </div>
                  </div>

                  {/* Caisse Espèces Highlight Card */}
                  <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Banknote className="w-4 h-4 text-amber-400 flex-shrink-0" />
                      <div>
                        <p className="text-[9px] font-bold text-amber-300 uppercase tracking-wide">
                          Caisse Espèces (Tiroir)
                        </p>
                        <p className="text-sm font-black text-amber-400">
                          {formatCurrency(p.caisseInfo?.soldeCaisse || 0)}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border ${(p.caisseInfo?.soldeCaisse || 0) > 0 ? 'bg-amber-500/20 text-amber-300 border-amber-500/30' : 'bg-slate-900 text-slate-400 border-slate-800'}`}>
                        {(p.caisseInfo?.soldeCaisse || 0) > 0 ? 'À virer' : 'Équilibré'}
                      </span>
                    </div>
                  </div>

                  {/* Stats Grid */}
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="p-2.5 rounded-xl bg-slate-900/60 border border-slate-800">
                      <p className="text-[9px] text-slate-400 uppercase tracking-wide">Ventes/30j</p>
                      <p className="text-base font-black text-white mt-0.5">{p.stats30j._count._all}</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-900/60 border border-slate-800">
                      <p className="text-[9px] text-slate-400 uppercase tracking-wide">CA/30j</p>
                      <p className="text-xs font-black text-amber-400 mt-0.5">{formatCurrency(p.stats30j._sum.total)}</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-900/60 border border-slate-800">
                      <p className="text-[9px] text-slate-400 uppercase tracking-wide">Vendeurs</p>
                      <p className="text-base font-black text-blue-400 mt-0.5">{p._count.vendeurs}</p>
                    </div>
                  </div>

                  {/* Encaissement rate */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-400">Taux d&apos;encaissement</span>
                      <span className={`font-bold ${tauxEncaissement >= 80 ? 'text-emerald-400' : tauxEncaissement >= 50 ? 'text-amber-400' : 'text-rose-400'}`}>
                        {tauxEncaissement}%
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-800">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${tauxEncaissement}%` }}
                        transition={{ duration: 0.8, delay: i * 0.1 }}
                        className={`h-full rounded-full ${tauxEncaissement >= 80 ? 'bg-emerald-400' : tauxEncaissement >= 50 ? 'bg-amber-400' : 'bg-rose-400'}`}
                      />
                    </div>
                  </div>

                  {/* Gérant */}
                  {p.gerant && (
                    <div className="flex items-center gap-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20">
                      <div className="w-6 h-6 rounded-full bg-amber-500/30 flex items-center justify-center text-amber-400 font-bold text-xs flex-shrink-0">
                        {p.gerant.nom[0]}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">{p.gerant.nom}</p>
                        <p className="text-[10px] text-amber-400">Gérant</p>
                      </div>
                    </div>
                  )}

                  {/* Actions Rapides — Admin uniquement */}
                  {isAdmin && (
                    <div className="pt-2 border-t border-slate-800 space-y-2">
                      <div className="flex items-center gap-2">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingPDV(p);
                          }}
                          className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 text-xs font-bold transition-all shadow-sm"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Modifier</span>
                        </button>

                        <button
                          onClick={(e) => handleTogglePause(p, e)}
                          title={p.active ? "Mettre en pause les activités de cette boutique" : "Réactiver la boutique"}
                          className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-bold transition-all border shadow-sm ${p.active
                            ? 'bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border-amber-500/30'
                            : 'bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                            }`}
                        >
                          {p.active ? (
                            <>
                              <Pause className="w-3.5 h-3.5" />
                              <span>Mettre en pause</span>
                            </>
                          ) : (
                            <>
                              <Play className="w-3.5 h-3.5" />
                              <span>Réactiver</span>
                            </>
                          )}
                        </button>
                      </div>
                      <button
                        onClick={(e) => { e.stopPropagation(); setDeletingPDV(p); }}
                        title="Supprimer cette boutique"
                        className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 text-xs font-bold transition-all"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Supprimer</span>
                      </button>
                    </div>
                  )}

                  {/* Footer CTA */}
                  <button
                    onClick={(e) => { e.stopPropagation(); setSelectedPDV(p); }}
                    className="mt-auto flex items-center justify-between w-full text-xs text-slate-400 hover:text-amber-400 transition-colors pt-2 border-t border-slate-800/60"
                  >
                    <span>Voir les détails complets</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </motion.div>
            );
          })
        )}
      </div>

      {/* Modals */}
      <AnimatePresence>
        {showCreate && (
          <PDVFormModal
            onClose={() => setShowCreate(false)}
            onSuccess={fetchPoints}
          />
        )}
        {showCreateDepot && (
          <PDVFormModal
            estDepot
            onClose={() => setShowCreateDepot(false)}
            onSuccess={fetchPoints}
          />
        )}
        {editingPDV && (
          <PDVFormModal
            pdv={editingPDV}
            onClose={() => setEditingPDV(null)}
            onSuccess={fetchPoints}
          />
        )}
        {selectedPDV && (
          <PDVDetailModal
            pdv={selectedPDV}
            onClose={() => setSelectedPDV(null)}
            onEdit={(pdv) => {
              setSelectedPDV(null);
              setEditingPDV(pdv);
            }}
            onTogglePause={(pdv) => handleTogglePause(pdv)}
            onDelete={(pdv) => {
              setSelectedPDV(null);
              setDeletingPDV(pdv);
            }}
            isAdmin={isAdmin}
          />
        )}
        {deletingPDV && (
          <DeletePDVModal
            pdv={deletingPDV}
            onClose={() => setDeletingPDV(null)}
            onConfirm={handleConfirmDeletePDV}
            onTogglePause={async (p) => {
              await handleTogglePause(p);
              setDeletingPDV(null);
            }}
            loading={deleteLoading}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

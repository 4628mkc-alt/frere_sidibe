'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  History,
  Search,
  RefreshCw,
  Building2,
  Store,
  Calendar,
  X,
  ShoppingCart,
  Truck,
  ArrowDownToLine,
  ArrowUpRight,
  Package,
  ArrowDownCircle,
  ArrowUpCircle,
  Scale,
  ListFilter,
  User,
  type LucideIcon,
} from 'lucide-react';
import { formatDate } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';

interface PointDeVente {
  id: number;
  nom: string;
  codeBoutique: string;
  ville?: string;
}

interface MouvementStock {
  id: number;
  typeMouvement: string;
  quantite: number;
  stockAvant: number;
  stockApres: number;
  motif?: string | null;
  referenceDoc?: string | null;
  dateMouvement: string;
  variante?: {
    id: number;
    taille?: string | null;
    couleur?: string | null;
    reference?: string | null;
    prix?: number;
    produit?: {
      id: number;
      nom: string;
      ref?: string | null;
      categorieNom?: string | null;
    } | null;
  } | null;
  pointDeVente?: PointDeVente | null;
  utilisateur?: { id: number; nom: string; role: string } | null;
}

interface StatsMouvements {
  entrees: number;
  entreesCount: number;
  sorties: number;
  sortiesCount: number;
  soldeNet: number;
  total: number;
  filteredTotal: number;
  limit: number;
}

type MetaType = {
  label: string;
  icon: LucideIcon;
  colors: string;
};

const TYPE_META: Record<string, MetaType> = {
  VENTE: {
    label: 'Vente',
    icon: ShoppingCart,
    colors: 'bg-rose-500/20 text-rose-300 border-rose-500/30',
  },
  ACHAT: {
    label: 'Achat / Réapprovisionnement',
    icon: Truck,
    colors: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  },
  TRANSFERT_ENTRANT: {
    label: 'Transfert entrant',
    icon: ArrowDownToLine,
    colors: 'bg-sky-500/20 text-sky-300 border-sky-500/30',
  },
  TRANSFERT_SORTANT: {
    label: 'Transfert sortant',
    icon: ArrowUpRight,
    colors: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  },
  AJUSTEMENT: {
    label: 'Ajustement de stock',
    icon: Package,
    colors: 'bg-violet-500/20 text-violet-300 border-violet-500/30',
  },
};

const TYPE_DEFAUT: MetaType = {
  label: 'Mouvement',
  icon: Package,
  colors: 'bg-slate-500/20 text-slate-300 border-slate-500/30',
};

const OPTIONS_TYPES = [
  { value: '', label: 'Tous les types' },
  { value: 'VENTE', label: 'Ventes' },
  { value: 'ACHAT', label: 'Achats / Réapprovisionnements' },
  { value: 'AJUSTEMENT', label: 'Ajustements de stock' },
];

const LIMITE_INITIALE = 300;
const LIMITE_MAX = 1000;

const champClasse =
  'w-full bg-slate-900/80 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-amber-500/60 focus:ring-1 focus:ring-amber-500/20 transition-all placeholder:text-slate-600';

function formatQuantite(valeur: number): string {
  const n = Number(valeur) || 0;
  const abs = Math.abs(n);
  const texte = Number.isInteger(abs)
    ? abs.toString()
    : abs.toLocaleString('fr-FR', { maximumFractionDigits: 3 });
  return texte;
}

function formatSigne(valeur: number): string {
  const n = Number(valeur) || 0;
  if (n > 0) return `+${formatQuantite(n)}`;
  if (n < 0) return `-${formatQuantite(n)}`;
  return '0';
}

export default function MouvementsStockPage() {
  const { user, isAdmin, isMagasinier, activePointVenteId } = useAuth();

  const [mouvements, setMouvements] = useState<MouvementStock[]>([]);
  const [pdvList, setPdvList] = useState<PointDeVente[]>([]);
  const [stats, setStats] = useState<StatsMouvements>({
    entrees: 0,
    entreesCount: 0,
    sorties: 0,
    sortiesCount: 0,
    soldeNet: 0,
    total: 0,
    filteredTotal: 0,
    limit: LIMITE_INITIALE,
  });
  const [loading, setLoading] = useState(true);
  const [erreur, setErreur] = useState('');

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [filterPdv, setFilterPdv] = useState('');
  const [filterType, setFilterType] = useState('');
  const [filterSens, setFilterSens] = useState(''); // '' | ENTREES | SORTIES
  const [dateDebut, setDateDebut] = useState('');
  const [dateFin, setDateFin] = useState('');
  const [limit, setLimit] = useState(LIMITE_INITIALE);

  // Pour les boutiques (gérant / vendeur), la boutique est imposée par la session.
  const restrictedPdvId = !isAdmin ? user?.pointVenteId || activePointVenteId : null;

  // Recherche avec un léger debounce pour éviter une requête par frappe.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchMouvements = useCallback(async () => {
    setLoading(true);
    setErreur('');
    try {
      const params = new URLSearchParams();
      if (isAdmin) {
        if (filterPdv) params.set('pointVenteId', filterPdv);
      } else if (restrictedPdvId) {
        params.set('pointVenteId', String(restrictedPdvId));
      }
      if (filterType) params.set('type', filterType);
      if (filterSens) params.set('sens', filterSens);
      if (dateDebut) params.set('dateDebut', dateDebut);
      if (dateFin) params.set('dateFin', dateFin);
      if (search) params.set('q', search);
      params.set('limit', String(limit));

      const res = await fetch(`/api/mouvements-stock?${params.toString()}`);
      const json = await res.json().catch(() => null);
      if (json && json.success) {
        setMouvements(json.mouvements || []);
        setPdvList(json.pointsDeVente || []);
        if (json.stats) setStats(json.stats);
      } else {
        setErreur(json?.error || 'Impossible de charger les mouvements de stock.');
      }
    } catch (err) {
      console.error(err);
      setErreur('Erreur réseau lors du chargement des mouvements de stock.');
    } finally {
      setLoading(false);
    }
  }, [
    isAdmin,
    filterPdv,
    restrictedPdvId,
    filterType,
    filterSens,
    dateDebut,
    dateFin,
    search,
    limit,
  ]);

  useEffect(() => {
    fetchMouvements();
  }, [fetchMouvements]);

  const filtresActifs =
    search !== '' ||
    filterType !== '' ||
    filterSens !== '' ||
    dateDebut !== '' ||
    dateFin !== '' ||
    (isAdmin && filterPdv !== '');

  const reinitialiser = () => {
    setSearchInput('');
    setSearch('');
    setFilterType('');
    setFilterSens('');
    setDateDebut('');
    setDateFin('');
    if (isAdmin) setFilterPdv('');
    setLimit(LIMITE_INITIALE);
  };

  const basculerSens = (sens: 'ENTREES' | 'SORTIES') => {
    setFilterType('');
    setFilterSens((prev) => (prev === sens ? '' : sens));
  };

  const choisirType = (valeur: string) => {
    setFilterType(valeur);
    if (valeur) setFilterSens('');
  };

  const choisirSens = (valeur: string) => {
    setFilterSens(valeur);
    if (valeur) setFilterType('');
  };

  const nomBoutiqueCourante =
    pdvList.find((p) => String(p.id) === String(restrictedPdvId))?.nom ||
    user?.pointVenteNom ||
    'Ma boutique';

  const cartes = [
    {
      key: 'ENTREES',
      titre: 'Stock ajouté',
      valeur: formatSigne(stats.entrees),
      sousTitre: `${stats.entreesCount} entrée${stats.entreesCount > 1 ? 's' : ''}`,
      icon: ArrowDownCircle,
      classe: 'from-emerald-500/15 to-emerald-500/5 border-emerald-500/30 text-emerald-300',
      actif: filterSens === 'ENTREES',
      onClick: () => basculerSens('ENTREES'),
    },
    {
      key: 'SORTIES',
      titre: isMagasinier ? 'Transfert' : 'Stock vendu / sorti',
      valeur: formatSigne(stats.sorties),
      sousTitre: isMagasinier
        ? `${stats.sortiesCount} transfert${stats.sortiesCount > 1 ? 's' : ''}`
        : `${stats.sortiesCount} sortie${stats.sortiesCount > 1 ? 's' : ''}`,
      icon: ArrowUpCircle,
      classe: 'from-rose-500/15 to-rose-500/5 border-rose-500/30 text-rose-300',
      actif: filterSens === 'SORTIES',
      onClick: () => basculerSens('SORTIES'),
    },
    {
      key: 'SOLDE',
      titre: 'STOCK RESTANT',
      valeur: formatSigne(stats.soldeNet),
      sousTitre: isMagasinier ? 'Entrées - transferts' : 'Entrées - sorties',
      icon: Scale,
      classe: 'from-amber-500/15 to-amber-500/5 border-amber-500/30 text-amber-300',
      actif: false,
      onClick: undefined as (() => void) | undefined,
    },
    {
      key: 'TOTAL',
      titre: 'Mouvements',
      valeur: stats.total.toLocaleString('fr-FR'),
      sousTitre: 'Sur la sélection',
      icon: History,
      classe: 'from-slate-500/15 to-slate-500/5 border-slate-600/50 text-slate-300',
      actif: false,
      onClick: undefined as (() => void) | undefined,
    },
  ];

  return (
    <div className="space-y-6">
      {/* En-tête */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-white flex items-center gap-3">
            <span className="p-2 rounded-2xl bg-sky-500/20 text-sky-400 border border-sky-500/30">
              <History className="w-6 h-6" />
            </span>
            Mouvements de Stock
          </h1>
          <p className="text-slate-400 text-sm mt-1">
            {isAdmin ? (
              <>
                Vue globale de toutes les boutiques — <span className="text-amber-300 font-bold">{stats.total.toLocaleString('fr-FR')}</span> mouvement(s)
              </>
            ) : (
              <>
                Boutique : <span className="text-amber-300 font-bold">{nomBoutiqueCourante}</span> — {stats.total.toLocaleString('fr-FR')} mouvement(s)
              </>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={fetchMouvements}
            title="Rafraîchir"
            className="p-2.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 hover:text-white transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Cartes de synthèse (cliquables pour filtrer les entrées / sorties) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {cartes.map((c) => {
          const Icone = c.icon;
          return (
            <button
              key={c.key}
              type="button"
              onClick={c.onClick}
              disabled={!c.onClick}
              className={`text-left p-4 rounded-2xl border bg-gradient-to-br transition-all ${c.classe} ${
                c.onClick ? 'cursor-pointer hover:brightness-110' : 'cursor-default'
              } ${c.actif ? 'ring-2 ring-white/30' : ''}`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-bold uppercase tracking-wider opacity-80">{c.titre}</p>
                <Icone className="w-4 h-4 opacity-80" />
              </div>
              <p className="text-2xl font-black mt-1">{c.valeur}</p>
              <p className="text-[11px] opacity-70 mt-0.5">{c.sousTitre}</p>
            </button>
          );
        })}
      </div>

      {/* Filtres */}
      <div className="glass-card rounded-2xl border border-slate-800 p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Rechercher un produit, une référence, un motif, un utilisateur..."
              className={`${champClasse} pl-10 pr-9`}
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-500 hover:text-white hover:bg-slate-800 transition-colors"
                title="Effacer la recherche"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {isAdmin ? (
            <div className="relative">
              <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-amber-400 pointer-events-none" />
              <select
                value={filterPdv}
                onChange={(e) => setFilterPdv(e.target.value)}
                className="w-full sm:min-w-[220px] pl-9 pr-8 py-2.5 rounded-xl bg-slate-900/80 border border-slate-700 text-xs font-bold text-amber-300 focus:outline-none cursor-pointer"
              >
                <option value="">Toutes les boutiques (vue globale)</option>
                {pdvList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nom} ({p.codeBoutique})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-900/80 border border-amber-500/30 text-xs font-bold text-amber-300">
              <Store className="w-4 h-4 text-amber-400" />
              <span>Boutique : {nomBoutiqueCourante}</span>
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row flex-wrap gap-3">
          {!isMagasinier && (
            <div className="relative flex-1 min-w-[190px]">
              <ListFilter className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
              <select
                value={filterType}
                onChange={(e) => choisirType(e.target.value)}
                className={`${champClasse} pl-9`}
              >
                {OPTIONS_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <select
            value={filterSens}
            onChange={(e) => choisirSens(e.target.value)}
            className={`${champClasse} sm:max-w-[190px]`}
          >
            {isMagasinier ? (
              <>
                <option value="">Entrées et transferts</option>
                <option value="ENTREES">Stock entré (+)</option>
                <option value="SORTIES">Transferts (-)</option>
              </>
            ) : (
              <>
                <option value="">Entrées et sorties</option>
                <option value="ENTREES">Entrées (+)</option>
                <option value="SORTIES">Sorties (-)</option>
              </>
            )}
          </select>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
              <input
                type="date"
                value={dateDebut}
                onChange={(e) => setDateDebut(e.target.value)}
                title="Date de début"
                aria-label="Date de début"
                className={`${champClasse} pl-9 sm:w-[165px]`}
              />
            </div>
            <span className="text-xs text-slate-500">au</span>
            <input
              type="date"
              value={dateFin}
              onChange={(e) => setDateFin(e.target.value)}
              title="Date de fin"
              aria-label="Date de fin"
              className={`${champClasse} sm:w-[150px]`}
            />
          </div>

          {filtresActifs && (
            <button
              type="button"
              onClick={reinitialiser}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-700 bg-slate-900/80 text-xs font-bold text-slate-300 hover:text-white hover:border-slate-500 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              Réinitialiser
            </button>
          )}
        </div>
      </div>

      {erreur && (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
          {erreur}
        </div>
      )}

      {/* Liste des mouvements */}
      <div className="space-y-3">
        {loading && mouvements.length === 0 ? (
          [...Array(5)].map((_, i) => (
            <div key={i} className="h-24 rounded-2xl bg-slate-900/60 border border-slate-800 animate-pulse" />
          ))
        ) : mouvements.length === 0 ? (
          <div className="py-20 text-center text-slate-500 glass-card rounded-2xl border border-slate-800">
            <History className="w-12 h-12 mx-auto mb-3 opacity-30" />
            <p className="font-semibold text-slate-400">Aucun mouvement de stock trouvé.</p>
            <p className="text-xs mt-1">
              {filtresActifs
                ? 'Essayez d’élargir la période ou de réinitialiser les filtres.'
                : 'Les ventes, achats, transferts et ajustements apparaîtront ici automatiquement.'}
            </p>
          </div>
        ) : (
          mouvements.map((m, i) => {
            const meta = TYPE_META[m.typeMouvement] || TYPE_DEFAUT;
            const Icone = meta.icon;
            const produit = m.variante?.produit;
            const varianteInfo = [m.variante?.taille, m.variante?.couleur]
              .filter((v) => v && v !== 'Standard' && v !== 'Classique')
              .join(' / ');
            const estEntree = m.quantite >= 0;

            return (
              <motion.div
                key={m.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(i, 12) * 0.025 }}
                className="glass-card rounded-2xl border border-slate-800 p-4 flex flex-col lg:flex-row lg:items-center gap-4"
              >
                <div className="flex items-start gap-3.5 flex-1 min-w-0">
                  <div className={`p-3 rounded-xl border flex-shrink-0 ${meta.colors}`}>
                    <Icone className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-bold text-white text-sm leading-tight">
                        {produit?.nom || 'Produit supprimé'}
                      </p>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${meta.colors}`}>
                        {isMagasinier && m.typeMouvement === 'AJUSTEMENT'
                          ? 'Entrée de stock'
                          : isMagasinier && m.typeMouvement === 'TRANSFERT_SORTANT'
                            ? 'Transfert'
                            : meta.label}
                      </span>
                      {isAdmin && m.pointDeVente && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-300">
                          <Store className="w-2.5 h-2.5" />
                          {m.pointDeVente.nom} ({m.pointDeVente.codeBoutique})
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-slate-400 mt-1">
                      {varianteInfo && <span>{varianteInfo}</span>}
                      {m.variante?.reference && <span> · Réf. {m.variante.reference}</span>}
                      {produit?.ref && <span> · Code {produit.ref}</span>}
                      {produit?.categorieNom && <span> · {produit.categorieNom}</span>}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-[11px] text-slate-500">
                      <span>{formatDate(m.dateMouvement)}</span>
                      {m.referenceDoc && <span>Doc : {m.referenceDoc}</span>}
                      {m.motif && <span className="text-slate-400">{m.motif}</span>}
                    </div>
                  </div>
                </div>

                {/* Utilisateur ayant effectué le mouvement */}
                <div className="flex items-center gap-2.5 lg:px-4 lg:border-x lg:border-slate-800 min-w-0">
                  <div className="p-2 rounded-xl bg-slate-800/60 border border-slate-700 text-slate-300 flex-shrink-0">
                    <User className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[9px] uppercase tracking-wider text-slate-500 font-bold">
                      Effectué par
                    </p>
                    <p className="text-sm font-bold text-white truncate">
                      {m.utilisateur?.nom || 'Utilisateur inconnu'}
                    </p>
                    <p className="text-[10px] text-slate-400">
                      {m.utilisateur?.role === 'ADMIN'
                        ? 'Administrateur'
                        : m.utilisateur?.role === 'GERANT'
                          ? 'Gérant'
                          : m.utilisateur?.role === 'VENDEUR'
                            ? 'Vendeur'
                            : '—'}
                      {m.pointDeVente ? ` • ${m.pointDeVente.nom}` : ''}
                    </p>
                  </div>
                </div>

                {/* Avant -> Mouvement -> Restant */}
                <div className="flex items-center gap-2 flex-shrink-0 self-stretch lg:self-center justify-end">
                  <div className="px-3 py-2 rounded-xl border border-slate-700/70 bg-slate-900/60 text-center min-w-[72px]">
                    <p className="text-[9px] uppercase tracking-wider text-slate-500 font-bold">Avant</p>
                    <p className="text-sm font-bold text-slate-300">{formatQuantite(m.stockAvant)}</p>
                  </div>
                  <div
                    className={`px-3 py-2 rounded-xl border text-center min-w-[84px] ${
                      estEntree
                        ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                        : 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                    }`}
                  >
                    <p className="text-[9px] uppercase tracking-wider opacity-70 font-bold">Mouvement</p>
                    <p className="text-base font-black leading-tight">{formatSigne(m.quantite)}</p>
                  </div>
                  <div className="px-3 py-2 rounded-xl border border-amber-500/30 bg-amber-500/10 text-center min-w-[76px]">
                    <p className="text-[9px] uppercase tracking-wider text-amber-400/80 font-bold">Restant</p>
                    <p className="text-base font-black text-amber-300 leading-tight">{formatQuantite(m.stockApres)}</p>
                  </div>
                </div>
              </motion.div>
            );
          })
        )}
      </div>

      {/* Pied de liste : compteur et chargement progressif */}
      {!loading && mouvements.length > 0 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1">
          <p className="text-xs text-slate-500">
            {mouvements.length.toLocaleString('fr-FR')} mouvement(s) affiché(s)
            {stats.filteredTotal > mouvements.length
              ? ` sur ${stats.filteredTotal.toLocaleString('fr-FR')} correspondant aux filtres`
              : ''}
            {stats.total > stats.filteredTotal
              ? ` — ${stats.total.toLocaleString('fr-FR')} au total sur la période`
              : ''}
            .
          </p>
          {stats.filteredTotal > mouvements.length && limit < LIMITE_MAX && (
            <button
              type="button"
              onClick={() => setLimit((l) => Math.min(l + LIMITE_INITIALE, LIMITE_MAX))}
              disabled={loading}
              className="px-4 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-amber-300 hover:border-amber-500/50 hover:bg-slate-800 transition-colors disabled:opacity-50"
            >
              Afficher plus de mouvements
            </button>
          )}
        </div>
      )}
    </div>
  );
}

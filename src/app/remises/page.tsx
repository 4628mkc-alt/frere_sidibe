'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { BadgePercent, CheckCircle, RotateCcw, Ban, RefreshCw } from 'lucide-react';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';

interface RemiseVente {
  id: number;
  reference: string;
  dateVente: string;
  nomClient?: string | null;
  sousTotal: number;
  remise: number;
  total: number;
  montantPaye: number;
  montantRestant: number;
  modePaiement: string;
  statutPaiement: string;
  client?: { nom?: string } | null;
  vendeur?: { nom?: string } | null;
  pointVente?: { nom?: string; codeBoutique?: string } | null;
}

export default function RemisesPage() {
  const { isAdmin } = useAuth();
  const { showSuccess, showError } = useToast();
  const [ventes, setVentes] = useState<RemiseVente[]>([]);
  const [remises, setRemises] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [actionId, setActionId] = useState<number | null>(null);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/remises');
      const json = await res.json();
      if (json.success) {
        setVentes(json.ventes || []);
        setRemises(
          Object.fromEntries(
            (json.ventes || []).map((v: RemiseVente) => [v.id, String(Math.round(v.remise))])
          )
        );
      }
    } catch {
      showError('Erreur lors du chargement des remises.', 'Erreur');
    } finally {
      setLoading(false);
    }
  }, [showError]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const traiter = async (vente: RemiseVente, action: 'APPROUVER' | 'RENVOYER' | 'ANNULER') => {
    try {
      setActionId(vente.id);
      const res = await fetch('/api/remises', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: vente.id,
          action,
          remise: action === 'APPROUVER' ? Number(remises[vente.id] || 0) : undefined,
        }),
      });
      const json = await res.json();
      if (json.success) {
        showSuccess(json.message || 'Remise traitée.', 'Remise');
        fetchData();
      } else {
        showError(json.error || 'Action impossible.', 'Erreur');
      }
    } catch {
      showError('Erreur réseau.', 'Erreur réseau');
    } finally {
      setActionId(null);
    }
  };

  if (!isAdmin) {
    return (
      <div className="glass-panel p-10 rounded-3xl border border-rose-500/30 text-center">
        <h1 className="text-xl font-black text-white">Accès réservé</h1>
        <p className="text-sm text-slate-400 mt-2">
          La validation des remises est réservée à l&apos;administrateur.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-white flex items-center gap-3">
            <span className="p-2 rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
              <BadgePercent className="w-6 h-6" />
            </span>
            Remises à valider
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Toute vente avec remise créée par un vendeur reste en attente jusqu&apos;à votre accord.
          </p>
        </div>
        <button
          onClick={fetchData}
          className="p-3 rounded-2xl bg-slate-900 border border-slate-700 text-slate-300 hover:text-white"
          title="Actualiser"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {loading ? (
        <div className="glass-panel p-12 text-center text-slate-500">Chargement des remises...</div>
      ) : ventes.length === 0 ? (
        <div className="glass-panel p-12 text-center text-slate-500">
          Aucune remise en attente de validation.
        </div>
      ) : (
        <div className="space-y-4">
          {ventes.map((v) => (
            <motion.div
              key={v.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="glass-panel rounded-2xl border border-slate-800 p-5 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-xs font-bold text-amber-400">{v.reference}</p>
                  <p className="font-bold text-white mt-1">
                    {v.nomClient || v.client?.nom || 'Client comptant'}
                  </p>
                  <p className="text-xs text-slate-400">
                    {v.vendeur?.nom || 'Vendeur'} • {v.pointVente?.nom || 'Boutique'} •{' '}
                    {formatDate(v.dateVente)}
                  </p>
                </div>
                <span
                  className={`text-[10px] px-2 py-1 rounded-full font-bold border ${
                    v.statutPaiement === 'REMISE_A_CORRIGER'
                      ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                      : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                  }`}
                >
                  {v.statutPaiement === 'REMISE_A_CORRIGER'
                    ? 'À CORRIGER PAR LE VENDEUR'
                    : 'EN ATTENTE DE VALIDATION'}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <p className="text-slate-500">Sous-total</p>
                  <p className="font-bold text-white">{formatCurrency(v.sousTotal)}</p>
                </div>
                <div>
                  <p className="text-slate-500">Remise demandée</p>
                  <p className="font-bold text-rose-400">{formatCurrency(v.remise)}</p>
                </div>
                <div>
                  <p className="text-slate-500">Net après remise</p>
                  <p className="font-bold text-amber-400">{formatCurrency(v.total)}</p>
                </div>
                <div>
                  <p className="text-slate-500">Reste à payer</p>
                  <p className="font-bold text-white">{formatCurrency(v.montantRestant)}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-end gap-3 pt-3 border-t border-slate-800">
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">
                    Nouvelle remise (GNF) — laissez la valeur proposée ou modifiez
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={Math.round(v.sousTotal)}
                    value={remises[v.id] ?? ''}
                    onChange={(e) => setRemises((prev) => ({ ...prev, [v.id]: e.target.value }))}
                    className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-amber-400"
                  />
                </div>
                <button
                  onClick={() => traiter(v, 'APPROUVER')}
                  disabled={actionId === v.id}
                  className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-bold flex items-center gap-2 disabled:opacity-50"
                >
                  <CheckCircle className="w-4 h-4" />
                  Valider la remise
                </button>
                <button
                  onClick={() => traiter(v, 'RENVOYER')}
                  disabled={actionId === v.id}
                  className="px-4 py-2.5 rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-300 text-xs font-bold flex items-center gap-2 disabled:opacity-50"
                >
                  <RotateCcw className="w-4 h-4" />
                  Renvoyer au vendeur
                </button>
                <button
                  onClick={() => traiter(v, 'ANNULER')}
                  disabled={actionId === v.id}
                  className="px-4 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs font-bold flex items-center gap-2 disabled:opacity-50"
                >
                  <Ban className="w-4 h-4" />
                  Annuler la vente
                </button>
              </div>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}

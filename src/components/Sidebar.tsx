'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  Receipt,
  Users,
  CreditCard,
  Truck,
  BarChart3,
  ChevronRight,
  ChevronLeft,
  ShieldCheck,
  ArrowLeftRight,
  Wallet,
  Store,
  Banknote,
  ShoppingBag,
  Settings,
  Bell,
  History,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useSettings } from '@/contexts/SettingsContext';

interface SidebarProps {
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  hidden?: boolean;
  onHide?: () => void;
}

export const navItems = [
  { href: '/', label: 'TABLEAU DE BORD', icon: LayoutDashboard, badge: null, section: 'main' },
 //{ href: '/pos', label: 'Nouvelle Facture', icon: ShoppingCart, badge: 'Direct', section: 'main' },
  { href: '/ventes', label: 'FACTURE CLIENT', icon: Receipt, badge: null, section: 'main' },
  { href: '/produits', label: 'PRODUITS & STOCKS', icon: Package, badge: null, section: 'main' },
  //{ href: '/transferts', label: 'Transferts Stock', icon: ArrowLeftRight, badge: 'Inter-mag', section: 'main' },
  //{ href: '/mouvements-stock', label: 'Mouvements Stocks, icon: History, badge: null, section: 'main' },
  //{ href: '/dettes', label: 'Impayé', icon: CreditCard, badge: 'Suivi', section: 'main' },
  { href: '/clients', label: 'TIERS', icon: Users, badge: null, section: 'main' },
  { href: '/banque-caisse', label: 'BANQUE | CAISSE', icon: Banknote, badge: null, section: 'main' },
  { href: '/rapports', label: 'RAPPORTS & FINANCES', icon: BarChart3, badge: null, section: 'main' },
  { href: '/achats', label: 'ACHAT FOURNISSEURS', icon: Truck, badge: null, section: 'main' },
  { href: '/boutique', label: 'BOUTIQUE', icon: Store, badge: '', section: 'main' },
  { href: '/commandes', label: 'COMMANDES', icon: ShoppingBag, badge: '', section: 'main' },
  { href: '/parametres', label: 'PARMETRE', icon: Settings, badge: null, section: 'main' },
];

// Boutiques & Dépôts et Utilisateurs & Rôles sont désormais accessibles depuis /parametres
export const adminNavItems = [
  { href: '/salaires', label: 'Salaires Vendeurs', icon: Wallet, badge: 'RH', section: 'admin' },
];

export type AlertCounts = {
  commandes: number;
  virements: number;
  transferts: number;
  produits: number;
  dettes: number;
};

const emptyAlertCounts: AlertCounts = {
  commandes: 0,
  virements: 0,
  transferts: 0,
  produits: 0,
  dettes: 0,
};

export function countForHref(href: string, counts: AlertCounts): number {
  switch (href) {
    case '/':
      return counts.commandes + counts.virements + counts.transferts + counts.produits + counts.dettes;
    case '/commandes':
      return counts.commandes;
    case '/banque-caisse':
      return counts.virements;
    case '/transferts':
      return counts.transferts;
    case '/produits':
      return counts.produits;
    case '/dettes':
      return counts.dettes;
    default:
      return 0;
  }
}

export default function Sidebar({ isOpen, setIsOpen, hidden = false, onHide }: SidebarProps) {
  const pathname = usePathname();
  const { user, isAdmin, isGerant, activePointVenteNom, activePointVenteId } = useAuth();
  const { settings } = useSettings();
  const [alertCounts, setAlertCounts] = useState<AlertCounts>(emptyAlertCounts);

  useEffect(() => {
    let cancelled = false;

    const fetchAlerts = async () => {
      try {
        const qs = activePointVenteId ? `?pointVenteId=${activePointVenteId}` : '';
        const res = await fetch(`/api/menu-alerts${qs}`);
        const data = await res.json();
        if (!cancelled && data.success && data.counts) {
          setAlertCounts({
            commandes: Number(data.counts.commandes) || 0,
            virements: Number(data.counts.virements) || 0,
            transferts: Number(data.counts.transferts) || 0,
            produits: Number(data.counts.produits) || 0,
            dettes: Number(data.counts.dettes) || 0,
          });
        }
      } catch {
        // ignore
      }
    };

    fetchAlerts();
    const interval = setInterval(fetchAlerts, 15000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [activePointVenteId]);

  const displayName = user?.nom?.split(' ')[0] || 'Admin';
  const displayInitial = displayName[0]?.toUpperCase() || 'A';
  const roleLabel =
    user?.role === 'ADMIN'
      ? 'Admin Global'
      : user?.role === 'GERANT'
        ? 'Gérant'
        : user?.role === 'MAGASINIER'
          ? 'Magasinier'
          : 'Vendeur';

  // Les vendeurs ne doivent pas voir les menus Achats Fournisseurs ni Rapports & Finances
  const visibleNavItems = navItems.filter((item) => {
    if ((item.href === '/achats' || item.href === '/rapports') && !isAdmin && !isGerant) {
      return false;
    }
    return true;
  });

  const renderNavItem = (item: (typeof navItems)[0]) => {
    const isActive = pathname === item.href || (item.href !== '/' && pathname.startsWith(item.href));
    const Icon = item.icon;
    const alertCount = countForHref(item.href, alertCounts);
    const hasAlert = alertCount > 0;

    return (
      <Link key={item.href} href={item.href} onClick={() => setIsOpen(false)} title={item.label}>
        <motion.div
          whileHover={{ x: hidden ? 0 : 4 }}
          whileTap={{ scale: 0.98 }}
          className={`relative flex items-center ${hidden ? 'justify-center px-2' : 'justify-between px-3.5'} py-2.5 rounded-xl font-medium text-sm transition-all ${isActive
            ? 'ui-tab-soft-active border'
            : hasAlert
              ? 'text-amber-100 hover:text-white border'
              : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900/60'
            }`}
          style={
            !isActive && hasAlert
              ? {
                backgroundColor: 'var(--ui-accent-soft-bg)',
                borderColor: 'var(--ui-accent-border)',
              }
              : undefined
          }
        >
          <div className={`flex items-center ${hidden ? 'justify-center' : 'gap-3'}`}>
            <div className="relative">
              <div
                className={`p-1.5 rounded-lg transition-all ${isActive
                  ? 'font-bold shadow-sm'
                  : hasAlert
                    ? 'ring-1 shadow-sm'
                    : 'bg-slate-900 text-slate-400'
                  }`}
                style={
                  isActive
                    ? {
                      backgroundColor: 'var(--ui-tab)',
                      color: 'var(--ui-tab-contrast)',
                    }
                    : hasAlert
                      ? {
                        backgroundColor: 'var(--ui-accent-soft-bg)',
                        color: 'var(--ui-accent-text-dark)',
                        borderColor: 'var(--ui-accent-border)',
                      }
                      : undefined
                }
              >
                <Icon className="w-4 h-4" />
              </div>

              {hasAlert && (
                <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
                  <span
                    className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75"
                    style={{ backgroundColor: 'var(--ui-accent)' }}
                  />
                  <span
                    className="relative inline-flex rounded-full h-2.5 w-2.5 ring-2 ring-slate-950"
                    style={{ backgroundColor: 'var(--ui-accent)' }}
                  />
                </span>
              )}
            </div>
            {!hidden && <span>{item.label}</span>}
          </div>

          {!hidden && (
            <div className="flex items-center gap-1.5">
              {hasAlert && (
                <span
                  className="relative inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black shadow-md animate-pulse"
                  style={{
                    backgroundColor: 'var(--ui-accent)',
                    color: 'var(--ui-btn-contrast)',
                  }}
                  title={`${alertCount} alerte${alertCount > 1 ? 's' : ''} en attente`}
                >
                  <Bell className="w-2.5 h-2.5 animate-bounce" />
                  <span>{alertCount > 99 ? '99+' : alertCount}</span>
                </span>
              )}
              {item.badge && (
                <span
                  className={`text-xs px-2 py-0.5 rounded-full font-semibold ${isActive ? '' : 'bg-slate-800 text-slate-300'
                    }`}
                  style={
                    isActive
                      ? {
                        backgroundColor: 'var(--ui-tab)',
                        color: 'var(--ui-tab-contrast)',
                      }
                      : undefined
                  }
                >
                  {item.badge}
                </span>
              )}
            </div>
          )}

          {isActive && (
            <motion.div
              layoutId="activeIndicator"
              className="absolute right-0 top-2 bottom-2 w-1 rounded-l-full"
              style={{ backgroundColor: 'var(--ui-tab)' }}
            />
          )}
        </motion.div>
      </Link>
    );
  };

  return (
    <>
      {/* Mobile backdrop */}
      {isOpen && (
        <div
          onClick={() => setIsOpen(false)}
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm lg:hidden"
        />
      )}

      {/* Sidebar container */}
      <aside
        className={`fixed top-0 left-0 bottom-0 z-40 ${hidden ? 'w-72 lg:w-20' : 'w-72'} bg-slate-950/95 border-r border-slate-800/80 backdrop-blur-xl flex flex-col transition-transform duration-300 ease-in-out ${isOpen ? 'translate-x-0' : '-translate-x-full'
          } lg:translate-x-0`}
      >
        {/* Brand Header */}
        <div className={`${hidden ? 'p-3' : 'p-5'} border-b border-slate-800/60`}>
          <div className={`flex items-center ${hidden ? 'justify-center' : 'justify-between'} gap-2`}>
            <Link href="/" className={`flex items-center ${hidden ? 'justify-center' : 'gap-3'} group min-w-0`} onClick={() => setIsOpen(false)} title={settings.companyName || 'ETSGFC'}>
              <div
                className="relative w-11 h-11 rounded-2xl overflow-hidden flex items-center justify-center shadow-lg transition-all border shrink-0"
                style={{
                  backgroundColor: 'var(--ui-accent-soft-bg)',
                  borderColor: 'var(--ui-accent-border)',
                }}
              >
                <img
                  src={settings.logoUrl || '/img/logo.jpg'}
                  alt={settings.companyName || 'Logo ETSGFC'}
                  className="w-full h-full object-cover"
                />
              </div>
              {!hidden && (
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-extrabold text-base tracking-wide text-white transition-colors leading-tight truncate">
                      {settings.companyName || 'ETSGFC'}
                    </span>
                  </div>
                </div>
              )}
            </Link>
            {!hidden && onHide && (
              <button
                type="button"
                onClick={onHide}
                className="p-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
                title="Masquer le menu"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
          </div>
          {hidden && onHide && (
            <button
              type="button"
              onClick={onHide}
              className="mt-3 w-full p-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800 transition-colors flex items-center justify-center"
              title="Afficher le menu"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Active Point de Vente */}
        <div className={`${hidden ? 'px-2' : 'px-5'} py-2.5 bg-slate-900/50 border-b border-slate-800/40`}>
          <div className={`flex items-center ${hidden ? 'justify-center' : 'justify-between'} text-xs text-slate-400`}>
            <span className="flex items-center gap-1.5" title={isAdmin ? (activePointVenteNom || 'Toutes boutiques') : (user?.pointVenteNom || 'Non affecté')}>
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              {!hidden && (isAdmin ? 'Vue consolidée globale' : 'Boutique affectée :')}
            </span>
            {!hidden && (
              <span className="font-semibold text-amber-400 text-[11px] truncate max-w-[130px]">
                {isAdmin ? activePointVenteNom || 'Toutes boutiques' : (user?.pointVenteNom || 'Non affecté')}
              </span>
            )}
          </div>
        </div>

        {/* Navigation List */}
        <div className={`flex-1 ${hidden ? 'px-2' : 'px-4'} py-4 space-y-1 overflow-y-auto`}>
          {visibleNavItems.map(renderNavItem)}

          {(isAdmin || isGerant) && (
            <>
              {!hidden && (
                <div className="pt-3 pb-1">
                  <p className="text-[10px] font-bold text-slate-600 uppercase tracking-widest px-1">
                    Administration
                  </p>
                </div>
              )}
              {hidden && <div className="pt-2" />}
              {adminNavItems.map(renderNavItem)}
            </>
          )}
        </div>

        {/* User Footer */}
        <div className={`${hidden ? 'p-2' : 'p-4'} border-t border-slate-800/80 bg-slate-950/80`}>
          <div className={`flex items-center ${hidden ? 'justify-center' : 'gap-2.5'} p-2.5 rounded-xl bg-slate-900/80 border border-slate-800`} title={user?.nom || 'Utilisateur'}>
            <div className="w-8 h-8 rounded-lg ui-accent-badge border flex items-center justify-center font-black text-sm shrink-0">
              {displayInitial}
            </div>
            {!hidden && (
              <>
                <div className="text-left flex-1 min-w-0">
                  <p className="text-xs font-semibold text-white truncate">{user?.nom || 'Utilisateur'}</p>
                  <p className="text-[10px] flex items-center gap-1" style={{ color: 'var(--ui-accent-text-dark)' }}>
                    <ShieldCheck className="w-3 h-3" />
                    {roleLabel}
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-500 flex-shrink-0" />
              </>
            )}
          </div>
        </div>
      </aside>
    </>
  );
}

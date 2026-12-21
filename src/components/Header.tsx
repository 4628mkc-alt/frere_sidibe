'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Menu,
  BadgePercent,
  ShoppingCart,
  Bell,
  Search,
  Store,
  LogOut,
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  Truck,
  Banknote,
  ShoppingBag,
  ExternalLink,
  Sun,
  Moon,
  Settings,
} from 'lucide-react';
import { useRouter, usePathname } from 'next/navigation';
import { navItems, countForHref, type AlertCounts } from '@/components/Sidebar';
import { ROUTE_PERMISSIONS } from '@/lib/permissions';
import { useAuth } from '@/contexts/AuthContext';
import { useSettings } from '@/contexts/SettingsContext';
import { useTheme } from '@/contexts/ThemeContext';
import { InstallAppButton } from '@/components/PWAInstallPrompt';

interface NotificationItem {
  id: string;
  type: string;
  destinataire: string;
  titre: string;
  message: string;
  dateEnvoi: string;
  statut: string;
  boutiqueNom?: string;
  reference?: string;
}

export default function Header() {
  const router = useRouter();
  const pathname = usePathname();
  const { user, activePointVenteId, activePointVenteNom, logout, isAdmin, isGerant, isMagasinier, hasPermission } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { settings } = useSettings();
  const [notifOpen, setNotifOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [remisesCount, setRemisesCount] = useState(0);
  const [alertCounts, setAlertCounts] = useState<AlertCounts>({
    commandes: 0,
    virements: 0,
    transferts: 0,
    produits: 0,
    dettes: 0,
  });
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const mobileMenuRef = useRef<HTMLDivElement>(null);

  const fetchNotifs = async () => {
    try {
      const res = await fetch('/api/notifications');
      const data = await res.json();
      if (data.success && data.notifications) {
        setNotifications(data.notifications);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    fetchNotifs();
    const interval = setInterval(fetchNotifs, 15000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const fetchAlerts = async () => {
      try {
        const qs = activePointVenteId ? `?pointVenteId=${activePointVenteId}` : '';
        const res = await fetch(`/api/menu-alerts${qs}`);
        const data = await res.json();
        if (data.success && data.counts) {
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
    return () => clearInterval(interval);
  }, [activePointVenteId]);

  useEffect(() => {
    if (!isAdmin) return;
    const charger = async () => {
      try {
        const res = await fetch('/api/remises');
        const json = await res.json();
        setRemisesCount(Array.isArray(json.ventes) ? json.ventes.length : 0);
      } catch {
        // ignore
      }
    };
    charger();
    const interval = setInterval(charger, 15000);
    return () => clearInterval(interval);
  }, [isAdmin]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setNotifOpen(false);
      }
      if (mobileMenuRef.current && !mobileMenuRef.current.contains(event.target as Node)) {
        setMobileMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const getNotifIcon = (type: string) => {
    switch (type) {
      case 'COMMANDE_CLIENT':
        return <ShoppingBag className="w-4 h-4 text-sky-400" />;
      case 'STOCK_FAIBLE':
        return <AlertTriangle className="w-4 h-4 text-amber-400" />;
      case 'TRANSFERT_STOCK':
        return <ArrowLeftRight className="w-4 h-4 text-purple-400" />;
      case 'ACHAT_FOURNISSEUR':
        return <Truck className="w-4 h-4 text-emerald-400" />;
      case 'VIREMENT_CAISSE':
        return <Banknote className="w-4 h-4 text-emerald-400" />;
      default:
        return <Bell className="w-4 h-4 text-amber-400" />;
    }
  };

  const menuLinks = [
    ...(
      isMagasinier
        ? navItems.filter((item) => item.href === '/produits')
        : navItems.filter((item) =>
            [
              '/',
              '/ventes',
              '/produits',
              '/clients',
              '/banque-caisse',
              '/boutique',
              '/commandes',
              '/parametres',
              ...(isAdmin || isGerant ? ['/rapports', '/achats'] : []),
            ].includes(item.href)
          )
    ),
    ...(isAdmin
      ? [
          {
            href: '/remises',
            label: 'REMISES À VALIDER',
            icon: BadgePercent,
            badge: remisesCount > 0 ? String(remisesCount) : null,
            section: 'main' as const,
          },
        ]
      : []),
  ].filter((item) => {
    const droit = ROUTE_PERMISSIONS[item.href];
    return !droit || hasPermission(droit);
  });

  // Les sous-pages restent rattachées à leur menu parent dans la barre du haut.
  const sousMenus: Record<string, string[]> = {
    '/produits': ['/mouvements-stock', '/transferts'],
  };
  const isOngletActif = (href: string) => {
    if (href === '/') return pathname === '/';
    return (
      pathname === href ||
      !!pathname?.startsWith(href) ||
      (sousMenus[href] || []).some((chemin) => pathname?.startsWith(chemin))
    );
  };

  return (
    <header className="sticky top-0 z-30 h-16 border-b border-slate-800/80 bg-slate-950/80 backdrop-blur-xl px-4 sm:px-8 flex items-center justify-between">
      {/* Logo + nom de l'entreprise */}
      <div className="flex items-center gap-3 flex-shrink-0">
        <img
          src={settings.logoUrl || '/img/logo.jpg'}
          alt={settings.companyName || 'Logo ETS GFC'}
          className="w-9 h-9 rounded-xl object-cover border border-amber-500/30"
        />
        <div className="leading-tight min-w-0">
          <p className="text-[15px] sm:text-[20px] font-black text-white tracking-wide truncate max-w-[170px] sm:max-w-none">
            {settings.companyName || 'ETS GFC'}
          </p>
          <p className="text-[10px] sm:text-[11px] font-semibold text-amber-400 truncate max-w-[170px] sm:max-w-none">
            {user?.pointVenteNom || activePointVenteNom || 'Boutique'}
            {' • '}
            {isAdmin
              ? 'Administration'
              : isMagasinier
                ? 'Magasinier'
                : isGerant
                  ? 'Gérant'
                  : 'Vendeur'}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-4 flex-1 max-w-xl">
        {/* Retour à la page précédente dans l'application */}
        <button
          onClick={() => {
            if (window.history.length > 1) router.back();
            else router.push('/');
          }}
          className="p-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          title="Retour à la page précédente"
          aria-label="Retour à la page précédente"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        {/* MASQUER LA BARRE DE RECHERCHE 
        <div className="relative w-full max-w-md hidden sm:block">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="Rechercher un produit, client ou facture..."
            className="w-full pl-10 pr-4 py-2 rounded-xl bg-slate-900/90 border border-slate-800 text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:border-amber-500/50 focus:ring-1 focus:ring-amber-500/30 transition-all"
          />
        </div>*/}
      </div>

      {/* Right section */}
      <div className="flex items-center gap-3">
        {/* Active Point de Vente 
        <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-300">
          <Store className="w-3.5 h-3.5 text-amber-400" />
          <span className="max-w-[180px] truncate">
            {isAdmin ? (activePointVenteNom || 'Vue Globale') : (user?.pointVenteNom || 'Boutique')}
          </span>
        </div>*/}

        {/* Quick New Sale */}
        {/*<Link href="/pos">
          <motion.button
            whileHover={{ scale: 1.04 }}
            whileTap={{ scale: 0.96 }}
            className="flex items-center gap-2 px-4 py-2 rounded-xl ui-btn-primary font-bold text-xs sm:text-sm transition-all"
          >
            <ShoppingCart className="w-4 h-4" />
              Quick New Sale <span className="hidden sm:inline">Nouvelle Vente (POS)</span>
            <span className="sm:hidden">Caisse</span>
          </motion.button>
        </Link>*/}

        {/* PWA Install Button 
        <InstallAppButton variant="header" />*/}

        {/* Notification Bell with Dropdown 
        <div className="relative" ref={dropdownRef}>
          <button
            onClick={() => setNotifOpen(!notifOpen)}
            className="relative p-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            title="Notifications et alertes SMS Admin"
          >
            <Bell className="w-4 h-4" />
            {notifications.length > 0 && (
              <>
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-400 animate-ping" />
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-400" />
              </>
            )}
          </button>

          <AnimatePresence>
            {notifOpen && (
              <motion.div
                initial={{ opacity: 0, y: 10, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.95 }}
                transition={{ duration: 0.15 }}
                className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl overflow-hidden z-50 text-left"
              >
                <div className="p-3.5 border-b border-slate-800 flex items-center justify-between bg-slate-950/70">
                  <div className="flex items-center gap-2">
                    <Bell className="w-4 h-4 text-amber-400" />
                    <span className="text-xs font-bold text-white uppercase tracking-wider">Alertes & SMS Admin</span>
                  </div>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold">
                    {notifications.length} message{notifications.length > 1 ? 's' : ''}
                  </span>
                </div>

                <div className="max-h-80 overflow-y-auto divide-y divide-slate-800/80">
                  {notifications.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      Aucune alerte récente.
                    </div>
                  ) : (
                    notifications.map((n) => (
                      <div key={n.id} className="p-3 hover:bg-slate-800/40 transition-colors text-xs space-y-1">
                        <div className="flex items-start gap-2.5">
                          <div className="p-1.5 rounded-lg bg-slate-800 border border-slate-700 mt-0.5">
                            {getNotifIcon(n.type)}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-1">
                              <p className="font-bold text-white truncate text-[11px]">{n.titre}</p>
                              <span className="text-[9px] text-slate-500 whitespace-nowrap">
                                {new Date(n.dateEnvoi).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </div>
                            <p className="text-slate-300 whitespace-pre-line text-[11px] leading-relaxed line-clamp-3">
                              {n.message}
                            </p>
                            {n.boutiqueNom && (
                              <p className="text-[10px] text-amber-400/90 font-medium mt-1">
                                {n.boutiqueNom}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="p-2 border-t border-slate-800 bg-slate-950/70 text-center">
                  <Link
                    href="/commandes"
                    onClick={() => setNotifOpen(false)}
                    className="text-[11px] text-amber-400 hover:text-amber-300 font-semibold inline-flex items-center gap-1"
                  >
                    <span>Voir les commandes en attente</span>
                    <ExternalLink className="w-3 h-3" />
                  </Link>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>*/}

        {/* Theme Toggle (Dark / Light) 
        <button
          onClick={toggleTheme}
          title={theme === 'dark' ? 'Passer en Mode Clair' : 'Passer en Mode Sombre'}
          className="p-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-400 hover:text-amber-400 hover:bg-slate-800 transition-colors"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-indigo-400" />}
        </button>*/}

        {/* Paramètres Link
        <Link
          href="/parametres"
          title="Paramètres de l'application"
          className="p-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
        >
          <Settings className="w-4 h-4" />
        </Link> */}

        {/* Onglets de navigation visibles sur la ligne du bouton déconnexion */}
        <nav className="hidden lg:flex items-center gap-1 max-w-[70vw] overflow-x-auto scrollbar-hide">
          {menuLinks.map((item) => {
            const active = isOngletActif(item.href);
            const count = countForHref(item.href, alertCounts);
            return (
              <Link
                key={item.href}
                href={item.href}
                title={item.label}
                className={`shrink-0 px-2.5 py-1.5 rounded-lg text-[12px] font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                    : 'text-white hover:text-white hover:bg-slate-800 border border-transparent'
                }`}
              >
                {item.label}
                {count > 0 ? (
                  <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[9px] font-black">
                    {count}
                  </span>
                ) : item.badge ? (
                  <span className="ml-1.5 text-[9px] text-amber-300/80 font-semibold">
                    {item.badge}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>

        {/* Bouton menu pour mobile */}
        <div className="relative lg:hidden" ref={mobileMenuRef}>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((value) => !value)}
            title="Ouvrir le menu"
            aria-label="Ouvrir le menu"
            className="p-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors flex items-center gap-1.5"
          >
            <Menu className="w-4 h-4" />
            <span className="text-[11px] font-bold">Menu</span>
          </button>

          <AnimatePresence>
            {mobileMenuOpen && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                transition={{ duration: 0.15 }}
                className="absolute right-0 top-full mt-2 w-64 max-h-[70vh] overflow-y-auto rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl z-50 p-2"
              >
                {menuLinks.length === 0 ? (
                  <p className="px-3 py-3 text-xs text-slate-500">Aucun menu disponible.</p>
                ) : (
                  menuLinks.map((item) => {
                    const active = isOngletActif(item.href);
                    const count = countForHref(item.href, alertCounts);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setMobileMenuOpen(false)}
                        className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors ${
                          active
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                            : 'text-slate-300 hover:text-white hover:bg-slate-800 border border-transparent'
                        }`}
                      >
                        <span>{item.label}</span>
                        {count > 0 || item.badge ? (
                          <span className="text-[10px] text-amber-300 font-bold">
                            {count > 0 ? count : item.badge}
                          </span>
                        ) : null}
                      </Link>
                    );
                  })
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* User menu / logout */}
        <button
          onClick={logout}
          title="Déconnexion"
          className="p-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 hover:border-rose-500/30 transition-colors"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
}

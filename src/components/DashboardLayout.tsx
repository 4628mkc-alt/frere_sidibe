'use client';

import React, { useState, useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Sidebar from '@/components/Sidebar';
import Header from '@/components/Header';
import { useAuth } from '@/contexts/AuthContext';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [menuHidden, setMenuHidden] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  const { user, isLoadingSession } = useAuth();

  const isLoginPage = pathname === '/login';
  const isBoutiquePage = pathname === '/boutique' || pathname?.startsWith('/boutique/');

  useEffect(() => {
    try {
      const saved = localStorage.getItem('sidibe_menu_hidden');
      if (saved === '1') setMenuHidden(true);
    } catch {
      // ignore
    }
  }, []);

  const toggleMenuHidden = () => {
    setMenuHidden((prev) => {
      const next = !prev;
      try { localStorage.setItem('sidibe_menu_hidden', next ? '1' : '0'); } catch {}
      return next;
    });
  };

  useEffect(() => {
    if (!isLoadingSession) {
      if (!user && !isLoginPage && !isBoutiquePage) {
        // Rediriger les visiteurs non connectés vers la boutique vitrine
        router.replace('/boutique');
      } else if (user && isLoginPage) {
        router.replace('/');
      }
    }
  }, [user, isLoadingSession, isLoginPage, isBoutiquePage, router]);

  // Les pages publiques (login et boutique vitrine) ne s'affichent pas avec la sidebar ERP
  if (isLoginPage || isBoutiquePage) {
    return <div className="min-h-screen bg-[#090d16] text-slate-100">{children}</div>;
  }

  // Pendant la vérification de la session ou redirection
  if (isLoadingSession || !user) {
    return (
      <div className="min-h-screen bg-[#070b14] flex flex-col items-center justify-center p-4">
        <div className="relative w-16 h-16 mb-4">
          <div className="absolute inset-0 rounded-2xl bg-amber-500/20 animate-ping" />
          <div className="relative w-16 h-16 rounded-2xl border-2 border-amber-400 border-t-transparent animate-spin flex items-center justify-center bg-slate-900/80 shadow-xl" />
        </div>
        <p className="text-sm font-semibold text-amber-400 tracking-wide">SIDIBE SERVICES</p>
        <p className="text-xs text-slate-500 mt-1">Vérification de l&apos;authentification...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100 flex flex-col">
      <Sidebar
        isOpen={sidebarOpen}
        setIsOpen={setSidebarOpen}
        hidden={menuHidden}
        onHide={toggleMenuHidden}
      />
      <div className={`${menuHidden ? 'lg:pl-20' : 'lg:pl-72'} flex flex-col min-h-screen transition-all duration-300`}>
        <Header
          onMenuClick={() => setSidebarOpen(true)}
          menuHidden={menuHidden}
          onShowMenu={toggleMenuHidden}
        />
        <main className="flex-1 p-4 sm:p-6 lg:p-8 w-full">{children}</main>
      </div>
    </div>
  );
}


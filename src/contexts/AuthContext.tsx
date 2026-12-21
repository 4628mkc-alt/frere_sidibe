'use client';

import React, { createContext, useContext, useState, useEffect } from 'react';
import { resolvePermissions } from '@/lib/permissions';

export interface UserSession {
  id: number;
  nom: string;
  login: string;
  role: 'ADMIN' | 'GERANT' | 'VENDEUR' | 'MAGASINIER';
  profil?: string;
  ville?: string;
  adresse?: string;
  telephone?: string;
  pointVenteId?: number;
  pointVenteNom?: string;
  pointVenteCode?: string;
  boutiqueVille?: string;
  boutiqueAdresse?: string;
  boutiqueTelephone?: string;
  permissions?: string[] | string | null;
}

interface AuthContextType {
  user: UserSession | null;
  isLoadingSession: boolean;
  activePointVenteId: number | null; // null means 'Tous les points de vente' (Admin only)
  activePointVenteNom: string;
  login: (userData: UserSession) => void;
  logout: () => void;
  setActivePointVente: (pvId: number | null, pvNom?: string) => void;
  isAdmin: boolean;
  isVendeur: boolean;
  isGerant: boolean;
  isMagasinier: boolean;
  canManageProducts: boolean;
  hasPermission: (key: string) => boolean;
  canCreateProducts: boolean;
  impersonatedBy: UserSession | null;
  impersonate: (target: UserSession) => void;
  stopImpersonation: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const IMPERSONATION_KEY = 'sidibe_impersonation_admin';

function readSessionUserId(): number | null {
  try {
    const saved = localStorage.getItem('sidibe_user_session');
    const parsed = saved ? JSON.parse(saved) : null;
    return parsed?.id ? Number(parsed.id) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserSession | null>(null);
  const [isLoadingSession, setIsLoadingSession] = useState(true);
  const [activePointVenteId, setActivePointVenteId] = useState<number | null>(null);
  const [activePointVenteNom, setActivePointVenteNom] = useState<string>('Vue Consolidée (Toutes les Villes)');
  const [impersonatedBy, setImpersonatedBy] = useState<UserSession | null>(null);

  useEffect(() => {
    // Envoie l'utilisateur connecté à chaque appel API pour tracer qui fait quoi
    const originalFetch = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      if (typeof input === 'string' && input.startsWith('/api/')) {
        const actorId = readSessionUserId();
        if (actorId) {
          const headers = new Headers(init?.headers);
          if (!headers.has('x-utilisateur-id')) headers.set('x-utilisateur-id', String(actorId));
          return originalFetch(input, { ...init, headers });
        }
      }
      return originalFetch(input, init);
    };
    return () => {
      window.fetch = originalFetch;
    };
  }, []);

  useEffect(() => {
    try {
      const savedAdmin = localStorage.getItem(IMPERSONATION_KEY);
      if (savedAdmin) setImpersonatedBy(JSON.parse(savedAdmin));
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    // Charger la session utilisateur persistée depuis localStorage
    try {
      const saved = localStorage.getItem('sidibe_user_session');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.login) {
          setUser(parsed);
          if (parsed.role === 'VENDEUR' && parsed.pointVenteId) {
            setActivePointVenteId(parsed.pointVenteId);
            setActivePointVenteNom(parsed.pointVenteNom || 'Ma Boutique');
          } else if (parsed.role === 'GERANT' && parsed.pointVenteId) {
            setActivePointVenteId(parsed.pointVenteId);
            setActivePointVenteNom(parsed.pointVenteNom || 'Ma Boutique');
          }
        }
      }
    } catch {
      // ignore
    } finally {
      setIsLoadingSession(false);
    }
  }, []);

  const login = (userData: UserSession) => {
    setUser(userData);
    localStorage.setItem('sidibe_user_session', JSON.stringify(userData));
    if (userData.role !== 'ADMIN' && userData.pointVenteId) {
      setActivePointVenteId(userData.pointVenteId);
      setActivePointVenteNom(userData.pointVenteNom || 'Ma Boutique');
    } else {
      setActivePointVenteId(null);
      setActivePointVenteNom('Vue Consolidée (Toutes les Villes)');
    }
  };

  const impersonate = (target: UserSession) => {
    if (!user || user.role !== 'ADMIN' || impersonatedBy) return;
    localStorage.setItem(IMPERSONATION_KEY, JSON.stringify(user));
    setImpersonatedBy(user);
    login(target);
  };

  const stopImpersonation = () => {
    const raw = localStorage.getItem(IMPERSONATION_KEY);
    localStorage.removeItem(IMPERSONATION_KEY);
    setImpersonatedBy(null);
    if (raw) {
      try {
        login(JSON.parse(raw));
      } catch {
        // ignore
      }
    }
  };

  const logout = () => {
    setUser(null);
    localStorage.removeItem(IMPERSONATION_KEY);
    localStorage.removeItem('sidibe_user_session');
    if (typeof window !== 'undefined') {
      window.location.href = '/login';
    }
  };

  const setActivePointVente = (pvId: number | null, pvNom?: string) => {
    // Si c'est un vendeur, il ne peut pas changer de boutique
    if (user?.role === 'VENDEUR' && user.pointVenteId) {
      setActivePointVenteId(user.pointVenteId);
      setActivePointVenteNom(user.pointVenteNom || 'Ma Boutique');
      return;
    }
    setActivePointVenteId(pvId);
    setActivePointVenteNom(pvNom || (pvId ? `Boutique #${pvId}` : 'Vue Consolidée (Toutes les Villes)'));
  };

  const isAdmin = user?.role === 'ADMIN';
  const isGerant = user?.role === 'GERANT';
  const isVendeur = user?.role === 'VENDEUR';

  const isMagasinier = user?.role === 'MAGASINIER';
  const canManageProducts = isAdmin || isGerant;
  const canCreateProducts = canManageProducts || isMagasinier;

  const permissions = resolvePermissions(user?.role, user?.permissions);
  const hasPermission = (key: string) => isAdmin || permissions.includes(key);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoadingSession,
        activePointVenteId,
        activePointVenteNom,
        login,
        logout,
        setActivePointVente,
        isAdmin,
        isVendeur,
        isGerant,
        isMagasinier,
        canManageProducts,
        canCreateProducts,
        hasPermission,
        impersonatedBy,
        impersonate,
        stopImpersonation,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

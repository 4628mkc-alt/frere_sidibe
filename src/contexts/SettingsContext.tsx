'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import {
  applyUiThemeToDocument,
  cacheUiThemeColors,
  DEFAULT_UI_THEME_COLORS,
  readCachedUiThemeColors,
} from '@/lib/themeColors';
import type { BoutiquePriceAdjustments } from '@/lib/boutiquePricing';

export interface CompanySettings {
  // Identité de l'entreprise
  companyName: string;
  logoUrl: string;
  description?: string;
  telephone?: string;
  email?: string;
  adresse?: string;

  // Configuration notifications
  notifEmailActive?: boolean;
  notifSmsActive?: boolean;
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  smtpPassword?: string;
  smtpFrom?: string;
  adminEmailNotif?: string;

  // Configuration stock
  seuilStockFaible?: number;
  alerteImpayeJours?: number;
  alerteAcompteJours?: number;

  // Configuration monnaie & commerce
  devise?: string;
  symboleDevise?: string;
  tvaTaux?: number;
  tvaActive?: boolean;
  boutiquePriceMarkup?: number;
  boutiquePriceAdjustments?: BoutiquePriceAdjustments;

  // Configuration sécurité
  tentativesConnexionMax?: number;
  dureeSessionHeures?: number;

  // Personnalisation visuelle (Admin)
  tabColor?: string;
  buttonColor?: string;
  accentColor?: string;
  sidebarBgColor?: string;
}

const defaultSettings: CompanySettings = {
  companyName: 'ETS GFC',
  logoUrl: '/img/logo.jpg',
  description: 'Vente de Textiles',
  telephone: '+224 622 30 87 39',
  email: 'aboubacar622308739@gmail.com',
  adresse: 'Kankan • Siguiri • Conakry — République de Guinée',
  // Notifications
  notifEmailActive: false,
  notifSmsActive: true,
  smtpHost: '',
  smtpPort: 587,
  smtpUser: '',
  smtpPassword: '',
  smtpFrom: '',
  adminEmailNotif: '',
  // Stock
  seuilStockFaible: 5,
  alerteImpayeJours: 30,
  alerteAcompteJours: 30,
  // Monnaie
  devise: 'GNF',
  symboleDevise: 'GNF',
  tvaTaux: 18,
  tvaActive: false,
  boutiquePriceMarkup: 0,
  boutiquePriceAdjustments: {},
  // Sécurité
  tentativesConnexionMax: 5,
  dureeSessionHeures: 8,
  // Personnalisation visuelle
  tabColor: DEFAULT_UI_THEME_COLORS.tabColor,
  buttonColor: DEFAULT_UI_THEME_COLORS.buttonColor,
  accentColor: DEFAULT_UI_THEME_COLORS.accentColor,
  sidebarBgColor: DEFAULT_UI_THEME_COLORS.sidebarBgColor,
};

interface SettingsContextType {
  settings: CompanySettings;
  loading: boolean;
  updateSettings: (newSettings: Partial<CompanySettings>) => Promise<boolean>;
  applySettings: (newSettings: Partial<CompanySettings>) => void;
  refreshSettings: () => Promise<void>;
  /** Couleurs appliquées uniquement au compte connecté (non sauvegardées sur le serveur). */
  saveUserColors: (colors: Partial<CompanySettings>) => void;
}

const SettingsContext = createContext<SettingsContextType>({
  settings: defaultSettings,
  loading: true,
  updateSettings: async () => false,
  applySettings: () => { },
  refreshSettings: async () => { },
  saveUserColors: () => { },
});

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [settings, setSettings] = useState<CompanySettings>(defaultSettings);
  const userColorKey = `sidibe_ui_theme_cache_${user?.id || 'invite'}`;
  const [loading, setLoading] = useState(true);

  const fetchSettings = async () => {
    try {
      const res = await fetch('/api/settings?t=' + Date.now(), { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.settings) {
          setSettings(data.settings);
          cacheUiThemeColors(data.settings);
          applyUiThemeToDocument(data.settings);
        }
      }
    } catch (err) {
      console.error('Erreur chargement paramètres:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const cachedTheme = readCachedUiThemeColors();
    if (cachedTheme) {
      applyUiThemeToDocument(cachedTheme);
    } else {
      applyUiThemeToDocument(defaultSettings);
    }

    fetch('/api/settings?t=' + Date.now(), { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.success && data.settings) {
          setSettings(data.settings);
          cacheUiThemeColors(data.settings);
          applyUiThemeToDocument(data.settings);
        }
      })
      .catch((err) => {
        console.error('Erreur chargement paramètres:', err);
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    applyUiThemeToDocument({
      tabColor: settings.tabColor,
      buttonColor: settings.buttonColor,
      accentColor: settings.accentColor,
      sidebarBgColor: settings.sidebarBgColor,
    });
  }, [settings.tabColor, settings.buttonColor, settings.accentColor, settings.sidebarBgColor]);

  const applySettings = (newSettings: Partial<CompanySettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...newSettings };
      applyUiThemeToDocument(next);
      return next;
    });
  };

  const updateSettings = async (newSettings: Partial<CompanySettings>): Promise<boolean> => {
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newSettings),
      });
      const data = await res.json();
      if (data.success && data.settings) {
        setSettings(data.settings);
        cacheUiThemeColors(data.settings);
        applyUiThemeToDocument(data.settings);
        return true;
      }
      return false;
    } catch (err) {
      console.error('Erreur sauvegarde paramètres:', err);
      return false;
    }
  };

  // Appliquer les couleurs propres au compte lors d'un changement d'utilisateur
  useEffect(() => {
    try {
      const raw = localStorage.getItem(userColorKey);
      if (raw) {
        const couleurs = JSON.parse(raw) as Partial<CompanySettings>;
        applyUiThemeToDocument(couleurs);
        setSettings((prev) => ({ ...prev, ...couleurs }));
      }
    } catch {
      // ignore
    }
  }, [userColorKey]);

  const saveUserColors = (colors: Partial<CompanySettings>) => {
    const next = {
      tabColor: colors.tabColor ?? DEFAULT_UI_THEME_COLORS.tabColor,
      buttonColor: colors.buttonColor ?? DEFAULT_UI_THEME_COLORS.buttonColor,
      accentColor: colors.accentColor ?? DEFAULT_UI_THEME_COLORS.accentColor,
      sidebarBgColor: colors.sidebarBgColor ?? DEFAULT_UI_THEME_COLORS.sidebarBgColor,
    };
    localStorage.setItem(userColorKey, JSON.stringify(next));
    setSettings((prev) => ({ ...prev, ...next }));
    applyUiThemeToDocument(next);
  };

  return (
    <SettingsContext.Provider
      value={{
        settings,
        loading,
        updateSettings,
        applySettings,
        refreshSettings: fetchSettings,
        saveUserColors,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  return useContext(SettingsContext);
}


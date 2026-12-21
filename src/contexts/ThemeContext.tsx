'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { DEFAULT_BACKGROUND_ID, resolveBackground, type BackgroundId } from '@/lib/backgrounds';

type Theme = 'dark' | 'light';

interface ThemeContextType {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
  backgroundId: BackgroundId;
  setBackground: (id: BackgroundId) => void;
}

const ThemeContext = createContext<ThemeContextType>({
  theme: 'dark',
  toggleTheme: () => {},
  setTheme: () => {},
  backgroundId: DEFAULT_BACKGROUND_ID,
  setBackground: () => {},
});

const themeKey = (userId: string | null) => `sidibe_theme_${userId || 'invite'}`;
const backgroundKey = (userId: string | null) => `sidibe_background_${userId || 'invite'}`;

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ? String(user.id) : null;
  const [theme, setThemeState] = useState<Theme>('dark');
  const [backgroundId, setBackgroundState] = useState<BackgroundId>(DEFAULT_BACKGROUND_ID);

  const applyTheme = (newTheme: Theme) => {
    const root = document.documentElement;
    root.classList.toggle('light', newTheme === 'light');
    root.classList.toggle('dark', newTheme !== 'light');
  };

  const applyBackground = (id: BackgroundId) => {
    document.documentElement.style.setProperty('--app-bg', resolveBackground(id).css);
  };

  // Charger le thème et le fond du compte connecté à chaque changement d'utilisateur
  useEffect(() => {
    const saved = localStorage.getItem(themeKey(userId));
    const initial: Theme = saved === 'light' ? 'light' : 'dark';
    setThemeState(initial);
    applyTheme(initial);

    const savedBg = localStorage.getItem(backgroundKey(userId)) as BackgroundId | null;
    const initialBg = resolveBackground(savedBg).id;
    setBackgroundState(initialBg);
    applyBackground(initialBg);
  }, [userId]);

  const setTheme = (newTheme: Theme) => {
    setThemeState(newTheme);
    localStorage.setItem(themeKey(userId), newTheme);
    applyTheme(newTheme);
  };

  const toggleTheme = () => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  };

  const setBackground = (id: BackgroundId) => {
    setBackgroundState(id);
    localStorage.setItem(backgroundKey(userId), id);
    applyBackground(id);
  };

  return (
    <ThemeContext.Provider
      value={{ theme, toggleTheme, setTheme, backgroundId, setBackground }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}

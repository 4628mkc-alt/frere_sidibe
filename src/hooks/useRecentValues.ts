'use client';

import { useEffect, useMemo, useState } from 'react';

const MAX_ITEMS = 20;

function storageKey(key: string) {
  return `sidibe_recent_${key}`;
}

export function useRecentValues(key: string) {
  const [values, setValues] = useState<string[]>([]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey(key));
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        setValues(parsed.filter((v) => typeof v === 'string' && v.trim()).slice(0, MAX_ITEMS));
      }
    } catch {
      // ignore
    }
  }, [key]);

  const remember = (value: string) => {
    const v = String(value || '').trim();
    if (!v) return;
    setValues((prev) => {
      const next = [v, ...prev.filter((x) => x.toLowerCase() !== v.toLowerCase())].slice(0, MAX_ITEMS);
      try { localStorage.setItem(storageKey(key), JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };

  const suggestions = useMemo(() => values, [values]);
  return { suggestions, remember };
}

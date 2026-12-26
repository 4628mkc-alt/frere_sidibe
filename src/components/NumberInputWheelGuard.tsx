'use client';

import { useEffect } from 'react';

/**
 * Empêche la molette de la souris de modifier la valeur des champs numériques
 * (prix, quantités, montants) lorsqu'ils sont focalisés.
 * Le champ perd le focus au premier cran de molette : la valeur ne change pas
 * et les crans suivants font défiler la page normalement.
 */
export default function NumberInputWheelGuard() {
  useEffect(() => {
    const handleWheel = (event: WheelEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement) || target.type !== 'number') return;

      if (document.activeElement === target) {
        target.blur();
        event.preventDefault();
      }
    };

    document.addEventListener('wheel', handleWheel, { passive: false, capture: true });
    return () => document.removeEventListener('wheel', handleWheel, { capture: true });
  }, []);

  return null;
}

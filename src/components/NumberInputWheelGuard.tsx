'use client';

import { useEffect } from 'react';

/**
 * Empêche la molette de la souris de modifier la valeur des champs numériques
 * (prix, quantités, montants) dans toute l'application.
 * Le défilement de la page ou du conteneur reste possible.
 */

function isNumberInput(target: EventTarget | null): target is HTMLInputElement {
  return target instanceof HTMLInputElement && target.type === 'number';
}

function findScrollableAncestor(element: HTMLElement | null): HTMLElement | null {
  let node = element?.parentElement ?? null;
  while (node) {
    const style = window.getComputedStyle(node);
    const overflowY = style.overflowY;
    if (
      (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') &&
      node.scrollHeight > node.clientHeight
    ) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

export default function NumberInputWheelGuard() {
  useEffect(() => {
    const handleWheel = (event: WheelEvent) => {
      const target = event.target;
      if (!isNumberInput(target)) return;

      // Toujours empêcher le navigateur d'incrémenter/décrémenter la valeur
      event.preventDefault();
      event.stopPropagation();

      // Retirer le focus pour que les crans suivants ne modifient pas non plus la valeur
      try {
        target.blur();
      } catch {
        // ignore
      }

      // Conserver un défilement fluide de la page ou du conteneur survolé
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      const scrollable = findScrollableAncestor(target);
      if (scrollable) {
        scrollable.scrollTop += delta;
      } else {
        window.scrollBy(0, delta);
      }
    };

    document.addEventListener('wheel', handleWheel, { passive: false, capture: true });
    return () => document.removeEventListener('wheel', handleWheel, { capture: true });
  }, []);

  return null;
}

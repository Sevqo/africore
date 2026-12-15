import { useEffect, useState } from 'react';

export type FontSizeMode = 'compact' | 'default' | 'large';

const STORAGE_KEY = 'africore-mobile-font-size';

export function readStoredFontSize(): FontSizeMode {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'compact' || saved === 'default' || saved === 'large') return saved;
  } catch {
    // ignore storage errors
  }
  return 'default';
}

export function applyFontSize(mode: FontSizeMode): void {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-font-size', mode);
  }
}

export function useFontSize() {
  const [size, setSize] = useState<FontSizeMode>(() => {
    const initial = readStoredFontSize();
    applyFontSize(initial);
    return initial;
  });

  useEffect(() => {
    applyFontSize(size);
    try {
      localStorage.setItem(STORAGE_KEY, size);
    } catch {
      // ignore
    }
  }, [size]);

  return { size, setSize };
}

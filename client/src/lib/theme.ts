import { useCallback, useEffect, useState } from 'react';

export type Theme = 'light' | 'dark' | 'system';

const KEY = 'aa.theme';
const media = () => window.matchMedia('(prefers-color-scheme: dark)');

function read(): Theme {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

function apply(theme: Theme): 'light' | 'dark' {
  const resolved = theme === 'system' ? (media().matches ? 'dark' : 'light') : theme;
  document.documentElement.classList.toggle('dark', resolved === 'dark');
  document.documentElement.style.colorScheme = resolved;
  return resolved;
}

export function useTheme() {
  const [theme, setThemeState] = useState<Theme>(read);
  const [resolved, setResolved] = useState<'light' | 'dark'>(() => apply(read()));

  useEffect(() => {
    setResolved(apply(theme));
    if (theme !== 'system') return;
    const m = media();
    const onChange = () => setResolved(apply('system'));
    m.addEventListener('change', onChange);
    return () => m.removeEventListener('change', onChange);
  }, [theme]);

  const setTheme = useCallback((t: Theme) => {
    try {
      localStorage.setItem(KEY, t);
    } catch {
      /* storage unavailable */
    }
    setThemeState(t);
  }, []);

  return { theme, resolved, setTheme, toggle: () => setTheme(resolved === 'dark' ? 'light' : 'dark') };
}

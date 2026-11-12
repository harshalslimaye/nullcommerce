import { useEffect, useState } from 'react';

export type ThemeChoice = 'light' | 'dark' | 'system';

const storageKey = 'nc-theme';
const darkQuery = '(prefers-color-scheme: dark)';

const readChoice = (): ThemeChoice => {
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Storage can be blocked; fall back to the system setting.
  }
  return 'system';
};

const apply = (choice: ThemeChoice) => {
  const dark = choice === 'dark' || (choice === 'system' && matchMedia(darkQuery).matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
};

// The theme picked in the sidebar. index.html applies the saved one before the first paint.
export function useTheme() {
  const [choice, setChoice] = useState<ThemeChoice>(readChoice);

  useEffect(() => {
    apply(choice);
    try {
      if (choice === 'system') localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, choice);
    } catch {
      // Not saved; it still applies for this visit.
    }
    if (choice !== 'system') return;
    const query = matchMedia(darkQuery);
    const onChange = () => apply('system');
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, [choice]);

  return [choice, setChoice] as const;
}

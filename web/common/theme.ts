// Helles oder dunkles Design. Die Farben stehen in base.css, die Seite setzt data-theme schon vor dem ersten Bild (index.html).
export type Theme = 'auto' | 'light' | 'dark';
const KEY = 'quizi-theme';
const system = matchMedia('(prefers-color-scheme: dark)');

export function currentTheme(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === 'light' || saved === 'dark' ? saved : 'auto';
  } catch {
    return 'auto';
  }
}

function apply(theme = currentTheme()) {
  const dark = theme === 'auto' ? system.matches : theme === 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const meta = document.querySelector<HTMLMetaElement>('meta[name=theme-color]');
  if (meta) meta.content = (dark ? meta.dataset.dark : meta.dataset.light) ?? meta.content;
}

export function setTheme(theme: Theme) {
  try {
    if (theme === 'auto') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
  } catch {
    /* gilt dann nur bis zum Neuladen */
  }
  apply(theme);
}

export function startTheme() {
  apply();
  system.addEventListener('change', () => apply());
  // Auswahl in einem anderen Fenster
  addEventListener('storage', () => apply());
}

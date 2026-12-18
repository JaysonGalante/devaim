const DARK_SCHEME_QUERY = '(prefers-color-scheme: dark)';

export function isDarkScheme(): boolean {
  return window.matchMedia(DARK_SCHEME_QUERY).matches;
}

export function onColorSchemeChanged(listener: () => void): () => void {
  const schemeQuery = window.matchMedia(DARK_SCHEME_QUERY);
  schemeQuery.addEventListener('change', listener);
  return () => {
    schemeQuery.removeEventListener('change', listener);
  };
}

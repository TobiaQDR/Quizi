// Einstellungen und Suche. Pixabay läuft über das eigene Programm, KLIPY verlangt
// Anfragen direkt aus dem Browser: https://docs.klipy.com/integration-requirements
import { useEffect, useSyncExternalStore } from 'react';
import type { SearchPage, SearchSource, Settings } from '../../shared/types.ts';
import { api } from './api.ts';

const KLIPY = 'https://api.klipy.com/api/v1/';
const PER_PAGE = 24;

let settings: Settings | undefined;
const listeners = new Set<() => void>();
const publish = (next: Settings) => {
  settings = next;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export function useSettings(): Settings | undefined {
  useEffect(() => {
    if (!settings) api.settings().then(publish, () => {});
  }, []);
  return useSyncExternalStore(subscribe, () => settings);
}

/** Neue Schlüssel werden erst geprüft und nur gespeichert, wenn sie funktionieren. */
export async function saveSource(source: SearchSource, change: Partial<Settings[SearchSource]>) {
  const next = { ...settings!, [source]: { ...settings![source], ...change } };
  if (source === 'klipy' && change.key) await searchKlipy(change.key, '', 1);
  publish(await api.saveSettings(next));
}

async function searchKlipy(key: string, query: string, page: number): Promise<SearchPage> {
  const params = new URLSearchParams({ page: String(page), per_page: String(PER_PAGE), locale: 'de_DE', content_filter: 'medium', format_filter: 'webp,gif' });
  if (query) params.set('q', query);
  let res: Response;
  try {
    res = await fetch(`${KLIPY}${encodeURIComponent(key)}/gifs/${query ? 'search' : 'trending'}?${params}`, { signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new Error('KLIPY ist gerade nicht erreichbar.');
  }
  if (res.status === 429) throw new Error('Das Limit für diese Stunde ist erreicht. Versuche es später noch einmal.');
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(/api key/i.test(JSON.stringify(body)) ? 'KLIPY kennt diesen Schlüssel nicht.' : `KLIPY antwortet mit Fehler ${res.status}.`);
  }
  const list = body?.data?.data;
  if (!Array.isArray(list)) throw new Error('KLIPY hat unerwartete Daten geliefert.');
  return {
    items: list.flatMap((g: any) => {
      const small = g.file?.sm?.webp ?? g.file?.sm?.gif;
      // Die mittlere Größe ist manchmal größer als die beste, deshalb zählt die Dateigröße.
      const large = [g.file?.hd?.webp, g.file?.md?.webp].filter(Boolean).sort((a, b) => a.size - b.size)[0] ?? g.file?.md?.gif;
      if (!small || !large) return [];
      return { id: g.slug, preview: small.url, url: large.url, width: small.width || 1, height: small.height || 1, title: g.title || 'GIF' };
    }),
    more: !!body.data.has_next,
  };
}

export const search = (source: SearchSource, query: string, page: number, wide: boolean) =>
  source === 'pixabay' ? api.searchPixabay(query, page, wide) : searchKlipy(settings!.klipy.key, query, page);

/** Meldet KLIPY, dass ein GIF verwendet wird. Das verbessert dort die Suche und darf scheitern. */
export function reportGif(slug: string, query: string) {
  void fetch(`${KLIPY}${encodeURIComponent(settings!.klipy.key)}/gifs/share/${encodeURIComponent(slug)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(query ? { q: query } : {}),
  }).catch(() => {});
}

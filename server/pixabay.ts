// Bildersuche bei Pixabay. Vorgaben von https://pixabay.com/api/docs/:
// Suchen 24 Stunden zwischenspeichern, übernommene Bilder herunterladen statt verlinken, Quelle anzeigen.
import { Readable } from 'node:stream';
import type { FoundImage, SearchPage } from '../shared/types.ts';
import { fetchImage } from './images.ts';
import { UserError, type Storage } from './storage.ts';

const API = 'https://pixabay.com/api/';
const PER_PAGE = 30;
const CACHE_MS = 24 * 60 * 60 * 1000;
const MAX_CACHED = 500;

const cache = new Map<string, { at: number; page: SearchPage }>();

export function allowedPixabayUrl(url: string): boolean {
  if (!URL.canParse(url)) return false;
  const u = new URL(url);
  return u.protocol === 'https:' && u.port === '' && (u.hostname === 'pixabay.com' || u.hostname === 'cdn.pixabay.com');
}

export async function searchPixabay(key: string, query: string, page: number, wide: boolean): Promise<SearchPage> {
  const params = new URLSearchParams({
    q: query.trim().slice(0, 100),
    lang: 'de',
    safesearch: 'true',
    orientation: wide ? 'horizontal' : 'all',
    per_page: String(PER_PAGE),
    page: String(page),
  });
  const id = params.toString();
  const known = cache.get(id);
  if (known && Date.now() - known.at < CACHE_MS) return known.page;

  let res: Response;
  try {
    res = await fetch(`${API}?key=${encodeURIComponent(key)}&${id}`, { signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new UserError('Pixabay ist gerade nicht erreichbar.', 502);
  }
  if (res.status === 429) throw new UserError('Zu viele Suchen hintereinander. Versuche es in einer Minute noch einmal.', 429);
  if (!res.ok) {
    if (/api key/i.test(await res.text())) throw new UserError('Pixabay kennt diesen Schlüssel nicht.', 400);
    throw new UserError(`Pixabay antwortet mit Fehler ${res.status}.`, 502);
  }
  const body = (await res.json().catch(() => null)) as any;
  if (!Array.isArray(body?.hits)) throw new UserError('Pixabay hat unerwartete Daten geliefert.', 502);
  const result: SearchPage = {
    items: body.hits.map((h: any): FoundImage => ({
      id: String(h.id),
      preview: String(h.webformatURL),
      url: String(h.largeImageURL),
      width: Number(h.webformatWidth) || 4,
      height: Number(h.webformatHeight) || 3,
      title: `${h.tags} – von ${h.user}`,
    })),
    more: page * PER_PAGE < Number(body.totalHits),
  };
  if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value!);
  cache.set(id, { at: Date.now(), page: result });
  return result;
}

/** Prüft einen neuen Schlüssel mit einer echten Anfrage, am Zwischenspeicher vorbei. */
export async function checkPixabayKey(key: string): Promise<void> {
  cache.clear();
  await searchPixabay(key, '', 1, false);
}

export async function savePixabayImage(storage: Storage, quizId: string, url: string): Promise<string> {
  if (!allowedPixabayUrl(url)) throw new UserError('Dieses Bild stammt nicht von Pixabay.');
  let image: Awaited<ReturnType<typeof fetchImage>>;
  try {
    image = await fetchImage(url, allowedPixabayUrl);
  } catch (e) {
    throw new UserError(`Das Bild konnte nicht geladen werden (${(e as Error).message}).`, 502);
  }
  return storage.addMedia(quizId, image.mime, Readable.from([image.data]));
}

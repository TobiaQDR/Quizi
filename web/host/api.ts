import { io, type Socket } from 'socket.io-client';
import type { HostToServer, Quiz, QuizSummary, SearchPage, ServerToHost, Settings } from '../../shared/types.ts';

export const socket: Socket<ServerToHost, HostToServer> = io({ autoConnect: false });

/** Der Editor hinterlegt hier sein Speichern, damit beim Verlassen nichts Altes gezeigt wird. */
export const unsaved = { save: async (): Promise<unknown> => undefined };

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${url}`, init);
  } catch {
    throw new Error('Quizi antwortet nicht. Bitte öffne es noch einmal.');
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Fehler ${res.status}`);
  return body as T;
}

const json = (method: string, data: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(data),
});

export const api = {
  list: () => request<QuizSummary[]>('/quizzes'),
  get: (id: string) => request<Quiz>(`/quizzes/${id}`),
  create: () => request<Quiz>('/quizzes', { method: 'POST' }),
  save: (quiz: Quiz) => request<Quiz>(`/quizzes/${quiz.id}`, json('PUT', quiz)),
  remove: (id: string) => request(`/quizzes/${id}`, { method: 'DELETE' }),
  duplicate: (id: string) => request<Quiz>(`/quizzes/${id}/duplicate`, { method: 'POST' }),
  importFile: (file: File) =>
    request<Quiz>('/import', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file }),
  importKahoot: (link: string) => request<{ quiz: Quiz; notes: string[] }>('/import-kahoot', json('POST', { link })),
  settings: () => request<Settings>('/settings'),
  saveSettings: (settings: Settings) => request<Settings>('/settings', json('PUT', settings)),
  searchPixabay: (q: string, page: number, wide: boolean) => request<SearchPage>(`/pixabay?${new URLSearchParams({ q, page: String(page), wide: wide ? '1' : '' })}`),
  savePixabay: async (quizId: string, url: string) => (await request<{ file: string }>(`/quizzes/${quizId}/pixabay`, json('POST', { url }))).file,
  openBrowser: () => request('/open-browser', { method: 'POST' }),
  openFolder: () => request('/open-folder', { method: 'POST' }),
  upload: async (quizId: string, file: File): Promise<string> => {
    const blob = await shrinkImage(file);
    if (blob.size > 100 * 1024 * 1024) throw new Error('Die Datei ist größer als 100 MB.');
    const r = await request<{ file: string }>(`/quizzes/${quizId}/media`, {
      method: 'POST',
      headers: { 'Content-Type': blob.type },
      body: blob,
    });
    return r.file;
  },
};

export const mediaUrl = (quizId: string, file: string) => `/api/quizzes/${quizId}/media/${file}`;

const MAX_EDGE = 1600;

/** Verkleinert große Bilder, damit 50 Handys sie schnell laden. GIFs bleiben wegen der Animation unverändert. */
async function shrinkImage(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif' || file.type === 'image/svg+xml') return file;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('Dieses Bild kann der Browser nicht lesen. Speichere es als JPG oder PNG.');
  }
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', 0.85));
  return blob && (scale < 1 || blob.size < file.size) ? blob : file;
}

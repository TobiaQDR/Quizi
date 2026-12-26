import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../server/game.ts';
import { allowedPixabayUrl, checkPixabayKey, savePixabayImage, searchPixabay } from '../server/pixabay.ts';
import { SettingsFile } from '../server/settings.ts';
import { mediaFiles, Storage } from '../server/storage.ts';
import { mediaSchema } from '../shared/schema.ts';

const gif = 'https://static.klipy.com/ii/935d7ab9d8c6202580a668421940ec81/14/af/Sp4pln3Z.webp';
const hit = {
  id: 7, tags: 'berg, schnee', user: 'Ada', webformatURL: 'https://pixabay.com/get/a_640.jpg', webformatWidth: 640, webformatHeight: 360,
  largeImageURL: 'https://pixabay.com/get/a_1280.jpg',
};

let dir: string;
beforeEach(async () => void (dir = await fs.mkdtemp(path.join(os.tmpdir(), 'quizi-test-'))));
afterEach(async () => {
  vi.unstubAllGlobals();
  await fs.rm(dir, { recursive: true, force: true });
});

describe('Pixabay', () => {
  it('sucht, merkt sich Ergebnisse und nennt den Urheber', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(url);
      return Response.json({ totalHits: 31, hits: [hit] });
    });
    const page = await searchPixabay('123-abc', 'berg & tal', 1, true);
    expect(page).toEqual({
      more: true,
      items: [{ id: '7', preview: hit.webformatURL, url: hit.largeImageURL, width: 640, height: 360, title: 'berg, schnee – von Ada' }],
    });
    await searchPixabay('123-abc', 'berg & tal', 1, true);
    expect(calls).toHaveLength(1);
    const params = new URL(calls[0]!).searchParams;
    expect([params.get('q'), params.get('orientation'), params.get('safesearch')]).toEqual(['berg & tal', 'horizontal', 'true']);
    expect((await searchPixabay('123-abc', 'berg & tal', 2, true)).more).toBe(false);
  });

  it('erkennt einen falschen Schlüssel', async () => {
    vi.stubGlobal('fetch', async () => new Response('[ERROR 400] Invalid or missing API key (https://pixabay.com/api/docs/).', { status: 400 }));
    await expect(checkPixabayKey('falsch')).rejects.toThrow('kennt diesen Schlüssel nicht');
  });

  it('lädt nur Bilder von Pixabay herunter', async () => {
    const storage = new Storage(dir);
    await storage.init();
    const quiz = await storage.create();
    vi.stubGlobal('fetch', async (url: string) =>
      url === hit.largeImageURL ? new Response(new Uint8Array([0xff, 0xd8, 1])) : new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/geheim' } }),
    );
    expect(await savePixabayImage(storage, quiz.id, hit.largeImageURL)).toMatch(/\.jpg$/);
    await expect(savePixabayImage(storage, quiz.id, 'https://pixabay.com/get/weiter')).rejects.toThrow('Host nicht erlaubt');
    for (const bad of ['http://pixabay.com/a', 'https://pixabay.com.evil.de/a', 'https://pixabay.com:8080/a', 'file:///c:/a', 'x']) expect(allowedPixabayUrl(bad)).toBe(false);
  });
});

describe('GIFs von KLIPY', () => {
  it('erlaubt nur Adressen von KLIPY', () => {
    expect(mediaSchema.safeParse({ kind: 'gif', url: gif }).success).toBe(true);
    for (const url of ['https://evil.de/x.gif', 'https://static.klipy.com.evil.de/x.gif', 'http://static.klipy.com/x.gif', 'https://static.klipy.com/x.gif"onerror=']) {
      expect(mediaSchema.safeParse({ kind: 'gif', url }).success).toBe(false);
    }
  });

  it('lädt das Handy nur im Modus „Frage + Antworten“ direkt von KLIPY', () => {
    const quiz = {
      version: 1 as const, id: '00000000-0000-4000-8000-000000000000', title: 'T', description: '', createdAt: 0, modifiedAt: 0,
      questions: [{ id: 'x', type: 'quiz' as const, text: 'F', timeLimit: 10, points: 1 as const, media: { kind: 'gif' as const, url: gif }, choices: [{ text: 'A', correct: true }, { text: 'B', correct: false }] }],
    };
    expect(mediaFiles(quiz).size).toBe(0);
    for (const mode of ['full', 'classic'] as const) {
      const game = new Game(quiz, mode, { onChange() {}, onKick() {} });
      const r = game.join({ name: 'Ada' }, 's');
      if (!r.ok) throw new Error(r.error);
      game.next('lobby', game.hostState().questionIndex);
      expect(game.playerState(r.playerId)!.preload ?? []).toEqual(mode === 'full' ? [gif] : []);
      expect(game.hostState().question!.media).toEqual({ kind: 'image', url: gif });
      game.stop();
    }
  });
});

it('Einstellungen überleben einen Neustart und lehnen Unsinn ab', async () => {
  const a = new SettingsFile(dir);
  await a.load();
  expect(a.current.pixabay).toEqual({ enabled: false, key: '' });
  await a.save({ ...a.current, pixabay: { enabled: true, key: '123-abc' } });
  await expect(a.save({ ...a.current, klipy: { enabled: true, key: '../x y' } })).rejects.toThrow('kein gültiger Schlüssel');
  const b = new SettingsFile(dir);
  await b.load();
  expect(b.current.pixabay).toEqual({ enabled: true, key: '123-abc' });
});

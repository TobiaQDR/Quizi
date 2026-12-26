import { createWriteStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { pipeline } from 'node:stream/promises';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import yazl from 'yazl';
import { Storage } from '../server/storage.ts';
import type { Quiz } from '../shared/types.ts';

let dir: string;
let storage: Storage;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'quizi-test-'));
  storage = new Storage(dir);
  await storage.init();
});
afterEach(() => fs.rm(dir, { recursive: true, force: true }));

const stream = (data: string | Buffer) => Readable.from([Buffer.from(data)]);

async function sample(): Promise<Quiz> {
  const quiz = await storage.create({ title: 'Käse: "Test"?' });
  const image = await storage.addMedia(quiz.id, 'image/png', stream('bild'));
  const audio = await storage.addMedia(quiz.id, 'audio/mpeg', stream('ton'));
  const background = await storage.addMedia(quiz.id, 'image/jpeg', stream('hintergrund'));
  return storage.save(quiz.id, {
    ...quiz,
    background,
    questions: [
      {
        id: 'a', type: 'quiz', text: 'Größe?', timeLimit: 20, points: 2, media: { kind: 'image', file: image }, audio,
        choices: [{ text: 'ä', correct: true, image }, { text: 'b', correct: false }],
      },
      {
        id: 'b', type: 'slider', text: 'Wie viel?', timeLimit: 10, points: 1, choices: [],
        slider: { min: 0, max: 1, step: 0.1, correct: 0.5, tolerance: 0.1, unit: 'kg' },
        media: { kind: 'youtube', videoId: 'dQw4w9WgXcQ', start: 3 },
      },
    ],
  });
}

async function zip(files: Record<string, string>): Promise<Buffer> {
  const z = new yazl.ZipFile();
  for (const [name, content] of Object.entries(files)) z.addBuffer(Buffer.from(content), name, { compress: false });
  z.end();
  return buffer(z.outputStream as unknown as Readable);
}

describe('Speicher', () => {
  it('Export und Import ergeben dasselbe Quiz als neue Kopie', async () => {
    const quiz = await sample();
    const exported = await storage.export(quiz.id);
    expect(exported.name).toBe('Käse Test.quiz');
    const file = path.join(dir, 'x.quiz');
    await pipeline(exported.stream, createWriteStream(file));
    const copy = await storage.import(stream(await fs.readFile(file)));
    expect(copy.id).not.toBe(quiz.id);
    expect(copy.title).toBe(quiz.title);
    expect(copy.questions).toEqual(quiz.questions);
    const media = quiz.questions[0]!.choices[0]!.image!;
    expect(await fs.readFile(storage.mediaPath(copy.id, media), 'utf8')).toBe('bild');
    expect(await fs.readFile(storage.mediaPath(copy.id, copy.background!), 'utf8')).toBe('hintergrund');
    expect(await storage.list()).toHaveLength(2);
  });

  it('überlebt einen Neustart und räumt nur unbenutzte Medien weg', async () => {
    const quiz = await sample();
    const unused = await storage.addMedia(quiz.id, 'image/png', stream('weg'));
    const again = new Storage(dir);
    await again.init();
    expect(await again.get(quiz.id)).toEqual(quiz);
    await expect(fs.access(again.mediaPath(quiz.id, unused))).rejects.toThrow();
    await fs.access(again.mediaPath(quiz.id, quiz.questions[0]!.audio!));
    await fs.access(again.mediaPath(quiz.id, quiz.background!));
  });

  it('lehnt gefährliche und kaputte Archive ab', async () => {
    const good = JSON.stringify(await sample());
    // yazl verweigert solche Namen, deshalb werden sie im fertigen Archiv ausgetauscht (gleiche Länge).
    const evil = (await zip({ 'quiz.json': good, 'media/aaaaaa.png': 'x' })).toString('latin1');
    const patched = Buffer.from(evil.replaceAll('media/aaaaaa.png', '../../../boese.x'), 'latin1');
    await expect(storage.import(stream(patched))).rejects.toThrow('keine gültige');
    await expect(storage.import(stream(await zip({ 'quiz.json': good, 'extra.exe': 'x' })))).rejects.toThrow('keine gültige');
    await expect(storage.import(stream('kein zip'))).rejects.toThrow('keine gültige');
    await expect(storage.import(stream(await zip({ 'quiz.json': '{"a":1}' })))).rejects.toThrow('kein gültiges Quiz');
    await expect(storage.import(stream(await zip({ 'quiz.json': good })))).rejects.toThrow('Medien fehlen');
    expect(await storage.list()).toHaveLength(1);
    expect(await fs.readdir(path.join(dir, 'temp'))).toEqual([]);
  });

  it('behält Multiple Choice bei', async () => {
    const quiz = await storage.create();
    const old = { id: 'm', type: 'multi', text: 'Alt', timeLimit: 20, points: 1, choices: [{ text: 'a', correct: true }, { text: 'b', correct: true }] };
    await fs.writeFile(path.join(dir, 'quizzes', quiz.id, 'quiz.json'), JSON.stringify({ ...quiz, questions: [old] }));
    expect((await storage.get(quiz.id)).questions[0]).toEqual(old);
  });

  it('prüft IDs, Dateinamen und Formate', async () => {
    const quiz = await storage.create();
    await expect(storage.get('../x')).rejects.toThrow('nicht gefunden');
    expect(() => storage.mediaPath(quiz.id, '..\\quiz.json')).toThrow();
    await expect(storage.addMedia(quiz.id, 'image/svg+xml', stream('x'))).rejects.toThrow('Format');
    await expect(storage.save(quiz.id, { nope: 1 })).rejects.toThrow('ungültige Werte');
  });

  it('verkraftet viele gleichzeitige Speichervorgänge', async () => {
    const quiz = await storage.create();
    await Promise.all(Array.from({ length: 30 }, (_, i) => storage.save(quiz.id, { ...quiz, title: `T${i}` })));
    expect((await storage.get(quiz.id)).title).toBe('T29');
    expect((await fs.readdir(path.join(dir, 'quizzes', quiz.id))).sort()).toEqual(['media', 'quiz.json']);
  });
});

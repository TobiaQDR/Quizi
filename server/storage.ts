import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import yauzl from 'yauzl';
import yazl from 'yazl';
import { MEDIA_FILE, QUIZ_ID, quizSchema } from '../shared/schema.ts';
import { questionCount, quizProblems, type Quiz, type QuizSummary } from '../shared/types.ts';

export const MAX_MEDIA_BYTES = 100 * 1024 * 1024;
const MAX_IMPORT_BYTES = 2 * 1024 * 1024 * 1024;
const MAX_JSON_BYTES = 5 * 1024 * 1024;

export const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
};

/** Fehler, dessen Text direkt angezeigt werden darf. */
export class UserError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function mediaFiles(quiz: Quiz): Set<string> {
  const files = new Set<string>();
  if (quiz.background) files.add(quiz.background);
  for (const q of quiz.questions) {
    if (q.media && 'file' in q.media) files.add(q.media.file);
    if (q.audio) files.add(q.audio);
    for (const c of q.choices) if (c.image) files.add(c.image);
  }
  return files;
}

function limitBytes(max: number, message: string): Transform {
  let total = 0;
  return new Transform({
    transform(chunk: Buffer, _enc, done) {
      total += chunk.length;
      done(total > max ? new UserError(message, 413) : null, chunk);
    },
  });
}

/** Virenscanner halten Dateien unter Windows manchmal kurz fest. */
async function renameWithRetry(from: string, to: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fs.rename(from, to);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (attempt >= 8 || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) throw e;
      await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
    }
  }
}

export class Storage {
  readonly root: string;
  private readonly temp: string;
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(dataDir: string) {
    this.root = path.join(dataDir, 'quizzes');
    this.temp = path.join(dataDir, 'temp');
  }

  async init() {
    await fs.rm(this.temp, { recursive: true, force: true });
    await fs.mkdir(this.root, { recursive: true });
    await fs.mkdir(this.temp, { recursive: true });
    await this.removeUnusedMedia();
  }

  private dir(id: string): string {
    if (!QUIZ_ID.test(id)) throw new UserError('Quiz nicht gefunden.', 404);
    return path.join(this.root, id);
  }

  mediaPath(id: string, file: string): string {
    if (!MEDIA_FILE.test(file)) throw new UserError('Datei nicht gefunden.', 404);
    return path.join(this.dir(id), 'media', file);
  }

  /** Schreibvorgänge pro Quiz nacheinander. */
  private queued<T>(id: string, job: () => Promise<T>): Promise<T> {
    const result = (this.queues.get(id) ?? Promise.resolve()).then(job, job);
    const settled = result.catch(() => {});
    this.queues.set(id, settled);
    void settled.then(() => {
      if (this.queues.get(id) === settled) this.queues.delete(id);
    });
    return result;
  }

  private async write(quiz: Quiz, dir = this.dir(quiz.id)) {
    await fs.mkdir(path.join(dir, 'media'), { recursive: true });
    const temp = path.join(dir, `quiz.${randomUUID()}.tmp`);
    const handle = await fs.open(temp, 'w');
    try {
      await handle.writeFile(JSON.stringify(quiz, null, 2), 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await renameWithRetry(temp, path.join(dir, 'quiz.json'));
  }

  private async ids(): Promise<string[]> {
    const entries = await fs.readdir(this.root, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory() && QUIZ_ID.test(e.name)).map((e) => e.name);
  }

  async list(): Promise<QuizSummary[]> {
    const all = await Promise.all(
      (await this.ids()).map(async (id): Promise<QuizSummary | undefined> => {
        try {
          const quiz = await this.get(id);
          const image = quiz.questions.find((q) => q.media?.kind === 'image')?.media;
          return {
            id,
            title: quiz.title,
            description: quiz.description,
            modifiedAt: quiz.modifiedAt,
            questionCount: questionCount(quiz),
            problemCount: quizProblems(quiz).length,
            cover: quiz.background ?? (image?.kind === 'image' ? image.file : undefined),
          };
        } catch (e) {
          console.error(`Quiz ${id} ist nicht lesbar:`, (e as Error).message);
          return undefined;
        }
      }),
    );
    return all.filter((s) => s !== undefined).sort((a, b) => b.modifiedAt - a.modifiedAt);
  }

  async get(id: string): Promise<Quiz> {
    let raw: string;
    try {
      raw = await fs.readFile(path.join(this.dir(id), 'quiz.json'), 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new UserError('Quiz nicht gefunden.', 404);
      throw e;
    }
    return { ...quizSchema.parse(JSON.parse(raw)), id };
  }

  async create(init: Partial<Quiz> = {}): Promise<Quiz> {
    const now = Date.now();
    const quiz: Quiz = quizSchema.parse({
      title: '',
      description: '',
      questions: [],
      ...init,
      version: 1,
      id: randomUUID(),
      createdAt: now,
      modifiedAt: now,
    });
    await this.write(quiz);
    return quiz;
  }

  save(id: string, input: unknown): Promise<Quiz> {
    return this.queued(id, async () => {
      const current = await this.get(id);
      const parsed = quizSchema.safeParse(input);
      if (!parsed.success) throw new UserError('Das Quiz enthält ungültige Werte und wurde nicht gespeichert.');
      const quiz: Quiz = { ...parsed.data, id, createdAt: current.createdAt, modifiedAt: Date.now() };
      await this.write(quiz);
      return quiz;
    });
  }

  remove(id: string): Promise<void> {
    return this.queued(id, () => fs.rm(this.dir(id), { recursive: true, force: true, maxRetries: 5 }));
  }

  async duplicate(id: string): Promise<Quiz> {
    const source = await this.get(id);
    const copy = await this.create({ ...source, title: `${source.title} (Kopie)`.slice(0, 150) });
    for (const file of mediaFiles(source)) {
      await fs.copyFile(this.mediaPath(id, file), this.mediaPath(copy.id, file)).catch((e) => {
        if (e.code !== 'ENOENT') throw e;
      });
    }
    return copy;
  }

  async addMedia(id: string, mime: string, data: Readable): Promise<string> {
    const ext = EXT_BY_MIME[mime.split(';')[0]!.trim().toLowerCase()];
    if (!ext) {
      throw new UserError('Dieses Format geht nicht. Möglich sind JPG, PNG, GIF, WebP, AVIF, MP3, OGG, WAV, M4A, AAC, MP4 und WebM.');
    }
    await this.get(id);
    const file = `${randomUUID()}.${ext}`;
    const temp = path.join(this.temp, file);
    try {
      await pipeline(data, limitBytes(MAX_MEDIA_BYTES, 'Die Datei ist größer als 100 MB.'), createWriteStream(temp));
      await renameWithRetry(temp, this.mediaPath(id, file));
    } catch (e) {
      await fs.rm(temp, { force: true });
      throw e;
    }
    return file;
  }

  async export(id: string): Promise<{ name: string; stream: NodeJS.ReadableStream }> {
    const quiz = await this.get(id);
    const zip = new yazl.ZipFile();
    zip.addBuffer(Buffer.from(JSON.stringify(quiz, null, 2)), 'quiz.json');
    for (const file of mediaFiles(quiz)) {
      const source = this.mediaPath(id, file);
      try {
        await fs.access(source);
      } catch {
        throw new UserError(`Export nicht möglich: Die Mediendatei ${file} fehlt.`);
      }
      zip.addFile(source, `media/${file}`, { compress: false });
    }
    zip.end();
    const name = quiz.title.replace(/[<>:"/\\|?*\p{Cc}]/gu, ' ').replace(/\s+/g, ' ').trim().replace(/\.+$/, '');
    return { name: `${name || 'Quiz'}.quiz`, stream: zip.outputStream };
  }

  async import(data: Readable): Promise<Quiz> {
    const id = randomUUID();
    const zipPath = path.join(this.temp, `${id}.zip`);
    const dir = path.join(this.temp, id);
    try {
      await pipeline(data, limitBytes(MAX_IMPORT_BYTES, 'Die Datei ist zu groß.'), createWriteStream(zipPath));
      await fs.mkdir(path.join(dir, 'media'), { recursive: true });
      const raw = await this.unzip(zipPath, dir);
      const parsed = quizSchema.safeParse(raw);
      if (!parsed.success) throw new UserError('Die Datei enthält kein gültiges Quiz.');
      const quiz: Quiz = { ...parsed.data, id, modifiedAt: Date.now() };
      const present = new Set(await fs.readdir(path.join(dir, 'media')));
      for (const file of mediaFiles(quiz)) {
        if (!present.has(file)) throw new UserError('Die Datei ist unvollständig: Medien fehlen.');
      }
      await this.write(quiz, dir);
      await renameWithRetry(dir, this.dir(id));
      return quiz;
    } finally {
      await fs.rm(zipPath, { force: true });
      await fs.rm(dir, { recursive: true, force: true });
    }
  }

  /** Entpackt nur quiz.json und media/<gültiger Name>. Alles andere ist ein Fehler. */
  private async unzip(zipPath: string, dir: string): Promise<unknown> {
    const invalid = () => new UserError('Das ist keine gültige .quiz-Datei.');
    let zip: yauzl.ZipFile;
    try {
      zip = await new Promise<yauzl.ZipFile>((resolve, reject) =>
        yauzl.open(zipPath, { lazyEntries: true, autoClose: false }, (e, z) => (e ? reject(e) : resolve(z!))),
      );
    } catch {
      throw invalid();
    }
    try {
      let json: unknown;
      let total = 0;
      await new Promise<void>((resolve, reject) => {
        const open = (entry: yauzl.Entry) =>
          new Promise<Readable>((res, rej) => zip.openReadStream(entry, (e, s) => (e ? rej(e) : res(s!))));
        const handle = async (entry: yauzl.Entry) => {
          total += entry.uncompressedSize;
          if (total > MAX_IMPORT_BYTES) throw new UserError('Die Datei ist zu groß.');
          if (entry.fileName === 'quiz.json') {
            if (entry.uncompressedSize > MAX_JSON_BYTES) throw invalid();
            const chunks: Buffer[] = [];
            for await (const chunk of await open(entry)) chunks.push(chunk as Buffer);
            json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          } else if (entry.fileName === 'media/') {
            return;
          } else {
            const file = entry.fileName.startsWith('media/') ? entry.fileName.slice(6) : '';
            if (!MEDIA_FILE.test(file)) throw invalid();
            await pipeline(await open(entry), createWriteStream(path.join(dir, 'media', file)));
          }
        };
        zip.on('entry', (entry: yauzl.Entry) => {
          handle(entry).then(() => zip.readEntry(), reject);
        });
        zip.on('end', () => resolve());
        zip.on('error', reject);
        zip.readEntry();
      });
      if (json === undefined) throw invalid();
      return json;
    } catch (e) {
      throw e instanceof UserError ? e : invalid();
    } finally {
      zip.close();
    }
  }

  /** Beim Start: Medien löschen, die keine Frage mehr verwendet. */
  private async removeUnusedMedia() {
    for (const id of await this.ids()) {
      try {
        const used = mediaFiles(await this.get(id));
        const dir = path.join(this.dir(id), 'media');
        for (const file of await fs.readdir(dir)) {
          if (MEDIA_FILE.test(file) && !used.has(file)) await fs.rm(path.join(dir, file), { force: true });
        }
      } catch {
        /* Unlesbares Quiz nicht anfassen */
      }
    }
  }
}

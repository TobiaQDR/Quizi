// Übernimmt öffentliche Kahoots über eine inoffizielle Schnittstelle.
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { MAX_TYPED, type Area, type Media, type Question, type Quiz } from '../shared/types.ts';
import { MAX_QUESTIONS } from '../shared/schema.ts';
import { fetchImage } from './images.ts';
import { UserError, type Storage } from './storage.ts';

const API = 'https://create.kahoot.it/rest/kahoots/';
const THEME_API = 'https://create.kahoot.it/rest/themes/';
const UUID = /[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/i;

const SKIPPED_TYPES: Record<string, string> = {
  feedback: 'Offene Frage',
  brainstorming: 'Brainstorming',
  drop_pin: 'Pin ohne Lösung',
  scale: 'Skala',
  nps: 'NPS-Skala',
};

/** Frage mit Bild-URLs statt lokaler Dateien. */
export interface MappedQuestion {
  question: Question;
  imageUrl?: string;
  choiceImageUrls: (string | undefined)[];
}

export interface MappedKahoot {
  title: string;
  description: string;
  questions: MappedQuestion[];
  notes: string[];
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decode(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (all, code: string) => {
    if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? all;
    const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  });
}

export function plainText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  const withoutTags = value
    .replace(/<br\s*\/?>|<\/p>/gi, ' ')
    .replace(/<\/?(?:p|b|i|u|em|strong|span|sub|sup|div|font|a|s|strike|math|semantics|annotation)(?:\s[^>]*)?>/gi, '');
  return decode(withoutTags).replace(/\s+/g, ' ').trim().slice(0, max);
}

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

function kahootImage(image: any): string | undefined {
  if (typeof image === 'string' && image) return image;
  if (typeof image?.url === 'string') return image.url;
  if (typeof image?.id === 'string' && UUID.test(image.id)) return `https://media.kahoot.it/${image.id}`;
  return undefined;
}

/** Kahoot misst in Bildpunkten, hier zählen Anteile am Bild. */
function pinAreas(k: any): Area[] {
  const { width, height, crop } = k.imageMetadata ?? {};
  if (!(width > 0) || !(height > 0) || !Array.isArray(k.choiceShapes)) return [];
  // Bei beschnittenen Bildern lädt der Import das ganze Bild, die Stellen würden dann nicht passen.
  const c = crop?.target;
  if (crop && (crop.origin?.x || crop.origin?.y || !c || Math.abs(c.x - width) > 3 || Math.abs(c.y - height) > 3)) return [];
  const within = (v: number) => Math.min(1, Math.max(0, v));
  return k.choiceShapes.slice(0, 20).flatMap((s: any): Area[] => {
    if (Array.isArray(s?.points) && s.points.length >= 3) {
      return [{ points: s.points.slice(0, 2000).map((p: any) => ({ x: within(num(p?.x, 0) / width), y: within(num(p?.y, 0) / height) })) }];
    }
    const [x, y, rx, ry] = [num(s?.x, 0) / width, num(s?.y, 0) / height, num(s?.radiusX, 0) / width, num(s?.radiusY, 0) / height];
    return rx > 0 && ry > 0 ? [{ x: within(x - rx), y: within(y - ry), w: within(2 * rx), h: within(2 * ry) }] : [];
  });
}

export function parseKahootId(input: string): string {
  // Bei mehreren IDs im Link (z. B. Ordner) steht die des Kahoots hinter "details" oder "kahoots".
  const id = input.match(new RegExp(`(?:details|kahoots|creator|share)/(?:[^/?#]*/)?(${UUID.source})`, 'i'))?.[1] ?? input.match(UUID)?.[0];
  if (!id) throw new UserError('Darin steckt keine Kahoot-ID. Öffne das Kahoot im Browser und kopiere den ganzen Link.');
  return id.toLowerCase();
}

export function mapKahoot(raw: any): MappedKahoot {
  if (!raw || !Array.isArray(raw.questions)) throw new UserError('Kahoot hat unerwartete Daten geliefert.');
  const notes: string[] = [];
  const questions: MappedQuestion[] = [];

  raw.questions.forEach((k: any, i: number) => {
    const text = plainText(k.question ?? k.title, 500);
    const label = `Frage ${i + 1}${text ? ` „${text.slice(0, 60)}“` : ''}`;
    const rawChoices: any[] = Array.isArray(k.choices) ? k.choices : [];

    let type: Question['type'];
    if (k.type === 'quiz') {
      const words = rawChoices.map((c) => plainText(c?.answer, 200).toLowerCase()).join('|');
      const looksBoolean = /^(true\|false|false\|true|wahr\|falsch|falsch\|wahr|richtig\|falsch|falsch\|richtig)$/.test(words);
      type = rawChoices.length === 2 && (k.layout === 'TRUE_FALSE' || looksBoolean) ? 'truefalse' : 'quiz';
    } else if (k.type === 'multiple_select_quiz') type = 'multi';
    else if (k.type === 'jumble') type = 'puzzle';
    else if (k.type === 'slider' && k.choiceRange) type = 'slider';
    else if (k.type === 'open_ended') type = 'text';
    else if (k.type === 'pin_it') type = 'pin';
    else if (k.type === 'survey' || k.type === 'multiple_select_poll') type = 'poll';
    else if (k.type === 'word_cloud') type = 'cloud';
    else if (k.type === 'content') type = 'slide';
    else {
      notes.push(`${label}: übersprungen (${SKIPPED_TYPES[k.type] ?? k.type ?? 'unbekannter Typ'})`);
      return;
    }

    const seconds = Math.round(num(k.time, 20000) / 1000);
    const question: Question = {
      id: randomUUID(),
      type,
      text,
      timeLimit: Math.min(240, Math.max(5, seconds)),
      points: k.pointsMultiplier === 0 || k.points === false ? 0 : k.pointsMultiplier === 2 ? 2 : 1,
      choices: [],
    };

    const listed = type === 'quiz' || type === 'multi' || type === 'truefalse' || type === 'puzzle' || type === 'poll';
    if (k.type === 'multiple_select_poll') question.multiple = true;
    if (type === 'text') question.accepted = [...new Set(rawChoices.map((c) => plainText(c?.answer, MAX_TYPED)))].filter(Boolean).slice(0, 10);
    if (type === 'slide') question.body = plainText(k.description, 1000);
    if (type === 'pin') {
      question.pin = pinAreas(k);
      if (question.pin.length === 0) notes.push(`${label}: Bitte den richtigen Bereich im Bild markieren`);
    }

    const usedChoices = !listed ? [] : rawChoices.slice(0, 6);
    if (listed && rawChoices.length > 6) notes.push(`${label}: nur die ersten 6 Antworten übernommen`);
    question.choices = usedChoices.map((c) => ({
      text: plainText(c?.answer, 200),
      correct: type === 'puzzle' || (type !== 'poll' && c?.correct === true),
    }));

    if (type === 'slider') {
      const r = k.choiceRange;
      const min = num(r.start, 0);
      const max = num(r.end, 100);
      question.slider = {
        min,
        max,
        step: num(r.step, 1),
        correct: num(r.correct, min),
        // Kahoot speichert die Toleranz als Anteil der Skala.
        tolerance: Math.round(num(r.tolerance, 0) * (max - min) * 1000) / 1000,
        unit: plainText(r.unit, 20),
      };
    }

    let media: Media | undefined;
    const video = k.video;
    const videoId = String(video?.id || video?.fullUrl?.match?.(/(?:v=|youtu\.be\/|embed\/)([\w-]{11})/)?.[1] || '');
    if (videoId || video?.fullUrl) {
      if ((video.service ?? 'youtube') === 'youtube' && /^[\w-]{11}$/.test(videoId)) {
        const start = num(video.startTime, 0);
        const end = num(video.endTime, 0);
        media = { kind: 'youtube', videoId, start: start > 0 ? start : undefined, end: end > start ? end : undefined };
      } else notes.push(`${label}: Video nicht übernommen (nur YouTube wird unterstützt)`);
    }
    question.media = media;

    const extra: any[] = Array.isArray(k.media) ? k.media : [];
    const extraImage = extra.find((m) => /image|gif|giphy/i.test(`${m?.type} ${m?.contentType}`) && !m.isColorOnly);
    if (extra.some((m) => /audio/i.test(m?.type ?? ''))) notes.push(`${label}: Audio nicht übernommen`);

    questions.push({
      question,
      imageUrl: media ? undefined : (kahootImage(k.image) ?? kahootImage(extraImage)),
      choiceImageUrls: usedChoices.map((c) => kahootImage(c?.image)),
    });
  });

  return {
    title: plainText(raw.title, 150) || 'Kahoot-Import',
    description: plainText(raw.description, 1000),
    questions,
    notes,
  };
}

export function allowedImageUrl(url: string | URL): boolean {
  const u = new URL(url);
  const host = u.hostname;
  return (
    u.protocol === 'https:' &&
    u.port === '' &&
    (host === 'kahoot.it' || host.endsWith('.kahoot.it') || host === 'giphy.com' || host.endsWith('.giphy.com'))
  );
}

/** Das Hintergrundbild eines Kahoot-Designs. Einfarbige Designs haben keines. */
async function themeImage(themeId: unknown): Promise<string | undefined> {
  if (typeof themeId !== 'string' || !UUID.test(themeId)) return undefined;
  const res = await fetch(THEME_API + themeId.match(UUID)![0], { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { background } = (await res.json()) as any;
  return background?.isColorOnly ? undefined : kahootImage(background);
}

/** GIPHY bietet jede Animation auch als WebP an, das ist nur etwa ein Drittel so groß. */
export const smallerGif = (url: string) => {
  const u = new URL(url);
  return /(^|\.)giphy\.com$/.test(u.hostname) && u.pathname.endsWith('/giphy.gif') ? url.replace('/giphy.gif', '/giphy.webp') : url;
};

export async function importKahoot(storage: Storage, input: string): Promise<{ quiz: Quiz; notes: string[] }> {
  const id = parseKahootId(input);
  let res: Response;
  try {
    res = await fetch(API + id, { signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new UserError('Kahoot ist gerade nicht erreichbar. Besteht eine Internetverbindung?', 502);
  }
  if (res.status === 404) throw new UserError('Dieses Kahoot gibt es nicht. Stimmt der Link?', 404);
  if (res.status === 401 || res.status === 403) {
    throw new UserError('Für Kahoot ist dieses Quiz noch privat. Dort auf „Bearbeiten“, in den Einstellungen die Sichtbarkeit auf „Öffentlich“ stellen und oben rechts speichern.', 403);
  }
  if (!res.ok) throw new UserError(`Kahoot antwortet mit Fehler ${res.status}.`, 502);

  const raw = (await res.json().catch(() => null)) as any;
  const mapped = mapKahoot(raw);
  if (mapped.questions.length === 0) throw new UserError('In diesem Kahoot gibt es keine Frage, die übernommen werden kann.');

  if (mapped.questions.length > MAX_QUESTIONS) throw new UserError(`Dieses Kahoot hat ${mapped.questions.length} Fragen, möglich sind höchstens ${MAX_QUESTIONS}.`);

  const quiz = await storage.create({ title: mapped.title, description: mapped.description });
  try {
    const cache = new Map<string, Promise<string>>();
    const load = (url: string) => {
      let job = cache.get(url);
      if (!job) {
        const small = smallerGif(url);
        job = fetchImage(small, allowedImageUrl)
          .catch((e) => (small === url ? Promise.reject(e) : fetchImage(url, allowedImageUrl)))
          .then(({ mime, data }) => storage.addMedia(quiz.id, mime, Readable.from([data])));
        cache.set(url, job);
      }
      return job;
    };
    const failed = (i: number, e: unknown) =>
      mapped.notes.push(`Übernommene Frage ${i + 1}: Ein Bild konnte nicht geladen werden (${(e as Error).message})`);

    let nextIndex = 0;
    const worker = async () => {
      while (nextIndex < mapped.questions.length) {
        const i = nextIndex++;
        const m = mapped.questions[i]!;
        if (m.imageUrl) {
          await load(m.imageUrl).then((file) => (m.question.media = { kind: 'image', file }), (e) => failed(i, e));
        }
        for (const [c, url] of m.choiceImageUrls.entries()) {
          if (url) await load(url).then((file) => (m.question.choices[c]!.image = file), (e) => failed(i, e));
        }
      }
    };
    let background: string | undefined;
    const loadBackground = async () => {
      try {
        const url = await themeImage(raw.themeId);
        if (url) background = await load(url);
      } catch (e) {
        mapped.notes.push(`Der Hintergrund konnte nicht geladen werden (${(e as Error).message})`);
      }
    };
    await Promise.all([loadBackground(), ...Array.from({ length: 5 }, worker)]);
    const saved = await storage.save(quiz.id, { ...quiz, background, questions: mapped.questions.map((m) => m.question) });
    return { quiz: saved, notes: mapped.notes };
  } catch (e) {
    await storage.remove(quiz.id);
    throw e;
  }
}

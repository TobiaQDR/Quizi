// Quizformat. Bewusst nachsichtig: Der Editor speichert auch unfertige Fragen.
// Ob ein Quiz spielbar ist, prüft questionProblems() in types.ts.
import { z } from 'zod';
import { MAX_TYPED } from './types.ts';

export const MEDIA_FILE = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(jpg|png|gif|webp|avif|mp3|ogg|wav|m4a|aac|mp4|webm)$/;
/** GIFs von KLIPY dürfen nicht gespeichert werden, deshalb steht im Quiz nur ihre Adresse. */
export const GIF_URL = /^https:\/\/static\d*\.klipy\.com\/[\w./?=&%~-]+$/;
export const QUIZ_ID = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

const file = z.string().regex(MEDIA_FILE);

export const choiceSchema = z.object({
  text: z.string().max(200),
  image: file.optional(),
  correct: z.boolean(),
});

export const mediaSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('image'), file }),
  z.object({ kind: z.literal('video'), file }),
  z.object({ kind: z.literal('gif'), url: z.string().max(500).regex(GIF_URL) }),
  z.object({
    kind: z.literal('youtube'),
    videoId: z.string().regex(/^[\w-]{11}$/),
    start: z.number().min(0).max(86400).optional(),
    end: z.number().min(0).max(86400).optional(),
  }),
]);

export const sliderSchema = z.object({
  min: z.number(),
  max: z.number(),
  step: z.number(),
  correct: z.number(),
  /** Erlaubte Abweichung in Einheiten der Skala. */
  tolerance: z.number(),
  unit: z.string().max(20),
});

/** Stelle in einem Bild, unabhängig von dessen Größe: 0 ist links oder oben, 1 rechts oder unten. */
const share = z.number().min(0).max(1);
const pointSchema = z.object({ x: share, y: share });
/** Ellipse mit linker oberer Ecke, Breite und Höhe. Vielecke entstehen nur beim Kahoot-Import. */
export const areaSchema = z.union([
  z.object({ x: share, y: share, w: share, h: share }),
  z.object({ points: z.array(pointSchema).min(3).max(2000) }),
]);

export const questionSchema = z.object({
  id: z.string().min(1).max(64),
  /**
   * quiz: eine Antwort antippen, jede richtige zählt. multi: genau alle richtigen auswählen.
   * text: Antwort eintippen. pin: Stelle im Bild antippen.
   * Ohne Wertung: poll: Umfrage. cloud: Wortwolke. slide: Folie ohne Frage.
   */
  type: z.enum(['quiz', 'multi', 'truefalse', 'puzzle', 'slider', 'text', 'pin', 'poll', 'cloud', 'slide']),
  text: z.string().max(500),
  timeLimit: z.number().int().min(5).max(240),
  points: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  media: mediaSchema.optional(),
  audio: file.optional(),
  /** Medien laufen erst allein, danach kommt die Frage dazu. */
  mediaFirst: z.boolean().optional(),
  /** Bei "puzzle" ist die Reihenfolge der Liste die richtige Lösung. */
  choices: z.array(choiceSchema).max(6),
  slider: sliderSchema.optional(),
  /** text: gültige Antworten, die erste wird als Lösung gezeigt */
  accepted: z.array(z.string().max(MAX_TYPED)).max(10).optional(),
  /** pin: richtige Bereiche im Bild */
  pin: z.array(areaSchema).max(20).optional(),
  /** poll: mehrere Antworten erlaubt */
  multiple: z.boolean().optional(),
  /** slide: Text unter der Überschrift */
  body: z.string().max(1000).optional(),
});

export const MAX_QUESTIONS = 300;

export const quizSchema = z.object({
  version: z.literal(1),
  id: z.string().regex(QUIZ_ID),
  title: z.string().max(150),
  description: z.string().max(1000),
  /** Bild hinter allen Fragen auf dem großen Bildschirm */
  background: file.optional(),
  createdAt: z.number(),
  modifiedAt: z.number(),
  questions: z.array(questionSchema).max(MAX_QUESTIONS),
});

const sourceSchema = z.object({ enabled: z.boolean(), key: z.string().regex(/^[\w-]{0,200}$/) });
export const settingsSchema = z.object({ pixabay: sourceSchema, klipy: sourceSchema });

export const joinSchema = z.object({
  pin: z.string().max(12),
  name: z.string().max(100).optional(),
  token: z.string().max(64).optional(),
  avatar: z.string().max(64).optional(),
});

export const answerSchema = z.object({
  questionIndex: z.number().int(),
  value: z.union([z.number(), z.array(z.number().int()).max(6), z.string().max(200), pointSchema]),
});

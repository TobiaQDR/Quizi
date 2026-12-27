import type { z } from 'zod';
import type { areaSchema, choiceSchema, mediaSchema, questionSchema, quizSchema, settingsSchema, sliderSchema } from './schema.ts';

export type Quiz = z.infer<typeof quizSchema>;
export type Question = z.infer<typeof questionSchema>;
export type QuestionType = Question['type'];
export type Choice = z.infer<typeof choiceSchema>;
export type Media = z.infer<typeof mediaSchema>;

/** Bildersuche und GIF-Suche, jeweils mit eigenem Schlüssel */
export type Settings = z.infer<typeof settingsSchema>;
export type SearchSource = keyof Settings;
export interface FoundImage {
  id: string;
  /** Kleine Fassung für die Trefferliste */
  preview: string;
  url: string;
  width: number;
  height: number;
  title: string;
}
export interface SearchPage { items: FoundImage[]; more: boolean }

/** Wie ein Medium angezeigt wird. `fileUrl` macht aus einem Dateinamen eine Adresse. */
export function mediaView(media: Media | undefined, fileUrl: (file: string) => string): MediaView | undefined {
  if (!media || media.kind === 'youtube') return media;
  if (media.kind === 'gif') return { kind: 'image', url: media.url };
  return { kind: media.kind, url: fileUrl(media.file) };
}
export type Slider = z.infer<typeof sliderSchema>;
export type Area = z.infer<typeof areaSchema>;
export interface Point { x: number; y: number }

export const TIME_LIMITS = [5, 10, 20, 30, 60, 90, 120, 240];
export const MAX_CHOICES = 6;
/** Längste Antwort beim Eintippen */
export const MAX_TYPED = 60;
/** Längste Eingabe für die Wortwolke */
export const MAX_WORD = 25;

export const TYPE_NAMES: Record<QuestionType, string> = {
  quiz: 'Single Choice',
  multi: 'Multiple Choice',
  truefalse: 'Wahr oder falsch',
  puzzle: 'Reihenfolge',
  slider: 'Schätzfrage',
  text: 'Antwort eintippen',
  pin: 'Pin setzen',
  poll: 'Umfrage',
  cloud: 'Wortwolke',
  slide: 'Info-Folie',
};

export interface QuizSummary {
  id: string;
  title: string;
  description: string;
  modifiedAt: number;
  questionCount: number;
  problemCount: number;
  cover?: string;
}

const isFilled = (c: Choice) => !!c.text.trim() || !!c.image;

const hasChoices = (type: QuestionType) => type === 'quiz' || type === 'multi' || type === 'truefalse' || type === 'puzzle' || type === 'poll';

/** Umfrage, Wortwolke und Folie kennen kein Richtig oder Falsch. */
export const isScored = (type: QuestionType) => type !== 'poll' && type !== 'cloud' && type !== 'slide';

/** So wird die Frage gespielt: Leere Antwortfelder zählen nicht, Reste anderer Fragetypen auch nicht. */
export function playable(q: Question): Question {
  const filled = q.choices.filter(isFilled);
  return {
    ...q,
    points: isScored(q.type) ? q.points : 0,
    choices: !hasChoices(q.type) ? [] : q.type === 'truefalse' ? q.choices : q.type === 'poll' ? filled.map((c) => ({ ...c, correct: false })) : filled,
    multiple: q.type === 'poll' ? q.multiple : undefined,
    accepted: q.type === 'text' ? (q.accepted ?? []).map((t) => t.trim()).filter(Boolean) : undefined,
    pin: q.type === 'pin' ? q.pin : undefined,
    body: q.type === 'slide' ? q.body : undefined,
    mediaFirst: q.type === 'slide' ? undefined : q.mediaFirst,
  };
}

/** Liefert verständliche Gründe, warum eine Frage noch nicht spielbar ist. */
export function questionProblems(raw: Question): string[] {
  const q = playable(raw);
  const out: string[] = [];
  if (q.type === 'slide') return q.text.trim() || q.body?.trim() || q.media || q.audio ? [] : ['Folie ist leer'];
  if (!q.text.trim()) out.push('Frage fehlt');
  if (q.type === 'slider') {
    const s = q.slider;
    if (!s) out.push('Skala fehlt');
    else {
      if (s.max <= s.min) out.push('Maximum muss größer als Minimum sein');
      if (s.step <= 0 || s.step > s.max - s.min) out.push('Schrittweite passt nicht zur Skala');
      if (s.correct < s.min || s.correct > s.max) out.push('Lösung liegt außerhalb der Skala');
      if (s.tolerance < 0) out.push('Toleranz darf nicht negativ sein');
    }
    return out;
  }
  if (q.type === 'text') {
    if (!q.accepted?.length) out.push('Richtige Antwort fehlt');
    return out;
  }
  if (q.type === 'pin') {
    if (q.media?.kind !== 'image' && q.media?.kind !== 'gif') out.push('Bild fehlt');
    else if (!q.pin?.length) out.push('Richtigen Bereich im Bild markieren');
    return out;
  }
  if (q.type === 'cloud') return out;
  if (q.choices.length < 2) out.push('Mindestens zwei Antworten nötig');
  if (!q.choices.every(isFilled)) out.push('Eine Antwort ist leer');
  if (q.type !== 'puzzle' && q.type !== 'poll' && !q.choices.some((c) => c.correct)) out.push('Richtige Antwort markieren');
  return out;
}

/** Folien zählen nicht als Fragen. */
export const questionCount = (quiz: Quiz) => quiz.questions.filter((q) => q.type !== 'slide').length;

export function quizProblems(quiz: Quiz): string[] {
  if (questionCount(quiz) === 0) return ['Noch keine Fragen'];
  return quiz.questions.flatMap((q, i) => questionProblems(q).map((p) => `Frage ${i + 1}: ${p}`));
}

// ---------- Verbindung ----------

export interface TunnelState {
  status: 'off' | 'starting' | 'ready' | 'error';
  url?: string;
  message?: string;
}

export interface ConnectionState {
  tunnel: TunnelState;
  lan: { enabled: boolean; url?: string; message?: string };
}

// ---------- Spiel ----------

/** media: Bild, Video oder Audio läuft allein, bevor die Frage kommt. slide: Folie ohne Frage. */
export type Phase = 'lobby' | 'slide' | 'media' | 'intro' | 'answering' | 'reveal' | 'leaderboard' | 'podium';
/** classic: Handy zeigt nur Farbflächen. full: Handy zeigt Frage, Antworten und Medien. */
export type DisplayMode = 'classic' | 'full';

/** Umfang der Statistik nach der Siegerehrung. Bei „Ohne“ bleiben auch die Handys ohne Werte. */
export const RECAP_NAMES = { none: 'Ohne', small: 'Klein', medium: 'Mittel', large: 'Groß' };
export type RecapSize = keyof typeof RECAP_NAMES;
export const recapSize = (value: unknown): RecapSize => (typeof value === 'string' && Object.hasOwn(RECAP_NAMES, value) ? (value as RecapSize) : 'small');

export type MediaView =
  | { kind: 'image' | 'video'; url: string }
  | { kind: 'youtube'; videoId: string; start?: number; end?: number };

export interface ChoiceView {
  text?: string;
  image?: string;
}

export interface QuestionView {
  type: QuestionType;
  points: 0 | 1 | 2;
  timeLimit: number;
  text?: string;
  media?: MediaView;
  audio?: string;
  /** Text einer Folie */
  body?: string;
  /** Medien liefen schon vor der Frage und starten nicht noch einmal von selbst. */
  mediaFirst?: boolean;
  choices: ChoiceView[];
  /** Umfrage mit mehreren Antworten */
  multiple?: boolean;
  slider?: Pick<Slider, 'min' | 'max' | 'step' | 'unit'>;
}

export interface Reveal {
  /** Richtige Antworten in Anzeigereihenfolge; bei Puzzle die Anzeige-Indizes in richtiger Reihenfolge. */
  correct: number[];
  /** Wie oft jede Antwort gewählt wurde (Quiz, Wahr/Falsch, Umfrage). */
  counts: number[];
  correctPlayers: number;
  slider?: { correct: number; tolerance: number; answers: number[] };
  text?: { solution: string; correct: number; wrong: { text: string; count: number }[] };
  /** Wortwolke, Häufiges zuerst */
  words?: { text: string; count: number }[];
  pin?: { areas: Area[]; answers: (Point & { avatar: string; correct: boolean })[] };
}

/** Eigene Werte einer Person. Das Handy bekommt sie erst zum Podest. */
export interface PlayerStats {
  /** Gestellte Fragen, auch Umfragen und Wortwolken */
  asked: number;
  answered: number;
  /** Gestellte Fragen mit Richtig oder Falsch */
  scored: number;
  correct: number;
  wrong: number;
  bestStreak: number;
  /** Längste Serie ohne richtige Antwort */
  worstStreak: number;
  averageMs?: number;
  /** Streuung der Antwortzeiten, ab drei Antworten */
  spreadMs?: number;
  /** Meiste Punkte mit einer Frage */
  bestGain?: { points: number; question: string };
  /** Schnellste falsche Antwort */
  hasty?: { ms: number; question: string };
  /** Schnellste richtige Antwort */
  fastest?: { ms: number; question: string };
  /** Antwort mit der geringsten Restzeit */
  closest?: { ms: number; question: string };
}

export interface GameStats {
  answers: number;
  averageMs?: number;
  totalMs: number;
  players: (PlayerStats & {
    id: string;
    /** Plätze zwischen dem schlechtesten Stand und dem Ende */
    climbed: number;
    /** Plätze zwischen dem besten Stand und dem Ende */
    dropped: number;
    /** Punktestand nach jeder gewerteten Frage */
    scores: number[];
    /** Punkte aus der ersten und der zweiten Hälfte der gewerteten Fragen */
    firstHalf: number;
    secondHalf: number;
    /** Nach so vielen Fragen auf Platz 1 und auf Platz 2 */
    ledFor: number;
    secondFor: number;
    /** Fragen, die sonst niemand richtig hatte */
    alone: { count: number; question?: string };
    /** Einzelauswahlen, bei denen die Mehrheit etwas anderes wählte */
    against: number;
    /** Durchschnittliche Abweichung bei Schätzfragen in Prozent der Skala */
    estimate?: number;
  })[];
  /** Nur gewertete Fragen */
  questions: { number: number; text: string; players: number; correct: number }[];
  leadChanges: number;
  /** Die zwei, die am häufigsten gleich geantwortet haben */
  twins?: { ids: [string, string]; same: number; of: number };
  /** Falsche Antwort, auf die der größte Anteil hereinfiel */
  mistake?: { question: string; answer: string; count: number; of: number };
  /** Frage, bei der im Schnitt am längsten überlegt wurde */
  slowest?: { question: string; ms: number };
  specialists: { type: QuestionType; id: string; correct: number; of: number }[];
}

export interface HostPlayer {
  id: string;
  name: string;
  /** Name aus avatars.ts oder Adresse eines eigenen Bildes. */
  avatar: string;
  score: number;
  rank: number;
  /** Rang vor der letzten Frage. */
  previousRank: number;
  gained: number;
  streak: number;
  connected: boolean;
}

export interface HostState {
  gameId: string;
  quizId: string;
  quizTitle: string;
  background?: string;
  pin: string;
  mode: DisplayMode;
  recap: RecapSize;
  locked: boolean;
  phase: Phase;
  questionIndex: number;
  /** Nummer ohne Folien. Fehlt vor der ersten Frage und auf Folien. */
  questionNumber?: number;
  questionCount: number;
  remainingMs?: number;
  durationMs?: number;
  answeredCount: number;
  /** Lesezeit ist um, aber einige Handys laden noch Bilder. */
  waitingForMedia: boolean;
  players: HostPlayer[];
  question?: QuestionView;
  reveal?: Reveal;
  /** Erst beim Podest */
  stats?: GameStats;
}

export interface PlayerResult {
  answered: boolean;
  correct: boolean;
  /** Mehrfachauswahl: nichts Falsches, aber nicht alles gefunden. */
  points: number;
  streak: number;
  solution: string[];
  ahead?: { name: string; points: number };
}

export interface PlayerState {
  gameId: string;
  name: string;
  avatar: string;
  phase: Phase;
  mode: DisplayMode;
  score: number;
  /** Fehlt nach der letzten Frage, damit das Podest spannend bleibt. */
  rank?: number;
  playerCount: number;
  questionIndex: number;
  questionNumber?: number;
  questionCount: number;
  remainingMs?: number;
  durationMs?: number;
  answered: boolean;
  question?: QuestionView;
  /** Medien, die das Handy während der Lesezeit vorladen soll. */
  preload?: string[];
  /** Fehlt, wenn es nichts zu werten gab. */
  result?: PlayerResult;
  /** Erst beim Podest */
  stats?: PlayerStats;
}

export type AnswerValue = number | number[] | string | Point;

export type JoinReply = { ok: true; token: string } | { ok: false; error: string };

export interface PlayerToServer {
  join: (data: { pin: string; name?: string; token?: string; avatar?: string }, reply: (r: JoinReply) => void) => void;
  /** Ein vorausgewähltes Bild nehmen. Eigene Bilder kommen per POST /avatar. */
  avatar: (key: string, reply: (ok: boolean) => void) => void;
  /** Bilder der Frage sind vorgeladen. */
  ready: (questionIndex: number) => void;
  answer: (data: { questionIndex: number; value: AnswerValue }, reply: (ok: boolean) => void) => void;
}
export interface ServerToPlayer {
  state: (s: PlayerState) => void;
  gone: (reason: 'kicked' | 'ended') => void;
  rtt: (reply: () => void) => void;
}

export type HostAction =
  | { type: 'next' | 'skip'; phase: Phase; questionIndex: number }
  | { type: 'kick'; playerId: string }
  | { type: 'lock'; locked: boolean }
  | { type: 'mode'; mode: DisplayMode }
  | { type: 'recap'; recap: RecapSize }
  | { type: 'end' };

export interface HostToServer {
  create: (
    data: { quizId: string; mode: DisplayMode; recap?: RecapSize },
    reply: (r: { ok: true } | { ok: false; error: string }) => void,
  ) => void;
  action: (a: HostAction) => void;
  restartTunnel: () => void;
  setLan: (enabled: boolean) => void;
}
export interface ServerToHost {
  state: (s: HostState | null) => void;
  connection: (c: ConnectionState) => void;
}

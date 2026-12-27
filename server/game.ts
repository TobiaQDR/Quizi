import { randomInt, randomUUID } from 'node:crypto';
import { AVATARS, randomAvatar } from '../shared/avatars.ts';
import {
  isScored,
  MAX_TYPED,
  MAX_WORD,
  mediaView,
  playable,
  questionCount,
  type AnswerValue,
  type DisplayMode,
  type HostPlayer,
  type HostState,
  type Phase,
  type PlayerState,
  type GameStats,
  type Question,
  type QuestionView,
  type Quiz,
  type RecapSize,
  type Reveal,
} from '../shared/types.ts';
import { fold, scoreAnswer, type Score } from './scoring.ts';
import { gameStats, playerStats, type Round } from './stats.ts';

export const INTRO_MS = 5000;
/** So lange wartet die Lesezeit höchstens zusätzlich auf Handys, die noch Bilder laden. */
export const MEDIA_WAIT_MS = 10_000;
const IMAGE = /\.(jpg|png|gif|webp|avif)$/;
/** So lange nimmt der Server nach Ablauf noch Antworten an, die unterwegs waren. */
export const GRACE_MS = 300;
const MAX_LATENCY_CREDIT_MS = 250;
/** Wer kurz die Verbindung verliert, soll die Frage nicht vorzeitig beenden. */
const DISCONNECT_WAIT_MS = 4000;
const MAX_PLAYERS = 200;
const MAX_CLOUD = 40;
const MAX_NAME = 20;
const MAX_AVATAR_CHANGES = 100;
const JPEG = Buffer.from([0xff, 0xd8, 0xff]);

interface Player {
  id: string;
  token: string;
  name: string;
  avatar: string;
  avatarChanges: number;
  score: number;
  streak: number;
  sockets: Set<string>;
  rtts: number[];
  /** Index der Frage, deren Bilder geladen sind. */
  readyFor: number;
  answer?: { value: AnswerValue; elapsedMs: number };
  result?: Score & { answered: boolean };
  previousRank: number;
}

export type ChangeScope = 'all' | 'host' | { player: string };

export interface GameHooks {
  onChange(scope: ChangeScope): void;
  onKick(playerId: string): void;
}

function shuffled(length: number): number[] {
  const order = Array.from({ length }, (_, i) => i);
  do {
    for (let i = length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
  } while (length > 1 && order.every((v, i) => v === i));
  return order;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
}

export function cleanName(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Zl}\p{Zp}\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export class Game {
  readonly id = randomUUID();
  readonly pin = String(randomInt(100000, 1000000));
  readonly quiz: Quiz;
  mode: DisplayMode;
  recap: RecapSize = 'small';
  phase: Phase = 'lobby';
  locked = false;
  /** Nach einem Tunnel-Neustart oder Wechsel ins WLAN kennt der Browser den Schlüssel nicht mehr: Name genügt dann. */
  allowReclaim = false;

  private readonly hooks: GameHooks;
  private readonly players = new Map<string, Player>();
  private readonly rounds: Round[] = [];
  private stats?: GameStats;
  private index = -1;
  private phaseStart = 0;
  private phaseDuration = 0;
  private timer?: NodeJS.Timeout;
  private waitingForMedia = false;
  /** Anzeigereihenfolge → ursprünglicher Index (nur Puzzle gemischt). */
  private order: number[] = [];
  /** Zufallsschlüssel → Mediendatei der laufenden Frage. */
  private tokens = new Map<string, string>();
  private tokenOf = new Map<string, string>();
  /** Eigene Spielerbilder. Sie liegen nur im Speicher und verschwinden mit dem Spiel. */
  private readonly pictures = new Map<string, Buffer>();

  constructor(quiz: Quiz, mode: DisplayMode, hooks: GameHooks) {
    this.quiz = structuredClone({ ...quiz, questions: quiz.questions.map(playable) });
    this.mode = mode;
    this.hooks = hooks;
  }

  // ---------- Spieler ----------

  join(input: { name?: string; token?: string; avatar?: string }, socketId: string):
    | { ok: true; playerId: string; token: string }
    | { ok: false; error: string } {
    if (input.token) {
      for (const p of this.players.values()) {
        if (p.token === input.token) return this.attach(p, socketId);
      }
    }
    const name = cleanName(input.name ?? '');
    if (!name) return { ok: false, error: 'Bitte gib einen Namen ein.' };
    if ([...name].length > MAX_NAME) return { ok: false, error: `Der Name darf höchstens ${MAX_NAME} Zeichen haben.` };

    const same = [...this.players.values()].find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (same) {
      if (this.allowReclaim && same.sockets.size === 0) return this.attach(same, socketId);
      return { ok: false, error: 'Dieser Name ist schon vergeben.' };
    }
    if (this.locked) return { ok: false, error: 'Das Spiel ist gesperrt. Frag die Spielleitung.' };
    if (this.phase === 'podium') return { ok: false, error: 'Dieses Spiel ist schon zu Ende.' };
    if (this.players.size >= MAX_PLAYERS) return { ok: false, error: 'Das Spiel ist voll.' };

    const player: Player = {
      id: randomUUID(),
      token: randomUUID(),
      name,
      avatar: input.avatar && Object.hasOwn(AVATARS, input.avatar) ? input.avatar : randomAvatar(),
      avatarChanges: 0,
      score: 0,
      streak: 0,
      sockets: new Set(),
      rtts: [],
      readyFor: -1,
      previousRank: this.players.size + 1,
    };
    this.players.set(player.id, player);
    return this.attach(player, socketId);
  }

  private attach(p: Player, socketId: string) {
    p.sockets.add(socketId);
    this.hooks.onChange('host');
    return { ok: true as const, playerId: p.id, token: p.token };
  }

  leave(playerId: string, socketId: string) {
    const p = this.players.get(playerId);
    if (!p) return;
    p.sockets.delete(socketId);
    this.hooks.onChange('host');
    if (this.phase === 'answering') {
      const question = this.index;
      setTimeout(() => {
        if (this.index === question) this.finishIfAllAnswered();
      }, DISCONNECT_WAIT_MS).unref();
    }
  }

  /** Vorausgewähltes Bild (Name) oder eigenes Bild (JPEG). */
  setAvatar(playerId: string, choice: string | Buffer): boolean {
    const p = this.players.get(playerId);
    if (!p || p.avatarChanges >= MAX_AVATAR_CHANGES) return false;
    if (typeof choice === 'string' ? !Object.hasOwn(AVATARS, choice) : !choice.subarray(0, 3).equals(JPEG)) return false;
    p.avatarChanges++;
    this.pictures.delete(p.avatar);
    if (typeof choice === 'string') p.avatar = choice;
    else {
      p.avatar = `/avatar/${randomUUID()}.jpg`;
      this.pictures.set(p.avatar, choice);
    }
    this.hooks.onChange({ player: playerId });
    this.hooks.onChange('host');
    return true;
  }

  picture(url: string): Buffer | undefined {
    return this.pictures.get(url);
  }

  playerByToken(token: string): string | undefined {
    return [...this.players.values()].find((p) => p.token === token)?.id;
  }

  kick(playerId: string) {
    this.pictures.delete(this.players.get(playerId)?.avatar ?? '');
    if (!this.players.delete(playerId)) return;
    this.stats = undefined;
    this.hooks.onKick(playerId);
    this.hooks.onChange('all');
    this.finishIfAllAnswered();
  }

  setLocked(locked: boolean) {
    this.locked = locked;
    this.hooks.onChange('host');
  }

  setMode(mode: DisplayMode) {
    if (this.phase !== 'lobby') return;
    this.mode = mode;
    this.hooks.onChange('all');
  }

  setRecap(recap: RecapSize) {
    if (this.phase !== 'lobby') return;
    this.recap = recap;
    this.hooks.onChange('host');
  }

  addRtt(playerId: string, ms: number) {
    const p = this.players.get(playerId);
    if (p) p.rtts = [...p.rtts.slice(-4), ms];
  }

  // ---------- Ablauf ----------

  /** phase/questionIndex: was die Spielleitung beim Klick sah. Verhindert Sprünge bei Doppelklicks. */
  next(phase: Phase, questionIndex: number) {
    if (phase !== this.phase || questionIndex !== this.index) return;
    switch (this.phase) {
      case 'lobby':
        if (this.players.size > 0) this.startQuestion(0);
        break;
      case 'media':
        this.startReading();
        break;
      case 'intro':
        this.startAnswering();
        break;
      case 'answering':
        this.finishQuestion();
        break;
      case 'reveal':
        // Ohne Wertung ändert sich die Rangliste nicht. Folgt nichts Gewertetes mehr, würde sie das Podest vorwegnehmen.
        if (isScored(this.question!.type) && this.moreScored()) this.setPhase('leaderboard');
        else this.advance();
        break;
      case 'slide':
        this.advance();
        break;
      case 'leaderboard':
        this.startQuestion(this.index + 1);
        break;
      case 'podium':
        break;
    }
  }

  /** Frage ohne Wertung überspringen. */
  skip(phase: Phase, questionIndex: number) {
    if (phase !== this.phase || questionIndex !== this.index) return;
    if (this.phase !== 'media' && this.phase !== 'intro' && this.phase !== 'answering') return;
    this.advance();
  }

  stop() {
    clearTimeout(this.timer);
    this.tokens.clear();
    this.pictures.clear();
  }

  private advance() {
    if (this.isLast()) this.setPhase('podium');
    else this.startQuestion(this.index + 1);
  }

  private moreScored() {
    return this.quiz.questions.slice(this.index + 1).some((q) => isScored(q.type));
  }

  private isLast() {
    return this.index >= this.quiz.questions.length - 1;
  }

  private setPhase(phase: Phase, durationMs = 0, onEnd?: () => void, graceMs = 0) {
    clearTimeout(this.timer);
    this.waitingForMedia = false;
    this.phase = phase;
    this.phaseStart = performance.now();
    this.phaseDuration = durationMs;
    if (onEnd) this.timer = setTimeout(onEnd, durationMs + graceMs);
    this.hooks.onChange('all');
  }

  private startQuestion(index: number) {
    this.index = index;
    const q = this.question!;
    this.order = q.type === 'puzzle' ? shuffled(q.choices.length) : q.choices.map((_, i) => i);
    this.tokens.clear();
    this.tokenOf.clear();
    // Einen Pin kann nur setzen, wer das Bild auf dem Handy sieht.
    if (this.mode === 'full' || q.type === 'pin') {
      const files = [
        q.media && 'file' in q.media ? q.media.file : undefined,
        q.audio,
        ...q.choices.map((c) => c.image),
      ];
      for (const file of files) {
        if (!file || this.tokenOf.has(file)) continue;
        const token = randomUUID() + file.slice(file.lastIndexOf('.'));
        this.tokens.set(token, file);
        this.tokenOf.set(file, token);
      }
    }
    const ranks = this.ranks();
    for (const p of this.players.values()) {
      p.answer = undefined;
      p.result = undefined;
      p.previousRank = ranks.get(p.id)!;
    }
    if (q.type === 'slide') this.setPhase('slide');
    else if (q.mediaFirst && (q.media || q.audio)) this.setPhase('media');
    else this.startReading();
  }

  private startReading() {
    this.setPhase('intro', INTRO_MS, () => this.endIntro());
  }

  private preload(): string[] {
    const urls = [...this.tokens.keys()].filter((t) => IMAGE.test(t)).map((t) => `/media/${t}`);
    const media = this.question?.media;
    if ((this.mode === 'full' || this.question?.type === 'pin') && media?.kind === 'gif') urls.push(media.url);
    return urls;
  }

  private allReady(): boolean {
    return [...this.players.values()].every((p) => p.sockets.size === 0 || p.readyFor === this.index);
  }

  private endIntro() {
    if (this.preload().length === 0 || this.allReady()) return this.startAnswering();
    this.waitingForMedia = true;
    this.timer = setTimeout(() => this.startAnswering(), MEDIA_WAIT_MS);
    this.hooks.onChange('host');
  }

  ready(playerId: string, questionIndex: number) {
    const p = this.players.get(playerId);
    if (!p || questionIndex !== this.index) return;
    p.readyFor = questionIndex;
    if (this.phase === 'intro' && this.waitingForMedia && this.allReady()) this.startAnswering();
  }

  private startAnswering() {
    this.setPhase('answering', this.question!.timeLimit * 1000, () => this.finishQuestion(), GRACE_MS);
  }

  answer(playerId: string, questionIndex: number, value: AnswerValue): boolean {
    const p = this.players.get(playerId);
    if (!p || this.phase !== 'answering' || questionIndex !== this.index || p.answer) return false;
    const original = this.toOriginal(value);
    if (original === undefined) return false;
    const credit = Math.min(median(p.rtts), MAX_LATENCY_CREDIT_MS);
    const elapsedMs = Math.max(0, performance.now() - this.phaseStart - credit);
    p.answer = { value: original, elapsedMs: Math.min(elapsedMs, this.phaseDuration) };
    this.hooks.onChange({ player: playerId });
    this.hooks.onChange('host');
    this.finishIfAllAnswered();
    return true;
  }

  /** Prüft die Antwort und übersetzt Anzeige-Indizes in ursprüngliche Indizes. */
  private toOriginal(value: AnswerValue): AnswerValue | undefined {
    const q = this.question!;
    const n = q.choices.length;
    const valid = (i: number) => Number.isInteger(i) && i >= 0 && i < n;
    if (q.type === 'slider') {
      const s = q.slider!;
      return typeof value === 'number' && value >= s.min && value <= s.max ? value : undefined;
    }
    if (q.type === 'quiz' || q.type === 'truefalse') {
      return typeof value === 'number' && valid(value) ? value : undefined;
    }
    if (q.type === 'poll' && !q.multiple) return typeof value === 'number' && valid(value) ? value : undefined;
    if (q.type === 'text' || q.type === 'cloud') {
      const text = typeof value === 'string' ? cleanName(value).slice(0, q.type === 'cloud' ? MAX_WORD : MAX_TYPED).trim() : '';
      return text || undefined;
    }
    if (q.type === 'pin') return typeof value === 'object' && !Array.isArray(value) ? value : undefined;
    if (!Array.isArray(value) || value.length === 0 || !value.every(valid)) return undefined;
    if (new Set(value).size !== value.length) return undefined;
    if (q.type === 'puzzle') return value.length === n ? value.map((i) => this.order[i]!) : undefined;
    return value;
  }

  private finishIfAllAnswered() {
    if (this.phase !== 'answering') return;
    const active = [...this.players.values()].filter((p) => p.sockets.size > 0);
    if (active.length > 0 && active.every((p) => p.answer)) this.finishQuestion();
  }

  private finishQuestion() {
    if (this.phase !== 'answering') return;
    const q = this.question!;
    for (const p of isScored(q.type) ? this.players.values() : []) {
      const score = p.answer
        ? scoreAnswer(q, p.answer.value, p.answer.elapsedMs)
        : { correct: false, points: 0 };
      p.result = { ...score, answered: !!p.answer };
      p.score += score.points;
      p.streak = score.correct ? p.streak + 1 : 0;
    }
    this.rounds.push({
      number: this.questionNumber()!,
      text: q.text,
      type: q.type,
      limitMs: this.phaseDuration,
      choices: q.choices.map((c, i) => ({ text: c.text || `Bild ${i + 1}`, correct: c.correct })),
      slider: q.slider,
      plays: new Map([...this.players.values()].map((p) => [p.id, { value: p.answer?.value, elapsedMs: p.answer?.elapsedMs, correct: !!p.result?.correct, score: p.score }])),
    });
    this.setPhase('reveal');
  }

  // ---------- Ansichten ----------

  private get question(): Question | undefined {
    return this.quiz.questions[this.index];
  }

  private questionNumber(): number | undefined {
    if (!this.question || this.question.type === 'slide') return undefined;
    return this.quiz.questions.slice(0, this.index + 1).filter((q) => q.type !== 'slide').length;
  }

  private ranks(): Map<string, number> {
    const all = [...this.players.values()];
    return new Map(all.map((p) => [p.id, 1 + all.filter((o) => o.score > p.score).length]));
  }

  private remaining() {
    if (this.phaseDuration === 0) return {};
    return {
      remainingMs: Math.max(0, this.phaseStart + this.phaseDuration - performance.now()),
      durationMs: this.phaseDuration,
    };
  }

  mediaFile(token: string): string | undefined {
    return this.tokens.get(token);
  }

  private questionView(opts: {
    url: (file: string) => string;
    showContent: boolean;
    showText: boolean;
    showMedia: boolean;
    showChoices: boolean;
  }): QuestionView {
    const q = this.question!;
    // Bei Puzzles braucht auch das klassische Handy die Texte, sonst lässt sich kaum sortieren.
    const choiceText = opts.showText || q.type === 'puzzle';
    return {
      type: q.type,
      points: q.points,
      timeLimit: q.timeLimit,
      text: opts.showText ? q.text : undefined,
      body: opts.showText ? q.body : undefined,
      media: opts.showMedia ? mediaView(q.media, opts.url) : undefined,
      audio: opts.showContent && q.audio ? opts.url(q.audio) : undefined,
      mediaFirst: opts.showContent ? q.mediaFirst : undefined,
      multiple: q.multiple,
      choices: opts.showChoices
        ? this.order.map((i) => {
            const c = q.choices[i]!;
            return {
              text: choiceText ? c.text : undefined,
              image: opts.showContent && c.image ? opts.url(c.image) : undefined,
            };
          })
        : [],
      slider:
        q.slider && q.type === 'slider' && opts.showChoices
          ? { min: q.slider.min, max: q.slider.max, step: q.slider.step, unit: q.slider.unit }
          : undefined,
    };
  }

  private reveal(): Reveal {
    const q = this.question!;
    const players = [...this.players.values()];
    const correctPlayers = players.filter((p) => p.result?.correct).length;
    if (q.type === 'slider') {
      const s = q.slider!;
      const answers = players.flatMap((p) => (typeof p.answer?.value === 'number' ? [p.answer.value] : []));
      return { correct: [], counts: [], correctPlayers, slider: { correct: s.correct, tolerance: s.tolerance, answers } };
    }
    if (q.type === 'puzzle') {
      return { correct: q.choices.map((_, i) => this.order.indexOf(i)), counts: [], correctPlayers };
    }
    if (q.type === 'text') {
      const wrong = new Map<string, { text: string; count: number }>();
      for (const p of players) {
        if (typeof p.answer?.value !== 'string' || p.result?.correct) continue;
        const key = p.answer.value.toLowerCase();
        const same = wrong.get(key);
        if (same) same.count++;
        else wrong.set(key, { text: p.answer.value, count: 1 });
      }
      return { correct: [], counts: [], correctPlayers, text: { solution: q.accepted![0]!, correct: correctPlayers, wrong: [...wrong.values()].sort((a, b) => b.count - a.count).slice(0, 12) } };
    }
    if (q.type === 'cloud') {
      const words = new Map<string, { text: string; count: number }>();
      for (const p of players) {
        if (typeof p.answer?.value !== 'string') continue;
        // Emojis bleiben beim Vereinheitlichen nicht übrig, sie zählen so, wie sie sind.
        const key = fold(p.answer.value) || p.answer.value;
        const same = words.get(key);
        if (same) same.count++;
        else words.set(key, { text: p.answer.value, count: 1 });
      }
      return { correct: [], counts: [], correctPlayers, words: [...words.values()].sort((a, b) => b.count - a.count).slice(0, MAX_CLOUD) };
    }
    if (q.type === 'pin') {
      const answers = players.flatMap((p) => {
        const at = p.answer?.value;
        return typeof at === 'object' && !Array.isArray(at) ? [{ ...at, avatar: p.avatar, correct: !!p.result?.correct }] : [];
      });
      return { correct: [], counts: [], correctPlayers, pin: { areas: q.pin!, answers } };
    }
    return {
      correct: q.choices.flatMap((c, i) => (c.correct ? [i] : [])),
      counts: q.choices.map((_, i) => players.filter((p) => p.answer && ([p.answer.value].flat() as unknown[]).includes(i)).length),
      correctPlayers,
    };
  }

  private solution(): string[] {
    const q = this.question!;
    if (q.type === 'slider') return [`${q.slider!.correct.toLocaleString('de-DE')} ${q.slider!.unit}`.trim()];
    if (q.type === 'text') return [q.accepted![0]!];
    const list = q.type === 'puzzle' ? q.choices : q.choices.filter((c) => c.correct);
    return list.map((c) => c.text || `Bild ${q.choices.indexOf(c) + 1}`);
  }

  hostState(): HostState {
    const ranks = this.ranks();
    const showQuestion = this.phase === 'slide' || this.phase === 'media' || this.phase === 'intro' || this.phase === 'answering' || this.phase === 'reveal';
    const players: HostPlayer[] = [...this.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      score: p.score,
      rank: ranks.get(p.id)!,
      previousRank: p.previousRank,
      gained: p.result?.points ?? 0,
      streak: p.streak,
      connected: p.sockets.size > 0,
    }));
    if (this.phase !== 'lobby') players.sort((a, b) => b.score - a.score);
    return {
      gameId: this.id,
      quizId: this.quiz.id,
      quizTitle: this.quiz.title,
      background: this.quiz.background && `/api/quizzes/${this.quiz.id}/media/${this.quiz.background}`,
      pin: this.pin,
      mode: this.mode,
      recap: this.recap,
      locked: this.locked,
      phase: this.phase,
      questionIndex: this.index,
      questionNumber: this.questionNumber(),
      questionCount: questionCount(this.quiz),
      ...this.remaining(),
      waitingForMedia: this.waitingForMedia,
      answeredCount: [...this.players.values()].filter((p) => p.answer).length,
      players,
      question: showQuestion
        ? this.questionView({
            url: (f) => `/api/quizzes/${this.quiz.id}/media/${f}`,
            showContent: true,
            showText: true,
            showMedia: true,
            showChoices: true,
          })
        : undefined,
      reveal: this.phase === 'reveal' ? this.reveal() : undefined,
      stats: this.phase === 'podium' && this.recap !== 'none' ? (this.stats ??= gameStats(this.rounds, [...this.players.keys()])) : undefined,
    };
  }

  playerState(playerId: string): PlayerState | undefined {
    const p = this.players.get(playerId);
    if (!p) return undefined;
    const rank = this.ranks().get(p.id)!;
    const full = this.mode === 'full';
    const url = (file: string) => `/media/${this.tokenOf.get(file)}`;
    const asking = this.phase === 'slide' || this.phase === 'media' || this.phase === 'intro' || this.phase === 'answering';
    const scored = this.phase === 'reveal' || this.phase === 'leaderboard';
    // Nach der letzten Wertung verrät erst das Podest den Rang.
    const decided = this.phase === 'reveal' || (!!this.question && !isScored(this.question.type));
    const secret = decided && this.phase !== 'podium' && !this.moreScored();
    const pin = this.question?.type === 'pin';
    const ahead = [...this.players.values()]
      .filter((o) => o.score > p.score)
      .sort((a, b) => a.score - b.score)[0];
    return {
      gameId: this.id,
      name: p.name,
      avatar: p.avatar,
      phase: this.phase,
      mode: this.mode,
      score: p.score,
      rank: secret ? undefined : rank,
      playerCount: this.players.size,
      questionIndex: this.index,
      questionNumber: this.questionNumber(),
      questionCount: questionCount(this.quiz),
      ...this.remaining(),
      answered: !!p.answer,
      question: asking
        ? this.questionView({ url, showContent: full, showText: full && this.phase !== 'media', showMedia: full || (pin && this.phase === 'answering'), showChoices: this.phase === 'answering' })
        : undefined,
      preload: this.phase === 'intro' && (full || pin) ? this.preload() : undefined,
      result:
        scored && p.result
          ? {
              ...p.result,
              streak: p.streak,
              solution: this.solution(),
              ahead: ahead && !secret ? { name: ahead.name, points: ahead.score - p.score } : undefined,
            }
          : undefined,
      stats: this.phase === 'podium' && this.recap !== 'none' ? playerStats(this.rounds, p.id) : undefined,
    };
  }
}

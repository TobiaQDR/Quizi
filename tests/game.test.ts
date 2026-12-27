import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game, GRACE_MS, INTRO_MS, MEDIA_WAIT_MS } from '../server/game.ts';
import type { DisplayMode, Question, Quiz } from '../shared/types.ts';

const c = (text: string, correct = false) => ({ text, correct });
const image = '00000000-0000-4000-8000-000000000001.jpg';
const q = (over: Partial<Question>): Question => ({
  id: 'x', type: 'quiz', text: 'GEHEIMFRAGE', timeLimit: 10, points: 1, choices: [c('A'), c('B', true)], ...over,
});
const makeQuiz = (questions: Question[]): Quiz => ({
  version: 1, id: '00000000-0000-4000-8000-000000000000', title: 'T', description: '', createdAt: 0, modifiedAt: 0, questions,
});
function setup(questions: Question[], mode: DisplayMode = 'classic', names = ['Ada', 'Ben']) {
  const kicked: string[] = [];
  const game = new Game(makeQuiz(questions), mode, { onChange() {}, onKick: (id) => kicked.push(id) });
  const ids = names.map((name) => {
    const r = game.join({ name }, `s-${name}`);
    if (!r.ok) throw new Error(r.error);
    return r;
  });
  const next = () => game.next(game.phase, game.hostState().questionIndex);
  return { game, ids, next, kicked };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('Ablauf', () => {
  it('spielt bis zum Podest und zählt Punkte und Serie', () => {
    const { game, ids, next } = setup([q({}), q({})]);
    next();
    expect(game.phase).toBe('intro');
    vi.advanceTimersByTime(INTRO_MS);
    expect(game.phase).toBe('answering');
    vi.advanceTimersByTime(5000);
    expect(game.answer(ids[0]!.playerId, 0, 1)).toBe(true);
    expect(game.answer(ids[0]!.playerId, 0, 0)).toBe(false);
    expect(game.phase).toBe('answering');
    game.answer(ids[1]!.playerId, 0, 0);
    expect(game.phase).toBe('reveal');
    expect(game.hostState().reveal).toMatchObject({ correct: [1], counts: [1, 1], correctPlayers: 1 });
    expect(game.playerState(ids[0]!.playerId)).toMatchObject({ score: 750, rank: 1, result: { correct: true, streak: 1 } });
    expect(game.playerState(ids[1]!.playerId)).toMatchObject({ rank: 2, result: { solution: ['B'], ahead: { name: 'Ada', points: 750 } } });
    next();
    expect(game.phase).toBe('leaderboard');
    next();
    next();
    vi.advanceTimersByTime(10_000 + GRACE_MS);
    expect(game.phase).toBe('reveal');
    expect(game.playerState(ids[0]!.playerId)).toMatchObject({ score: 750, result: { answered: false, streak: 0 } });
    expect(game.hostState().stats).toBeUndefined();
    expect(game.playerState(ids[0]!.playerId)!.stats).toBeUndefined();
    next();
    expect(game.phase).toBe('podium');
    expect(game.hostState().stats).toMatchObject({ answers: 2, questions: [{ correct: 1 }, { correct: 0 }] });
    expect(game.playerState(ids[0]!.playerId)!.stats).toMatchObject({ asked: 2, answered: 1, correct: 1, averageMs: 5000 });
  });

  it('lässt ohne Statistik auch die Handys ohne Werte', () => {
    const { game, ids, next } = setup([q({})]);
    game.setRecap('none');
    next(); next();
    game.setRecap('large');
    game.answer(ids[0]!.playerId, 0, 1);
    next(); next();
    expect(game.phase).toBe('podium');
    expect(game.hostState()).toMatchObject({ recap: 'none', stats: undefined });
    expect(game.playerState(ids[0]!.playerId)!.stats).toBeUndefined();
  });

  it('ignoriert Doppelklicks und startet nicht ohne Spieler', () => {
    const { game } = setup([q({}), q({})]);
    game.next('lobby', -1);
    game.next('lobby', -1);
    expect(game.phase).toBe('intro');
    const empty = setup([q({})], 'classic', []);
    empty.next();
    expect(empty.game.phase).toBe('lobby');
  });

  it('überspringt ohne Wertung', () => {
    const { game, ids, next } = setup([q({}), q({})]);
    next(); next();
    game.answer(ids[0]!.playerId, 0, 1);
    game.skip('answering', 0);
    expect(game.hostState()).toMatchObject({ phase: 'intro', questionIndex: 1 });
    expect(game.playerState(ids[0]!.playerId)!.score).toBe(0);
  });

  it('gleicht Leitungsverzögerung aus, höchstens 250 ms', () => {
    const { game, ids, next } = setup([q({})]);
    game.addRtt(ids[0]!.playerId, 200);
    game.addRtt(ids[1]!.playerId, 9000);
    next(); next();
    vi.advanceTimersByTime(2000);
    game.answer(ids[0]!.playerId, 0, 1);
    game.answer(ids[1]!.playerId, 0, 1);
    expect(game.playerState(ids[0]!.playerId)!.score).toBe(910);
    expect(game.playerState(ids[1]!.playerId)!.score).toBe(913);
  });

  it('wartet auf Bilder, aber nicht ewig', () => {
    const { game, ids, next } = setup([q({ media: { kind: 'image', file: image } })], 'full');
    next();
    game.ready(ids[0]!.playerId, 0);
    vi.advanceTimersByTime(INTRO_MS);
    expect(game.hostState()).toMatchObject({ phase: 'intro', waitingForMedia: true });
    game.ready(ids[1]!.playerId, 0);
    expect(game.phase).toBe('answering');

    const slow = setup([q({ media: { kind: 'image', file: image } })], 'full');
    slow.next();
    vi.advanceTimersByTime(INTRO_MS + MEDIA_WAIT_MS);
    expect(slow.game.phase).toBe('answering');
  });
});

describe('Reihenfolge und Schätzfrage', () => {
  it('mischt die Anzeige und wertet die richtige Reihenfolge', () => {
    const { game, ids, next } = setup([q({ type: 'puzzle', choices: ['1', '2', '3', '4'].map((t) => c(t)) })]);
    next(); next();
    const shown = game.playerState(ids[0]!.playerId)!.question!.choices.map((x) => x.text);
    expect(shown).not.toEqual(['1', '2', '3', '4']);
    game.answer(ids[0]!.playerId, 0, ['1', '2', '3', '4'].map((t) => shown.indexOf(t)));
    game.answer(ids[1]!.playerId, 0, [3, 2, 1, 0].map((i) => shown.indexOf(String(i + 1))));
    expect(game.playerState(ids[0]!.playerId)!.score).toBe(1000);
    expect(game.playerState(ids[1]!.playerId)!.score).toBe(0);
    expect(game.hostState().reveal!.correct.map((i) => shown[i])).toEqual(['1', '2', '3', '4']);
  });

  it('lehnt ungültige Antworten ab', () => {
    const { game, ids, next } = setup([q({ type: 'multi', choices: [c('A', true), c('B', true)] }), q({ type: 'slider', choices: [], slider: { min: 0, max: 10, step: 1, correct: 5, tolerance: 1, unit: '' } })]);
    const id = ids[0]!.playerId;
    next(); next();
    for (const bad of [[0, 0], [2], [-1], [0.5], [], 1]) expect(game.answer(id, 0, bad)).toBe(false);
    next(); next(); next(); next();
    for (const bad of [-1, 11, NaN, [1]]) expect(game.answer(id, 1, bad)).toBe(false);
    expect(game.answer(id, 1, 5)).toBe(true);
  });
});

describe('Nichts verraten', () => {
  it('klassisch: kein Fragetext auf dem Handy', () => {
    const { game, ids, next } = setup([q({ media: { kind: 'image', file: image } })]);
    next(); next();
    const text = JSON.stringify(game.playerState(ids[0]!.playerId));
    expect(text).not.toContain('GEHEIMFRAGE');
    expect(text).not.toContain('media');
  });
  it('voll: Antworten erst mit dem Countdown, Lösung erst danach', () => {
    const { game, ids, next } = setup([q({ media: { kind: 'image', file: image } })], 'full');
    next();
    const intro = game.playerState(ids[0]!.playerId)!;
    expect(intro.question).toMatchObject({ text: 'GEHEIMFRAGE', choices: [] });
    const token = intro.preload![0]!.split('/').pop()!;
    expect(game.mediaFile(token)).toBe(image);
    expect(game.mediaFile(image)).toBeUndefined();
    next();
    expect(JSON.stringify(game.playerState(ids[0]!.playerId))).not.toMatch(/correct|solution/);
  });
});

describe('Spieler', () => {
  it('prüft Namen und Sperre', () => {
    const { game } = setup([q({})]);
    expect(game.join({ name: ' ada ' }, 'x').ok).toBe(false);
    expect(game.join({ name: '\u200B ' }, 'x').ok).toBe(false);
    expect(game.join({ name: 'x'.repeat(21) }, 'x').ok).toBe(false);
    game.setLocked(true);
    expect(game.join({ name: 'Cem' }, 'x').ok).toBe(false);
  });

  it('kehrt mit Schlüssel zurück; mit Namen nur nach Tunnel-Neustart', () => {
    const { game, ids } = setup([q({})]);
    game.leave(ids[0]!.playerId, 's-Ada');
    expect(game.join({ name: 'Ada' }, 'neu').ok).toBe(false);
    game.setLocked(true);
    expect(game.join({ token: ids[0]!.token }, 'neu')).toMatchObject({ ok: true, playerId: ids[0]!.playerId });
    game.allowReclaim = true;
    expect(game.join({ name: 'Ada' }, 'dieb').ok).toBe(false);
    game.leave(ids[0]!.playerId, 'neu');
    expect(game.join({ name: 'Ada' }, 'neu2')).toMatchObject({ ok: true, playerId: ids[0]!.playerId });
  });

  it('beendet die Frage, wenn nur noch Getrennte fehlen, und entfernt Spieler', () => {
    const { game, ids, next, kicked } = setup([q({})], 'classic', ['Ada', 'Ben', 'Cem']);
    next(); next();
    game.answer(ids[0]!.playerId, 0, 1);
    game.leave(ids[1]!.playerId, 's-Ben');
    game.kick(ids[2]!.playerId);
    expect(kicked).toEqual([ids[2]!.playerId]);
    expect(game.phase).toBe('reveal');
  });
});
describe('Spielerbilder', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

  it('nimmt nur bekannte Namen und echte JPEGs', () => {
    const { game, ids } = setup([q({})]);
    const id = ids[0]!.playerId;
    expect(game.setAvatar(id, 'fox')).toBe(true);
    for (const wrong of ['toString', '/avatar/x.jpg', '']) expect(game.setAvatar(id, wrong)).toBe(false);
    expect(game.setAvatar(id, Buffer.from('<svg>'))).toBe(false);
    expect(game.playerState(id)!.avatar).toBe('fox');
    expect(game.setAvatar('fremd', 'fox')).toBe(false);
  });

  it('behält eigene Bilder nur, solange sie gebraucht werden', () => {
    const { game, ids } = setup([q({})]);
    const id = ids[0]!.playerId;
    const upload = () => {
      expect(game.setAvatar(id, jpeg)).toBe(true);
      return game.playerState(id)!.avatar;
    };
    const first = upload();
    expect(game.picture(first)).toEqual(jpeg);
    const second = upload();
    expect(game.picture(first)).toBeUndefined();
    game.kick(id);
    expect(game.picture(second)).toBeUndefined();
    game.setAvatar(ids[1]!.playerId, jpeg);
    const third = game.playerState(ids[1]!.playerId)!.avatar;
    game.stop();
    expect(game.picture(third)).toBeUndefined();
  });
});

describe('Medien vor der Frage', () => {
  const video = { kind: 'youtube', videoId: 'dQw4w9WgXcQ' } as const;

  it('zeigt erst das Video und verrät dabei die Frage nicht', () => {
    const { game, ids, next } = setup([q({ media: video, mediaFirst: true })], 'full');
    const id = ids[0]!.playerId;
    next();
    expect(game.phase).toBe('media');
    expect(game.playerState(id)!.question!.media).toEqual(video);
    expect(JSON.stringify(game.playerState(id))).not.toMatch(/GEHEIMFRAGE|"A"/);
    vi.advanceTimersByTime(600_000);
    expect(game.phase).toBe('media');
    next();
    expect(game.phase).toBe('intro');
    expect(game.playerState(id)!.question!.text).toBe('GEHEIMFRAGE');
    vi.advanceTimersByTime(INTRO_MS);
    expect(game.phase).toBe('answering');
  });

  it('verrät im klassischen Modus auch das Medium nicht und lässt sich überspringen', () => {
    const { game, ids, next } = setup([q({ media: video, mediaFirst: true }), q({ mediaFirst: true })]);
    next();
    expect(JSON.stringify(game.playerState(ids[0]!.playerId))).not.toContain(video.videoId);
    game.skip('media', 0);
    // Ohne Medium gibt es nichts vorab zu zeigen.
    expect(game.hostState()).toMatchObject({ phase: 'intro', questionIndex: 1 });
  });
});

describe('Eintippen, Pin und Folien', () => {
  const map = { kind: 'image', file: image } as const;
  const area = { x: 0.4, y: 0.4, w: 0.2, h: 0.2 };
  const start = (questions: Question[], mode: DisplayMode = 'classic') => {
    const s = setup(questions, mode);
    s.next();
    return s;
  };

  it('verrät eingetippte Lösungen erst bei der Auflösung und fasst falsche zusammen', () => {
    // Auch Reste eines früheren Fragetyps dürfen nicht aufs Handy.
    const { game, ids } = start([q({ type: 'text', accepted: ['GEHEIM', 'Alternative'], choices: [c('GEHEIM', true), c('B')] })], 'full');
    const sent = () => JSON.stringify(game.playerState(ids[0]!.playerId));
    expect(sent()).not.toContain('"GEHEIM"');
    vi.advanceTimersByTime(INTRO_MS + MEDIA_WAIT_MS);
    expect(game.phase).toBe('answering');
    expect(sent()).not.toMatch(/"GEHEIM"|Alternative/);
    expect(game.answer(ids[0]!.playerId, 0, 3)).toBe(false);
    expect(game.answer(ids[0]!.playerId, 0, '  ')).toBe(false);
    game.answer(ids[0]!.playerId, 0, 'geheim!');
    game.answer(ids[1]!.playerId, 0, 'Quatsch');
    expect(game.hostState().reveal).toMatchObject({ correctPlayers: 1, text: { solution: 'GEHEIM', wrong: [{ text: 'Quatsch', count: 1 }] } });
    expect(game.playerState(ids[1]!.playerId)!.result!.solution).toEqual(['GEHEIM']);
  });

  it('schickt das Bild zum Pin auch im klassischen Modus, aber nie den Bereich', () => {
    const { game, ids } = start([q({ type: 'pin', media: map, pin: [area] })]);
    const id = ids[0]!.playerId;
    expect(game.playerState(id)!.preload).toHaveLength(1);
    for (const p of ids) game.ready(p.playerId, 0);
    vi.advanceTimersByTime(INTRO_MS);
    const state = game.playerState(id)!;
    expect(state.question!.media).toMatchObject({ kind: 'image' });
    expect(JSON.stringify(state)).not.toMatch(/GEHEIMFRAGE|0\.4/);
    game.answer(id, 0, { x: 0.5, y: 0.5 });
    game.answer(ids[1]!.playerId, 0, { x: 0.1, y: 0.1 });
    expect(game.hostState().reveal!.pin).toMatchObject({ areas: [area], answers: [{ x: 0.5, correct: true }, { x: 0.1, correct: false }] });
  });

  it('wertet Umfrage und Wortwolke nicht und verrät danach nicht den Rang', () => {
    const poll = q({ type: 'poll', points: 2, choices: [c('A', true), c('B'), c('C')] });
    const { game, ids, next } = start([q({}), poll, q({}), { ...poll, multiple: true }, q({ type: 'cloud' })]);
    const [ada, ben] = ids.map((i) => i.playerId) as [string, string];
    const both = (i: number, a: never, b: never) => {
      vi.advanceTimersByTime(INTRO_MS);
      expect([game.answer(ada, i, a), game.answer(ben, i, b)]).toEqual([true, true]);
      expect(game.phase).toBe('reveal');
    };
    both(0, 1 as never, 0 as never);
    next(); next();
    vi.advanceTimersByTime(INTRO_MS);
    expect(game.answer(ada, 1, [0])).toBe(false);
    both(1, 0 as never, 0 as never);
    expect(game.hostState().reveal).toMatchObject({ correct: [], counts: [2, 0, 0] });
    expect(game.playerState(ada)).toMatchObject({ score: 1000, rank: 1 });
    expect(game.playerState(ada)!.result).toBeUndefined();
    next();
    expect(game.hostState()).toMatchObject({ phase: 'intro', questionIndex: 2 });
    both(2, 1 as never, 0 as never);
    expect(game.playerState(ada)!.result!.streak).toBe(2);
    expect(game.playerState(ada)!.rank).toBeUndefined();
    next();
    expect(game.hostState()).toMatchObject({ phase: 'intro', questionIndex: 3 });
    expect(game.playerState(ada)!.rank).toBeUndefined();
    both(3, [0, 2] as never, [2] as never);
    expect(game.hostState().reveal!.counts).toEqual([1, 0, 2]);
    next();
    both(4, 'Müde ' as never, 'muede!' as never);
    expect(game.hostState().reveal!.words).toEqual([{ text: 'Müde', count: 2 }]);
    expect(game.playerState(ben)!.rank).toBeUndefined();
    next();
    expect(game.phase).toBe('podium');
    expect(game.playerState(ada)).toMatchObject({ rank: 1, score: 2000 });
  });

  it('zählt Folien nicht als Fragen und nimmt das Podest nicht vorweg', () => {
    const slide = q({ type: 'slide', text: 'Runde 1', body: 'Los' });
    const { game, ids, next } = start([slide, q({}), slide]);
    const id = ids[0]!.playerId;
    expect(game.hostState()).toMatchObject({ phase: 'slide', questionCount: 1, question: { text: 'Runde 1', body: 'Los' } });
    expect(game.hostState().questionNumber).toBeUndefined();
    vi.advanceTimersByTime(600_000);
    expect(game.phase).toBe('slide');
    next();
    expect(game.hostState()).toMatchObject({ phase: 'intro', questionNumber: 1 });
    vi.advanceTimersByTime(INTRO_MS);
    game.answer(id, 1, 1);
    game.answer(ids[1]!.playerId, 1, 0);
    expect(game.playerState(id)!.rank).toBeUndefined();
    next();
    expect(game.phase).toBe('slide');
    expect(game.playerState(id)!.rank).toBeUndefined();
    next();
    expect(game.phase).toBe('podium');
    expect(game.playerState(id)!.rank).toBe(1);
  });
});

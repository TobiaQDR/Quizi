import { describe, expect, it, vi } from 'vitest';
import { gameStats, playerStats, type Round } from '../server/stats.ts';
import type { AnswerValue, HostPlayer, QuestionType } from '../shared/types.ts';

// Die Bewegungen im gemeinsamen Baukasten fragen beim Laden den Browser.
vi.stubGlobal('CSS', { supports: () => false });
const { recapPages } = await import('../web/host/recapPages.ts');

type P = [elapsedMs: number | undefined, correct: boolean, score: number];
const round = (number: number, plays: Record<string, P>, type: QuestionType = 'quiz'): Round => ({
  number, type, text: `Frage ${number}`, limitMs: 10_000, choices: [],
  plays: new Map(Object.entries(plays).map(([id, [elapsedMs, correct, score]]) => [id, { elapsedMs, correct, score }])),
});
const host = (id: string, score: number, rank: number): HostPlayer => ({ id, name: id, avatar: 'fox', score, rank, previousRank: rank, gained: 0, streak: 0, connected: true });

const rounds = [
  round(1, { a: [2000, false, 0], b: [4000, true, 800], c: [6000, true, 700] }),
  round(2, { a: [1000, true, 950], b: [undefined, false, 800], c: [8000, true, 1300] }),
  round(3, { a: [3000, false, 950], b: [5000, false, 800], c: [9500, false, 1300] }, 'poll'),
  round(4, { a: [1500, true, 1875], b: [6000, false, 800], c: [7000, false, 1300], d: [500, true, 1000] }),
];

describe('Statistik', () => {
  it('zählt Zeiten, Treffer und die längste Serie, Umfragen unterbrechen sie nicht', () => {
    expect(playerStats(rounds, 'a')).toEqual({
      asked: 4, answered: 4, scored: 3, correct: 2, wrong: 1, bestStreak: 2, worstStreak: 1, averageMs: 1875,
      spreadMs: expect.closeTo(739.5, 1), bestGain: { points: 950, question: 'Frage 2' }, hasty: { ms: 2000, question: 'Frage 1' },
      fastest: { ms: 1000, question: 'Frage 2' }, closest: { ms: 7000, question: 'Frage 3' },
    });
    expect(playerStats(rounds, 'b')).toMatchObject({ asked: 4, answered: 3, correct: 1, wrong: 1, averageMs: 5000 });
  });

  it('wertet Nachzügler nur für Fragen, bei denen sie dabei waren', () => {
    expect(playerStats(rounds, 'd')).toMatchObject({ asked: 1, answered: 1, scored: 1, correct: 1 });
    expect(gameStats(rounds, ['a', 'b', 'c', 'd']).players[3]).toMatchObject({ climbed: 0, dropped: 0 });
  });

  it('misst Auf- und Abstieg', () => {
    const { players, questions, answers } = gameStats(rounds, ['a', 'b', 'c']);
    expect(players.map((p) => [p.climbed, p.dropped])).toEqual([[2, 0], [0, 2], [0, 1]]);
    expect(players[0]!.scores).toEqual([0, 950, 1875]);
    expect(questions.map((q) => q.correct)).toEqual([2, 2, 1]);
    expect(answers).toBe(11);
  });

  it('kommt ohne Fragen aus', () => {
    expect(playerStats([], 'a').averageMs).toBeUndefined();
    expect(recapPages(gameStats([], ['a']), [host('a', 0, 1)], 'large')).toEqual([]);
  });
});

describe('Seiten der Statistik', () => {
  const pages = recapPages(gameStats(rounds, ['a', 'b', 'c']), [host('a', 1875, 1), host('c', 1300, 2), host('b', 800, 3)], 'small');
  const winner = (id: string) => {
    const page = pages.find((p) => p.id === id);
    return page?.kind === 'ranking' ? page.entries.filter((e) => e.place === 1).map((e) => e.player.id) : undefined;
  };
  it('kürt die Richtigen', () => {
    expect(winner('fast')).toEqual(['a']);
    expect(winner('slow')).toEqual(['c']);
    expect(winner('correct')).toEqual(['a', 'c']);
    expect(winner('missed')).toEqual(['b']);
    expect(winner('closest')).toEqual(['c']);
    expect(pages[0]!.id).toBe('overview');
    expect(pages.at(-1)!.id).toBe('table');
  });
  it('lässt Seiten ohne Aussage weg', () => {
    const same = [round(1, { a: [2000, true, 900], b: [2000, true, 900] })];
    expect(recapPages(gameStats(same, ['a', 'b']), [host('a', 900, 1), host('b', 900, 1)], 'small').map((p) => p.id)).toEqual(['overview', 'table']);
    expect(recapPages(gameStats(rounds, ['a']), [host('a', 1875, 1)], 'large').some((p) => p.kind === 'ranking')).toBe(false);
  });
});

describe('Antworten im Vergleich', () => {
  type A = [value: AnswerValue | undefined, correct?: boolean, elapsedMs?: number];
  const scores: Record<string, number> = {};
  const answered = (number: number, type: QuestionType, answers: Record<string, A>, over: Partial<Round> = {}): Round => ({
    number, type, text: `Frage ${number}`, limitMs: 10_000,
    choices: ['Rom', 'Paris', 'Oslo'].map((text, i) => ({ text, correct: i === 0 })),
    plays: new Map(Object.entries(answers).map(([id, [value, correct = false, elapsedMs = 2000]]) => {
      scores[id] = (scores[id] ?? 0) + (correct ? 1000 : 0);
      return [id, { value, correct, elapsedMs: value === undefined ? undefined : elapsedMs, score: scores[id]! }];
    })),
    ...over,
  });
  const slider = { min: 0, max: 200, correct: 100, tolerance: 20, step: 1, unit: '' };
  const game = [
    answered(1, 'quiz', { a: [0, true], b: [1], c: [1, false, 1500], d: [1] }),
    answered(2, 'slider', { a: [120, true], b: [60], c: [98, true], d: [undefined] }, { slider }),
    answered(3, 'text', { a: ['Köln', true], b: ['Bonn'], c: ['bonn!'], d: ['Trier'] }),
    answered(4, 'poll', { a: [2, false, 9000], b: [0, false, 9000], c: [0, false, 9000], d: [0, false, 9000] }),
    answered(5, 'quiz', { a: [1], b: [0, true, 1000], c: [0, true, 4000], d: [0, true, 3000] }),
  ];
  const ids = ['a', 'b', 'c', 'd'];
  const stats = gameStats(game, ids);
  const of = (id: string) => stats.players.find((p) => p.id === id)!;

  it('findet Seelenverwandte und den beliebtesten Irrtum', () => {
    expect(stats.twins).toEqual({ ids: ['b', 'c'], same: 4, of: 5 });
    expect(stats.mistake).toEqual({ question: 'Frage 1', answer: 'Paris', count: 3, of: 4 });
  });
  it('erkennt Einzelkämpfer, Abweichler und gute Schätzer', () => {
    expect(of('a').alone).toEqual({ count: 2, question: 'Frage 1' });
    expect(ids.map((id) => of(id).against)).toEqual([3, 0, 0, 0]);
    expect(ids.map((id) => of(id).estimate)).toEqual([10, 20, 1, undefined]);
  });
  it('verfolgt Führung, Hälften, Pechsträhnen und Spezialisten', () => {
    expect(of('a')).toMatchObject({ ledFor: 4, firstHalf: 2000, secondHalf: 1000 });
    expect(of('c')).toMatchObject({ secondFor: 3, worstStreak: 1 });
    expect(of('b').worstStreak).toBe(3);
    expect(stats.leadChanges).toBe(0);
    expect(stats.slowest).toEqual({ question: 'Frage 4', ms: 9000 });
    expect(stats.specialists).toEqual([
      { type: 'quiz', id: 'b', correct: 1, of: 2 }, { type: 'slider', id: 'a', correct: 1, of: 1 }, { type: 'text', id: 'a', correct: 1, of: 1 },
    ]);
  });
  it('zeigt je nach Größe mehr Seiten', () => {
    const players = [host('a', 3000, 1), host('c', 2000, 2), host('b', 1000, 3), host('d', 1000, 3)];
    const pages = (size: 'none' | 'small' | 'medium' | 'large') => recapPages(stats, players, size).map((p) => p.id);
    const [small, medium, large] = [pages('small'), pages('medium'), pages('large')];
    expect(pages('none')).toEqual([]);
    expect(medium.filter((id) => !small.includes(id))).toEqual(['hasty', 'photo', 'alone', 'twins', 'mistake']);
    // „Starkes Finish“ fehlt, weil in der zweiten Hälfte alle gleich viele Punkte holen.
    expect(large.filter((id) => !medium.includes(id))).toEqual(['steady', 'pause', 'unlucky', 'start', 'lead', 'second', 'estimate', 'specialists', 'against']);
    expect(recapPages(stats, players, 'medium').find((p) => p.id === 'photo')).toMatchObject({ value: 0, pair: [{ id: 'b' }, { id: 'd' }] });
  });
});

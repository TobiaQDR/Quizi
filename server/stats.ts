// Auswertung nach der Siegerehrung. Während des Spiels verlässt nichts davon den Server.
import { isScored, type AnswerValue, type GameStats, type PlayerStats, type QuestionType, type Slider } from '../shared/types.ts';
import { fold } from './scoring.ts';

/** Was eine Person bei einer Frage getan hat. */
export interface Play {
  /** Antwort und Zeit fehlen, wenn nichts kam. */
  value?: AnswerValue;
  elapsedMs?: number;
  correct: boolean;
  /** Punktestand nach der Frage */
  score: number;
}

/** Eine gespielte Frage. Übersprungene Fragen und Folien kommen nicht vor. */
export interface Round {
  number: number;
  text: string;
  type: QuestionType;
  limitMs: number;
  choices: { text: string; correct: boolean }[];
  slider?: Slider;
  plays: Map<string, Play>;
}

const average = (values: number[]) => (values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : undefined);

/** Es zählen nur Fragen, bei denen die Person schon dabei war. */
export function playerStats(rounds: Round[], id: string): PlayerStats {
  const stats: PlayerStats = { asked: 0, answered: 0, scored: 0, correct: 0, wrong: 0, bestStreak: 0, worstStreak: 0 };
  const times: number[] = [];
  let streak = 0;
  let misses = 0;
  let score = 0;
  for (const round of rounds) {
    const play = round.plays.get(id);
    if (!play) continue;
    stats.asked++;
    if (play.elapsedMs !== undefined) {
      stats.answered++;
      times.push(play.elapsedMs);
      const leftMs = round.limitMs - play.elapsedMs;
      if (!stats.closest || leftMs < stats.closest.ms) stats.closest = { ms: leftMs, question: round.text };
    }
    if (!isScored(round.type)) continue;
    stats.scored++;
    streak = play.correct ? streak + 1 : 0;
    misses = play.correct ? 0 : misses + 1;
    stats.bestStreak = Math.max(stats.bestStreak, streak);
    stats.worstStreak = Math.max(stats.worstStreak, misses);
    const points = play.score - score;
    score = play.score;
    if (points > (stats.bestGain?.points ?? 0)) stats.bestGain = { points, question: round.text };
    if (play.correct) {
      stats.correct++;
      if (!stats.fastest || play.elapsedMs! < stats.fastest.ms) stats.fastest = { ms: play.elapsedMs!, question: round.text };
    } else if (play.elapsedMs !== undefined) {
      stats.wrong++;
      if (!stats.hasty || play.elapsedMs < stats.hasty.ms) stats.hasty = { ms: play.elapsedMs, question: round.text };
    }
  }
  const mean = (stats.averageMs = average(times));
  if (mean !== undefined && times.length >= 3) stats.spreadMs = Math.sqrt(average(times.map((t) => (t - mean) ** 2))!);
  return stats;
}

const single = (round: Round) => round.type === 'quiz' || round.type === 'truefalse' || round.type === 'poll';

/** Gleicher Schlüssel, gleiche Antwort. Pins liegen nie genau übereinander und zählen deshalb nicht. */
function answerKey({ type }: Round, value?: AnswerValue): string | undefined {
  if (value === undefined || type === 'pin') return undefined;
  if (typeof value === 'string') return fold(value) || value;
  if (Array.isArray(value)) return (type === 'puzzle' ? value : [...value].sort((a, b) => a - b)).join();
  return String(value);
}

function count<T>(items: T[]) {
  const counts = new Map<T, number>();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}

/** Bei gleich vielen gemeinsamen Antworten gewinnen die zwei mit dem ähnlichsten Tempo. */
function findTwins(rounds: Round[], ids: string[]): GameStats['twins'] {
  if (ids.length < 3) return undefined;
  const answers = ids.map((id) => rounds.map((r) => {
    const play = r.plays.get(id);
    return { key: answerKey(r, play?.value), ms: play?.elapsedMs ?? 0 };
  }));
  let best: (NonNullable<GameStats['twins']> & { apart: number }) | undefined;
  for (let a = 0; a < ids.length; a++) {
    for (let b = a + 1; b < ids.length; b++) {
      let same = 0;
      let of = 0;
      let apart = 0;
      for (let r = 0; r < rounds.length; r++) {
        const x = answers[a]![r]!;
        const y = answers[b]![r]!;
        if (x.key === undefined || y.key === undefined) continue;
        of++;
        apart += Math.abs(x.ms - y.ms);
        if (x.key === y.key) same++;
      }
      if (same >= 2 && (!best || same > best.same || (same === best.same && apart / of < best.apart))) best = { ids: [ids[a]!, ids[b]!], same, of, apart: apart / of };
    }
  }
  return best && { ids: best.ids, same: best.same, of: best.of };
}

function findMistake(rounds: Round[], ids: string[]): GameStats['mistake'] {
  let best: GameStats['mistake'];
  for (const round of rounds) {
    const plays = ids.flatMap((id) => round.plays.get(id) ?? []).filter((p) => p.value !== undefined);
    let wrong: [string, number] | undefined;
    if (round.type === 'text') {
      const typed = plays.filter((p) => !p.correct).map((p) => String(p.value));
      const top = count(typed.map((t) => fold(t) || t))[0];
      if (top) wrong = [typed.find((t) => (fold(t) || t) === top[0])!, top[1]];
    } else if (round.type === 'quiz' || round.type === 'truefalse' || round.type === 'multi') {
      const top = count(plays.flatMap((p) => [p.value].flat() as number[]).filter((i) => !round.choices[i]?.correct))[0];
      if (top) wrong = [round.choices[top[0]]!.text, top[1]];
    }
    if (wrong && wrong[1] >= 2 && (!best || wrong[1] / plays.length > best.count / best.of)) best = { question: round.text, answer: wrong[0], count: wrong[1], of: plays.length };
  }
  return best;
}

/** Je Fragetyp die Person mit den meisten Treffern, bei Gleichstand die schnellere. */
function findSpecialists(scored: Round[], ids: string[]): GameStats['specialists'] {
  return count(scored.map((r) => r.type)).flatMap(([type]) => {
    const rounds = scored.filter((r) => r.type === type);
    const [best] = ids
      .map((id) => {
        const plays = rounds.flatMap((r) => r.plays.get(id) ?? []);
        const hits = plays.filter((p) => p.correct);
        return { type, id, correct: hits.length, of: plays.length, ms: average(hits.map((p) => p.elapsedMs!)) ?? 0 };
      })
      .sort((a, b) => b.correct - a.correct || a.ms - b.ms);
    return best && best.correct > 0 ? [{ type, id: best.id, correct: best.correct, of: best.of }] : [];
  });
}

export function gameStats(rounds: Round[], ids: string[]): GameStats {
  const scored = rounds.filter((r) => isScored(r.type));
  const scores = scored.map((r) => ids.map((id) => r.plays.get(id)?.score ?? 0));
  const ranks = scores.map((all) => {
    const sorted = [...all].sort((a, b) => b - a);
    const first = new Map<number, number>();
    sorted.forEach((score, i) => first.has(score) || first.set(score, i + 1));
    return all.map((score) => first.get(score)!);
  });
  const times = rounds.flatMap((r) => ids.flatMap((id) => r.plays.get(id)?.elapsedMs ?? []));
  const half = Math.floor(scored.length / 2);
  // Wer allein vorn liegt. Gleichstände unterbrechen eine Führung nicht.
  const leaders = ranks.flatMap((all, k) => {
    const first = all.flatMap((rank, i) => (rank === 1 && scores[k]![i]! > 0 ? [i] : []));
    return first.length === 1 ? first : [];
  });
  // Mindestens drei Antworten, und genau eine Auswahl liegt vorn.
  const majority = new Map(rounds.filter(single).flatMap((r) => {
    const top = count(ids.flatMap((id) => { const v = r.plays.get(id)?.value; return typeof v === 'number' ? [v] : []; }));
    const total = top.reduce((n, [, c]) => n + c, 0);
    return total >= 3 && top[0]![1] !== top[1]?.[1] ? [[r, top[0]![0]] as const] : [];
  }));
  const alone = scored.flatMap((r) => {
    const present = ids.filter((id) => r.plays.has(id));
    const right = present.filter((id) => r.plays.get(id)!.correct);
    return present.length >= 3 && right.length === 1 ? [{ id: right[0]!, question: r.text }] : [];
  });
  const estimates = rounds.filter((r) => r.type === 'slider' && r.slider);
  const pauses = rounds.flatMap((r) => {
    const ms = average(ids.flatMap((id) => r.plays.get(id)?.elapsedMs ?? []));
    return ms === undefined ? [] : [{ question: r.text, ms }];
  }).sort((a, b) => b.ms - a.ms);
  return {
    leadChanges: leaders.filter((id, k) => k > 0 && id !== leaders[k - 1]).length,
    twins: findTwins(rounds, ids),
    mistake: findMistake(rounds, ids),
    slowest: pauses.length > 1 ? pauses[0] : undefined,
    specialists: findSpecialists(scored, ids),
    answers: times.length,
    averageMs: average(times),
    totalMs: times.reduce((a, b) => a + b, 0),
    players: ids.map((id, i) => {
      // Vor dem Beitritt gibt es keinen Rang, der sich verbessern könnte.
      const own = ranks.filter((_, k) => scored[k]!.plays.has(id)).map((r) => r[i]!);
      const last = own.at(-1) ?? 0;
      const total = scores.at(-1)?.[i] ?? 0;
      const firstHalf = scores[half - 1]?.[i] ?? 0;
      const solo = alone.filter((a) => a.id === id);
      const asked = estimates.filter((r) => r.plays.has(id));
      const off = asked.flatMap(({ slider: s, plays }) => {
        const value = plays.get(id)!.value;
        return typeof value === 'number' ? [(Math.abs(value - s!.correct) / (s!.max - s!.min)) * 100] : [];
      });
      return {
        id,
        ...playerStats(rounds, id),
        climbed: Math.max(0, ...own) - last,
        dropped: last - Math.min(last, ...own),
        scores: scores.map((all) => all[i]!),
        firstHalf,
        secondHalf: total - firstHalf,
        ledFor: ranks.filter((all, k) => all[i] === 1 && scores[k]![i]! > 0).length,
        secondFor: ranks.filter((all, k) => all[i] === 2 && scores[k]![i]! > 0).length,
        alone: { count: solo.length, question: solo[0]?.question },
        against: [...majority].filter(([r, top]) => typeof r.plays.get(id)?.value === 'number' && r.plays.get(id)!.value !== top).length,
        estimate: off.length > 0 && off.length >= asked.length / 2 ? average(off) : undefined,
      };
    }),
    questions: scored.map((r) => {
      const plays = ids.flatMap((id) => r.plays.get(id) ?? []);
      return { number: r.number, text: r.text, players: plays.length, correct: plays.filter((p) => p.correct).length };
    }),
  };
}

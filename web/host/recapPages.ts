// Welche Statistikseiten ein Spiel hergibt. Seiten ohne Aussage fallen weg, zum Beispiel wenn alle gleichauf liegen.
import type { GameStats, HostPlayer, RecapSize } from '../../shared/types.ts';
import { formatNumber, formatSeconds } from '../common/ui.tsx';

export type Entry = HostPlayer & GameStats['players'][number];
export interface Placed { player: Entry; value: number; place: number }

interface Base { id: string; title: string; caption?: string }
export interface RankingPage extends Base {
  kind: 'ranking';
  /** Beste zuerst, gleiche Werte teilen sich den Platz. */
  entries: Placed[];
  digits: number;
  format: (value: number) => string;
  /** Frage, bei der der Spitzenwert gelang */
  question?: string;
}
export interface QuestionPage extends Base {
  kind: 'question';
  text: string;
  /** Eine bestimmte Antwort, um die es geht */
  answer?: string;
  value: number;
  digits?: number;
  format: (value: number) => string;
  /** Balken in Prozent */
  part?: number;
  detail?: string;
}
export interface DuoPage extends Base {
  kind: 'duo';
  pair: [HostPlayer, HostPlayer];
  value: number;
  format: (value: number) => string;
  detail: string;
}
export type Page = RankingPage | QuestionPage | DuoPage | (Base & { kind: 'specialists' }) | (Base & { kind: 'overview' | 'course' | 'table' });

/** Knapper als das war kein Drücker auf der letzten Sekunde. */
const LAST_MOMENT_MS = 3000;

const share = (q: GameStats['questions'][number]) => q.correct / q.players;
const plural = (one: string, many: string) => (n: number) => `${formatNumber(n)}\u00a0${n === 1 ? one : many}`;

/** Ab welcher Größe eine Seite dabei ist */
const LEVEL = { none: 0, small: 1, medium: 2, large: 3 } satisfies Record<RecapSize, number>;

export function recapPages(stats: GameStats, players: HostPlayer[], size: RecapSize): Page[] {
  if (stats.answers === 0 || size === 'none') return [];
  const own = new Map(stats.players.map((p) => [p.id, p]));
  const entries = players.flatMap((p): Entry[] => (own.has(p.id) ? [{ ...p, ...own.get(p.id)! }] : []));
  // Wer nur selten geantwortet hat, soll nicht mit einem einzigen schnellen Tipp gewinnen.
  const regular = entries.filter((p) => p.answered > 0 && p.answered >= p.asked / 2);

  const ranking = (
    base: Base & { digits?: number; format: RankingPage['format'] },
    from: Entry[],
    value: (p: Entry) => number | undefined,
    order: 'high' | 'low' = 'high',
    question?: (p: Entry) => string | undefined,
  ): Page[] => {
    const digits = base.digits ?? 0;
    // Verglichen wird, was man auch sieht: 3,41 s und 3,44 s sind beide 3,4 s.
    const list = from
      .flatMap((player) => {
        const v = value(player);
        return v === undefined ? [] : [{ player, value: Number(v.toFixed(digits)) }];
      })
      .sort((a, b) => (order === 'high' ? b.value - a.value : a.value - b.value));
    if (entries.length < 2 || list.length === 0) return [];
    if (list.length === entries.length && list[0]!.value === list.at(-1)!.value) return [];
    const placed = list.map((e) => ({ ...e, place: 1 + list.findIndex((o) => o.value === e.value) }));
    const alone = placed[1]?.place !== 1;
    return [{ ...base, kind: 'ranking', digits, entries: placed, question: (alone && question?.(placed[0]!.player)) || undefined }];
  };
  const atLeast = (n: number, min: number) => (n >= min ? n : undefined);
  const seconds = (ms?: number) => (ms === undefined ? undefined : ms / 1000);
  const speed = { digits: 1, format: (n: number) => formatSeconds(n, 1) };
  const exact = { digits: 2, format: (n: number) => formatSeconds(n, 2) };

  const points = plural('Punkt', 'Punkte');
  const questions = plural('Frage', 'Fragen');
  const inRow = (n: number) => `${formatNumber(n)} in\u00a0Folge`;
  const percent = (n: number) => `${formatNumber(n)}\u00a0%`;
  const many = stats.questions.length;
  const byShare = stats.questions.filter((q) => q.players > 0).sort((a, b) => share(a) - share(b));
  const differ = byShare.length > 1 && share(byShare[0]!) < share(byShare.at(-1)!);
  const solved = (id: string, title: string, q: GameStats['questions'][number]): Page => {
    const part = share(q) * 100;
    return { id, kind: 'question', title, text: q.text, value: Math.round(part), format: percent, part, detail: `${q.correct} von\u00a0${q.players} richtig` };
  };

  /** Der knappste Abstand zwischen zwei Plätzen, bei gleichem Abstand der weiter vorn. */
  const photoFinish = (): Page[] => {
    const ranked = players.filter((p) => p.score > 0).sort((a, b) => b.score - a.score);
    const gaps = ranked.slice(1).map((p, i) => ranked[i]!.score - p.score);
    if (gaps.length === 0) return [];
    const at = gaps.indexOf(Math.min(...gaps));
    const [a, b] = [ranked[at]!, ranked[at + 1]!];
    return [{ id: 'photo', kind: 'duo', title: 'Fotofinish', caption: 'Der knappste Abstand', pair: [a, b], value: gaps[at]!, format: points, detail: a.rank === b.rank ? `beide auf Platz\u00a0${a.rank}` : `zwischen Platz\u00a0${a.rank} und\u00a0${b.rank}` }];
  };
  const twins = (): Page[] => {
    const pair = stats.twins?.ids.map((id) => players.find((p) => p.id === id));
    if (!pair?.[0] || !pair[1]) return [];
    const { same, of } = stats.twins!;
    return [{ id: 'twins', kind: 'duo', title: 'Seelenverwandte', caption: 'Am häufigsten gleich geantwortet', pair: [pair[0], pair[1]], value: same, format: (n) => `${n}-mal`, detail: `bei ${questions(of)}` }];
  };

  const all: [level: number, pages: Page[]][] = [
    [1, [{ id: 'overview', kind: 'overview', title: 'Euer Spiel in Zahlen' }]],
    [1, entries.length > 1 && many > 1 && entries.some((p) => p.score > 0) ? [{ id: 'course', kind: 'course', title: 'So lief das Rennen' }] : []],
    [1, ranking({ id: 'fast', title: 'Blitzschnell', caption: 'Im Schnitt am schnellsten geantwortet', ...speed }, regular, (p) => seconds(p.averageMs), 'low')],
    [3, ranking({ id: 'steady', title: 'Wie ein Uhrwerk', caption: 'Die gleichmäßigsten Antwortzeiten', digits: 2, format: (n) => `±\u00a0${formatSeconds(n, 2)}` }, regular, (p) => seconds(p.spreadMs), 'low')],
    [1, regular.length > 1 ? ranking({ id: 'slow', title: 'Immer mit der Ruhe', caption: 'Im Schnitt am längsten überlegt', ...speed }, regular, (p) => seconds(p.averageMs)) : []],
    [3, stats.slowest ? [{ id: 'pause', kind: 'question', title: 'Die längste Denkpause', text: stats.slowest.question, value: stats.slowest.ms / 1000, digits: 1, format: (n) => formatSeconds(n), detail: 'im Schnitt' }] : []],
    [1, ranking({ id: 'correct', title: 'Volltreffer', caption: 'Die meisten richtigen Antworten', format: plural('Treffer', 'Treffer') }, entries, (p) => atLeast(p.correct, 1))],
    [1, ranking({ id: 'streak', title: 'Nicht zu stoppen', caption: 'Die längste Serie richtiger Antworten', format: (n) => `${formatNumber(n)} in\u00a0Folge` }, entries, (p) => atLeast(p.bestStreak, 2))],
    [3, ranking({ id: 'unlucky', title: 'Pechsträhne', caption: 'Am längsten ohne Treffer', format: inRow }, entries, (p) => atLeast(p.worstStreak, 2))],
    [1, ranking({ id: 'fastest', title: 'Wimpernschlag', caption: 'Die schnellste richtige Antwort', ...exact }, entries, (p) => seconds(p.fastest?.ms), 'low', (p) => p.fastest?.question)],
    [2, ranking({ id: 'hasty', title: 'Schnellschuss', caption: 'Die schnellste falsche Antwort', ...exact }, entries, (p) => seconds(p.hasty?.ms), 'low', (p) => p.hasty?.question)],
    [1, ranking({ id: 'closest', title: 'Auf den letzten Drücker', caption: 'Mit der wenigsten Restzeit geantwortet', ...exact }, entries, (p) => (p.closest && p.closest.ms <= LAST_MOMENT_MS ? seconds(p.closest.ms) : undefined), 'low', (p) => p.closest?.question)],
    [3, ranking({ id: 'gain', title: 'Punkteregen', caption: 'Die meisten Punkte mit einer Frage', format: points }, entries, (p) => p.bestGain?.points, 'high', (p) => p.bestGain?.question)],
    [3, many >= 4 ? ranking({ id: 'start', title: 'Raketenstart', caption: 'Die meisten Punkte in der ersten Hälfte', format: points }, entries, (p) => atLeast(p.firstHalf, 1)) : []],
    [3, many >= 4 ? ranking({ id: 'finish', title: 'Starkes Finish', caption: 'Die meisten Punkte in der zweiten Hälfte', format: points }, entries, (p) => atLeast(p.secondHalf, 1)) : []],
    [3, many > 1 ? ranking({ id: 'lead', title: 'Platzhirsch', caption: `Am längsten auf Platz\u00a01, ${stats.leadChanges === 0 ? 'ohne Führungswechsel' : `bei ${plural('Führungswechsel', 'Führungswechseln')(stats.leadChanges)}`}`, format: questions }, entries, (p) => atLeast(p.ledFor, 1)) : []],
    [3, ranking({ id: 'second', title: 'Fast ganz oben', caption: 'Am häufigsten auf Platz\u00a02, aber nicht gewonnen', format: (n) => `${n}-mal` }, entries.filter((p) => p.rank > 1), (p) => atLeast(p.secondFor, 2))],
    [1, ranking({ id: 'climbed', title: 'Aufholjagd', caption: 'Vom schlechtesten Platz am weitesten nach vorn', format: plural('Platz', 'Plätze') }, entries, (p) => atLeast(p.climbed, 2))],
    [1, ranking({ id: 'dropped', title: 'Freier Fall', caption: 'Vom besten Platz am weitesten nach hinten', format: plural('Platz', 'Plätze') }, entries, (p) => atLeast(p.dropped, 2))],
    [2, photoFinish()],
    [1, ranking({ id: 'wrong', title: 'Knapp daneben', caption: 'Die meisten falschen Antworten', format: plural('Fehler', 'Fehler') }, entries, (p) => atLeast(p.wrong, 1))],
    [2, ranking({ id: 'alone', title: 'Einzelkämpfer', caption: 'Richtig, wo alle anderen falsch lagen', format: questions }, entries, (p) => atLeast(p.alone.count, 1), 'high', (p) => p.alone.question)],
    [1, ranking({ id: 'missed', title: 'Kurz weggenickt', caption: 'Am häufigsten nicht geantwortet', format: (n) => `${n}-mal` }, regular, (p) => atLeast(p.asked - p.answered, 1))],
    [3, ranking({ id: 'estimate', title: 'Adlerauge', caption: 'Bei Schätzfragen am nächsten dran', digits: 1, format: (n) => `${percent(n)} daneben` }, entries, (p) => p.estimate, 'low')],
    [3, entries.length > 1 && stats.specialists.length > 1 ? [{ id: 'specialists', kind: 'specialists', title: 'Fürs Fach geboren', caption: 'Die Besten in jedem Fragetyp' }] : []],
    [3, ranking({ id: 'against', title: 'Gegen den Strom', caption: 'Am häufigsten anders als die Mehrheit', format: (n) => `${n}-mal` }, entries, (p) => atLeast(p.against, 2))],
    [2, twins()],
    [1, differ ? [solved('hardest', 'Die härteste Nuss', byShare[0]!), solved('easiest', 'Ein Kinderspiel', byShare.at(-1)!)] : []],
    [2, stats.mistake ? [{ id: 'mistake', kind: 'question', title: 'Der beliebteste Irrtum', text: stats.mistake.question, answer: stats.mistake.answer, value: stats.mistake.count, format: (n) => `${n}-mal`, detail: `bei ${plural('Antwort', 'Antworten')(stats.mistake.of)}` }] : []],
    [1, [{ id: 'table', kind: 'table', title: 'Alle auf einen Blick' }]],
  ];
  return all.flatMap(([level, pages]) => (level <= LEVEL[size] ? pages : []));
}

// Alle Punkteregeln an einer Stelle. Zeiten in Millisekunden.
import type { AnswerValue, Area, Point, Question } from '../shared/types.ts';

export const MAX_POINTS = 1000;
export const FULL_POINTS_BELOW_MS = 500;
export const SLIDER_PRECISION_SHARE = 0.8;
export const SLIDER_SPEED_SHARE = 0.2;

export interface Score {
  correct: boolean;
  points: number;
}

const WRONG: Score = { correct: false, points: 0 };

/** 1 bei sofortiger Antwort, 0,5 bei Ablauf der Zeit. */
export function speedFactor(elapsedMs: number, limitMs: number): number {
  if (elapsedMs < FULL_POINTS_BELOW_MS) return 1;
  return 1 - Math.min(elapsedMs, limitMs) / limitMs / 2;
}

/** Groß- und Kleinschreibung, Satzzeichen, Leerzeichen und Akzente sind egal. */
export const fold = (text: string) =>
  text.normalize('NFC').toLowerCase()
    .replaceAll('ß', 'ss').replaceAll('ä', 'ae').replaceAll('ö', 'oe').replaceAll('ü', 'ue')
    .normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '');

/** Anzahl der Tippfehler: fehlende, zusätzliche, falsche oder vertauschte Zeichen. */
function typos(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
    }
  }
  return d[a.length]![b.length]!;
}

const digits = (text: string) => text.replace(/\P{N}/gu, '');

/** Verzeiht ab 5 Zeichen einen Tippfehler, ab 10 zwei. Zahlen müssen immer stimmen. */
export function matchesText(typed: string, accepted: string): boolean {
  const a = fold(typed);
  const b = fold(accepted);
  if (!b) return typed.trim() === accepted.trim();
  if (a === b) return true;
  if (digits(a) !== digits(b)) return false;
  const length = b.length - digits(b).length;
  return typos(a, b) <= (length >= 10 ? 2 : length >= 5 ? 1 : 0);
}

export function inArea({ x, y }: Point, area: Area): boolean {
  if ('points' in area) {
    let inside = false;
    area.points.forEach((p, i) => {
      const q = area.points.at(i - 1)!;
      if (p.y > y !== q.y > y && x < ((q.x - p.x) * (y - p.y)) / (q.y - p.y) + p.x) inside = !inside;
    });
    return inside;
  }
  if (area.w === 0 || area.h === 0) return false;
  return ((x - area.x) / area.w - 0.5) ** 2 + ((y - area.y) / area.h - 0.5) ** 2 <= 0.25;
}

/**
 * value: Single Choice und Wahr/Falsch = Index der Antwort, Multiple Choice = Indizes,
 * Puzzle = ursprüngliche Indizes in gewählter Reihenfolge, Slider = Zahl, Text = Eingabe, Pin = Stelle im Bild.
 */
export function scoreAnswer(q: Question, value: AnswerValue, elapsedMs: number): Score {
  const speed = speedFactor(elapsedMs, q.timeLimit * 1000);

  switch (q.type) {
    case 'quiz':
    case 'truefalse': {
      if (typeof value !== 'number' || !q.choices[value]?.correct) return WRONG;
      return { correct: true, points: Math.round(speed * MAX_POINTS * q.points) };
    }
    case 'multi': {
      if (!Array.isArray(value) || value.length === 0) return WRONG;
      if (q.choices.some((c, i) => c.correct !== value.includes(i))) return WRONG;
      return { correct: true, points: Math.round(speed * MAX_POINTS * q.points) };
    }
    case 'puzzle': {
      if (!Array.isArray(value) || value.length !== q.choices.length) return WRONG;
      if (value.some((v, i) => v !== i)) return WRONG;
      return { correct: true, points: Math.round(speed * MAX_POINTS * q.points) };
    }
    case 'text': {
      if (typeof value !== 'string' || !q.accepted?.some((t) => matchesText(value, t))) return WRONG;
      return { correct: true, points: Math.round(speed * MAX_POINTS * q.points) };
    }
    case 'pin': {
      if (typeof value !== 'object' || Array.isArray(value) || !q.pin?.some((area) => inArea(value, area))) return WRONG;
      return { correct: true, points: Math.round(speed * MAX_POINTS * q.points) };
    }
    case 'poll':
    case 'cloud':
    case 'slide':
      return WRONG;
    case 'slider': {
      const s = q.slider;
      if (!s || typeof value !== 'number') return WRONG;
      const diff = Math.abs(value - s.correct);
      const epsilon = 1e-9 * Math.max(1, Math.abs(s.max), Math.abs(s.min));
      if (diff > s.tolerance + epsilon) return WRONG;
      const precision = diff <= epsilon ? 1 : 1 - Math.min(1, diff / s.tolerance);
      const share = SLIDER_PRECISION_SHARE * precision + SLIDER_SPEED_SHARE * speed;
      return { correct: true, points: Math.round(share * MAX_POINTS * q.points) };
    }
  }
}

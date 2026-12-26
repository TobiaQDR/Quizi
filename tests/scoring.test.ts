import { describe, expect, it } from 'vitest';
import { inArea, matchesText, scoreAnswer, speedFactor } from '../server/scoring.ts';
import type { Question } from '../shared/types.ts';

const base = { id: 'x', text: 'Frage', timeLimit: 20, points: 1 as const };
const c = (correct: boolean) => ({ text: 'a', correct });
const quiz: Question = { ...base, type: 'quiz', choices: [c(false), c(true), c(false), c(false)] };
const multi: Question = { ...base, type: 'multi', choices: [c(true), c(true), c(true), c(false)] };
const puzzle: Question = { ...base, type: 'puzzle', choices: [c(true), c(true), c(true)] };
const slider: Question = {
  ...base, type: 'slider', choices: [],
  slider: { min: 0, max: 100, step: 1, correct: 50, tolerance: 10, unit: '' },
};

describe('Geschwindigkeit', () => {
  it.each([[0, 1], [499, 1], [500, 0.9875], [10_000, 0.75], [20_000, 0.5], [25_000, 0.5]])('%i ms', (ms, f) => {
    expect(speedFactor(ms, 20_000)).toBeCloseTo(f, 10);
  });
});

describe('Quiz und Wahr/Falsch', () => {
  it('folgt der Kahoot-Formel', () => {
    expect(scoreAnswer(quiz, 1, 0).points).toBe(1000);
    expect(scoreAnswer(quiz, 1, 2000).points).toBe(950);
    expect(scoreAnswer(quiz, 1, 10_000).points).toBe(750);
    expect(scoreAnswer(quiz, 1, 20_000).points).toBe(500);
    // Kahoots Beispiel: 2 s bei 30 s Zeitlimit
    expect(scoreAnswer({ ...quiz, timeLimit: 30 }, 1, 2000).points).toBe(967);
  });
  it('falsch gibt 0', () => expect(scoreAnswer(quiz, 0, 0)).toEqual({ correct: false, points: 0 }));
  it('doppelte und keine Punkte', () => {
    expect(scoreAnswer({ ...quiz, points: 2 }, 1, 10_000).points).toBe(1500);
    expect(scoreAnswer({ ...quiz, points: 0 }, 1, 0)).toEqual({ correct: true, points: 0 });
  });
});

describe('Mehrere richtige Antworten', () => {
  it('Single Choice: jede richtige genügt', () => {
    const any: Question = { ...multi, type: 'quiz' };
    expect([0, 1, 2, 3].map((i) => scoreAnswer(any, i, 0).points)).toEqual([1000, 1000, 1000, 0]);
  });
  it('Multiple Choice: nur genau alle richtigen zählen, Reihenfolge egal', () => {
    expect(scoreAnswer(multi, [2, 0, 1], 0)).toEqual({ correct: true, points: 1000 });
    expect(scoreAnswer({ ...multi, points: 2 }, [0, 1, 2], 10_000).points).toBe(1500);
    for (const wrong of [[], [0], [0, 1], [0, 1, 2, 3], [0, 1, 3], 0]) expect(scoreAnswer(multi, wrong, 0)).toEqual({ correct: false, points: 0 });
  });
  it('Multiple Choice mit nur einer richtigen', () => {
    expect(scoreAnswer({ ...quiz, type: 'multi' }, [1], 0).points).toBe(1000);
  });
});

describe('Reihenfolge', () => {
  it('nur komplett richtig zählt', () => {
    expect(scoreAnswer(puzzle, [0, 1, 2], 10_000).points).toBe(750);
    expect(scoreAnswer(puzzle, [0, 2, 1], 0).points).toBe(0);
  });
});

describe('Schätzfrage', () => {
  it('80 % Genauigkeit, 20 % Geschwindigkeit', () => {
    expect(scoreAnswer(slider, 50, 0).points).toBe(1000);
    expect(scoreAnswer(slider, 55, 0).points).toBe(600);
    expect(scoreAnswer(slider, 60, 0)).toEqual({ correct: true, points: 200 });
    expect(scoreAnswer(slider, 50, 20_000).points).toBe(900);
    expect(scoreAnswer(slider, 61, 0).points).toBe(0);
  });
  it('Toleranz 0 verlangt den exakten Wert, auch bei Kommazahlen', () => {
    const exact = { ...slider, slider: { ...slider.slider!, max: 1, step: 0.1, correct: 0.3, tolerance: 0 } };
    expect(scoreAnswer(exact, 0.1 + 0.2, 0).points).toBe(1000);
    expect(scoreAnswer(exact, 0.4, 0).points).toBe(0);
  });
});
describe('Antwort eintippen', () => {
  it('verzeiht Schreibweise und kleine Tippfehler', () => {
    for (const [typed, accepted] of [['münchen', 'München'], ['Muenchen', 'München'], ['munchen', 'München'], ['  new-york ', 'New York'], ['Lissabno', 'Lissabon'], ['Leonardo da Vinchi', 'Leonardo da Vinci'], ['café', 'Cafe'], ['Strasse', 'Straße'], ['Москва', 'москва']] as const) {
      expect(matchesText(typed, accepted), typed).toBe(true);
    }
  });
  it('bleibt bei kurzen Wörtern und Zahlen streng', () => {
    for (const [typed, accepted] of [['Irak', 'Iran'], ['1989', '1988'], ['Apollo 12', 'Apollo 11'], ['Rom', 'Ram'], ['Hamburg', 'München'], ['!', '?'], ['?', 'Rom']] as const) {
      expect(matchesText(typed, accepted), typed).toBe(false);
    }
    expect(matchesText('C++', 'c++')).toBe(true);
  });
});

describe('Pin', () => {
  it('trifft Ellipsen und Vielecke', () => {
    const oval = { x: 0.2, y: 0.4, w: 0.4, h: 0.2 };
    expect(inArea({ x: 0.4, y: 0.5 }, oval)).toBe(true);
    expect(inArea({ x: 0.21, y: 0.41 }, oval)).toBe(false);
    const triangle = { points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }] };
    expect(inArea({ x: 0.2, y: 0.2 }, triangle)).toBe(true);
    expect(inArea({ x: 0.8, y: 0.8 }, triangle)).toBe(false);
  });
});

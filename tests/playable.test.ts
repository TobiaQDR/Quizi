import { expect, test } from 'vitest';
import { playable, questionProblems, type Question } from '../shared/types.ts';

const question = (choices: Question['choices'], type: Question['type'] = 'quiz'): Question =>
  ({ id: 'a', type, text: 'Frage?', timeLimit: 20, points: 1, choices });

test('leere Antwortfelder zählen nicht', () => {
  const q = question([{ text: 'A', correct: true }, { text: ' ', correct: false }, { text: 'B', correct: false }]);
  expect(playable(q).choices.map((c) => c.text)).toEqual(['A', 'B']);
  expect(questionProblems(q)).toEqual([]);
});

test('ein Häkchen an einem leeren Feld ist keine richtige Antwort', () => {
  const q = question([{ text: 'A', correct: false }, { text: 'B', correct: false }, { text: '', correct: true }]);
  expect(questionProblems(q)).toEqual(['Richtige Antwort markieren']);
});

test('Wahr oder falsch behält beide Felder und meldet leere', () => {
  const q = question([{ text: 'Wahr', correct: true }, { text: '', correct: false }], 'truefalse');
  expect(playable(q).choices).toHaveLength(2);
  expect(questionProblems(q)).toEqual(['Eine Antwort ist leer']);
});

test('neue Fragetypen nennen, was fehlt', () => {
  const q = question([], 'text');
  expect(questionProblems(q)).toEqual(['Richtige Antwort fehlt']);
  expect(questionProblems({ ...q, accepted: [' ', 'Rom'] })).toEqual([]);
  expect(questionProblems({ ...q, type: 'pin' })).toEqual(['Bild fehlt']);
  expect(questionProblems({ ...q, type: 'pin', media: { kind: 'gif', url: 'x' } })).toEqual(['Richtigen Bereich im Bild markieren']);
  expect(questionProblems({ ...q, type: 'cloud' })).toEqual([]);
  expect(questionProblems({ ...q, type: 'poll' })).toEqual(['Mindestens zwei Antworten nötig']);
  expect(questionProblems({ ...q, type: 'poll', choices: [{ text: 'A', correct: false }, { text: 'B', correct: false }] })).toEqual([]);
  expect(questionProblems({ ...q, type: 'slide', text: '' })).toEqual(['Folie ist leer']);
  expect(questionProblems({ ...q, type: 'slide' })).toEqual([]);
});

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { dataDir } from '../server/dataDir.ts';

let base: string;
beforeEach(() => void (base = mkdtempSync(path.join(os.tmpdir(), 'quizi-test-'))));
afterEach(() => rmSync(base, { recursive: true, force: true }));

it('übernimmt Quizze und Einstellungen aus MeinQuiz genau einmal', () => {
  mkdirSync(path.join(base, 'MeinQuiz', 'quizzes', 'a'), { recursive: true });
  writeFileSync(path.join(base, 'MeinQuiz', 'settings.json'), 'alt');
  // Das Startprogramm hat den neuen Ordner für sein Protokoll schon angelegt.
  mkdirSync(path.join(base, 'Quizi'));
  const dir = dataDir(base);
  expect(dir).toBe(path.join(base, 'Quizi'));
  expect(existsSync(path.join(dir, 'quizzes', 'a'))).toBe(true);
  expect(readFileSync(path.join(dir, 'settings.json'), 'utf8')).toBe('alt');

  // Später wieder aufgetauchte alte Daten überschreiben nichts.
  mkdirSync(path.join(base, 'MeinQuiz', 'quizzes', 'b'), { recursive: true });
  dataDir(base);
  expect(existsSync(path.join(dir, 'quizzes', 'b'))).toBe(false);
});

it('legt ohne alte Daten einen neuen Ordner an', () => {
  expect(existsSync(dataDir(base))).toBe(true);
});

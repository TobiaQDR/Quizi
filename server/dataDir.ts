// Quizi hieß früher MeinQuiz. Quizze und Einstellungen ziehen beim ersten Start einmalig um.
import { existsSync, mkdirSync, renameSync } from 'node:fs';
import path from 'node:path';

/** Liefert den Datenordner. Ist der alte gerade gesperrt, wird dieses Mal noch dort weitergearbeitet. */
export function dataDir(base: string): string {
  const current = path.join(base, 'Quizi');
  const old = path.join(base, 'MeinQuiz');
  mkdirSync(current, { recursive: true });
  for (const name of ['quizzes', 'settings.json']) {
    if (existsSync(path.join(current, name)) || !existsSync(path.join(old, name))) continue;
    try {
      renameSync(path.join(old, name), path.join(current, name));
    } catch (e) {
      console.error(`Umzug von ${name} nicht möglich:`, (e as Error).message);
      if (name === 'quizzes') return old;
    }
  }
  return current;
}

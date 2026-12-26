// Einstellungen dieses PCs. Sie liegen neben den Quizzen und gehen weder beim Export noch im Paket mit.
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { settingsSchema } from '../shared/schema.ts';
import type { Settings } from '../shared/types.ts';
import { UserError } from './storage.ts';

const off = { enabled: false, key: '' };

export class SettingsFile {
  private readonly file: string;
  current: Settings = { pixabay: off, klipy: off };

  constructor(dataDir: string) {
    this.file = path.join(dataDir, 'settings.json');
  }

  async load() {
    try {
      this.current = settingsSchema.parse(JSON.parse(await fs.readFile(this.file, 'utf8')));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.error('Einstellungen sind nicht lesbar:', (e as Error).message);
    }
  }

  async save(data: unknown): Promise<Settings> {
    const parsed = settingsSchema.safeParse(data);
    if (!parsed.success) throw new UserError('Das ist kein gültiger Schlüssel.');
    const temp = `${this.file}.tmp`;
    await fs.writeFile(temp, JSON.stringify(parsed.data, null, 2), 'utf8');
    await fs.rename(temp, this.file);
    return (this.current = parsed.data);
  }
}

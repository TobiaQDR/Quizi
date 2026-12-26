// Übernimmt die Zeichnungen der Spielerbilder aus Fluent Emoji (Microsoft, MIT) nach web/common/avatarArt.json.
import { readFileSync, writeFileSync } from 'node:fs';
import { AVATAR_KEYS } from '../shared/avatars.ts';

const { icons } = JSON.parse(readFileSync('node_modules/@iconify-json/fluent-emoji-flat/icons.json', 'utf8')) as { icons: Record<string, { body: string }> };
const missing = AVATAR_KEYS.filter((key) => !icons[key]);
if (missing.length) throw new Error(`Nicht gefunden: ${missing.join(', ')}`);
const art = Object.fromEntries(AVATAR_KEYS.map((key) => [key, icons[key]!.body]));
writeFileSync('web/common/avatarArt.json', JSON.stringify(art, null, 1) + '\n');
console.log(`${AVATAR_KEYS.length} Bilder, ${Math.round(JSON.stringify(art).length / 1024)} KB`);

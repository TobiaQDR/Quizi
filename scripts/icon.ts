// Erzeugt installer/icon.ico und web/common/icon.png aus den SVG-Dateien. Nur nach einer Änderung am Icon nötig.
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const large = readFileSync('web/common/icon.svg', 'utf8');
/** Unter 32 Pixeln verschwimmen die Strahlen, dort steht nur die Karte. */
const small = readFileSync('installer/icon-klein.svg', 'utf8');

const browser = await chromium.launch({ channel: 'msedge' });
const page = await browser.newPage();
const png = async (size: number) => {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px}</style>${size < 32 ? small : large}`);
  return page.screenshot({ omitBackground: true });
};

/** Klassisches Bitmap-Format: Ältere Windows-Funktionen können PNG nur in der Größe 256 lesen. */
const bitmap = async (size: number) => {
  const url = `data:image/png;base64,${(await png(size)).toString('base64')}`;
  const rgba = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
    const g = canvas.getContext('2d')!;
    g.drawImage(img, 0, 0);
    return [...g.getImageData(0, 0, img.width, img.height).data];
  }, url);
  const maskRow = Math.ceil(size / 32) * 4;
  const out = Buffer.alloc(40 + size * size * 4 + maskRow * size);
  out.writeUInt32LE(40, 0);
  out.writeInt32LE(size, 4);
  out.writeInt32LE(size * 2, 8); // Bild und Maske
  out.writeUInt16LE(1, 12);
  out.writeUInt16LE(32, 14);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = rgba.slice((y * size + x) * 4, (y * size + x) * 4 + 4) as [number, number, number, number];
      out.set([b, g, r, a], 40 + ((size - 1 - y) * size + x) * 4);
      if (a === 0) out[40 + size * size * 4 + (size - 1 - y) * maskRow + (x >> 3)]! |= 0x80 >> (x & 7);
    }
  }
  return out;
};

const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];
const images: Buffer[] = [];
for (const size of sizes) images.push(size < 256 ? await bitmap(size) : await png(size));
// iPhones nehmen für den Startbildschirm kein SVG.
writeFileSync('web/common/icon.png', await png(180));
await browser.close();

const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
sizes.forEach((size, i) => {
  const at = 6 + 16 * i;
  head[at] = head[at + 1] = size % 256;
  head.writeUInt16LE(1, at + 4);
  head.writeUInt16LE(32, at + 6);
  head.writeUInt32LE(images[i]!.length, at + 8);
  head.writeUInt32LE(offset, at + 12);
  offset += images[i]!.length;
});
writeFileSync('installer/icon.ico', Buffer.concat([head, ...images]));

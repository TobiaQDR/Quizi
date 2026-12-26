// Lädt Bilder aus dem Internet, aber nur von ausdrücklich erlaubten Adressen.
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

export async function fetchImage(start: string, allowed: (url: string) => boolean): Promise<{ mime: string; data: Buffer }> {
  let url = start;
  for (let hop = 0; hop < 4; hop++) {
    if (!allowed(url)) throw new Error('Host nicht erlaubt');
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(20_000) });
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      url = new URL(location, url).href;
      continue;
    }
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const chunks: Uint8Array[] = [];
    let total = 0;
    for await (const chunk of res.body) {
      total += chunk.length;
      if (total > MAX_IMAGE_BYTES) throw new Error('zu groß');
      chunks.push(chunk);
    }
    const data = Buffer.concat(chunks);
    const mime = sniffImage(data);
    if (!mime) throw new Error('kein bekanntes Bildformat');
    return { mime, data };
  }
  throw new Error('zu viele Weiterleitungen');
}

export function sniffImage(b: Buffer): string | undefined {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (b.subarray(4, 12).toString('latin1') === 'ftypavif') return 'image/avif';
  return undefined;
}

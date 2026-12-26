// Antwort eintippen, Pin setzen, Umfrage, Wortwolke und Info-Folie: im Editor anlegen und in beiden Anzeigemodi spielen.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium, type Page } from 'playwright-core';

const shots = path.resolve(process.argv[2] ?? 'release/e2e');
mkdirSync(shots, { recursive: true });
const PORT = 4700;
const HOST = `http://localhost:${PORT}`;
const dataDir = mkdtempSync(path.join(tmpdir(), 'quizi-types-'));
const server = spawn(process.execPath, ['dist/server.cjs'], {
  env: { ...process.env, QUIZI_DATA: dataDir, QUIZI_PORT: String(PORT), QUIZI_NO_OPEN: '1', QUIZI_NO_TUNNEL: '1' },
  stdio: ['ignore', 'ignore', 'inherit'],
});
const browser = await chromium.launch({ channel: 'msedge' });
const errors: string[] = [];
function assert(ok: unknown, text: string) {
  if (!ok) throw new Error(`FEHLER: ${text}`);
  console.log(`  ok  ${text}`);
}

try {
  await new Promise((r) => setTimeout(r, 1500));
  const host = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  const watch = (p: Page) => p.on('pageerror', (e) => errors.push(e.message));
  watch(host);
  const shot = async (p: Page, name: string) => {
    await p.waitForTimeout(700);
    await p.screenshot({ path: path.join(shots, `typ-${name}.png`) });
  };
  await host.goto(HOST);
  const image = path.join(dataDir, 'karte.png');
  writeFileSync(image, Buffer.from(await host.evaluate(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 1200, height: 800 });
    const g = c.getContext('2d')!;
    g.fillStyle = '#9fd3ea'; g.fillRect(0, 0, 1200, 800);
    g.fillStyle = '#7cb66a'; g.beginPath(); g.ellipse(840, 320, 170, 130, 0, 0, 7); g.fill();
    g.fillStyle = '#c9b36a'; g.beginPath(); g.ellipse(330, 540, 220, 150, 0, 0, 7); g.fill();
    return c.toDataURL('image/png').split(',')[1]!;
  }), 'base64'));

  await host.getByRole('button', { name: 'Neues Quiz' }).first().click();
  await host.getByLabel('Titel des Quiz').fill('Neue Typen');
  await shot(host, '0-auswahl');
  await host.locator('.pick').getByRole('button', { name: 'Info-Folie' }).click();
  await host.getByRole('textbox', { name: 'Überschrift' }).fill('Runde 1');
  await host.getByRole('textbox', { name: 'Text', exact: true }).fill('Alles über Europa.\nViel Glück!');
  assert(await host.locator('select[name=time]').count() === 0, 'Folie hat keine Zeit und keine Punkte');
  await shot(host, '1-folie-editor');
  const add = async (type: string, text: string) => {
    await host.locator('.add').click();
    await host.locator('.menu:popover-open').getByRole('button', { name: type }).click();
    await host.getByRole('textbox', { name: 'Frage', exact: true }).fill(text);
  };
  await add('Antwort eintippen', 'Hauptstadt von Portugal?');
  await host.getByLabel('Richtige Antwort').fill('Lissabon');
  await host.getByLabel('Auch richtig 1').fill('Lisboa');
  await shot(host, '2-tippen-editor');
  await add('Pin setzen', 'Wo liegt die grüne Insel?');
  await host.getByLabel('Bild wählen').first().setInputFiles(image);
  await host.getByText('Richtigen Bereich aufziehen').waitFor();
  assert(await host.locator('.entry.current .warn').count() === 1, 'Ohne Bereich ist die Frage unvollständig');
  const field = host.locator('.media-editor .pin-image');
  await host.waitForTimeout(500);
  const box = (await field.boundingBox())!;
  const drag = async (from: [number, number], to: [number, number]) => {
    await host.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1]);
    await host.mouse.down();
    await host.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 8 });
    await host.mouse.up();
  };
  const oval = async () => {
    const o = (await host.locator('.oval').boundingBox())!;
    return [(o.x - box.x) / box.width, (o.y - box.y) / box.height, o.width / box.width, o.height / box.height].map((v) => Math.round(v * 100) / 100);
  };
  await drag([0.5, 0.2], [0.7, 0.5]);
  assert((await oval()).join() === '0.5,0.2,0.2,0.3', 'Bereich aufgezogen');
  await drag([0.6, 0.35], [0.66, 0.37]);
  assert((await oval()).join() === '0.56,0.22,0.2,0.3', 'Bereich verschoben');
  await drag([0.76, 0.52], [0.84, 0.56]);
  assert((await oval()).join() === '0.56,0.22,0.28,0.34', 'Größe geändert');
  await shot(host, '3-pin-editor');
  await add('Umfrage', 'Welche Pizza?');
  await host.getByLabel('Antwort 1', { exact: true }).fill('Salami');
  await host.getByLabel('Antwort 2', { exact: true }).fill('Funghi');
  await host.getByLabel('Antwort 3', { exact: true }).fill('Hawaii');
  assert(await host.locator('.mark').count() === 0 && await host.getByText('Doppelt').count() === 0, 'Umfrage ohne richtige Antwort und ohne Punkte');
  await host.getByLabel('Mehrere').click();
  await shot(host, '3-umfrage-editor');
  await add('Wortwolke', 'Wie geht es dir?');
  await shot(host, '3-wolke-editor');
  await host.locator('.add').click();
  await shot(host, '3-menue');
  await host.keyboard.press('Escape');
  assert(await host.locator('.warn').count() === 0, 'Alles vollständig');
  await host.getByText('Gespeichert', { exact: true }).waitFor();

  for (const mode of ['classic', 'full'] as const) {
    console.log(mode);
    await host.goto(HOST);
    await host.getByText('4 Fragen').waitFor();
    await host.getByRole('button', { name: 'Spielen' }).first().click();
    await host.getByLabel(mode === 'full' ? 'Frage + Antworten' : 'Nur Antworten').click();
    // Im zweiten Spiel ist das WLAN schon eingeschaltet.
    if (mode === 'classic') {
      await host.getByRole('button', { name: 'Verbindung' }).click();
      await host.locator('.menu:popover-open').getByRole('button', { name: 'WLAN-Link' }).click();
    }
    const pin = (await host.locator('.pin').textContent())!.replace(/\D/g, '');
    const phones: Page[] = [];
    for (const name of ['Ada', 'Ben']) {
      const p = await (await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true })).newPage();
      watch(p);
      await p.goto(`http://127.0.0.1:${PORT + 1}/?pin=${pin}`);
      await p.getByLabel('Dein Name').fill(name);
      await p.getByRole('button', { name: 'Los', exact: true }).click();
      await p.getByRole('heading', { name: 'Du bist dabei!' }).waitFor();
      phones.push(p);
    }
    const [ada, ben] = phones as [Page, Page];
    const next = () => host.locator('.next').click();
    await host.locator('.names button').nth(1).waitFor();
    await next();
    await host.locator('.slide').waitFor();
    await ada.getByRole('heading', { name: mode === 'full' ? 'Runde 1' : 'Augen nach vorne!' }).waitFor();
    await shot(host, `${mode}-1-folie`);
    await shot(ada, `${mode}-1-folie-handy`);
    await next();
    await host.getByLabel('Frage 1 von 4').waitFor();
    await next();
    await ada.getByLabel('Deine Antwort').fill('lisabon');
    await shot(host, `${mode}-2-tippen`);
    await shot(ada, `${mode}-2-tippen-handy`);
    await ada.getByRole('button', { name: 'Absenden' }).click();
    await ben.getByLabel('Deine Antwort').fill('Madrid');
    await ben.keyboard.press('Enter');
    await ada.getByRole('heading', { name: 'Richtig!' }).waitFor();
    await ben.getByText('Richtig: Lissabon', { exact: true }).waitFor();
    assert((await host.locator('.typed').innerText()).includes('Madrid'), 'Falsche Eingaben stehen auf der Leinwand');
    await shot(host, `${mode}-3-tippen-loesung`);
    await next();
    await host.locator('.ranking').waitFor();
    await next();
    await host.locator('.intro').waitFor();
    await next();
    for (const [p, x, y] of [[ada, 0.7, 0.4], [ben, 0.27, 0.67]] as const) {
      const pic = p.locator('.pin-image');
      await pic.waitFor();
      await p.waitForTimeout(600);
      const b = (await pic.boundingBox())!;
      assert(Math.abs(b.width / b.height - 1.5) < 0.02, 'Bild unverzerrt');
      await p.touchscreen.tap(b.x + b.width * x, b.y + b.height * y);
    }
    await shot(host, `${mode}-4-pin`);
    await shot(ada, `${mode}-4-pin-handy`);
    for (const p of phones) await p.getByRole('button', { name: 'Absenden' }).click();
    await ada.getByRole('heading', { name: 'Richtig!' }).waitFor();
    await ben.getByRole('heading', { name: 'Leider falsch' }).waitFor();
    assert(await host.locator('.stuck.hit').count() === 1 && await host.locator('.stuck').count() === 2, 'Alle Pins auf der Leinwand');
    await host.waitForTimeout(600);
    await shot(host, `${mode}-5-pin-loesung`);
    assert(await host.evaluate(() => document.documentElement.scrollHeight <= innerHeight), 'Kein Scrollen auf der Leinwand');
    await next();
    // Nach der letzten Wertung kommt keine Rangliste mehr.
    await host.locator('.intro').waitFor();
    await shot(host, `${mode}-6-umfrage-lesen`);
    await next();
    const name = (i: number) => (mode === 'full' ? ['Salami', 'Funghi', 'Hawaii'] : ['Kreis', 'Quadrat', 'Dreieck'])[i]!;
    await ada.getByRole('button', { name: name(0) }).click();
    await ada.getByRole('button', { name: name(2) }).click();
    await shot(ada, `${mode}-6-umfrage-handy`);
    await ada.getByRole('button', { name: 'Absenden' }).click();
    await ben.getByRole('button', { name: name(2) }).click();
    await ben.getByRole('button', { name: 'Absenden' }).click();
    await ada.getByRole('heading', { name: 'Augen nach vorne!' }).waitFor();
    assert((await host.locator('.chart').getAttribute('aria-label')) === 'Salami: 1, Funghi: 0, Hawaii: 2', 'Umfrage gezählt');
    assert(await host.locator('.dim').count() === 0, 'Keine Antwort gilt als falsch');
    await host.waitForTimeout(600);
    await shot(host, `${mode}-7-umfrage-ergebnis`);
    await next();
    await host.locator('.intro').waitFor();
    await next();
    await ada.getByLabel('Dein Wort').fill('Müde');
    await shot(host, `${mode}-8-wolke`);
    await shot(ada, `${mode}-8-wolke-handy`);
    for (const [p, word] of [[ada, 'Müde'], [ben, 'müde!']] as const) {
      await p.getByLabel('Dein Wort').fill(word);
      await p.getByRole('button', { name: 'Absenden' }).click();
    }
    await host.locator('.cloud').waitFor();
    assert(await host.locator('.cloud li').count() === 1, 'Gleiche Wörter zusammengefasst');
    await host.waitForTimeout(600);
    await shot(host, `${mode}-9-wolke-ergebnis`);
    await next();
    await host.getByRole('button', { name: 'Zur Übersicht' }).click();
    for (const p of phones) await p.context().close();
  }
  assert(errors.length === 0, `Keine Fehler ${errors.join()}`);
  console.log('\nAlles in Ordnung');
} catch (e) {
  console.error((e as Error).message, errors);
  for (const [i, p] of browser.contexts().flatMap((c) => c.pages()).entries()) await p.screenshot({ path: path.join(shots, `typ-fehler-${i}.png`) }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
  server.kill();
  await new Promise((r) => setTimeout(r, 300));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
}

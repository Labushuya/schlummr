// Durchlauf der Oberfläche im Browser. Aufruf: npm run e2e (braucht das Paket „playwright“)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { seed, asStorage } from './seed.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright');
const root = new URL('..', import.meta.url).pathname;
const PORT = '18911';
const TOKEN = randomUUID();
const srv = spawn('python3', [`${root}sync-server/server.py`], { env: { ...process.env, SCHLUMMR_TOKEN: TOKEN, SCHLUMMR_DB: ':memory:', SCHLUMMR_PORT: PORT, SCHLUMMR_WEB: `${root}app/src/main/assets/web` }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));
const browser = await chromium.launch();
const problems = [];
const AT = '2026-12-25T15:20:00+01:00';

async function phone({ at = AT, data = true, state = 'awake', w = 400, h = 860, birth = '2026-10-08' } = {}) {
  const now = new Date(at).getTime();
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: 'de-DE', timezoneId: 'Europe/Berlin', hasTouch: true });
  const p = await ctx.newPage();
  p.on('console', (m) => m.type() === 'error' && !/401|Failed to load/.test(m.text()) && problems.push(m.text()));
  p.on('pageerror', (e) => problems.push(e.message));
  await p.clock.install({ time: now });
  if (data) await p.addInitScript((s) => { if (!localStorage.getItem('schlummr.v1')) localStorage.setItem('schlummr.v1', s); }, asStorage(seed(now, birth, { state }), { theme: 'dark' }));
  await p.goto(`http://127.0.0.1:${PORT}/index.html`);
  await p.waitForSelector('h1, .ring-center');
  p.h1 = () => p.locator('h1').first().innerText();
  p.live = async () => (await p.clock.runFor(300), p.evaluate(() => globalThis.__schlummrLive));
  p.min = async (n) => { await p.clock.runFor(n * 60_000); };
  return p;
}
const theme = (p, t) => p.waitForFunction((x) => document.documentElement.dataset.theme === x, t, { timeout: 3000 });
const step = async (name, fn) => { try { await fn(); console.log('ok  ', name); } catch (e) { srv.kill(); console.error('FEHLER', name, e.message, String(e.stack).match(/ui\.e2e\.mjs:\d+/g)?.[0] ?? ''); process.exit(1); } };

await step('Ersteinrichtung mit Farbwelt und „Seit wann wach?“', async () => {
  const p = await phone({ data: false });
  assert.ok(await p.getByRole('button', { name: 'Los geht’s' }).isDisabled());
  // Ohne Kind sind Einstellungen erreichbar, und zurück geht es auch
  await p.getByLabel('Einstellungen').click();
  assert.equal(await p.getByRole('button', { name: /^Kind anlegen/ }).count(), 1);
  assert.equal(await p.evaluate(() => globalThis.__schlummr.onBack()), true);
  await p.getByRole('button', { name: 'Los geht’s' }).waitFor();
  await p.getByLabel('Name').fill('Jonas');
  await p.getByLabel('Geburtsdatum oder errechneter Termin').fill('2026-12-01');
  await p.getByRole('radio', { name: 'Pflaume' }).click();
  assert.equal(await p.evaluate(() => document.documentElement.dataset.palette), 'pflaume');
  await p.getByRole('button', { name: 'Los geht’s' }).click();
  assert.equal(await p.getByText('Seit wann ist Jonas wach?').count(), 1);
  await p.getByRole('button', { name: '30 min' }).click();
  assert.match(await p.h1(), /30 min/);
  await p.reload();
  assert.match(await p.h1(), /30 min/);
  assert.equal(await p.evaluate(() => document.documentElement.dataset.palette), 'pflaume');
});

await step('Ungeborenes Kind', async () => {
  const p = await phone({ data: false });
  await p.getByLabel('Name').fill('Krümel');
  await p.getByLabel('Geburtsdatum oder errechneter Termin').fill('2027-03-05');
  await p.getByRole('button', { name: 'Los geht’s' }).click();
  assert.match(await p.h1(), /Noch 70 Tage/);
  assert.equal(await p.locator('.quick').count(), 0);
  for (const t of ['Verlauf', 'Rhythmus', 'Auswertung', 'Heute']) await p.locator('.tabs').getByText(t).click();
});

await step('Schlaf im Kreis starten, direkt korrigieren, beenden, weiterschlafen', async () => {
  const p = await phone();
  await p.getByRole('button', { name: 'Schläft ein' }).click();
  assert.match(await p.locator('.ring-center').innerText(), /schläft seit/);
  let l = await p.live();
  assert.equal(l.timers[0].kind, 'sleep');
  assert.ok(l.timers[0].afterWake.delay > 0);
  assert.equal(l.reminders.filter((r) => r.key.startsWith('sleep')).length, 0);
  assert.match(await p.locator('.last').innerText(), /Schläft/);
  await p.getByRole('button', { name: 'Beginn 5 Minuten früher' }).click();
  await p.min(30.3);
  assert.match(await p.h1(), /35 min/);
  await p.getByRole('button', { name: 'Aufgewacht', exact: true }).click();
  assert.match(await p.locator('.last').innerText(), /Schlaf, 35 min/);
  assert.match(await p.locator('.ring-center').innerText(), /wach seit/);
  l = await p.live();
  assert.equal(l.timers.length, 0);
  assert.equal(l.reminders.length, 1);
  assert.ok(l.reminders[0].at > Date.parse(AT) + 30 * 60_000);
  await p.getByRole('button', { name: 'Ende 5 Minuten früher' }).click();
  assert.match(await p.locator('.last').innerText(), /Schlaf, 30 min/);
  await p.getByRole('button', { name: 'Schläft weiter' }).click();
  assert.match(await p.locator('.ring-center').innerText(), /schläft seit/);
});

await step('Beginn lässt sich nicht in den vorigen Schlaf schieben', async () => {
  const p = await phone();
  await p.getByRole('button', { name: 'Schläft ein' }).click();
  for (let i = 0; i < 20; i++) await p.getByRole('button', { name: 'Beginn 5 Minuten früher' }).click();
  assert.match(await p.locator('.last').innerText(), /seit 14:21/);
});

await step('Stillen: Vorschlag, Wechsel, Pause, Neustart, Karte, Seiten tauschen', async () => {
  const p = await phone();
  await p.locator('.quick button').nth(0).click();
  assert.equal(await p.getByText('jetzt dran').count(), 1);
  await p.locator('.side').nth(0).click();
  await p.min(7);
  await p.locator('.side').nth(1).click();
  await p.clock.runFor(125_000);
  assert.equal(await p.locator('.side b').nth(0).innerText(), '7:00');
  assert.match(await p.locator('.side b').nth(1).innerText(), /^2:0[45]$/);
  await p.locator('.side').nth(1).click();
  const paused = await p.locator('.side b').nth(1).innerText();
  await p.min(3);
  assert.equal(await p.locator('.side b').nth(1).innerText(), paused);
  await p.reload();
  await p.waitForSelector('.last.live');
  assert.match(await p.locator('.last').innerText(), /Pause/);
  await p.locator('.last').getByText('Weiter').click();
  await p.locator('.last').getByText('Fertig').click();
  assert.match(await p.locator('.last').innerText(), /links 7 min, rechts 2 min/);
  await p.getByRole('button', { name: 'Seiten tauschen' }).click();
  assert.match(await p.locator('.last').innerText(), /links 2 min, rechts 7 min/);
});

await step('Flasche, Brei und Windeln, Fehler direkt in der Karte beheben', async () => {
  const p = await phone();
  const last = p.locator('.last');
  await p.locator('.quick button').nth(1).click();
  await p.getByRole('button', { name: '10 ml mehr' }).click();
  await p.getByRole('radio', { name: 'Muttermilch' }).click();
  await p.getByRole('button', { name: '100 ml eintragen' }).click();
  assert.match(await last.innerText(), /Flasche, 100 ml\s+15:20, Muttermilch, gerade gespeichert/);
  await last.getByText('−10 ml').click();
  assert.match(await last.innerText(), /90 ml/);
  await p.locator('.quick button').nth(2).click();
  await p.getByLabel('Was gab es?').fill('Karotte');
  await p.getByRole('button', { name: 'Eintragen', exact: true }).click();
  assert.match(await last.innerText(), /Brei, Karotte/);
  const n = () => p.evaluate(() => globalThis.__schlummrStore.events.filter((e) => e.type === 'diaper').length);
  const before = await n();
  await p.locator('.quick button').nth(3).click();
  assert.equal(await n(), before + 1);
  assert.match(await last.innerText(), /Windel klein/);
  await last.getByRole('button', { name: 'Groß', exact: true }).click();
  assert.match(await last.innerText(), /Windel klein und groß/);
  await last.getByRole('button', { name: 'Klein', exact: true }).click();
  assert.match(await last.innerText(), /Windel groß/);
  await last.getByRole('button', { name: 'Zeit 5 Minuten früher' }).click();
  assert.match(await last.innerText(), /15:15/);
  await last.getByLabel('Eintrag löschen').click();
  assert.equal(await n(), before);
  await p.locator('.toast').getByText('Rückgängig').click();
  assert.equal(await n(), before + 1);
});

await step('Das Auge auf der Taste zeigt, was gerade ist', async () => {
  const p = await phone();
  const open = () => p.locator('.main-btn svg circle').count();
  assert.equal(await open(), 1, 'wach: offen');
  await p.getByRole('button', { name: 'Schläft ein' }).click();
  assert.equal(await open(), 0, 'schläft: zu');
  await p.getByRole('button', { name: 'Aufgewacht', exact: true }).click();
  assert.equal(await open(), 1);
});

await step('Größeres Kind: Essen statt Brei, mit Mahlzeit nach Uhrzeit, umstellbar', async () => {
  const p = await phone({ birth: '2025-05-15' });
  const last = p.locator('.last');
  assert.equal(await p.locator('.quick button').nth(2).locator('b').innerText(), 'Essen');
  await p.locator('.quick button').nth(2).click();
  assert.equal(await p.getByRole('radio', { name: 'Snack' }).getAttribute('aria-checked'), 'true', 'um 15:20');
  await p.getByRole('radio', { name: 'Mittag' }).click();
  await p.getByLabel('Was gab es?').fill('Nudeln');
  await p.getByRole('button', { name: 'Eintragen', exact: true }).click();
  assert.match(await last.innerText(), /Mittagessen, Nudeln/);
  // Nachtragen: Die Mahlzeit folgt der Uhrzeit, bis jemand selbst wählt
  await p.getByText('Nachtragen').click();
  await p.locator('.grid3').getByText('Essen', { exact: true }).click();
  const sheet = p.getByRole('dialog', { name: 'Essen nachtragen' });
  const meal = () => sheet.getByRole('radio', { checked: true }).first().innerText();
  const back = async () => { for (let i = 0; i < 12; i++) await sheet.getByRole('button', { name: 'Uhrzeit: 5 Minuten früher' }).click(); };
  assert.equal(await meal(), 'Snack', 'um 15:20');
  await back();
  assert.equal(await meal(), 'Snack', 'um 14:20, aber Mittagessen steht schon da');
  await p.locator('.sheet').getByLabel('Schließen').click();
  await last.getByLabel('Eintrag löschen').click();
  await p.getByText('Nachtragen').click();
  await p.locator('.grid3').getByText('Essen', { exact: true }).click();
  await back();
  assert.equal(await meal(), 'Mittag', 'um 14:20');
  await sheet.getByRole('radio', { name: 'Abend' }).click();
  await sheet.getByRole('button', { name: 'Uhrzeit: 5 Minuten früher' }).click();
  assert.equal(await meal(), 'Abend', 'selbst gewählt bleibt');
  await sheet.getByRole('radio', { name: 'Mittag' }).click();
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  assert.match(await last.innerText(), /Mittagessen/);
  // Zurück auf Brei
  await p.getByLabel('Kind wechseln oder bearbeiten').click();
  await p.getByRole('button', { name: 'Mila bearbeiten' }).click();
  await p.getByRole('radiogroup', { name: 'Beikost heißt' }).getByRole('radio', { name: 'Brei' }).click();
  await p.getByRole('button', { name: 'Speichern' }).click();
  assert.equal(await p.locator('.quick button').nth(2).locator('b').innerText(), 'Brei');
  const live = await p.live();
  assert.deepEqual([live.widget.food, live.widget.meals], ['Brei', []]);
});

await step('Töpfchen: einschalten, Ort mit einem Tipp ändern, nichts gekommen, Auswertung und Erinnerung', async () => {
  const p = await phone({ birth: '2024-12-10' });
  const last = p.locator('.last');
  const where = () => last.getByRole('radiogroup', { name: 'Wo?' });
  const tap = async (i) => { await p.locator('.quick button').nth(i).click(); await p.clock.runFor(200); };
  await tap(3);
  assert.equal(await where().count(), 0, 'ohne Töpfchen fragt niemand');
  await p.getByLabel('Kind wechseln oder bearbeiten').click();
  await p.getByRole('button', { name: 'Mila bearbeiten' }).click();
  await p.getByRole('switch', { name: /^Töpfchen/ }).click();
  await p.getByRole('button', { name: 'Speichern' }).click();
  await tap(3);
  assert.match(await last.innerText(), /Töpfchen klein/);
  await where().getByRole('radio', { name: 'Daneben' }).click();
  assert.match(await last.innerText(), /Daneben, klein/);
  await tap(4);
  assert.match(await last.innerText(), /Töpfchen groß/, 'daneben ist nie die Vorgabe');
  await where().getByRole('radio', { name: 'Windel' }).click();
  await tap(3);
  assert.match(await last.innerText(), /Windel klein/, 'wie zuletzt');
  await where().getByRole('radio', { name: 'Töpfchen' }).click();
  await last.getByRole('button', { name: 'Klein', exact: true }).click();
  assert.match(await last.innerText(), /Töpfchen, nichts gekommen/);
  const live = await p.live();
  assert.deepEqual([live.widget.places.map((x) => x[1]), live.widget.place], [['Töpfchen', 'Windel', 'Daneben'], 'potty']);
  const today = live.widget.week.days.at(-1);
  await p.locator('.tabs').getByText('Auswertung').click();
  // Gerade eben: daneben klein, Windel groß, Töpfchen ohne Ergebnis
  assert.match((await p.locator('main').innerText()).replace(/\u2060/g, ''), /Töpfchen\s+0-mal, 1-mal daneben/);
  assert.equal(today.potty, 0);
  await p.getByLabel('Einstellungen').click().catch(() => {});
  await p.locator('.tabs').getByText('Heute').click();
  await p.getByLabel(/^Einstellungen/).click();
  await p.locator('.group').getByText('Erinnerungen', { exact: true }).click();
  await p.getByRole('radiogroup', { name: 'Töpfchen' }).getByRole('radio', { name: '2 h' }).click();
  const r = (await p.live()).reminders.find((x) => x.key.startsWith('potty.'));
  assert.equal(r.what, 'diaper');
  assert.match(r.title, /Mila: aufs Töpfchen\?/);
});

await step('Zähne und Meilensteine: antippen, ändern, löschen, im Verlauf', async () => {
  const p = await phone({ birth: '2025-12-10' });
  await p.getByText('Nachtragen').click();
  await p.locator('.grid3').getByText('Zahn', { exact: true }).click();
  const tooth = p.getByRole('button', { name: /^Unten rechts, mittlerer Schneidezahn/ });
  await tooth.click();
  assert.match(await p.locator('.sheet').innerText(), /6\. bis 8\. Monat/);
  await p.getByRole('button', { name: 'Zahn ist da' }).click();
  assert.equal(await tooth.getAttribute('aria-pressed'), 'true');
  assert.match(await p.locator('main').innerText(), /1 von 20/);
  await p.locator('.pills').getByText('Lacht laut').click();
  await p.getByRole('button', { name: 'Speichern' }).click();
  assert.match(await p.locator('.events').innerText(), /Lacht laut/);
  assert.equal(await p.locator('.pills').getByText('Lacht laut').count(), 0, 'nicht zweimal');
  await p.getByRole('button', { name: 'Eigener' }).click();
  await p.getByLabel('Was war es?').fill('Erstes Mal im Meer');
  await p.getByLabel('Wann war es?').fill('2024-01-01');
  assert.match(await p.locator('.sheet').innerText(), /vor der Geburt/);
  assert.ok(await p.getByRole('button', { name: 'Speichern' }).isDisabled());
  await p.getByLabel('Wann war es?').fill('2026-08-03');
  await p.getByRole('button', { name: 'Speichern' }).click();
  assert.match(await p.locator('.events').innerText(), /Erstes Mal im Meer\s+mit 7 Monaten/);
  await p.locator('.tabs').getByText('Verlauf').click();
  await p.getByRole('radio', { name: 'Gesundheit' }).click();
  await p.locator('.event', { hasText: 'Neuer Zahn' }).click();
  await p.getByRole('button', { name: 'Doch nicht da, löschen' }).click();
  assert.equal(await p.locator('.event', { hasText: 'Neuer Zahn' }).count(), 0);
  await p.getByRole('button', { name: 'Rückgängig' }).click();
  assert.equal(await p.locator('.event', { hasText: 'Neuer Zahn' }).count(), 1);
});

await step('Milchvorrat: abpumpen, einlagern, auftauen, füttern, Flasche löschen legt zurück', async () => {
  const p = await phone({ birth: '2026-10-08' });
  const card = p.locator('.card', { hasText: 'Milchvorrat' });
  assert.equal(await card.count(), 0, 'ohne Vorrat keine Karte');
  await p.getByText('Nachtragen').click();
  await p.locator('.grid3').getByText('Abpumpen', { exact: true }).click();
  await p.getByRole('radiogroup', { name: 'Aufheben' }).getByRole('radio', { name: 'Kühlschrank' }).click();
  await p.getByRole('button', { name: 'Speichern' }).click();
  assert.match(await card.innerText(), /80 ml/);
  await p.locator('.last').getByText('+10 ml').click();
  assert.match(await card.innerText(), /90 ml/, 'die Portion zieht mit');
  await card.locator('button').click();
  await p.locator('.sheet .event').click();
  await p.getByRole('button', { name: 'In den Tiefkühler' }).click();
  await p.getByRole('button', { name: 'Rückgängig' }).click();
  await card.locator('button').click();
  assert.match(await p.locator('.sheet').innerText(), /Kühlschrank/);
  await p.getByRole('button', { name: 'Portion dazulegen' }).click();
  await p.getByRole('button', { name: '1 Portionen mehr' }).or(p.getByRole('button', { name: '1 Portion mehr' })).click();
  await p.getByRole('radio', { name: 'Tiefkühler' }).click();
  await p.getByRole('button', { name: 'Dazulegen' }).click();
  assert.match(await card.innerText(), /290 ml/, '90 und zweimal 100');
  await card.locator('button').click();
  await p.locator('.sheet .event', { hasText: '100 ml' }).first().click();
  await p.getByRole('button', { name: 'Auftauen' }).click();
  assert.match(await card.innerText(), /zuerst 100 ml bis morgen/);
  await p.locator('.quick button').nth(1).click();
  await p.getByRole('radio', { name: 'Muttermilch' }).click();
  await p.locator('.stock button', { hasText: '100 ml' }).first().click();
  await p.getByRole('button', { name: '100 ml eintragen' }).click();
  assert.match(await card.innerText(), /190 ml/);
  assert.equal((await p.live()).widget.milk.total, 190);
  await p.locator('.last').getByLabel('Eintrag löschen').click();
  assert.match(await card.innerText(), /290 ml/, 'Flasche gelöscht, Portion wieder da');
  await p.getByRole('button', { name: 'Rückgängig' }).click();
  assert.match(await card.innerText(), /190 ml/);
  const r = (await p.live()).reminders.filter((x) => x.key.startsWith('milk.'));
  assert.ok(r.length >= 1 && r.every((x) => x.what === 'milk'));
});

await step('Auswertung und Verlauf: jede Zahl mit der Hand nachgezählt', async () => {
  const p = await phone({ birth: '2025-05-15' });
  await p.evaluate(() => {
    const s = globalThis.__schlummrStore;
    const n = new Date(s.now());
    const t = (d, h) => new Date(n.getFullYear(), n.getMonth(), n.getDate() - d, h).getTime();
    for (let d = 0; d < 7; d++) for (const [meal, h] of [['breakfast', 7], ['lunch', 12], ['dinner', 18]]) if (t(d, h) < s.now() && (d + h) % 4) s.add(s.child.id, 'solid', t(d, h), t(d, h), { meal, food: '', amount: 'some' });
  });
  const counted = await p.evaluate(() => {
    const s = globalThis.__schlummrStore;
    const now = s.now();
    const all = [...s.records.values()].filter((e) => e.kind === 'event' && !e.deleted);
    const t = new Date(now);
    const day = (d) => [0, 1].map((x) => new Date(t.getFullYear(), t.getMonth(), t.getDate() - d + x).getTime());
    const one = (a, b) => {
      const on = all.filter((e) => e.start >= a && e.start < b);
      let asleep = 0;
      for (let m = a; m < Math.min(b, now); m += 60000) if (all.some((e) => e.type === 'sleep' && e.start <= m && (e.end ?? now) > m)) asleep++;
      const n = (f) => on.filter(f).length;
      return { asleep, breast: n((e) => e.type === 'breast'), bottle: n((e) => e.type === 'bottle'), ml: on.reduce((x, e) => x + (e.type === 'bottle' ? e.data.ml : 0), 0), solid: n((e) => e.type === 'solid'), wet: n((e) => e.type === 'diaper' && e.data.wet), dirty: n((e) => e.type === 'diaper' && e.data.dirty) };
    };
    return { days: Array.from({ length: 7 }, (_, d) => one(...day(d))), last: one(now - 864e5, now + 1) };
  });
  const min = (v) => Number(v.match(/(\d+) h/)?.[1] ?? 0) * 60 + Number(v.match(/h (\d+)|(\d+) min/)?.slice(1).find(Boolean) ?? 0);
  const num = (re, v) => Number(v.match(re)?.[1]?.replace(',', '.') ?? 0);
  const clean = async (l) => (await l.innerText()).replaceAll('\u2060', '').replaceAll('\u00a0', ' ');
  await p.locator('.tabs').getByText('Auswertung').click();
  const sum = await clean(p.locator('.sum'));
  const l = counted.last;
  assert.deepEqual([num(/(\d+)-mal getrunken/, sum), num(/(\d+)-mal gegessen/, sum), num(/(\d+) nasse/, sum), num(/(\d+)-mal groß/, sum)], [l.breast + l.bottle, l.solid, l.wet, l.dirty], sum);
  assert.ok(Math.abs(min(sum) - l.asleep) <= 1, `${sum} statt ${l.asleep}`);
  // Jeden Balken antippen und die Einzelheiten vergleichen
  for (let d = 0; d < 7; d++) {
    await p.locator('.chart').first().locator('.hit').nth(6 - d).click({ force: true });
    const f = await clean(p.locator('.pickday .facts'));
    const y = counted.days[d];
    const part = (a) => f.split(a)[1]?.split('\n').find((x) => x.trim()) ?? '';
    assert.ok(Math.abs(min(part('Nachtschlaf')) + min(part('Tagschlaf')) - y.asleep) <= 1, `Tag ${d}: ${f} statt ${y.asleep}`);
    assert.deepEqual([num(/(\d+)-mal/, part('Gestillt')), num(/(\d+)-mal/, part('Flasche')), num(/(\d+) ml/, part('Flasche')), num(/(\d+)-mal/, part('Essen')), num(/(\d+) klein/, part('Windeln')), num(/(\d+) groß/, part('Windeln'))], [y.breast, y.bottle, y.ml, y.solid, y.wet, y.dirty], `Tag ${d}: ${f}`);
  }
  const full = counted.days.slice(1);
  const avg = (f) => full.reduce((a, d) => a + f(d), 0) / full.length;
  // Angezeigt wird auf eine Stelle gerundet, gezählt wurde auf die Minute
  const near = (shown, exact, what) => assert.ok(Math.abs(shown - exact) < 0.06, `${what}: ${shown} statt ${exact}`);
  near(num(/Schlaf pro Tag, im Schnitt ([\d,]+) h/, await clean(p.locator('main'))), avg((d) => d.asleep / 60), 'Schlaf pro Tag');
  near(num(/Mahlzeiten pro Tag, im Schnitt ([\d,]+)/, await clean(p.locator('main'))), avg((d) => d.breast + d.bottle + d.solid), 'Mahlzeiten pro Tag');
  await p.locator('.tabs').getByText('Verlauf').click();
  const heads = await p.locator('main section .head-row span').allInnerTexts();
  heads.slice(0, 7).forEach((h, d) => {
    const v = h.replaceAll('\u2060', '');
    const y = counted.days[d];
    assert.deepEqual([num(/(\d+)-mal getrunken/, v), num(/(\d+)-mal gegessen/, v), num(/(\d+) klein/, v), num(/(\d+) groß/, v)], [y.breast + y.bottle, y.solid, y.wet, y.dirty], v);
  });
  // Das Widget sagt dasselbe
  const w = (await p.live()).widget;
  assert.deepEqual([num(/(\d+)-mal getrunken/, w.sum), num(/(\d+)-mal gegessen/, w.sum)], [counted.days[0].breast + counted.days[0].bottle, counted.days[0].solid]);
  near(min(w.week.mean) / 60, avg((d) => d.asleep / 60), 'Widget „Woche“');
});

await step('Die Karte zeigt auch zuletzt geänderte ältere Einträge', async () => {
  const p = await phone();
  await p.locator('.day .event', { hasText: 'Schlaf, 42 min' }).click();
  await p.getByRole('button', { name: 'Aufgewacht: 5 Minuten später' }).click();
  await p.getByRole('button', { name: 'Speichern' }).click();
  assert.match(await p.locator('.last').innerText(), /Schlaf, 47 min\s+10:58 bis 11:45, gerade gespeichert/);
});

await step('Nachtragen mit Zeiträdern, Überschneidung und automatischem Vortag', async () => {
  const p = await phone();
  await p.getByText('Nachtragen').click();
  await p.locator('.grid3').getByText('Schlaf').click();
  assert.match(await p.locator('.note').innerText(), /Überschneidet sich mit dem Schlaf von 13:12 bis 14:21/);
  assert.ok(await p.getByRole('button', { name: 'Speichern' }).isDisabled());
  await p.getByRole('button', { name: /^Eingeschlafen: 14:20/ }).click();
  await p.locator('.wheel').nth(1).evaluate((e) => { e.scrollTop = 40 * 44; });
  await p.clock.runFor(300);
  assert.equal(await p.getByRole('button', { name: /^Eingeschlafen: 14:40/ }).count(), 1);
  await p.getByRole('button', { name: 'Aufgewacht: 5 Minuten früher' }).click();
  assert.equal(await p.getByText('35 min Schlaf').count(), 1);
  await p.getByLabel('Notiz').fill('in der Trage');
  await p.getByRole('button', { name: 'Speichern' }).click();
  assert.match(await p.h1(), /5 min/);
  await p.locator('.day').getByText('in der Trage').click();
  await p.getByText('Eintrag löschen').click();
  assert.equal(await p.getByText('in der Trage').count(), 0);
  // 23 Uhr kann um 15:20 nur gestern gewesen sein
  await p.getByText('Nachtragen').click();
  await p.locator('.grid3').getByText('Windel').click();
  await p.getByRole('button', { name: /^Uhrzeit: 15:20/ }).click();
  await p.locator('.wheel').nth(0).getByText('23', { exact: true }).click();
  assert.match(await p.locator('.timefield').innerText(), /Gestern/);
  await p.getByRole('button', { name: 'Speichern' }).click();
  assert.match(await p.locator('.last').innerText(), /23:20/);
});

await step('Abpumpen, Gewicht und Größe eintragen und auswerten', async () => {
  const p = await phone();
  const add = async (n) => { await p.getByText('Nachtragen').click(); await p.locator('.grid3').getByText(n).click(); };
  await add('Abpumpen');
  await p.getByRole('button', { name: '10 ml mehr' }).click();
  await p.getByRole('radio', { name: 'Links' }).click();
  await p.getByRole('button', { name: 'Speichern' }).click();
  assert.match(await p.locator('.last').innerText(), /Abgepumpt, 90 ml\s+15:20, Links/);
  await add('Gewicht, Größe');
  assert.ok(await p.getByRole('button', { name: 'Speichern' }).isDisabled());
  await p.getByLabel('Gewicht in Gramm').fill('54');
  assert.match(await p.locator('.sheet .note').innerText(), /Stimmt der Wert/);
  await p.getByLabel('Gewicht in Gramm').fill('5420');
  await p.getByLabel('Größe in cm').fill('58,5');
  await p.getByRole('button', { name: 'Speichern' }).click();
  assert.match(await p.locator('.last').innerText(), /5,42 kg, 58,5 cm/);
  await p.evaluate(() => { const s = globalThis.__schlummrStore; s.add(s.child.id, 'growth', s.now() - 7 * 864e5, s.now() - 7 * 864e5, { g: 5240 }); });
  await p.locator('.tabs').getByText('Auswertung').click();
  const text = await p.locator('.page').innerText();
  assert.match(text, /Abgepumpt pro Tag/);
  assert.match(text, /\+180 g in 7 Tagen/);
  await p.locator('.tabs').getByText('Heute').click();
  // Älterer Eintrag zuletzt geändert: mit Tag
  await p.evaluate(() => { const s = globalThis.__schlummrStore; const e = s.events.find((x) => x.type === 'growth'); s.update(e.id, { note: 'U3' }); });
  assert.match(await p.locator('.last').innerText(), /Freitag, 18\. Dezember, 15:20/);
});

await step('Medikamente: anlegen, geben, erinnern, warnen', async () => {
  const p = await phone();
  await p.locator('.tabs').getByText('Gesundheit').click();
  await p.getByRole('button', { name: 'Vitamin D anlegen' }).click();
  assert.equal(await p.getByText('Empfohlen wird Vitamin D täglich').count(), 1);
  await p.getByLabel('Menge pro Gabe, wie auf dem Rezept').fill('1 Tablette');
  await p.getByLabel('1. Uhrzeit').fill('16:00');
  await p.getByRole('button', { name: 'Speichern' }).click();
  let l = await p.live();
  assert.equal(l.reminders.filter((r) => r.key.startsWith('med.')).length, 3);
  assert.equal(l.reminders.find((r) => r.key.startsWith('med.')).at, Date.parse('2026-12-25T16:00:00+01:00'));
  // Zur Uhrzeit steht es auf der Startseite, ein Tipp trägt es ein
  await p.min(45);
  await p.locator('.tabs').getByText('Heute').click();
  assert.match(await p.locator('.due').innerText(), /Vitamin D, 1 Tablette[\s\S]*Geplant für 16:00/);
  assert.deepEqual((await p.live()).due.length, 1);
  await p.locator('.due').getByText('Gegeben').click();
  assert.equal(await p.locator('.due').count(), 0);
  assert.match(await p.locator('.last').innerText(), /Vitamin D/);
  assert.deepEqual((await p.live()).due, []);
  // Ein zweites Mal am selben Tag fragt erst nach
  await p.locator('.tabs').getByText('Gesundheit').click();
  await p.locator('.med').getByText('Eintragen').click();
  assert.equal(await p.getByText('Mehr ist für heute nicht eingeplant').count(), 1);
  await p.locator('.sheet').getByLabel('Schließen').click();
  // Bei Bedarf mit eigenem Abstand
  await p.getByRole('button', { name: 'Anlegen' }).click();
  await p.getByLabel('Name').fill('Fiebersaft');
  await p.getByRole('radio', { name: 'Bei Bedarf' }).click();
  await p.getByLabel('Abstand in Stunden').fill('sechs');
  assert.ok(await p.getByRole('button', { name: 'Speichern' }).isDisabled());
  await p.getByLabel('Abstand in Stunden').fill('6');
  await p.getByRole('button', { name: 'Speichern' }).click();
  await p.locator('.med', { hasText: 'Fiebersaft' }).getByText('Eintragen').click();
  assert.match(await p.locator('.med', { hasText: 'Fiebersaft' }).innerText(), /Zuletzt 16:05, frühestens wieder ab 22:05/);
  await p.locator('.toast').getByText('Rückgängig').click();
  assert.match(await p.locator('.med', { hasText: 'Fiebersaft' }).innerText(), /Noch nicht gegeben/);
  await p.getByLabel('Fiebersaft ändern').click();
  await p.getByText('Mittel beenden').click();
  assert.equal(await p.locator('.med').count(), 1);
  await p.getByText('Beendet (1)').click();
  assert.equal(await p.locator('.picklist').getByText('Fiebersaft').count(), 1);
});

await step('Temperatur: Fieber bei kleinen Babys fällt auf', async () => {
  const p = await phone();
  await p.getByText('Nachtragen').click();
  await p.locator('.grid3').getByText('Temperatur').click();
  assert.equal(await p.locator('.sheet .note').count(), 0);
  await p.getByLabel('Temperatur grob einstellen').fill('379');
  assert.equal(await p.locator('.sheet [role=alert]').count(), 0);
  await p.getByLabel('0,1 °C mehr').click();
  assert.match(await p.locator('.sheet [role=alert]').innerText(), /unter drei Monaten[\s\S]*116 117/);
  await p.getByRole('button', { name: 'Speichern' }).click();
  assert.match(await p.locator('.last').innerText(), /38,0 °C/);
  await p.getByRole('button', { name: '+0,1 °C' }).click();
  assert.match(await p.locator('.last').innerText(), /38,1 °C/);
  await p.locator('.tabs').getByText('Gesundheit').click();
  assert.equal(await p.locator('main [role=alert]').count(), 1);
});

await step('Vorsorge: Termin, Erinnerung am Vorabend, abhaken', async () => {
  const p = await phone();
  await p.locator('.tabs').getByText('Gesundheit').click();
  await p.locator('.event', { hasText: 'U4' }).first().click();
  assert.match(await p.locator('.sheet').innerText(), /8\. Dez\. 2026 bis 7\. Feb\. 2027/);
  await p.getByRole('radio', { name: 'Termin' }).click();
  await p.getByLabel('Tag').fill('2026-12-20');
  assert.ok(await p.getByRole('button', { name: 'Speichern' }).isDisabled());
  await p.getByLabel('Tag').fill('2026-12-26');
  await p.getByLabel('Uhrzeit').fill('10:30');
  await p.getByLabel('Fragen für den Termin').fill('Schläft abends schlecht ein');
  await p.getByRole('button', { name: 'Speichern' }).click();
  const r = (await p.live()).reminders.find((x) => x.key.startsWith('care.u4'));
  assert.equal(r.at, Date.parse('2026-12-25T18:00:00+01:00'));
  assert.equal(r.what, 'health');
  await p.locator('.tabs').getByText('Heute').click();
  assert.match(await p.locator('.home').innerText(), /U4\s*Morgen um 10:30/);
  await p.min(24 * 60);
  assert.match(await p.locator('.ask').innerText(), /War die U4 schon\?/);
  await p.getByRole('button', { name: 'Ja, eintragen' }).click();
  await p.getByRole('button', { name: 'Speichern' }).click();
  assert.equal(await p.getByText('War die U4 schon?').count(), 0);
  // Was sonst ansteht, lässt sich vertagen
  await p.getByRole('button', { name: 'In zwei Wochen fragen' }).click();
  assert.equal(await p.getByText('Schon einen Termin gemacht?').count(), 0);
  await p.locator('.tabs').getByText('Verlauf').click();
  await p.getByRole('radio', { name: 'Gesundheit' }).click();
  await p.locator('.event', { hasText: 'U4' }).click();
  assert.equal(await p.getByRole('radio', { name: 'Erledigt' }).getAttribute('aria-checked'), 'true');
  await p.locator('.sheet').getByLabel('Schließen').click();
  // Bericht für die Praxis, mit einem Kürzel aus der Benachrichtigung hierher
  await p.evaluate(() => globalThis.__schlummr.onShortcut('health', 'kind-1'));
  await p.getByRole('button', { name: 'Bericht' }).click();
  await p.getByRole('radio', { name: '30 Tage' }).click();
  await p.getByRole('button', { name: /Drucken/ }).click();
  await p.waitForFunction(() => globalThis.__schlummrReport);
  const html = await p.evaluate(() => globalThis.__schlummrReport);
  assert.match(html, /<h1>Mila<\/h1>/);
  assert.match(html, /Schläft abends schlecht ein/);
  assert.match(html, /Tag für Tag/);
});

await step('Einträge im Kreis antippen', async () => {
  const p = await phone();
  await p.locator('.slept').last().click();
  assert.equal(await p.getByRole('dialog', { name: 'Schlaf ändern' }).count(), 1);
  await p.getByLabel('Schließen').click();
  await p.locator('.mark').last().click();
  assert.equal(await p.getByRole('dialog', { name: /ändern/ }).count(), 1);
});

await step('Zurück-Taste und App-Kürzel', async () => {
  const p = await phone();
  await p.locator('.quick button').nth(1).click();
  assert.equal(await p.evaluate(() => globalThis.__schlummr.onBack()), true);
  await p.locator('.sheet').waitFor({ state: 'detached' });
  await p.locator('.tabs').getByText('Verlauf').click();
  assert.equal(await p.evaluate(() => globalThis.__schlummr.onBack()), true);
  await p.locator('.quick').waitFor();
  assert.equal(await p.evaluate(() => globalThis.__schlummr.onBack()), false);
  await p.evaluate(() => globalThis.__schlummr.onShortcut('sleep'));
  assert.match(await p.locator('.ring-center').innerText(), /schläft seit/);
});

await step('Änderung aus der Benachrichtigung kommt in der Oberfläche an', async () => {
  const p = await phone({ state: 'asleep', at: '2026-12-25T13:40:00+01:00' });
  assert.match(await p.locator('.ring-center').innerText(), /schläft seit/);
  await p.evaluate(() => {
    const s = globalThis.__schlummrStore.runningSleep('kind-1');
    globalThis.__schlummr.onRecords([{ ...s, end: Date.now(), updatedAt: Date.now() }]);
  });
  assert.match(await p.locator('.ring-center').innerText(), /wach seit/);
});

await step('Rotlicht, Auswertung 30 Tage, Alter durchblättern', async () => {
  const p = await phone();
  await p.getByLabel('Rotlicht für die Nacht').click();
  await theme(p, 'red');
  await p.getByLabel('Rotlicht für die Nacht').click();
  await theme(p, 'dark');
  await p.locator('.tabs').getByText('Auswertung').click();
  for (const r of ['14 Tage', '30 Tage']) await p.getByRole('radio', { name: r }).click();
  await p.locator('.tabs').getByText('Rhythmus').click();
  const s = p.getByLabel('Alter in Wochen');
  for (const w of ['0', '3', '20', '40', '70', '110', '156']) { await s.fill(w); assert.match(await p.h1(), new RegExp(`^${Number(w) + 1}\\. Lebenswoche`)); }
});

await step('Zwei Handys gleichen sich ab', async () => {
  const a = await phone();
  const b = await phone({ data: false });
  const connect = async (p) => {
    await p.evaluate(([u, t]) => globalThis.__schlummrStore.connect(u, t), [`http://127.0.0.1:${PORT}`, TOKEN]);
  };
  await connect(a);
  await connect(b);
  await b.waitForSelector('.quick');
  assert.match(await b.h1(), /59 min/);
  await b.getByRole('button', { name: 'Schläft ein' }).click();
  await b.clock.runFor(1500);
  await b.waitForFunction(() => globalThis.__schlummrStore.dirty.size === 0);
  await a.clock.runFor(31_000);
  await a.waitForFunction(() => /schläft seit/.test(document.querySelector('.ring-center')?.textContent ?? ''));
});

await step('Aussetzer im WLAN: kein flackernder Hinweis', async () => {
  const p = await phone();
  let down = 0;
  await p.route('**/sealed', (r) => (down-- > 0 ? r.abort() : r.continue()));
  await p.evaluate(([u, t]) => globalThis.__schlummrStore.connect(u, t), [`http://127.0.0.1:${PORT}`, TOKEN]);
  await p.getByLabel('Einstellungen').click();
  const row = () => p.getByRole('button', { name: /^Zwei Handys/ }).innerText();
  // Zusehen, was in der Zeile steht, auch zwischendurch
  const watch = async (seconds) => { const seen = new Set(); for (let i = 0; i < seconds; i++) { await p.clock.runFor(1000); await p.waitForTimeout(15); seen.add(/nicht erreichbar/.test(await row())); } return [...seen]; };
  await watch(3);
  down = 1;
  assert.deepEqual(await watch(45), [false], 'ein einzelner Aussetzer bleibt unsichtbar');
  down = 1e6;
  await watch(70);
  assert.deepEqual(await watch(65), [true], 'ein echter Ausfall steht ruhig da');
  await p.getByRole('button', { name: /^Zwei Handys/ }).click();
  assert.match(await p.locator('.sheet [role=alert]').innerText(), /nicht erreichbar: die Verbindung ist abgerissen/);
  down = 0;
  await p.getByRole('button', { name: 'Jetzt abgleichen' }).click();
  await p.locator('.sheet [role=alert]').waitFor({ state: 'detached' });
  assert.match(await p.locator('.sheet').innerText(), /2 Aussetzer in 24 Stunden, zuletzt um/);
});

await step('Zweites Handy beim ersten Start verbinden, Rückfragen klären', async () => {
  const url = `http://127.0.0.1:${PORT}`;
  const rest = async (p) => { await p.clock.runFor(1500); await p.waitForFunction(() => globalThis.__schlummrStore.syncState !== 'busy'); };
  const sync = async (...ps) => { for (let i = 0; i < 2; i++) for (const p of ps) { await p.evaluate(() => globalThis.__schlummrStore.sync()); await rest(p); } };
  const a = await phone({ data: false });
  // Beide legen dasselbe Kind selbst an und verbinden sich erst danach
  const add = async (p) => { await p.getByLabel('Name').fill('Frida'); await p.getByLabel('Geburtsdatum oder errechneter Termin').fill('2026-11-20'); await p.getByRole('button', { name: 'Los geht’s' }).click(); await p.locator('.quick').waitFor(); };
  await add(a);
  const join = async (p, name) => { await p.getByLabel('Dieses Handy heißt').fill(name); await p.getByLabel('Adresse des Servers').fill(url); await p.getByLabel('Zugangsschlüssel').fill(TOKEN); await p.getByRole('button', { name: 'Verbinden und abgleichen' }).click(); await rest(p); };
  await a.getByLabel('Einstellungen').click();
  await a.getByRole('button', { name: /^Zwei Handys Nicht eingerichtet/ }).click();
  await join(a, 'Papas Handy');
  await a.locator('.sheet').getByLabel('Schließen').click();
  await a.locator('.tabs').getByText('Heute').click();
  const b = await phone({ data: false });
  await b.getByRole('button', { name: 'Mit einem anderen Handy verbinden' }).click();
  await join(b, 'Mamas Handy');
  await b.locator('.quick').waitFor();
  // Das Blatt schließt sich von selbst, sobald das Kind da ist
  await b.locator('.sheet').waitFor({ state: 'detached' });
  const c = await phone({ data: false });
  await add(c);
  await c.evaluate(([u, t]) => globalThis.__schlummrStore.connect(u, t), [url, TOKEN]);
  await rest(c);
  assert.match(await c.locator('.ask').innerText(), /Frida ist doppelt angelegt/);
  await c.getByRole('button', { name: 'Zusammenlegen' }).click();
  await sync(c, b, a);
  for (const p of [a, b, c]) assert.equal(await p.evaluate(() => globalThis.__schlummrStore.children.filter((k) => k.name === 'Frida').length), 1);
  const kid = await c.evaluate(() => globalThis.__schlummrStore.child.id);
  for (const p of [a, b]) await p.evaluate((id) => globalThis.__schlummrStore.set({ currentChild: id }), kid);
  // Beide tragen dieselbe Windel ein
  await a.locator('.quick button').nth(3).click();
  await b.locator('.quick button').nth(3).click();
  await sync(a, b);
  assert.match(await b.locator('.ask').innerText(), /Doppelt eingetragen[^]*Papas Handy[^]*Windel klein/);
  await b.locator('.option').first().click();
  await sync(b, a);
  assert.equal(await a.locator('.ask').count(), 0);
  // Beide ändern dieselbe Angabe
  const id = await a.evaluate(() => { const s = globalThis.__schlummrStore; return s.add(s.child.id, 'bottle', s.now(), s.now(), { ml: 90, what: 'pre' }).id; });
  await sync(a, b);
  for (const [p, ml] of [[a, 60], [b, 150]]) await p.evaluate(([i, m]) => globalThis.__schlummrStore.update(i, { data: { ml: m, what: 'pre' } }), [id, ml]);
  await sync(a, b);
  assert.match(await b.locator('.ask').innerText(), /welcher stimmt[^]*Dieses Handy[^]*150 ml[^]*Anderes Handy[^]*60 ml/);
  await b.locator('.option').nth(1).click();
  await sync(b, a);
  for (const p of [a, b]) assert.equal(await p.evaluate((i) => globalThis.__schlummrStore.records.get(i).data.ml, id), 60);
  // Übersicht der Handys
  await b.getByLabel('Einstellungen').click();
  await b.getByRole('button', { name: /^Zwei Handys Abgeglichen um/ }).click();
  assert.match(await b.locator('.devices').innerText(), /Papas Handy/);
  // Wer hat eingetragen, und Einladung per QR-Code
  await b.getByRole('button', { name: 'QR-Code zeigen' }).click();
  assert.equal(await b.locator('.qr path').count(), 1);
  await b.locator('.sheet').getByLabel('Schließen').click();
  await b.locator('.tabs').getByText('Heute').click();
  assert.match(await b.locator('.day').innerText(), /Papas Handy/);
  const page = await b.context().newPage();
  await page.goto(`${url}/verbinden#${TOKEN}`);
  const link = await page.getByRole('link', { name: 'In schlummr öffnen' }).getAttribute('href');
  assert.equal(link, `intent://verbinden?u=${encodeURIComponent(url)}&t=${TOKEN}#Intent;scheme=schlummr;package=io.github.labushuya.schlummr;end`);
  await page.goto('about:blank');
  await page.goto(`${url}/verbinden#kurz`);
  assert.equal(await page.getByRole('link', { name: 'In schlummr öffnen' }).count(), 0);
  // Einladung auf einem frischen Handy: erst nach Zustimmung verbinden
  const d = await phone({ data: false });
  await d.evaluate(([u, t]) => globalThis.__schlummr.onInvite(u, t), [url, TOKEN]);
  await d.getByLabel('Dieses Handy heißt').fill('Omas Handy');
  assert.equal(await d.evaluate(() => globalThis.__schlummrStore.settings.syncUrl), '');
  await d.getByRole('button', { name: 'Verbinden und abgleichen' }).click();
  await rest(d);
  await d.locator('.quick').waitFor();
});

await step('Nach einem Update steht einmal da, was neu ist', async () => {
  const p = await phone();
  const ctx = p.context();
  await p.close();
  const q = await ctx.newPage();
  await q.addInitScript(() => {
    const real = JSON.parse(localStorage.getItem('schlummr.v1') ?? '{"records":{},"kv":{}}');
    globalThis.SchlummrNative = new Proxy({
      load: () => JSON.stringify({ records: Object.values(real.records), kv: { theme: 'dark', seenVersion: '0.2.1' } }),
      version: () => '0.3.0', updatesSupported: () => false, batteryFree: () => true, textZoom: () => 100, copy: (x) => { globalThis.__copied = x; }, canPinWidget: () => false, backupState: () => '{"on":false}', systemDark: () => true, notificationsAllowed: () => true, exactAlarmsAllowed: () => true, setKv: (k, v) => { (globalThis.__kv ??= {})[k] = v; },
    }, { get: (t, k) => t[k] ?? (() => {}) });
  });
  await q.goto(`http://127.0.0.1:${PORT}/index.html`);
  const sheet = q.getByRole('dialog', { name: 'Neu in Version 0.3.0' });
  await sheet.waitFor();
  assert.match(await sheet.innerText(), /Einstellungen neu geordnet/);
  assert.doesNotMatch(await sheet.innerText(), /0\.2\.1|Play Protect/);
  await sheet.getByRole('button', { name: 'Alles klar' }).click();
  await sheet.waitFor({ state: 'detached' });
  assert.equal(await q.evaluate(() => globalThis.__kv.seenVersion), '"0.3.0"');
});

await step('Betrieb mit Android-Brücke (nachgebildet)', async () => {
  const now = Date.parse(AT);
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 }, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => problems.push(e.message));
  await p.clock.install({ time: now });
  await p.addInitScript((recs) => {
    const s = (globalThis.__fake = { calls: [], recs: new Map(recs.map((r) => [r.id, r])), kv: { theme: 'dark', syncUrl: 'http://pi:8787', syncToken: 'x'.repeat(16) }, live: null, allowed: false, update: { version: '0.3.0', notes: '## Neu\n- **Schneller** eintragen', size: 2100000 } });
    const later = (f) => setTimeout(f, 0);
    const str = (v) => { if (typeof v !== 'string') throw new Error('kein Text: ' + typeof v); return v; };
    globalThis.SchlummrNative = {
      load: () => JSON.stringify({ records: [...s.recs.values()], kv: s.kv }),
      put: (j) => { for (const r of JSON.parse(str(j))) s.recs.set(r.id, r); },
      setKv: (k, v) => { s.kv[str(k)] = JSON.parse(str(v)); },
      setLive: (j) => { s.live = JSON.parse(str(j)); s.calls.push('live'); },
      setBars: (d, c) => { if (!/^#[0-9a-f]{6}$/i.test(c)) throw new Error('Farbe ' + c); },
      ready: () => { s.ready = true; later(() => globalThis.__schlummr.onInsets(32, 20, 0, 0)); },
      systemDark: () => true, textZoom: () => 100, copy: (x) => { globalThis.__copied = x; }, haptic: () => {}, version: () => '0.2.0', updatesSupported: () => true, installAllowed: () => s.allowed, openInstallSettings: () => { s.allowed = true; },
      checkUpdate: (id) => { s.calls.push('check'); later(() => globalThis.__schlummr.resolve(id, s.update)); },
      installUpdate: (id) => { s.calls.push('install'); later(() => { globalThis.__schlummr.onUpdateProgress(40); }); s.installId = id; }, openUrl: (u) => s.calls.push(str(u)),
      notificationsAllowed: () => false, requestNotifications: () => s.calls.push('ask'),
      exactAlarmsAllowed: () => false, openExactAlarmSettings: () => {}, batteryFree: () => false, openBatterySettings: () => s.calls.push('battery'),
      canPinWidget: () => true, pinWidget: (which) => s.calls.push(`pin ${which}`), plan: () => s.calls.push('plan'),
      backupState: () => JSON.stringify(s.backup ?? { on: false, name: '', at: 0, error: false }), backupOff: () => { s.backup = null; },
      chooseBackupFolder: (id) => { s.backup = { on: true, name: 'schlummr', at: Date.now(), error: false }; later(() => globalThis.__schlummr.resolve(id, true)); }, backupNow: (id) => later(() => globalThis.__schlummr.resolve(id, true)),
      exportFile: (id, name, mime, text) => { s.file = { name, mime, text }; later(() => globalThis.__schlummr.resolve(id, true)); },
      importFile: (id) => later(() => globalThis.__schlummr.resolve(id, s.file.text)),
      post: (id, url, token, body) => { s.sent = JSON.parse(str(body)); s.url = url; later(() => globalThis.__schlummr.resolve(id, { status: 200, body: JSON.stringify({ cursor: 5, changes: [] }) })); },
    };
  }, seed(now, '2026-10-08'));
  await p.goto(`http://127.0.0.1:${PORT}/index.html`);
  await p.waitForSelector('.quick');
  await p.clock.runFor(500);
  const fake = (f) => p.evaluate(f);
  assert.equal(await fake(() => globalThis.__fake.ready), true);
  assert.equal(await fake(() => document.documentElement.style.getPropertyValue('--safe-top')), '32px');
  assert.equal(await fake(() => globalThis.__fake.live.reminders.length), 1);
  await p.getByRole('button', { name: 'Schläft ein' }).click();
  await p.clock.runFor(3000);
  assert.equal(await fake(() => globalThis.__fake.live.timers[0].kind), 'sleep');
  assert.equal(await fake(() => globalThis.__fake.sent.changes.length), 1);
  assert.equal(await fake(() => globalThis.__fake.url), 'http://pi:8787/sealed');
  assert.deepEqual(await fake(() => globalThis.__fake.kv.dirty), []);
  // Pause beim Stillen darf Android nicht im Sekundentakt beschäftigen
  await p.locator('.quick button').nth(0).click();
  await p.locator('.side').nth(0).click();
  await p.clock.runFor(5000);
  await p.locator('.side').nth(0).click();
  await p.clock.runFor(1500);
  const n = await fake(() => globalThis.__fake.calls.filter((c) => c === 'live').length);
  await p.clock.runFor(20_000);
  assert.equal(await fake(() => globalThis.__fake.calls.filter((c) => c === 'live').length), n);
  await p.getByRole('button', { name: 'Schließen' }).click();
  await p.getByLabel('Einstellungen').click();
  assert.deepEqual(await p.locator('.group h2').allInnerTexts(), ['Familie', 'Im Alltag', 'Eure Daten', 'Über die App']);
  await p.getByText('Alles sichern').click();
  await p.clock.runFor(300);
  assert.match(await fake(() => globalThis.__fake.file.name), /^schlummr-2026-12-25\.json$/);
  await p.getByText('Sicherung einlesen').click();
  await p.clock.runFor(300);
  assert.match(await p.locator('.toast').innerText(), /Alles war schon vorhanden/);
  await p.getByRole('button', { name: /^Erinnerungen In Android ausgeschaltet/ }).click();
  assert.equal(await p.getByText('Benachrichtigungen sind für schlummr ausgeschaltet.').count(), 1);
  await p.getByRole('switch', { name: 'Vor dem Schlaffenster' }).click();
  await p.locator('.sheet').getByLabel('Schließen').click();
  assert.equal(await p.getByRole('button', { name: /^Erinnerungen Aus/ }).count(), 1);
  await p.getByRole('button', { name: /^Automatisch sichern Aus/ }).click();
  await p.getByRole('button', { name: 'Ordner auswählen' }).click();
  await p.clock.runFor(100);
  assert.match(await p.locator('.sheet').innerText(), /Ordner „schlummr“, zuletzt heute um/);
  await p.locator('.sheet').getByLabel('Schließen').click();
  assert.equal(await p.getByRole('button', { name: /^Automatisch sichern Täglich, zuletzt heute/ }).count(), 1);
  await p.getByRole('button', { name: /^Widgets/ }).click();
  for (const n of ['Überblick', 'Schlaf', 'Tageskreis', 'Eintragen', 'Zuletzt', 'Tagesverlauf', 'Woche', 'Milchvorrat', 'Taste Schlaf', 'Taste Stillen', 'Taste Flasche', 'Taste Brei', 'Taste Klein', 'Taste Groß']) await p.getByRole('button', { name: `${n} hinzufügen`, exact: true }).click();
  assert.deepEqual(await fake(() => globalThis.__fake.calls.filter((c) => c.startsWith('pin'))), ['today', 'sleep', 'ring', 'quick', 'ago', 'log', 'week', 'milk', 'one-sleep', 'one-breast', 'one-bottle', 'one-solid', 'one-wet', 'one-dirty'].map((k) => `pin ${k}`));
  assert.ok(await p.locator('.widgets img').evaluateAll((l) => l.length === 8 && l.every((i) => i.complete && i.naturalWidth > 100)), 'Bilder der Widgets fehlen');
  await p.locator('.sheet').getByLabel('Schließen').click();
  // Update: von selbst gefunden, erst Freigabe, dann Fortschritt, Fehler und neuer Versuch
  assert.equal(await fake(() => globalThis.__fake.calls.filter((c) => c === 'check').length), 1);
  await p.getByRole('button', { name: /^Version 0.2.0 0.3.0 liegt bereit/ }).click();
  assert.equal(await p.locator('.sheet').getByText('Schneller eintragen').count(), 1);
  await p.locator('.sheet').getByLabel('Schließen').click();
  await p.getByRole('button', { name: 'Schließen' }).click();
  await p.getByRole('button', { name: 'Aktualisieren' }).click();
  assert.match(await p.locator('.update').innerText(), /Version 0.3.0 ist da[^]*Installiert ist 0.2.0[^]*Schneller eintragen[^]*einmalig erlauben/);
  await p.getByRole('button', { name: 'Erlauben' }).click();
  await p.getByRole('button', { name: 'Aktualisieren' }).click();
  await p.clock.runFor(100);
  assert.match(await p.locator('.update').innerText(), /Lädt, 40 %/);
  await p.evaluate(() => globalThis.__schlummr.reject(globalThis.__fake.installId, 'checksum'));
  assert.match(await p.locator('.update').innerText(), /beschädigt und wurde verworfen/);
});

await step('Hintergrundseite: abgleichen, Timer und Erinnerungen neu setzen', async () => {
  const url = `http://127.0.0.1:${PORT}`;
  const now = Date.now();
  const kid = { id: 'bg-kind', kind: 'child', name: 'Nora', birth: '2026-10-08', updatedAt: now - 9e6 };
  const post = (changes, dev) => fetch(`${url}/sync`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` }, body: JSON.stringify({ v: 2, cursor: 0, changes, bases: {}, device: { id: dev, name: dev, app: '0.4.0' } }) });
  await post([kid, { id: 'bg-schlaf', kind: 'event', child: kid.id, type: 'sleep', start: now - 6e5, end: null, data: {}, note: '', by: 'mama', updatedAt: now - 6e5 }], 'mama');
  const ctx = await browser.newContext({ locale: 'de-DE', timezoneId: 'Europe/Berlin' });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => problems.push(e.message));
  await p.addInitScript(([base, token, child]) => {
    const s = (globalThis.__bg = { recs: { [child.id]: child }, kv: { syncUrl: base, syncToken: token, deviceId: 'papa', currentChild: child.id }, live: [], done: 0 });
    globalThis.SchlummrNative = {
      load: () => JSON.stringify({ records: Object.values(s.recs), kv: s.kv }), version: () => '0.4.0', plan: () => {},
      put: (j) => { for (const r of JSON.parse(j)) s.recs[r.id] = r; }, setKv: (k, v) => { s.kv[k] = JSON.parse(v); }, setLive: (j) => s.live.push(JSON.parse(j)), done: () => { s.done++; },
      // Wie Http.sealed in Kotlin
      post: async (id, u, t, body) => {
        const { NONE, open, seal } = await import('/js/seal.js');
        const data = await seal(t, 'c2s', NONE, body);
        const r = await fetch(u, { method: 'POST', body: data });
        globalThis.__schlummr.resolve(id, { status: r.status, body: r.ok ? await open(t, 's2c', data.slice(0, 16), new Uint8Array(await r.arrayBuffer())) : '' });
      },
    };
  }, [url, TOKEN, kid]);
  await p.goto(`${url}/background.html`);
  await p.waitForFunction(() => globalThis.__bg.done === 1);
  const bg = await p.evaluate(() => globalThis.__bg);
  assert.equal(bg.live[0].timers.length, 0);
  assert.equal(bg.live.at(-1).timers[0].title, 'Nora schläft');
  assert.ok(bg.live.at(-1).timers[0].afterWake.delay > 0);
  assert.equal(bg.live.at(-1).widget.child, kid.id);
  assert.ok(bg.kv.syncCursor > 0);
});

await step('Geschwister, vergessener Timer und Nachtruhe', async () => {
  const p = await phone();
  await p.evaluate(() => {
    const s = globalThis.__schlummrStore;
    const mila = s.child.id;
    const ben = s.saveChild({ name: 'Ben', birth: '2024-07-10', palette: 'pflaume' });
    s.startSleep(ben.id, s.now() - 6 * 36e5);
    s.set({ currentChild: mila, feedHours: 3 });
  });
  const kids = p.locator('.kids button');
  assert.match((await kids.allInnerTexts()).join(' '), /Ben\s+schläft 6 h.*Mila\s+wach/s);
  let l = await p.live();
  assert.deepEqual(l.timers.map((x) => x.title), ['Ben schläft']);
  assert.ok(l.reminders.some((r) => r.title === 'Mila wird bald müde' || /Mila: bald/.test(r.title)));
  assert.equal(await p.getByText('Schläft Ben noch?').count(), 0, 'nur beim gewählten Kind');
  await kids.filter({ hasText: 'Ben' }).click();
  await p.getByRole('button', { name: 'Ja, schläft noch' }).click();
  assert.equal(await p.getByText('Schläft Ben noch?').count(), 0);
  await p.min(125);
  await p.getByRole('button', { name: 'Nein, Ende eintragen' }).click();
  const sheet = p.getByRole('dialog', { name: 'Schlaf beenden' });
  assert.match(await sheet.innerText(), /8 h 0[45] Schlaf/);
  await sheet.getByRole('button', { name: 'Speichern' }).click();
  l = await p.live();
  assert.equal(l.timers.length, 0);
  // Benachrichtigung führt zum richtigen Kind
  await p.evaluate(() => globalThis.__schlummr.onShortcut('show', globalThis.__schlummrStore.children.find((c) => c.name === 'Mila').id));
  assert.equal(await p.locator('.kids .on b').innerText(), 'Mila');
  await p.getByLabel('Einstellungen').click();
  await p.locator('.group').getByText('Erinnerungen', { exact: true }).click();
  const feed = p.getByRole('group', { name: 'An die nächste Mahlzeit erinnern für' });
  assert.deepEqual(await feed.getByRole('button').evaluateAll((b) => b.map((x) => [x.textContent, x.getAttribute('aria-pressed')])), [['Ben', 'false'], ['Mila', 'true']]);
  await p.getByRole('switch', { name: /Auch nachts daran erinnern/ }).click();
  assert.equal(await p.evaluate(() => globalThis.__schlummrStore.settings.feedNight), false);
  await p.close();
});

await step('Handy aussperren und Hinweis auf dem ausgesperrten Handy', async () => {
  const [a, b] = [await phone(), await phone({ data: false })];
  const token = await a.evaluate(async ([u, t]) => { const s = globalThis.__schlummrStore; s.set({ deviceName: 'Papa' }); await s.connect(u, t); return s.settings.syncToken; }, [`http://127.0.0.1:${PORT}`, TOKEN]);
  assert.equal(token, TOKEN);
  await b.evaluate(async ([u, t]) => { const s = globalThis.__schlummrStore; s.set({ deviceName: 'Altes Handy' }); await s.connect(u, t); }, [`http://127.0.0.1:${PORT}`, TOKEN]);
  await a.evaluate(() => globalThis.__schlummrStore.sync());
  await a.getByLabel('Einstellungen').click();
  await a.locator('.group').getByText('Zwei Handys').click();
  await a.getByRole('button', { name: /^Altes Handy/ }).click();
  await a.getByText(/^Verloren oder/).click();
  await a.getByRole('button', { name: 'Altes Handy aussperren' }).click();
  await a.getByRole('dialog', { name: 'Zwei Handys' }).waitFor();
  await a.getByText('Altes Handy ist ausgesperrt').waitFor();
  assert.equal(await a.getByRole('button', { name: /^Altes Handy/ }).count(), 0);
  await b.evaluate(() => globalThis.__schlummrStore.sync());
  await b.getByText('Dieses Handy ist nicht mehr verbunden').waitFor();
  // Schlüssel für die folgenden Schritte zurücktauschen
  await a.evaluate(async (t) => { const s = globalThis.__schlummrStore; s.set({ syncTokenNext: t }); await s.lockOut('niemand'); }, TOKEN);
  await a.close();
  await b.close();
});

await step('Nichts läuft seitlich über (320 bis 1000 px)', async () => {
  for (const w of [320, 360, 430, 760, 1000]) {
    const p = await phone({ w, state: 'asleep', at: '2026-12-25T13:40:00+01:00' });
    for (const t of ['Heute', 'Verlauf', 'Rhythmus', 'Auswertung', 'Einstellungen']) {
      if (t === 'Einstellungen') { await p.locator('.tabs').getByText('Heute').click(); await p.getByLabel(t).click(); } else await p.locator('.tabs').getByText(t).click();
      await p.clock.runFor(200);
      const over = await p.evaluate(() => { const s = document.querySelector('.scroll'); return s.scrollWidth - s.clientWidth; });
      assert.ok(over <= 0, `${t} bei ${w}px: ${over}px zu breit`);
    }
    await p.close();
  }
});

await browser.close();
srv.kill();
assert.deepEqual(problems, []);
console.log('Alles in Ordnung');

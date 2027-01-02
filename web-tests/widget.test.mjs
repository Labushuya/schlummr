import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
const mem = {};
globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => (mem[k] = v) };
const { Store } = await import('../app/src/main/assets/web/js/store.js');
const { buildLive, kidsOf } = await import('../app/src/main/assets/web/js/live.js');
import { MIN, HOUR, clock, ev, simulateBaby, child } from './helpers.mjs';

/** Familie mit Verlauf bis `at`. @param {string} at @param {{nightWakes?:number, birth?:string}} [o] */
function home(at, { nightWakes = 0, birth = '2026-06-10' } = {}) {
  const s = new Store(() => s.t);
  s.t = new Date(at).getTime();
  s.settings.deviceId = 'ich';
  const c = { ...child(birth, 'kind-1'), name: 'Mila' };
  const midnight = new Date(s.t).setHours(0, 0, 0, 0);
  s.commit([c, ...simulateBaby(c, s.t, 14, { nightWakes }).filter((e) => e.start < midnight - 12 * HOUR)]);
  s.set({ currentChild: c.id });
  return { s, c, widget: () => buildLive(s, kidsOf(s, s.t), s.t).widget };
}
const now = (w, t) => w.steps.filter((x) => x.at <= t).at(-1);

test('Wach: Einschlafzeit, dann das Schlaffenster, dann überfällig, ohne dass die App neu rechnet', () => {
  const { s, c, widget } = home('2026-12-30T10:00');
  s.add(c.id, 'sleep', s.t - 90 * MIN, s.t);
  const w = widget();
  assert.equal(w.asleep, false);
  assert.equal(w.since, s.t);
  const [before, open, over] = w.steps;
  assert.deepEqual([before.title, before.label, before.hot], ['Wach seit 10:00', 'Einschlafen etwa', false]);
  assert.match(before.value, /^\d\d:[0-5][05]$/, 'auf fünf Minuten gerundet');
  assert.ok(before.until > open.at && before.until < over.at);
  assert.deepEqual([now(w, open.at - 1).label, now(w, open.at + 1).label, now(w, over.at + 1).label], ['Einschlafen etwa', 'Jetzt hinlegen, bis', 'Müde schon seit']);
  // Eine Minute später ohne neuen Eintrag: genau derselbe Inhalt, sonst würde Android dauernd neu zeichnen
  s.t += MIN;
  assert.deepEqual(widget(), w);
});

test('Nickerchen: Aufwachen nach üblicher Dauer, danach „länger als sonst“', () => {
  const { s, c, widget } = home('2026-12-30T13:10');
  s.add(c.id, 'sleep', s.t - 5 * HOUR, s.t - 3 * HOUR);
  s.startSleep(c.id, s.t - 10 * MIN);
  const w = widget();
  assert.deepEqual([w.asleep, w.steps[0].title, w.steps[0].label, w.steps.length], [true, 'Schläft seit 13:00', 'Aufwachen etwa', 2]);
  const nap = (w.steps[0].until - w.since) / MIN;
  assert.ok(nap > 30 && nap < 130, `${nap}`);
  assert.equal(w.steps[1].label, 'Länger als sonst seit');
  assert.equal(w.steps[1].value, w.steps[0].value);
});

test('Nacht: schläft das Kind durch, gilt der Morgen, sonst erst das nächste Aufwachen', () => {
  const night = (/** @type {number} */ nightWakes) => {
    const { s, c, widget } = home('2026-12-30T21:00', { nightWakes });
    s.add(c.id, 'sleep', s.t - 7 * HOUR, s.t - 5 * HOUR);
    s.startSleep(c.id, s.t - 30 * MIN);
    return widget();
  };
  const through = night(0);
  assert.equal(through.steps[0].value, '06:30');
  assert.equal(through.steps.length, 2);
  const wakes = night(2);
  const first = new Date(wakes.steps[0].until).getHours();
  assert.ok(first >= 22 || first <= 2, `${clock(wakes.steps[0].until)}`);
  assert.deepEqual(wakes.steps.map((x) => x.label), ['Aufwachen etwa', 'Aufwachen etwa', 'Länger als sonst seit']);
  assert.equal(wakes.steps[1].value, '06:30');
});

test('Der Morgen wird gelernt, eine eingestellte Zeit gewinnt', () => {
  const s = new Store(() => s.t);
  s.t = new Date('2026-12-30T21:00').getTime();
  const c = { ...child('2025-10-01', 'kind-1'), name: 'Mila' };
  const at = (/** @type {number} */ d, /** @type {number} */ h, /** @type {number} */ m) => new Date(2026, 11, d, h, m).getTime();
  s.commit([c, ...Array.from({ length: 10 }, (_, i) => ev(c, 'sleep', at(19 + i, 19, 30), at(20 + i, 7, 20)))]);
  s.startSleep(c.id, at(30, 19, 30));
  const value = () => buildLive(s, kidsOf(s, s.t), s.t).widget.steps[0].value;
  assert.match(value(), /^07:[01]\d$/);
  s.commit([{ ...c, morning: 360, updatedAt: 2 }]);
  assert.equal(value(), '06:00');
});

test('Tasten: gefüttert wird wie zuletzt, mit Menge und Seite vom letzten Mal', () => {
  const { s, c, widget } = home('2026-12-30T15:00');
  assert.deepEqual(widget().feeds, ['breast', 'bottle', 'solid'], 'ohne Einträge die übliche Reihenfolge');
  s.add(c.id, 'solid', s.t - 30 * HOUR, s.t - 30 * HOUR, { food: '', amount: 'some' });
  for (let i = 1; i < 4; i++) s.add(c.id, 'bottle', s.t - i * 4 * HOUR, s.t - i * 4 * HOUR, { ml: 100 + i * 10, what: 'mumi' });
  let w = widget();
  assert.deepEqual(w.feeds, ['bottle', 'solid', 'breast']);
  assert.deepEqual(w.bottle, { ml: 110, what: 'mumi' });
  assert.deepEqual([w.facts[0].text, w.times.solid], ['110 ml, 11:00', 'gestern']);
  const feed = s.startBreast(c.id, 'R', s.t - 6 * MIN);
  w = widget();
  assert.deepEqual([w.feed.title, w.feed.side, s.t - w.feed.base], ['Trinkt rechts', 'R', 6 * MIN]);
  s.pauseBreast(feed);
  const held = widget();
  assert.deepEqual([held.feed.title, held.feed.side, held.feed.held], ['Stillen, Pause', null, 6 * MIN]);
  s.t += 5000;
  assert.deepEqual(widget(), held, 'in der Pause ändert sich nichts');
  s.finishBreast(/** @type {any} */ (s.runningFeed(c.id)));
  w = widget();
  assert.equal(w.feed, null);
  assert.deepEqual([w.side, w.facts[0].text], ['L', 'links dran, 14:54']);
});

test('Geschwister: Name dabei, das andere Kind in einer Zeile', () => {
  const { s, c, widget } = home('2026-12-30T10:00');
  s.add(c.id, 'sleep', s.t - 90 * MIN, s.t);
  const big = s.saveChild({ name: 'Ben', birth: '2024-07-10' });
  s.startSleep(big.id, s.t - 20 * MIN);
  s.set({ currentChild: c.id });
  const w = widget();
  assert.deepEqual([w.who, w.steps[0].title, w.others], ['Mila', 'Mila wach seit 10:00', 'Ben: schläft seit 09:40']);
});

test('Zuletzt: wie lange her, kurz zusammengefasst oder nach Art getrennt, nicht beim Stillen', () => {
  const { s, c, widget } = home('2026-12-30T15:00');
  s.add(c.id, 'sleep', s.t - 3 * HOUR, s.t - 2 * HOUR);
  s.add(c.id, 'bottle', s.t - 30 * HOUR, s.t - 30 * HOUR, { ml: 110, what: 'pre' });
  s.add(c.id, 'breast', s.t - 90 * MIN, s.t - 80 * MIN, { segments: [{ side: 'L', start: s.t - 90 * MIN, end: s.t - 80 * MIN }] });
  s.add(c.id, 'diaper', s.t - 5 * HOUR, s.t - 5 * HOUR, { wet: true, dirty: true });
  s.add(c.id, 'diaper', s.t - HOUR, s.t - HOUR, { wet: true, dirty: false });
  const short = (/** @type {any[]} */ l) => l.map((x) => [x.tone, x.label, (s.t - x.at) / MIN, x.day, x.text]);
  let w = widget();
  assert.deepEqual(short(w.ago.few), [['breast', 'Getrunken', 90, '', '13:30'], ['wet', 'Windel', 60, '', 'klein, 14:00'], ['wake', 'Wach', 120, '', 'seit 13:00']]);
  assert.deepEqual(short(w.ago.more), [
    ['breast', 'Stillen', 90, '', '13:30'], ['bottle', 'Flasche', 1800, 'gestern', '110 ml, 09:00'],
    ['wet', 'Windel klein', 60, '', '14:00'], ['dirty', 'Windel groß', 300, '', '10:00'], ['wake', 'Wach', 120, '', 'seit 13:00'],
  ]);
  s.startBreast(c.id, 'R', s.t);
  w = widget();
  assert.ok(![...w.ago.few, ...w.ago.more].some((x) => x.tone === 'breast'), 'der laufende Timer steht für sich');
});

test('Tagesverlauf: heute und gestern mit Überschrift, neueste zuerst', () => {
  const { s, c, widget } = home('2026-12-30T10:00');
  s.add(c.id, 'solid', s.t - HOUR, s.t - HOUR, { food: 'Pastinake', amount: 'some' });
  s.add(c.id, 'sleep', s.t - 12 * HOUR, s.t - 3 * HOUR);
  s.add(c.id, 'bottle', s.t - 14 * HOUR, s.t - 14 * HOUR, { ml: 90, what: 'mumi' });
  const { recent } = widget();
  assert.deepEqual(recent.slice(0, 4), [
    { tone: 'solid', text: 'Pastinake', short: 'Brei', when: '09:00' },
    { tone: 'sleep', text: '9 h geschlafen', short: '9 h', when: 'bis 07:00' },
    { head: 'Gestern' },
    { tone: 'bottle', text: recent[3].text, short: '90 ml', when: '20:00' },
  ]);
  assert.match(recent[3].text, /90 ml/);
  for (let i = 0; i < 60; i++) s.add(c.id, 'diaper', s.t - (i + 1) * 8 * MIN, s.t - (i + 1) * 8 * MIN, { wet: true, dirty: false });
  assert.equal(widget().recent.length, 40, 'mehr passt nicht durch die Übergabe an Android');
});

test('Woche: sieben Tage, heute zuletzt, der angefangene Tag zählt nicht in den Schnitt', () => {
  const { s, widget } = home('2026-12-30T10:00');
  const { days, mean } = widget().week;
  assert.deepEqual(days.map((/** @type {any} */ d) => d.day), ['Do', 'Fr', 'Sa', 'So', 'Mo', 'Di', 'Mi']);
  const full = days.slice(0, 5);
  assert.ok(full.every((/** @type {any} */ d) => d.night > 6 * 60 && d.nap > 60 && d.night + d.nap < 19 * 60), JSON.stringify(full));
  assert.match(mean, /^1\d h/);
  const before = widget().week;
  s.t += 2 * MIN;
  assert.deepEqual(widget().week, before, 'nicht jede Minute neu zeichnen');
});

test('Brei-Taste erst ab dem fünften Monat, außer es gab schon welchen', () => {
  const { s, c, widget } = home('2026-12-30T10:00', { birth: '2026-09-20' });
  assert.deepEqual(widget().feeds, ['breast', 'bottle']);
  s.add(c.id, 'solid', s.t - HOUR, s.t - HOUR, { food: '', amount: 'taste' });
  assert.ok(widget().feeds.includes('solid'));
});

test('Jedes Widget steht in der Auswahl der App, im Manifest und hat Vorschaubilder', () => {
  const read = (/** @type {string} */ p) => readFileSync(new URL(`../app/src/main/${p}`, import.meta.url), 'utf8');
  const kinds = [...read('kotlin/io/github/labushuya/schlummr/Widgets.kt').matchAll(/^ {8}[A-Z_]+\("([\w-]+)", (\w+)::class\.java/gm)].map((m) => [m[1], m[2]]);
  assert.equal(kinds.length, 14);
  const sheet = read('assets/web/js/ui/widgets.js');
  const offered = [...[...sheet.matchAll(/key: '(\w+)'/g)].map((m) => m[1]), ...[...sheet.split('SINGLE =')[1].split(';')[0].matchAll(/\['(\w+)',/g)].map((m) => `one-${m[1]}`)];
  assert.deepEqual(offered.sort(), kinds.map((k) => k[0]).sort());
  for (const [key, provider] of kinds) {
    assert.ok(read('AndroidManifest.xml').includes(`android:name=".${provider}"`), provider);
    const name = key.replace('-', '_');
    const xml = read(`res/xml/${name}_widget.xml`);
    for (const part of [`@drawable/w_preview_${name}"`, 'resizeMode="horizontal|vertical"', 'minResizeWidth="40dp"']) assert.ok(xml.includes(part), `${name}: ${part}`);
    assert.ok(!xml.includes('maxResize'), `${name}: keine Obergrenze`);
    for (const d of ['drawable-xxhdpi', 'drawable-night-xxhdpi']) assert.ok(existsSync(new URL(`../app/src/main/res/${d}/w_preview_${name}.webp`, import.meta.url)), `${d} ${name}`);
  }
});

test('Ganz neu: keine erfundene Prognose, Aufforderung statt leerer Fläche', () => {
  const s = new Store(() => new Date('2026-12-30T10:00').getTime());
  s.records.clear();
  s.saveChild({ name: 'Mila', birth: '2026-12-20' });
  const w = buildLive(s, kidsOf(s, s.now()), s.now()).widget;
  assert.deepEqual([w.since, w.steps[0].title, w.steps[0].value, w.facts, w.recent], [0, 'Noch kein Schlaf', '', [], []]);
  assert.ok(w.steps[0].label);
  assert.ok(!JSON.stringify(w).includes('undefined'));
});

test('Widgets haben dieselben Farben wie die App', () => {
  const read = (/** @type {string} */ p) => readFileSync(new URL(`../app/src/main/${p}`, import.meta.url), 'utf8');
  const css = read('assets/web/app.css');
  for (const [theme, file] of [['light', 'values'], ['dark', 'values-night']]) {
    const xml = Object.fromEntries([...read(`res/${file}/colors.xml`).matchAll(/name="(\w+)">(#\w+)</g)].map((m) => [m[1], m[2].toLowerCase()]));
    const block = (/** @type {string} */ head) => Object.fromEntries([...css.slice(css.indexOf(head)).split('}')[0].matchAll(/--([\w-]+): (#\w+)/g)].map((m) => [m[1], m[2]]));
    const tones = block(`[data-theme='${theme}'] {`);
    const violet = block(`[data-theme='${theme}'][data-palette='violett'] {`);
    for (const t of ['breast', 'bottle', 'solid', 'wet', 'dirty', 'pump', 'potty']) assert.equal(xml[`tone_${t}`], tones[t], `${theme} ${t}`);
    assert.deepEqual([xml.on_tone, xml.tone_sleep, xml.ink, xml.muted, xml.raised], [tones['on-tone'], violet.sleep, violet.ink, violet.muted, violet.raised]);
    assert.equal(xml.tone_sleep_pflaume, block(`[data-theme='${theme}'][data-palette='pflaume'] {`).sleep);
  }
});

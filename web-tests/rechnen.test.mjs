// Zählt alles ein zweites Mal, auf die einfachste Art: Minute für Minute und Eintrag für Eintrag. Jede Zahl, die App, Widget,
// Bericht und Export zeigen, muss mit dieser Zählung übereinstimmen. Die Tagebücher sind zufällig, mit Zeitumstellung,
// Geschwistern, Gelöschtem, doppelt Eingetragenem, laufendem Schlaf und Schlaf über Mitternacht.
process.env.TZ = 'Europe/Berlin';
import test from 'node:test';
import assert from 'node:assert/strict';
// Nichts behalten: Der Ersatzspeicher schreibt bei jedem Eintrag alles neu
globalThis.localStorage = /** @type {any} */ ({ getItem: () => null, setItem: () => {} });
const JS = '../app/src/main/assets/web/js/';
const { Store } = await import(`${JS}store.js`);
const { buildLive, kidsOf } = await import(`${JS}live.js`);
const { averages, dayStats, last24h, monthsOf, planDay, sideTotals, statusOf } = await import(`${JS}rhythm.js`);
const { buildReport } = await import(`${JS}report.js`);
const { MEAL, eatsMeals, foodName, mealAt, mealPlan } = await import(`${JS}food.js`);
const { doseWarning, medState } = await import(`${JS}health.js`);
const { MIN, HOUR, DAY, duration } = await import(`${JS}time.js`);
import { rng } from './helpers.mjs';

// Kalendertag als Text, ohne die Helfer der App
const DATE = new Intl.DateTimeFormat('sv-SE');
const date = (/** @type {number} */ t) => DATE.format(t);
const midnight = (/** @type {string} */ iso) => new Date(`${iso}T00:00`).getTime();
/** n Tage später, über den Mittag gerechnet, damit die Zeitumstellung nichts verschiebt. */
const shift = (/** @type {string} */ iso, /** @type {number} */ n) => date(new Date(`${iso}T12:00`).getTime() + n * DAY);
const sum = (/** @type {any[]} */ xs, /** @type {(x:any)=>number} */ f) => xs.reduce((a, x) => a + f(x), 0);

/** Zufälliges Tagebuch zweier Kinder bis `at`. */
function diary(seed, at, { days = 9, birth = '2026-01-20', food = undefined } = {}) {
  const r = rng(seed);
  const s = new Store(() => s.t);
  s.t = new Date(at).getTime();
  s.settings.deviceId = 'ich';
  const a = s.saveChild({ name: 'Mila', birth, ...(food ? { food } : {}) });
  const b = s.saveChild({ name: 'Ben', birth: '2024-02-29' });
  s.set({ currentChild: a.id });
  const end = Math.floor(s.t / MIN) * MIN;
  for (const c of [a, b]) {
    let t = end - days * DAY + Math.floor(r() * 300) * MIN;
    while (t < end) {
      const len = Math.floor(5 + r() * (r() < 0.25 ? 600 : 90)) * MIN;
      const stop = t + len;
      // Manchmal schläft das Kind noch
      if (stop >= end) { if (r() < 0.5) s.add(c.id, 'sleep', t, null); break; }
      const e = s.add(c.id, 'sleep', t, stop);
      if (r() < 0.08) s.remove(e.id);
      // Beide Handys haben denselben Schlaf eingetragen, um ein paar Minuten versetzt
      else if (r() < 0.12) s.add(c.id, 'sleep', t + Math.floor(r() * 5) * MIN, Math.min(end, stop + Math.floor(r() * 9) * MIN));
      t = stop + Math.floor(r() * 200) * MIN;
    }
    for (let k = 0; k < days * 14; k++) {
      const x = end - Math.floor(r() * days * 1440) * MIN;
      const p = r();
      let e;
      if (p < 0.25) {
        const m = Math.floor(1 + r() * 14);
        const n = Math.floor(r() * 9);
        e = s.add(c.id, 'breast', x - (m + n) * MIN, x, { segments: [{ side: 'L', start: x - (m + n) * MIN, end: x - n * MIN }, ...(n ? [{ side: 'R', start: x - n * MIN, end: x }] : [])] });
      } else if (p < 0.4) e = s.add(c.id, 'bottle', x, x, { ml: 10 * Math.floor(3 + r() * 20), what: 'pre' });
      else if (p < 0.6) e = s.add(c.id, 'solid', x, x, { food: r() < 0.5 ? 'Nudeln' : '', amount: ['taste', 'some', 'lots'][Math.floor(r() * 3)], ...(r() < 0.5 ? { meal: Object.keys(MEAL)[Math.floor(r() * 4)] } : {}) });
      else if (p < 0.95) { const w = r() < 0.7; e = s.add(c.id, 'diaper', x, x, { wet: w, dirty: !w || r() < 0.3 }); }
      else e = s.add(c.id, 'pump', x, x, { ml: 60, side: 'L' });
      if (r() < 0.06) s.remove(e.id);
    }
  }
  return { s, a, b };
}

/** Die Gegenrechnung für einen Tag. @param {any} s @param {string} child @param {string} iso */
function count(s, child, iso) {
  const mine = [...s.records.values()].filter((e) => e.kind === 'event' && e.child === child && !e.deleted);
  const on = (/** @type {string} */ type) => mine.filter((e) => e.type === type && date(e.start) === iso);
  const sleeps = mine.filter((e) => e.type === 'sleep').map((e) => [e.start, e.end ?? s.t]).filter(([a, b]) => b > midnight(iso) && a < midnight(shift(iso, 1)));
  let asleep = 0;
  // Die nächste Mitternacht, nicht 24 Stunden später
  for (let m = midnight(iso); m < midnight(shift(iso, 1)); m += MIN) if (sleeps.some(([a, b]) => m >= a && m < b)) asleep++;
  return {
    asleep, breast: on('breast').length, bottles: on('bottle').length, ml: sum(on('bottle'), (e) => e.data.ml), solids: on('solid').length,
    wet: on('diaper').filter((e) => e.data.wet).length, dirty: on('diaper').filter((e) => e.data.dirty).length, diapers: on('diaper').length,
    left: sum(on('breast').flatMap((e) => e.data.segments).filter((x) => x.side === 'L'), (x) => (x.end - x.start) / MIN),
    right: sum(on('breast').flatMap((e) => e.data.segments).filter((x) => x.side === 'R'), (x) => (x.end - x.start) / MIN),
  };
}

// Winter, Beginn und Ende der Sommerzeit, Jahreswechsel, Schaltjahr
const MOMENTS = ['2026-12-30T15:20', '2027-01-02T00:10', '2026-03-29T18:45', '2026-03-31T09:05', '2026-10-25T02:30', '2026-10-27T23:50', '2028-03-01T12:00'];
const DIARIES = MOMENTS.flatMap((at, i) => [1, 2, 3, 4].map((k) => ({ seed: i * 10 + k, at })));
const model = (/** @type {any} */ s, /** @type {any} */ c) => statusOf(c, s.events, s.t).model;

test('Jeder Tag: Schlaf, Mahlzeiten, Milchmenge, Stillzeit und Windeln', () => {
  for (const { seed, at } of DIARIES) {
    const { s, a, b } = diary(seed, at);
    for (const c of [a, b]) for (let d = -8; d <= 0; d++) {
      const iso = shift(date(s.t), d);
      const x = dayStats(c, s.events, midnight(iso), s.t, model(s, c));
      const y = count(s, c.id, iso);
      const where = `${at} Tagebuch ${seed}, ${c.name}, ${iso}`;
      assert.equal(Math.round((x.sleepDay + x.sleepNight) / MIN), y.asleep, `${where}: Schlaf`);
      assert.deepEqual([x.breast, x.bottles, x.ml, x.solids, x.feeds], [y.breast, y.bottles, y.ml, y.solids, y.breast + y.bottles], `${where}: Mahlzeiten`);
      assert.deepEqual([x.left / MIN, x.right / MIN], [y.left, y.right], `${where}: Stillzeit`);
      assert.deepEqual([x.wet, x.dirty, x.diapers], [y.wet, y.dirty, y.diapers], `${where}: Windeln`);
      assert.equal(Math.round(sum(x.spans, (p) => p.b - p.a) / MIN), y.asleep, `${where}: Schlafraster`);
    }
  }
});

test('Letzte 24 Stunden', () => {
  for (const { seed, at } of DIARIES) {
    const { s, a } = diary(seed, at);
    const from = s.t - DAY;
    const mine = s.events.filter((e) => e.child === a.id);
    const inside = mine.filter((e) => e.start >= from && e.start <= s.t);
    let asleep = 0;
    for (let m = from; m < s.t; m += MIN) if (mine.some((e) => e.type === 'sleep' && m >= e.start && m < (e.end ?? s.t))) asleep++;
    const l = last24h(s.events, a.id, s.t);
    assert.ok(Math.abs(l.sleep / MIN - asleep) <= 1, `${at} ${seed}: ${l.sleep / MIN} statt ${asleep}`);
    assert.deepEqual([l.feeds, l.solids, l.wet, l.dirty], [inside.filter((e) => ['breast', 'bottle'].includes(e.type)).length, inside.filter((e) => e.type === 'solid').length, inside.filter((e) => e.type === 'diaper' && e.data.wet).length, inside.filter((e) => e.type === 'diaper' && e.data.dirty).length]);
  }
});

/** „9 h 11“ oder „42 min“ in Minuten. @param {string} v */
const minutes = (v) => (v ? Number(v.match(/(\d+) h/)?.[1] ?? 0) * 60 + Number(v.match(/h (\d+)|(\d+) min/)?.slice(1).find(Boolean) ?? 0) : 0);

/** Durchschnitt von Hand: nur ganze Tage, an denen so etwas dasteht. */
function byHand(s, child, days, value, has) {
  const today = date(s.t);
  const first = date(Math.min(...s.events.filter((e) => e.child === child && ['sleep', 'breast', 'bottle', 'solid', 'diaper'].includes(e.type)).map((e) => e.start)));
  const all = Array.from({ length: days }, (_, i) => shift(today, i - days + 1)).filter((iso) => iso !== today && iso > first).map((iso) => count(s, child, iso)).filter(has);
  return all.length ? sum(all, value) / all.length : null;
}

test('Durchschnitte: in Auswertung, Bericht und Widget dieselben', () => {
  for (const { seed, at } of DIARIES) {
    const { s, a } = diary(seed, at);
    const where = `${at} ${seed}`;
    const days = Array.from({ length: 7 }, (_, i) => dayStats(a, s.events, midnight(shift(date(s.t), i - 6)), s.t, model(s, a)));
    const { mean } = averages(days, s.events, a.id, s.t);
    const sleep = byHand(s, a.id, 7, (d) => d.asleep, (d) => d.asleep > 0);
    const meals = byHand(s, a.id, 7, (d) => d.breast + d.bottles + d.solids, (d) => d.breast + d.bottles + d.solids > 0);
    const wet = byHand(s, a.id, 7, (d) => d.wet, (d) => d.diapers > 0);
    const near = (x, y, what) => assert.ok(x != null && y != null && Math.abs(x - y) < 1e-6, `${where} ${what}: ${x} statt ${y}`);
    near((mean('sleep', (d) => d.sleepDay + d.sleepNight) ?? 0) / MIN, sleep, 'Schlaf');
    near(mean('food', (d) => d.feeds + d.solids), meals, 'Mahlzeiten');
    near(mean('diaper', (d) => d.wet), wet, 'Windeln');
    const { widget } = buildLive(s, kidsOf(s, s.t), s.t);
    assert.equal(widget.week.mean, duration(/** @type {number} */ (sleep) * MIN), `${where}: Widget „Woche“`);
    const html = buildReport(s, a, 7, s.t, '0');
    const fact = (/** @type {string} */ name) => html.match(new RegExp(`<dt>${name}</dt><dd>([^<]*)</dd>`))?.[1];
    const de = (/** @type {number|null} */ v) => (v ?? 0).toLocaleString('de-DE', { maximumFractionDigits: 1 });
    assert.equal(fact('Schlaf am Tag'), duration(/** @type {number} */ (sleep) * MIN), where);
    assert.equal(fact('Mahlzeiten am Tag'), de(meals), where);
    assert.equal(fact('Windeln klein, groß'), `${de(wet)} / ${de(byHand(s, a.id, 7, (d) => d.dirty, (d) => d.diapers > 0))}`, where);
  }
});

test('Nur der Schlaf eingetragen: kein Tag zählt als Tag ohne Mahlzeit, und umgekehrt', () => {
  const s = new Store(() => s.t);
  s.t = new Date('2026-12-30T12:00').getTime();
  const c = s.saveChild({ name: 'Mila', birth: '2026-01-20' });
  for (let d = 1; d <= 6; d++) {
    const t = midnight(shift('2026-12-30', -d));
    if (d % 2) s.add(c.id, 'sleep', t + 10 * HOUR, t + 12 * HOUR);
    else for (let k = 0; k < 4; k++) s.add(c.id, 'solid', t + (8 + k * 3) * HOUR, t + (8 + k * 3) * HOUR, { amount: 'some' });
  }
  const days = Array.from({ length: 7 }, (_, i) => dayStats(c, s.events, midnight(shift('2026-12-30', i - 6)), s.now(), model(s, c)));
  const { mean, full } = averages(days, s.events, c.id, s.now());
  // Der älteste Tag ist angefangen
  assert.deepEqual([mean('sleep', (d) => d.sleepDay + d.sleepNight), mean('food', (d) => d.feeds + d.solids), mean('diaper', (d) => d.wet), full.length], [2 * HOUR, 4, null, 5]);
});

test('Widget: jede Zahl und jede Uhrzeit stimmt mit den Einträgen überein', () => {
  for (const { seed, at } of DIARIES) for (const food of ['brei', 'essen']) {
    const { s, a } = diary(seed, at, { food });
    const w = buildLive(s, kidsOf(s, s.t), s.t).widget;
    const where = `${at} ${seed} ${food}`;
    const mine = s.events.filter((e) => e.child === a.id);
    const today = count(s, a.id, date(s.t));
    const said = (/** @type {RegExp} */ re) => Number(w.sum.match(re)?.[1] ?? 0);
    assert.deepEqual([said(/(\d+)-mal gegessen/), said(/(\d+)-mal getrunken/), said(/(\d+) Windel/)], [today.solids, today.breast + today.bottles, today.diapers], `${where}: ${w.sum}`);
    if (!w.asleep && today.asleep) assert.ok(w.sum.includes(`${duration(today.asleep * MIN)} geschlafen`), `${where}: ${w.sum} statt ${duration(today.asleep * MIN)}`);
    if (w.nights.sum) assert.ok(Math.abs(today.asleep - (w.asleep ? Math.round((s.t - Math.max(midnight(date(s.t)), w.since)) / MIN) : 0) - minutes(w.nights.sum)) <= 1, `${where}: ${w.nights.sum} statt ${today.asleep}`);
    w.week.days.forEach((d, i) => {
      const y = count(s, a.id, shift(date(s.t), i - 6));
      assert.deepEqual([d.feeds, d.diapers], [y.breast + y.bottles + y.solids, y.diapers], `${where}: Woche, Tag ${i}`);
      assert.ok(Math.abs(d.night + d.nap - y.asleep) <= (i === 6 ? 15 : 1), `${where}: Woche, Schlaf ${i}: ${d.night + d.nap} statt ${y.asleep}`);
    });
    const names = { Stillen: (e) => e.type === 'breast', Flasche: (e) => e.type === 'bottle', [foodName(a, s.t)]: (e) => e.type === 'solid', 'Windel klein': (e) => e.type === 'diaper' && e.data.wet, 'Windel groß': (e) => e.type === 'diaper' && e.data.dirty };
    for (const [label, ok] of Object.entries(names)) {
      const newest = Math.max(...mine.filter(ok).map((e) => e.start));
      assert.equal(w.ago.more.find((x) => x.label === label)?.at, newest, `${where}: zuletzt ${label}`);
    }
    assert.equal(w.ago.few[0].at, Math.max(...mine.filter((e) => ['breast', 'bottle', 'solid'].includes(e.type)).map((e) => e.start)), `${where}: zuletzt gefüttert`);
    // Tagesverlauf: alles von heute und gestern, nichts doppelt, neueste zuerst
    const done = (e) => (e.type === 'sleep' ? e.end : e.start);
    const due = mine.filter((e) => e.end != null && ['sleep', 'breast', 'bottle', 'solid', 'diaper'].includes(e.type) && date(done(e)) >= shift(date(s.t), -1));
    const rows = w.recent.filter((x) => !x.head);
    assert.equal(rows.length, Math.min(due.length, 40 - (w.recent.some((x) => x.head) ? 1 : 0)), `${where}: Tagesverlauf`);
    const times = due.sort((x, y) => done(y) - done(x)).map((e) => new Date(done(e)).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }));
    assert.deepEqual(rows.map((x) => x.when.replace('bis ', '')), times.slice(0, rows.length), `${where}: Uhrzeiten im Tagesverlauf`);
  }
});

test('Bericht: Tag für Tag dieselben Zahlen', () => {
  for (const { seed, at } of DIARIES) {
    const { s, a } = diary(seed, at);
    const html = buildReport(s, a, 7, s.t, '0');
    const table = html.split('Tag für Tag</h2>')[1].split('</table>')[0];
    const rows = [...table.split('<tbody>')[1].matchAll(/<tr>(.*?)<\/tr>/g)].map((m) => [...m[1].matchAll(/<td>(.*?)<\/td>/g)].map((x) => x[1]));
    const all = Array.from({ length: 7 }, (_, i) => shift(date(s.t), -i)).map((iso) => ({ iso, y: count(s, a.id, iso) })).filter(({ y }) => y.asleep || y.breast || y.bottles || y.solids || y.diapers);
    assert.equal(rows.length, all.length);
    rows.forEach((r, i) => {
      const { iso, y } = all[i];
      const where = `${at} ${seed} ${iso}: ${r.join(' | ')}`;
      assert.ok(Math.abs(minutes(r[1]) + minutes(r[2]) - y.asleep) <= 1, where);
      assert.deepEqual([Number(r[3] || 0), Number(r[4].split(' ')[0] || 0), Number(r[4].match(/\(([\d.]+) ml/)?.[1].replace('.', '') ?? 0), Number(r[5] || 0), Number(r[6] || 0), Number(r[7] || 0)], [y.breast, y.bottles, y.ml, y.solids, y.wet, y.dirty], where);
    });
  }
});

test('Export: jede Zeile da, Summen gleich, alles auf Deutsch', () => {
  for (const { seed, at } of DIARIES.slice(0, 8)) {
    const { s, a } = diary(seed, at);
    const [head, ...rows] = s.csv(a.id).replace('\ufeff', '').split('\r\n').map((l) => l.slice(1, -1).split('";"'));
    const mine = s.events.filter((e) => e.child === a.id);
    assert.equal(rows.length, mine.length);
    const col = (/** @type {string} */ n) => head.indexOf(n);
    const of = (/** @type {string} */ n) => rows.filter((r) => r[0] === n);
    assert.equal(sum(of('Flasche'), (r) => Number(r[col('ml')])), sum(mine.filter((e) => e.type === 'bottle'), (e) => e.data.ml));
    assert.equal(sum(of('Schlaf'), (r) => Number(r[col('Minuten')] || 0)), sum(mine.filter((e) => e.type === 'sleep' && e.end), (e) => (e.end - e.start) / MIN));
    assert.equal(sum(of('Stillen'), (r) => Number(r[col('Links min')]) + Number(r[col('Rechts min')])), sum(mine.filter((e) => e.type === 'breast'), (e) => { const t = sideTotals(e, s.t); return (t.L + t.R) / MIN; }));
    assert.equal(of('Essen').length + of('Brei').length, mine.filter((e) => e.type === 'solid').length);
    assert.ok(!/taste|some|lots|breakfast|lunch|dinner|snack"|"pre"|yellow|soft/.test(rows.flat().join('";"').replaceAll('Snack', '')), 'englische Kürzel im Export');
  }
});

test('Brei oder Essen: am ersten Geburtstag, auch am 29. Februar, und wie eingestellt', () => {
  const kid = (/** @type {string} */ birth, food) => /** @type {any} */ ({ id: 'k', birth, food });
  const t = (/** @type {string} */ x) => new Date(x).getTime();
  assert.deepEqual([eatsMeals(kid('2026-01-20'), t('2027-01-19T23:59')), eatsMeals(kid('2026-01-20'), t('2027-01-20T00:00'))], [false, true]);
  assert.deepEqual([monthsOf(kid('2024-02-29'), t('2025-02-27T12:00')), monthsOf(kid('2024-02-29'), t('2025-02-28T12:00'))], [11, 12]);
  assert.deepEqual([monthsOf(kid('2026-01-31'), t('2026-02-28T12:00')), monthsOf(kid('2026-01-31'), t('2026-03-30T12:00')), monthsOf(kid('2026-01-31'), t('2026-03-31T12:00'))], [1, 1, 2]);
  assert.deepEqual([foodName(kid('2026-06-20', 'essen'), t('2026-12-30')), foodName(kid('2024-06-20', 'brei'), t('2026-12-30')), foodName(kid('2024-06-20', null), t('2026-12-30'))], ['Essen', 'Brei', 'Essen']);
});

test('Mahlzeit nach Uhrzeit, und der Plan fürs Widget sagt in jeder Minute dasselbe', () => {
  for (const day of ['2026-12-30', '2026-03-28', '2026-10-24']) {
    const s = new Store(() => midnight(day) + 9 * HOUR);
    const c = s.saveChild({ name: 'Mila', birth: '2024-07-10' });
    const at = (/** @type {string} */ x) => mealAt(s.events, c.id, new Date(`${day}T${x}`).getTime());
    assert.deepEqual(['04:59', '05:00', '10:29', '10:30', '11:00', '14:29', '14:30', '16:59', '17:00', '20:59', '21:00'].map(at), ['snack', 'breakfast', 'breakfast', 'snack', 'lunch', 'lunch', 'snack', 'snack', 'dinner', 'dinner', 'snack']);
    s.add(c.id, 'solid', s.now() - HOUR, s.now() - HOUR, { meal: 'breakfast' });
    assert.equal(at('09:30'), 'snack', 'gefrühstückt ist schon');
    const plan = mealPlan(s.events, c.id, s.now());
    for (let m = 0; m < 47 * 60; m += 7) {
      const t = s.now() + m * MIN;
      assert.equal(plan.filter(([from]) => from <= t).at(-1)?.[1], mealAt(s.events, c.id, t), new Date(t).toString());
    }
  }
});

test('Erinnerung an die nächste Mahlzeit: auch Brei zählt, ein probierter Löffel nicht', () => {
  const s = new Store(() => new Date('2026-12-30T12:30').getTime());
  const c = s.saveChild({ name: 'Mila', birth: '2026-06-10' });
  s.set({ feedHours: 3 });
  const due = () => buildLive(s, kidsOf(s, s.now()), s.now()).reminders.find((r) => r.key.startsWith('feed.'));
  s.add(c.id, 'bottle', s.now() - 2 * HOUR, s.now() - 2 * HOUR, { ml: 120 });
  assert.equal(due()?.at, s.now() + HOUR);
  s.add(c.id, 'solid', s.now() - 10 * MIN, s.now() - 10 * MIN, { amount: 'taste' });
  assert.equal(due()?.at, s.now() + HOUR);
  s.add(c.id, 'solid', s.now() - 5 * MIN, s.now() - 5 * MIN, { amount: 'some' });
  assert.equal(due()?.at, s.now() - 5 * MIN + 3 * HOUR);
  assert.match(due()?.title, /Zeit zum Trinken/);
  s.saveChild({ ...c, food: 'essen' });
  assert.match(due()?.title, /nächste Mahlzeit/);
});

test('Erinnerung rechnet ab Beginn des Stillens', () => {
  const s = new Store(() => new Date('2026-12-30T12:30').getTime());
  const c = s.saveChild({ name: 'Mila', birth: '2026-10-10' });
  s.set({ feedHours: 3 });
  const [from, to] = [s.now() - 50 * MIN, s.now() - 10 * MIN];
  s.add(c.id, 'breast', from, to, { segments: [{ side: 'L', start: from, end: to }] });
  assert.equal(buildLive(s, kidsOf(s, s.now()), s.now()).reminders.find((r) => r.key.startsWith('feed.'))?.at, from + 3 * HOUR);
});

test('Geht die Uhr des anderen Handys vor, zählt nichts, was noch nicht war', () => {
  const s = new Store(() => new Date('2026-12-30T12:00').getTime());
  const c = s.saveChild({ name: 'Mila', birth: '2026-01-20' });
  const t = s.now();
  const rec = (/** @type {string} */ type, /** @type {number} */ start, /** @type {number} */ end, data = {}) => ({ id: `x${type}${start}`, kind: 'event', child: c.id, type, start, end, data, note: '', by: 'anderes', created: t, updated: t, deleted: false });
  // Der Schlaf begann wirklich vor einer Stunde, sein Ende liegt für dieses Handy zehn Minuten voraus
  const list = [rec('sleep', t - HOUR, t + 10 * MIN), rec('bottle', t + 20 * MIN, t + 20 * MIN, { ml: 100 }), rec('solid', t + 20 * MIN, t + 20 * MIN), rec('diaper', t + 20 * MIN, t + 20 * MIN, { wet: true })];
  const x = dayStats(c, list, midnight('2026-12-30'), t, statusOf(c, [], t).model);
  assert.deepEqual([x.sleepDay + x.sleepNight, x.feeds, x.solids, x.diapers], [HOUR, 0, 0, 0]);
  const l = last24h(list, c.id, t);
  assert.deepEqual([l.sleep, l.feeds, l.solids, l.wet], [HOUR, 0, 0, 0]);
});

test('Widget „Zuletzt“: Was lange her ist, trägt den Tag statt nur der Uhrzeit', () => {
  const s = new Store(() => new Date('2026-12-30T12:00').getTime());
  const c = s.saveChild({ name: 'Mila', birth: '2026-01-20' });
  const day = (/** @type {number} */ h) => {
    s.add(c.id, 'bottle', s.now() - h * HOUR, s.now() - h * HOUR, { ml: 100 });
    const e = s.events.at(0);
    const d = buildLive(s, kidsOf(s, s.now()), s.now()).widget.ago.more.find((x) => x.label === 'Flasche').day;
    s.remove(e.id);
    return d;
  };
  assert.deepEqual([1, 19, 21, 35, 37, 80].map(day), ['', '', 'gestern', 'gestern', '28.12.', '27.12.']);
});

test('Medikament bei Bedarf: „wieder möglich ab“ ist genau die erste Minute ohne Warnung', () => {
  const r = rng(7);
  for (let k = 0; k < 120; k++) {
    const now = new Date(MOMENTS[k % MOMENTS.length]).getTime();
    const s = new Store(() => now);
    const c = s.saveChild({ name: 'Mila', birth: '2024-07-10' });
    const plan = s.add(c.id, 'plan', now - 9 * DAY, now - 9 * DAY, { name: 'Saft', mode: 'need', gap: [0, 4, 6, 6.5, 8][Math.floor(r() * 5)], max: Math.floor(r() * 5) });
    for (let i = 0; i < r() * 7; i++) { const t = now - Math.floor(r() * 30 * 60) * MIN; s.add(c.id, 'med', t, t, { plan: plan.id, name: 'Saft' }); }
    const { freeAt } = medState(plan, s.events, now);
    let t = now;
    while (doseWarning(plan, s.events, t) && t < now + 3 * DAY) t += MIN;
    assert.equal(freeAt || now, t, JSON.stringify([plan.data, s.events.filter((e) => e.type === 'med').map((e) => (now - e.start) / HOUR)]));
  }
});

test('Prognose des Tages: in der Zukunft, der Reihe nach, ohne Überschneidung, am Ende die Nacht', () => {
  for (const { seed, at } of DIARIES) {
    const { s, a, b } = diary(seed, at);
    for (const c of [a, b]) {
      const st = statusOf(c, s.events, s.t);
      const plan = planDay(st, s.t).filter((p) => !p.running);
      let last = s.t;
      for (const p of plan) {
        assert.ok(p.from >= last - MIN, `${at} ${seed} ${c.name}: ${new Date(p.from)} vor ${new Date(last)}`);
        if (p.to) assert.ok(p.to > p.from);
        last = p.to ?? p.from;
      }
      const running = s.events.find((e) => e.child === c.id && e.type === 'sleep' && e.end == null);
      assert.equal(st.state === 'asleep', !!running, `${at} ${seed} ${c.name}`);
      if (running) assert.equal(/** @type {any} */ (st).since, running.start);
      else if ('since' in st) assert.equal(st.since, Math.max(...s.events.filter((e) => e.child === c.id && e.type === 'sleep').map((e) => e.end ?? 0), ...s.events.filter((e) => e.child === c.id && e.type === 'wake').map((e) => e.start), 0) || undefined);
    }
  }
});

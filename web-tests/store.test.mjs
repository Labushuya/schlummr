import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';

const TOKEN = randomUUID();

// localStorage-Ersatz pro „Gerät“ ist hier nicht nötig: Der Speicher wird im Test nur beschrieben.
const mem = {};
globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => (mem[k] = v) };
const { Store } = await import('../app/src/main/assets/web/js/store.js');
const MIN = 60_000;

function make(t0 = Date.now()) {
  const s = new Store(() => s.t);
  s.t = t0;
  s.settings.deviceId = randomUUID();
  return s;
}

test('Schlaf: nur ein Timer, Ende nie vor Beginn', () => {
  const s = make();
  const c = s.saveChild({ name: 'A', birth: '2026-11-02' });
  const a = s.startSleep(c.id);
  assert.equal(s.startSleep(c.id).id, a.id);
  const e = s.stopSleep(c.id, s.t - 5 * MIN);
  assert.equal(e.end, e.start);
  assert.equal(s.runningSleep(c.id), null);
});

test('Stillen: Seitenwechsel, Pause und Fertig', () => {
  const s = make();
  const c = s.saveChild({ name: 'A', birth: '2026-11-02' });
  const t = s.t;
  s.startBreast(c.id, 'L');
  s.t = t + 10 * MIN;
  s.startBreast(c.id, 'R');
  s.t = t + 15 * MIN;
  s.pauseBreast(s.runningFeed(c.id));
  s.t = t + 40 * MIN;
  const f = s.finishBreast(s.runningFeed(c.id));
  assert.equal(f.end, t + 15 * MIN);
  assert.deepEqual(f.data.segments.map((x) => [x.side, (x.end - x.start) / MIN]), [['L', 10], ['R', 5]]);
  assert.equal(s.runningFeed(c.id), null);
});

test('Sicherung: hin und zurück, defekte Einträge fallen raus', () => {
  const s = make();
  const c = s.saveChild({ name: 'A', birth: '2026-11-02' });
  s.add(c.id, 'diaper', s.t, s.t, { wet: true, dirty: false });
  s.set({ syncToken: TOKEN });
  const text = s.backup();
  assert.ok(!text.includes(TOKEN));
  const d = JSON.parse(text);
  d.records.push({ id: 'x', kind: 'event', type: 'sleep', updatedAt: 1, start: 'kaputt', data: {} });
  const s2 = make();
  assert.equal(s2.restore(JSON.stringify(d)), 2);
  assert.equal(s2.restore(JSON.stringify(d)), 0);
  assert.equal(s2.children[0].name, 'A');
  assert.throws(() => s2.restore('{"a":1}'));
});

test('CSV: Umlaute, Trennzeichen, keine Formeln', () => {
  const s = make();
  const c = s.saveChild({ name: 'A', birth: '2026-11-02' });
  s.add(c.id, 'solid', s.t, s.t, { food: 'Kürbis; "Mus"' }, '=1+1');
  s.add(c.id, 'growth', s.t, s.t, { g: 5420, mm: 585 });
  s.add(c.id, 'pump', s.t, s.t, { ml: 90, side: 'B' });
  const csv = s.csv(c.id);
  assert.ok(csv.includes('"Kürbis; ""Mus"""'));
  assert.ok(csv.includes(`"'=1+1"`));
  assert.match(csv, /"Gemessen".*"5420";"58,5";""/);
  assert.match(csv, /"Abgepumpt".*"90".*"Beide"/);
  assert.equal(new Set(csv.slice(1).split('\r\n').map((l) => l.replace(/"[^"]*(?:""[^"]*)*"/g, 'x').length)).size, 1, 'gleich viele Spalten');
});

/** Echten Abgleich-Server starten. */
async function server(t, port, db = join(mkdtempSync(join(tmpdir(), 'schlummr-')), 'a.db')) {
  const srv = spawn('python3', [new URL('../sync-server/server.py', import.meta.url).pathname], {
    env: { ...process.env, SCHLUMMR_TOKEN: TOKEN, SCHLUMMR_DB: db, SCHLUMMR_PORT: String(port) },
    stdio: 'ignore',
  });
  t.after(() => srv.kill());
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${url}/health`)).ok) break;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  return { url, db, stop: () => new Promise((r) => { srv.on('exit', r); srv.kill(); }) };
}
/** Abgleichen, bis beide Seiten nichts mehr zu sagen haben. */
async function settle(...stores) {
  for (let i = 0; i < 3; i++) for (const s of stores) {
    while (s.syncState === 'busy') await new Promise((r) => setTimeout(r, 5));
    await s.sync();
    assert.equal(s.syncState, 'idle', s.syncError);
  }
  for (const s of stores) clearTimeout(s._syncTimer);
}
const content = (s) => [...s.records.values()].map(({ updatedAt, ...r }) => r).sort((a, b) => (a.id < b.id ? -1 : 1));

test('Abgleich zweier Handys über den echten Server', async (t) => {
  const { url } = await server(t, 18787);
  const a = make();
  const b = make(a.t);
  const c = a.saveChild({ name: 'Kind', birth: '2026-11-02' });
  a.startSleep(c.id);
  await a.connect(url, TOKEN);
  assert.equal(a.syncState, 'idle', a.syncError);
  await b.connect(url, TOKEN);
  assert.equal(b.children.length, 1);
  assert.ok(b.runningSleep(c.id), 'laufender Schlaf kommt an');

  // B beendet, A sieht es
  b.t += 30 * MIN;
  a.t += 30 * MIN;
  b.stopSleep(c.id);
  await b.sync();
  await a.sync();
  assert.equal(a.runningSleep(c.id), null);

  // Beide starten gleichzeitig: der frühere Timer bleibt
  a.t += 60 * MIN;
  b.t = a.t + 5000;
  const first = a.startSleep(c.id);
  b.startSleep(c.id);
  await a.sync();
  await b.sync();
  await b.sync();
  await a.sync();
  assert.equal(a.runningSleep(c.id).id, first.id);
  assert.equal(b.runningSleep(c.id).id, first.id);
  assert.equal(b.events.filter((e) => e.type === 'sleep' && e.end == null).length, 1);

  // Löschen wandert mit, ältere Änderung überschreibt neuere nicht
  a.remove(first.id);
  await a.sync();
  await b.sync();
  assert.equal(b.runningSleep(c.id), null);

  // Falsches Kennwort
  const x = make();
  await x.connect(url, randomUUID());
  assert.equal(x.syncState, 'error');
  assert.equal(x.syncError, '401');
  for (const s of [a, b, x]) clearTimeout(s._syncTimer);
});

test('Verschiedene Stände: zusammenführen, nachfragen, entscheiden', async (t) => {
  const { url } = await server(t, 18788);
  const a = make();
  const b = make(a.t);
  a.set({ deviceId: 'A', deviceName: 'Papa' });
  b.set({ deviceId: 'B', deviceName: 'Mama' });
  const c = a.saveChild({ name: 'Kind', birth: '2026-11-02' });
  const e = a.add(c.id, 'bottle', a.t - 30 * MIN, a.t - 30 * MIN, { ml: 90, what: 'pre' });
  await a.connect(url, TOKEN);
  await b.connect(url, TOKEN);
  await settle(a, b);
  // Verschiedene Angaben auf beiden Handys, ohne Verbindung geändert
  a.t += MIN;
  b.t += 2 * MIN;
  a.update(e.id, { note: 'gespuckt' });
  b.update(e.id, { data: { ml: 110, what: 'pre' } });
  await settle(a, b);
  assert.deepEqual([a.records.get(e.id).note, a.records.get(e.id).data.ml], ['gespuckt', 110]);
  assert.deepEqual(content(a), content(b));
  assert.equal(a.questions.length + b.questions.length, 0);
  // Dieselbe Angabe: Wer später abgleicht, wird gefragt
  a.update(e.id, { data: { ml: 60, what: 'pre' } });
  b.update(e.id, { data: { ml: 150, what: 'pre' } });
  await settle(a, b);
  assert.deepEqual([a.questions.length, b.questions.length, b.questions[0].kind], [0, 1, 'clash']);
  assert.deepEqual(content(a), content(b));
  b.settle(e.id, b.questions[0].b);
  await settle(b, a);
  assert.deepEqual([a.records.get(e.id).data.ml, b.records.get(e.id).data.ml, b.questions.length], [60, 60, 0]);
  // Doppelt eingetragen
  const d1 = a.add(c.id, 'diaper', a.t, a.t, { wet: true, dirty: false });
  const d2 = b.add(c.id, 'diaper', b.t, b.t, { wet: false, dirty: true });
  await settle(a, b);
  assert.deepEqual([a.questions[0].kind, b.questions[0].kind], ['double', 'double']);
  a.joinEvents(d1, d2, { wet: true, dirty: true });
  await settle(a, b);
  assert.equal(b.questions.length, 0);
  assert.deepEqual(b.events.filter((x) => x.type === 'diaper').map((x) => x.data), [{ wet: true, dirty: true }]);
  // Wer ist dabei
  assert.deepEqual(a.settings.devices.map((d) => d.name).sort(), ['Mama', 'Papa']);
});

test('Kind auf beiden Handys angelegt: zusammenlegen, späte Einträge ziehen nach', async (t) => {
  const { url } = await server(t, 18789);
  const a = make();
  const b = make(a.t + 1000);
  const ca = a.saveChild({ name: 'Mila', birth: '2026-12-01', bedtime: 1170 });
  const cb = b.saveChild({ name: 'mila', birth: '2026-12-01' });
  a.add(ca.id, 'diaper', a.t - 60 * MIN, a.t - 60 * MIN, { wet: true });
  b.add(cb.id, 'solid', b.t - 200 * MIN, b.t - 200 * MIN, {});
  await a.connect(url, TOKEN);
  await b.connect(url, TOKEN);
  await settle(a, b);
  assert.deepEqual([a.children.length, a.questions[0].kind, b.questions[0].kind], [2, 'twin', 'twin']);
  // B trägt noch etwas ein, während A schon zusammenlegt, und legt danach selbst zusammen
  b.t += 60 * MIN;
  b.add(cb.id, 'bottle', b.t, b.t, { ml: 100, what: 'pre' });
  a.joinChildren(ca.id, cb.id);
  b.joinChildren(cb.id, ca.id);
  await settle(a, b);
  for (const s of [a, b]) {
    assert.equal(s.children.length, 1);
    assert.equal(s.child.bedtime, 1170);
    assert.equal(s.events.filter((e) => e.child === s.child.id).length, 3);
    assert.equal(s.questions.length, 0);
  }
  assert.deepEqual(content(a), content(b));
});

test('Server neu aufgesetzt, verlorene Antwort und alte Apps', async (t) => {
  const first = await server(t, 18790);
  const a = make();
  const c = a.saveChild({ name: 'Kind', birth: '2026-11-02' });
  for (let i = 0; i < 5; i++) a.add(c.id, 'diaper', a.t - i * 90 * MIN, a.t - i * 90 * MIN, { wet: true });
  await a.connect(first.url, TOKEN);
  assert.equal(a.dirty.size, 0);
  // Antwort geht verloren, danach geht es am selben Eintrag weiter: kein Konflikt mit sich selbst
  const e = a.events.at(-1);
  a.update(e.id, { note: 'eins' });
  const [dirty, base] = [new Set(a.dirty), { ...a.base }];
  await a.sync();
  [a.dirty, a.base] = [dirty, base];
  a.update(e.id, { note: 'zwei' });
  await settle(a);
  assert.deepEqual([a.records.get(e.id).note, a.questions.length], ['zwei', 0]);
  // Alte App ohne `bases`: der neuere Stand gewinnt wie bisher
  const post = (body) => fetch(`${first.url}/sync`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(body) }).then((r) => r.json());
  const old = await post({ cursor: 0, changes: [{ ...a.records.get(e.id), note: 'alt', updatedAt: 5 }] });
  assert.equal(old.changes.find((r) => r.id === e.id).note, 'zwei');
  // Neuer, leerer Server unter derselben Adresse bekommt alles
  await first.stop();
  const second = await server(t, 18790);
  const b = make(a.t);
  await b.connect(second.url, TOKEN);
  b.saveChild({ name: 'Anderes', birth: '2026-01-01' });
  await settle(a, b);
  assert.equal(b.events.length, 5);
  assert.deepEqual(content(a), content(b));
});

test('Server: Einladungsseite, tägliche Sicherung, neue Eintragsarten', async (t) => {
  const { url, db } = await server(t, 18791);
  const page = await fetch(`${url}/verbinden`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy') ?? '', /default-src 'none'/);
  const text = await page.text();
  assert.match(text, /scheme=schlummr;package=io\.github\.labushuya\.schlummr/);
  assert.ok(!text.includes(TOKEN));
  assert.equal((await fetch(`${url}/sync`, { method: 'POST', body: '{}' })).status, 401);
  const dir = join(dirname(db), 'backups');
  for (let i = 0; i < 40 && !(existsSync(dir) && readdirSync(dir).some((f) => f.endsWith('.db'))); i++) await new Promise((r) => setTimeout(r, 50));
  assert.match(readdirSync(dir).join(), /^schlummr-\d{4}-\d\d-\d\d\.db$/);
  const [a, b] = [make(), make()];
  const c = a.saveChild({ name: 'Kind', birth: '2026-11-02' });
  a.add(c.id, 'pump', a.t, a.t, { ml: 90, side: 'L' });
  a.add(c.id, 'growth', a.t, a.t, { g: 5420, mm: 585, head: 392 });
  await a.connect(url, TOKEN);
  await b.connect(url, TOKEN);
  await settle(a, b);
  assert.equal(b.serverJoin, true);
  assert.deepEqual(b.events.map((e) => e.type).sort(), ['growth', 'pump']);
});

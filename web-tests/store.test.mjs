import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';

const TOKEN = randomUUID();

// localStorage-Ersatz pro „Gerät“ ist hier nicht nötig: Der Speicher wird im Test nur beschrieben.
const mem = {};
globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => (mem[k] = v) };
const { Store } = await import('../app/src/main/assets/web/js/store.js');
const { NONE, open, seal } = await import('../app/src/main/assets/web/js/seal.js');
const { SERVER, goTo, serverChanges, serverHints, serverNews } = await import('../app/src/main/assets/web/js/server.js');
const MIN = 60_000;
const DAY = 24 * 60 * MIN;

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
async function server(t, port, db = join(mkdtempSync(join(tmpdir(), 'schlummr-')), 'a.db'), token = TOKEN) {
  const srv = spawn('python3', [new URL('../sync-server/server.py', import.meta.url).pathname], {
    env: { ...process.env, SCHLUMMR_TOKEN: token, SCHLUMMR_DB: db, SCHLUMMR_PORT: String(port) },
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
  assert.equal(b.settings.server.join, true);
  assert.deepEqual(b.events.map((e) => e.type).sort(), ['growth', 'pump']);
});

test('Gesundheit: Plan, Gabe und Termin laufen über einen Server, der sie noch nicht kennt', async (t) => {
  const { url } = await server(t, 18807);
  const [a, b] = [make(), make()];
  const c = a.saveChild({ name: 'Kind', birth: '2026-11-02' });
  const plan = a.add(c.id, 'plan', a.t - 2 * DAY, a.t - 2 * DAY, { name: 'Vitamin D', mode: 'daily', times: [0], remind: true, ended: false });
  await a.connect(url, TOKEN);
  await b.connect(url, TOKEN);
  await settle(a, b);
  assert.equal(b.plans(c.id)[0].data.name, 'Vitamin D');
  assert.equal(b.events.length, 0, 'ein Plan ist kein Ereignis');
  // Eine Gabe hier ist auch dort eingetragen
  a.add(c.id, 'med', a.t, a.t, { plan: plan.id, name: 'Vitamin D' });
  // Beide tragen denselben Termin ein, bevor sie sich abgleichen: Es bleibt einer, der neuere
  a.saveCare(c.id, 'u4', { planned: a.t + 9 * DAY });
  b.t += 1000;
  b.saveCare(c.id, 'u4', { planned: b.t + 10 * DAY });
  await settle(a, b);
  assert.deepEqual(b.events.map((e) => e.type), ['med']);
  assert.equal([...a.records.values()].filter((r) => r.type === 'care').length, 1);
  assert.equal(a.care(c.id).get('u4').data.planned, b.t + 10 * DAY);
  assert.deepEqual(content(a), content(b));
});

test('Aussetzer: erst still wiederholen, dann melden, und die Meldung bleibt bis zum Erfolg stehen', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const { url } = await server(t, 18808);
  const s = make();
  s.saveChild({ name: 'Kind', birth: '2026-11-02' });
  let down = 0;
  /** @type {string[]} */ const whileBusy = [];
  globalThis.fetch = (...a) => { whileBusy.push(s.syncTrouble); return down-- > 0 ? Promise.reject(new Error('SocketException')) : real(...a); };
  const run = async (asked) => { await s.sync(asked); clearTimeout(s._syncTimer); return s.syncTrouble; };
  await s.connect(url, TOKEN);
  clearTimeout(s._syncTimer);
  // Ein einzelner Aussetzer fällt niemandem auf, steht aber im Protokoll
  down = 1;
  assert.equal(await run(), '');
  assert.equal(await run(), '');
  assert.equal(s.syncState, 'idle');
  assert.deepEqual(s.settings.syncMisses.map((m) => m.why), ['SocketException']);
  // Bleibt der Server weg, kommt die Meldung und flackert während der nächsten Versuche nicht
  down = 99;
  assert.deepEqual([await run(), await run(), await run(), await run()], ['', '', '', 'SocketException']);
  assert.equal(s.settings.syncMisses.length, 2, 'ein Ausfall zählt einmal');
  await run();
  assert.equal(whileBusy.at(-1), 'SocketException');
  down = 0;
  assert.equal(await run(), '');
  // Im Hintergrund sperrt Android das Netz: zählt nicht
  s.visible = () => false;
  down = 99;
  for (let i = 0; i < 6; i++) assert.equal(await run(), '');
  assert.equal(s.settings.syncMisses.length, 2);
  // Von Hand gestartet: gleich Bescheid geben
  s.visible = () => true;
  assert.equal(await run(true), 'SocketException');
});

test('Jede Anfrage öffnet eine eigene Verbindung', () => {
  // Der Server beendet ruhende Verbindungen nach 20 s, die App fragt alle 30 s. Wiederverwendet scheitert jede zweite Anfrage,
  // wenn das Ende im schlafenden WLAN verloren geht.
  const kt = readFileSync(new URL('../app/src/main/kotlin/io/github/labushuya/schlummr/Http.kt', import.meta.url), 'utf8');
  assert.match(kt, /setRequestProperty\("Connection", "close"\)/);
});

const hex = (b) => Buffer.from(b).toString('hex');
const bytes = (h) => new Uint8Array(Buffer.from(h, 'hex'));
/** Einfacher Webserver, der sich als Abgleich-Server ausgibt. */
async function impostor(t, port, answer) {
  const seen = [];
  const h = createServer((q, r) => {
    const parts = [];
    q.on('data', (d) => parts.push(d));
    q.on('end', () => { seen.push({ path: q.url, auth: q.headers.authorization ?? '', body: Buffer.concat(parts) }); const [status, body] = answer(q.url); r.writeHead(status); r.end(body); });
  });
  await new Promise((r) => h.listen(port, r));
  t.after(() => h.close());
  return seen;
}

test('Verschlüsselung: gemeinsame Prüfwerte, Fälschungen fallen auf', async () => {
  const all = JSON.parse(readFileSync(new URL('seal.json', import.meta.url), 'utf8'));
  for (const c of all.cases) {
    assert.equal(await open(all.token, c.way, bytes(c.about), bytes(c.sealed)), c.plain);
    assert.equal(await open('ein-anderer-schluessel', c.way, bytes(c.about), bytes(c.sealed)), null);
    const bad = bytes(c.sealed);
    bad[20] ^= 1;
    assert.equal(await open(all.token, c.way, bytes(c.about), bad), null);
  }
  const mine = await seal(all.token, 'c2s', NONE, 'Müde'.repeat(500));
  const py = spawnSync('python3', ['-B', '-c', `import sys; sys.path.insert(0, 'sync-server'); import server; print(server.Seal(sys.argv[1]).open('c2s', bytes(16), bytes.fromhex(sys.argv[2])).decode() == 'Müde' * 500)`, all.token, hex(mine)], { cwd: new URL('..', import.meta.url).pathname, encoding: 'utf8' });
  assert.equal(py.stdout.trim(), 'True', py.stderr);
});

test('Fremder Server unter derselben Adresse: kein Schlüssel, keine Einträge', async (t) => {
  // Antwortet auf alles wie ein alter Server oder mit beliebigem Inhalt
  const seen = await impostor(t, 18792, (path) => (path === '/sealed' ? [404, ''] : [200, '{"v":2,"cursor":0,"changes":[]}']));
  const s = make();
  const c = s.saveChild({ name: 'Mila', birth: '2026-11-02' });
  Object.assign(s.settings, { syncUrl: 'http://127.0.0.1:18792', syncToken: TOKEN, syncSealed: true, syncedAt: s.t });
  s.add(c.id, 'diaper', s.t, s.t, { wet: true });
  await s.sync();
  assert.deepEqual([s.syncState, s.syncError, s.dirty.size], ['error', 'foreign', 1]);
  assert.deepEqual(seen.map((x) => x.path), ['/sealed']);
  assert.ok(seen.every((x) => !x.auth && !x.body.includes(TOKEN) && !x.body.includes('Mila') && !x.body.includes('diaper')));
  const other = await impostor(t, 18793, () => [200, 'Willkommen']);
  s.settings.syncUrl = 'http://127.0.0.1:18793';
  await s.sync();
  assert.deepEqual([s.syncError, other.length], ['foreign', 1]);
  clearTimeout(s._syncTimer);
});

test('Server vor 0.5.0: Abgleich läuft weiter, mit Hinweis auf das Update', async (t) => {
  const seen = await impostor(t, 18794, (path) => (path === '/sync' ? [200, JSON.stringify({ v: 2, join: true, server: 'alt', now: Date.now(), cursor: 1, changes: [], conflicts: [], devices: [] })] : [404, '']));
  const s = make();
  s.saveChild({ name: 'Kind', birth: '2026-11-02' });
  await s.connect('http://127.0.0.1:18794', TOKEN);
  assert.deepEqual([s.syncState, s.settings.syncSealed, s.dirty.size], ['idle', false, 0]);
  assert.deepEqual(seen.map((x) => x.path), ['/sealed', '/sync']);
  assert.deepEqual(serverHints(s, s.t).map((h) => h.id), ['old']);
  s.set({ serverHints: false });
  assert.deepEqual(serverHints(s, s.t), []);
  clearTimeout(s._syncTimer);
});

test('Apps bis 0.4.1 arbeiten mit dem neuen Server weiter', async (t) => {
  const { url } = await server(t, 18795);
  const post = (body, token = TOKEN) => fetch(`${url}/sync`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  const rec = { id: 'k', kind: 'child', name: 'Kind', birth: '2026-11-02', updatedAt: 5 };
  const r = await (await post({ v: 2, cursor: 0, changes: [rec], bases: {}, device: { id: 'alt', name: 'Alt', app: '0.4.1' } })).json();
  assert.deepEqual([r.v, r.cursor, r.join], [2, 1, true]);
  assert.equal((await post({ cursor: 0, changes: [] }, 'falsch')).status, 401);
  // Unsinn wird abgelehnt statt den Server durcheinanderzubringen
  const raw = (body) => fetch(`${url}/sync`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` }, body }).then((x) => x.status);
  assert.equal(await raw('{"cursor":0,"changes":[{"id":"x","kind":"event","updatedAt":1e999}]}'), 400);
  assert.equal(await raw('kein json'), 400);
  assert.equal((await fetch(`${url}/sealed`, { method: 'POST', body: 'x'.repeat(80) })).status, 401);
  const n = make();
  await n.connect(url, TOKEN);
  assert.deepEqual([n.children[0].name, n.settings.syncSealed, n.settings.server.version], ['Kind', true, SERVER]);
  clearTimeout(n._syncTimer);
});

test('Server aus einer Sicherung: Am Ende haben wieder beide alles', async (t) => {
  const files = (db) => ['', '-wal', '-shm'].map((x) => db + x);
  const first = await server(t, 18796);
  const [a, b] = [make(), make()];
  const c = a.saveChild({ name: 'Kind', birth: '2026-11-02' });
  for (let i = 0; i < 20; i++) a.add(c.id, 'diaper', a.t - i * 90 * MIN, a.t - i * 90 * MIN, { wet: true });
  await a.connect(first.url, TOKEN);
  await b.connect(first.url, TOKEN);
  await settle(a, b);
  await first.stop();
  for (const f of files(first.db)) if (existsSync(f)) copyFileSync(f, `${f}.sich`);
  const second = await server(t, 18796, first.db);
  for (let i = 0; i < 10; i++) { a.t += MIN; a.add(c.id, 'solid', a.t, a.t, {}); }
  await settle(a, b);
  b.t = a.t;
  await second.stop();
  for (const f of files(first.db)) { rmSync(f, { force: true }); if (existsSync(`${f}.sich`)) copyFileSync(`${f}.sich`, f); }
  // Mehr neue Einträge, als dem Server fehlen: Früher fiel der Rückstand dadurch nicht auf
  for (let i = 0; i < 15; i++) { b.t += MIN; b.add(c.id, 'bottle', b.t, b.t, { ml: 90 }); }
  await server(t, 18796, first.db);
  await settle(b, a, b, a);
  assert.deepEqual([a.events.length, b.events.length], [45, 45]);
  assert.deepEqual(content(a), content(b));
});

test('Ordner im cd-Befehl: nur wenn er stimmen kann, sonst über Docker gesucht', () => {
  assert.equal(goTo('/srv/hub/schlummr/sync-server'), 'cd /srv/hub/schlummr/sync-server');
  assert.equal(goTo("/mnt/Meine Daten/o'k/sync-server"), `cd '/mnt/Meine Daten/o'\\''k/sync-server'`);
  assert.equal(goTo('/srv/x;rm/sync-server'), "cd '/srv/x;rm/sync-server'");
  for (const bad of [undefined, '', '/', '/root', 'schlummr/sync-server', '/a\nb/sync-server']) assert.match(goTo(bad), /^cd "\$\(docker inspect/);
});

test('Server aktualisiert: Die App merkt es und weiß, von welcher Version aus', async (t) => {
  let version = '';
  const h = createServer((q, r) => { q.resume(); r.writeHead(q.url === '/sync' ? 200 : 404); r.end(JSON.stringify({ v: 2, server: 'x', now: Date.now(), cursor: 1, changes: [], conflicts: [], devices: [], version })); });
  await new Promise((r) => h.listen(18799, r));
  t.after(() => h.close());
  const s = make();
  s.saveChild({ name: 'Kind', birth: '2026-11-02' });
  await s.connect('http://127.0.0.1:18799', TOKEN);
  await settle(s);
  assert.equal(s.settings.serverUpdated, null, 'beim ersten Kontakt gibt es nichts zu melden');
  version = SERVER;
  await settle(s);
  assert.deepEqual(s.settings.serverUpdated, { since: '' });
  s.set({ serverUpdated: null });
  await settle(s);
  assert.equal(s.settings.serverUpdated, null, 'nur einmal');
});

test('Beschädigte Datenbank: Der Server heilt sich, die Handys füllen ihn auf', async (t) => {
  const first = await server(t, 18797);
  const [a, b] = [make(), make()];
  const c = a.saveChild({ name: 'Kind', birth: '2026-11-02' });
  for (let i = 0; i < 400; i++) a.add(c.id, 'diaper', a.t - i * 9 * MIN, a.t - i * 9 * MIN, { wet: true }, 'x'.repeat(200));
  await a.connect(first.url, TOKEN);
  await b.connect(first.url, TOKEN);
  await settle(a, b);
  // Beim Start kaputt
  await first.stop();
  for (const x of ['-wal', '-shm']) rmSync(first.db + x, { force: true });
  const file = readFileSync(first.db);
  file.fill(0xa7, 8192, Math.min(file.length, 90_000));
  writeFileSync(first.db, file);
  await server(t, 18797, first.db);
  assert.ok(readdirSync(dirname(first.db)).some((f) => /^kaputt-.*\.db$/.test(f)));
  a.t += MIN;
  a.add(c.id, 'bottle', a.t, a.t, { ml: 90 });
  await settle(a, b, a, b);
  assert.equal(b.events.length, 401);
  assert.deepEqual(content(a), content(b));
  assert.equal((await fetch(`${first.url}/health`)).status, 200);
});

test('Verlorenes Handy aussperren, auch wenn die Antwort verloren geht', async (t) => {
  const { url, db, stop } = await server(t, 18798);
  const [a, b] = [make(), make()];
  a.set({ deviceId: 'A', deviceName: 'Papa' });
  b.set({ deviceId: 'B', deviceName: 'Verloren' });
  a.saveChild({ name: 'Kind', birth: '2026-11-02' });
  await a.connect(url, TOKEN);
  await b.connect(url, TOKEN);
  await settle(a, b);
  await a.forget('B');
  assert.deepEqual(a.settings.devices.map((d) => d.id), ['A']);
  await settle(b, a);
  assert.equal(a.settings.devices.length, 2, 'meldet sich wieder und steht wieder in der Liste');
  await a.lockOut('B');
  assert.notEqual(a.settings.syncToken, TOKEN);
  await settle(a);
  await b.sync();
  assert.deepEqual([b.syncState, b.syncError], ['error', '401']);
  assert.equal(serverNews(b, b.t).id, 'key');
  assert.deepEqual(a.settings.devices.map((d) => d.id), ['A']);
  // Antwort verloren: Das Handy kennt den neuen Schlüssel nur als ausstehend
  const before = a.settings.syncToken;
  await a.lockOut('B');
  a.set({ syncTokenNext: a.settings.syncToken, syncToken: before });
  await settle(a);
  assert.deepEqual([a.syncState, a.settings.syncTokenNext], ['idle', '']);
  // Übersteht einen Neustart, eine Änderung in .env hat Vorrang
  await stop();
  assert.equal(statSync(join(dirname(db), 'schlummr.key')).mode & 0o777, 0o600);
  const again = await server(t, 18798, db);
  await settle(a);
  await again.stop();
  const fresh = randomUUID();
  await server(t, 18798, db, fresh);
  await a.sync();
  assert.equal(a.syncError, '401');
  await b.connect(url, fresh);
  assert.equal(b.syncState, 'idle', b.syncError);
  for (const s of [a, b]) clearTimeout(s._syncTimer);
});

test('Hinweise zum Server: nur wenn etwas zu tun ist, „Später“ gilt eine Weile', () => {
  const s = make();
  const ids = () => serverHints(s, s.t).map((h) => h.id);
  assert.deepEqual(ids(), []);
  const ok = { version: SERVER, built: s.t - 10 * DAY, saved: s.t - 60 * MIN, free: 9000, low: false, join: true, merge: true };
  Object.assign(s.settings, { syncUrl: 'http://pi:8787', syncedAt: s.t, server: ok });
  assert.deepEqual(ids(), []);
  s.settings.server = { ...ok, version: '0.4.9', folder: '/srv/stacks/schlummr/sync-server' };
  assert.deepEqual(ids(), ['old']);
  assert.deepEqual(serverHints(s, s.t)[0].commands, ['cd /srv/stacks/schlummr/sync-server', 'git pull', 'docker compose up -d --build']);
  assert.deepEqual(serverHints(s, s.t)[0].news, serverChanges('0.4.9'));
  assert.ok(serverChanges('').length > serverChanges('0.5.0').length && serverChanges('0.5.0').length > 0);
  assert.deepEqual(serverChanges(SERVER), []);
  s.settings.server = { ...ok, built: s.t - 130 * DAY, low: true, free: 320, saved: s.t - 4 * DAY };
  assert.deepEqual(ids(), ['base', 'low', 'backup']);
  assert.ok(serverHints(s, s.t)[0].commands.includes('docker compose build --pull'));
  s.settings.serverSnooze = { base: s.t + DAY };
  assert.equal(serverNews(s, s.t).id, 'low');
  s.settings.server = ok;
  // Ausfall: erst nach einem Tag, vorher ist es ein Ausflug
  s.syncTrouble = 'ConnectException';
  s.settings.syncedAt = s.t - 10 * 60 * MIN;
  assert.deepEqual(ids(), []);
  s.settings.syncedAt = s.t - 30 * 60 * MIN;
  assert.deepEqual(ids(), ['away']);
  s.syncTrouble = 'storage';
  assert.deepEqual(ids(), ['storage']);
  const py = readFileSync(new URL('../sync-server/server.py', import.meta.url), 'utf8');
  assert.equal(py.match(/^VERSION = "([^"]+)"/m)[1], SERVER, 'server.js und server.py nennen dieselbe Version');
});

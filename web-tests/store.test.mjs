import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
  const csv = s.csv(c.id);
  assert.ok(csv.includes('"Kürbis; ""Mus"""'));
  assert.ok(csv.includes(`"'=1+1"`));
});

test('Abgleich zweier Handys über den echten Server', async (t) => {
  const port = 18787;
  const dir = mkdtempSync(join(tmpdir(), 'schlummr-'));
  const srv = spawn('python3', [new URL('../sync-server/server.py', import.meta.url).pathname], {
    env: { ...process.env, SCHLUMMR_TOKEN: TOKEN, SCHLUMMR_DB: join(dir, 'a.db'), SCHLUMMR_PORT: String(port) },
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

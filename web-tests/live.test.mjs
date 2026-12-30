import test from 'node:test';
import assert from 'node:assert/strict';
const mem = {};
globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => (mem[k] = v) };
const { Store } = await import('../app/src/main/assets/web/js/store.js');
const { buildLive, kidsOf, longTimer, short, sinceText } = await import('../app/src/main/assets/web/js/live.js');
const MIN = 60_000;
const HOUR = 60 * MIN;

function family(at) {
  const s = new Store(() => s.t);
  s.t = new Date(at).getTime();
  s.settings.deviceId = 'ich';
  const big = s.saveChild({ name: 'Ben', birth: '2024-07-10' });
  const small = s.saveChild({ name: 'Mila', birth: '2026-11-02' });
  return { s, big, small, live: () => buildLive(s, kidsOf(s, s.t), s.t) };
}

test('Geschwister: Timer und Erinnerungen für beide, egal welches Kind gewählt ist', () => {
  const { s, big, small, live } = family('2026-12-30T14:00');
  s.add(small.id, 'sleep', s.t - 3 * HOUR, s.t - 20 * MIN);
  s.startSleep(big.id, s.t - 30 * MIN);
  for (const c of [big, small]) {
    s.set({ currentChild: c.id });
    const l = live();
    assert.deepEqual(l.timers.map((x) => [x.title, x.child]), [['Ben schläft', big.id]]);
    assert.ok(l.timers[0].afterWake.delay > 0);
    assert.ok(l.reminders.some((r) => r.key === `sleep.${small.id}` && r.child === small.id));
    assert.equal(l.widget.child, c.id);
  }
  s.set({ currentChild: small.id });
  assert.match(live().widget.others, /^Ben: schläft seit 13:30$/);
  // Beide gleichzeitig
  s.startSleep(small.id);
  assert.equal(live().timers.length, 2);
  s.set({ sleepFor: { [big.id]: false } });
  assert.equal(live().timers.find((x) => x.child === big.id).afterWake, null);
});

test('Ans Trinken wird ein Kleinkind neben dem Baby nicht erinnert, außer jemand will es', () => {
  const { s, big, small, live } = family('2026-12-30T14:00');
  s.set({ feedHours: 3 });
  s.add(big.id, 'bottle', s.t, s.t, { ml: 200 });
  s.add(small.id, 'bottle', s.t, s.t, { ml: 90 });
  const feeds = () => live().reminders.filter((r) => r.what === 'feed').map((r) => r.child);
  assert.deepEqual(feeds(), [small.id]);
  s.set({ feedFor: { [big.id]: true } });
  assert.deepEqual(feeds().sort(), [big.id, small.id].sort());
});

test('Nachtruhe: Trink-Erinnerung schweigt nur, wenn es so eingestellt ist', () => {
  const { s, small, live } = family('2026-12-30T23:30');
  s.set({ feedHours: 3 });
  s.add(small.id, 'bottle', s.t, s.t, { ml: 90 });
  const feeds = () => live().reminders.filter((r) => r.what === 'feed').length;
  assert.equal(feeds(), 1);
  s.set({ feedNight: false });
  assert.equal(feeds(), 0);
  s.t += 7 * HOUR + 30 * MIN;
  s.add(small.id, 'bottle', s.t, s.t, { ml: 90 });
  assert.equal(feeds(), 1, 'tagsüber wieder da');
});

test('Vergessene Timer: Nachfrage am Tag früher als nachts, „läuft noch“ verschiebt sie', () => {
  const { s, small, live } = family('2026-12-30T11:00');
  const e = s.startSleep(small.id);
  const long = () => live().reminders.find((r) => r.key === `long.${small.id}`);
  assert.equal(long().at, e.start + 5 * HOUR);
  assert.match(long().title, /Schläft Mila noch\?/);
  s.t += 6 * HOUR;
  assert.equal(long(), undefined, 'längst gemeldet');
  const kid = kidsOf(s, s.t).find((k) => k.child.id === small.id);
  assert.ok(longTimer(s, kid).at < s.t);
  s.set({ stillGoing: { [e.id]: s.t + 2 * HOUR } });
  assert.equal(long().at, s.t + 2 * HOUR);
  s.set({ remindLong: false });
  assert.equal(long(), undefined);
  s.stopSleep(small.id);
  s.t += 9 * HOUR;
  s.set({ remindLong: true });
  const night = s.startSleep(small.id, new Date('2026-12-30T20:00').getTime());
  assert.equal(long().at, night.start + 14 * HOUR);
  s.stopSleep(small.id);
  const feed = s.startBreast(small.id, 'L');
  assert.equal(long().at, feed.start + 90 * MIN);
});

test('Kurze Zustände: „gestern“ steht dabei', () => {
  const now = new Date('2026-12-30T14:00').getTime();
  assert.equal(sinceText(now - HOUR, now), '13:00');
  assert.equal(sinceText(now - 30 * HOUR, now), 'gestern, 08:00');
  assert.equal(sinceText(now - 60 * HOUR, now), '28.12., 02:00');
  assert.equal(short({ state: 'asleep', since: now - 70 * MIN }, now), 'schläft 1 h 10');
  assert.equal(short({ state: 'unknown' }, now), 'noch kein Eintrag');
});

test('Auswertung bleibt mit zwei Jahren Einträgen schnell: Kinder werden nicht je Eintrag neu gesucht', () => {
  const { s, small } = family('2026-12-30T14:00');
  const list = [];
  for (let i = 0; i < 15_000; i++) list.push({ id: `e${i}`, kind: 'event', child: small.id, type: 'diaper', start: s.t - i * 60 * MIN, end: s.t - i * 60 * MIN, data: { wet: true }, updatedAt: 1 });
  s.commit(list);
  const t = performance.now();
  assert.equal(s.events.filter((e) => e.child === s.child?.id).length, 15_000);
  assert.ok(performance.now() - t < 500, `${Math.round(performance.now() - t)} ms`);
});

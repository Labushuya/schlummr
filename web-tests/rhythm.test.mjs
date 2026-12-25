import test from 'node:test';
import assert from 'node:assert/strict';
import { ageOf, ageLabel, normsAt, phasesAt, cycleAt, learn, statusOf, planDay, dayStats, suggestedSide, last24h, isNightSleep, sleepsOf } from '../app/src/main/assets/web/js/rhythm.js';
import { MIN, HOUR, DAY, addDays, startOfDay, atMinute, clock, duration, ageCheck } from './helpers.mjs';
import { simulateBaby, child, ev } from './helpers.mjs';

const at = (s) => new Date(s).getTime();

test('Alter: Tage, Wochen, Monate, ungeboren', () => {
  const c = child('2026-11-02');
  assert.equal(ageLabel(c, at('2026-11-05T10:00')), '3 Tage');
  assert.equal(ageLabel(c, at('2026-12-25T23:59')), '7 Wochen, 4 Tage');
  assert.equal(ageLabel(c, at('2026-12-21T00:01')), '7 Wochen');
  assert.equal(ageLabel(c, at('2027-07-01T10:00')), '7 Monate');
  assert.equal(ageLabel(c, at('2028-12-02T10:00')), '2 Jahre, 1 Monat');
  assert.equal(ageLabel(c, at('2026-10-01T10:00')), 'noch 4 Wochen');
  assert.equal(ageOf(c, at('2026-10-01T10:00')).unborn, true);
});

test('Korrigiertes Alter erst ab drei Wochen zu früh', () => {
  const now = at('2026-12-25T12:00');
  const early = { ...child('2026-11-02'), due: '2026-12-14' };
  const slightly = { ...child('2026-11-02'), due: '2026-11-12' };
  assert.equal(ageOf(early, now).isCorrected, true);
  assert.ok(Math.abs(ageOf(early, now).rhythmWeeks - 11 / 7) < 1e-9);
  assert.equal(ageOf(slightly, now).isCorrected, false);
});

test('Richtwerte wachsen stetig und bleiben plausibel', () => {
  let prev = normsAt(0);
  for (let w = 0.5; w <= 160; w += 0.5) {
    const n = normsAt(w);
    assert.ok(n.wake >= prev.wake - 1e-9, `Wachphase fällt bei Woche ${w}`);
    assert.ok(n.cycle >= prev.cycle - 1e-9 && n.cycle >= 50 && n.cycle <= 90);
    assert.ok(n.active <= prev.active + 1e-9);
    assert.ok(n.wakeLo < n.wakeHi);
    prev = n;
  }
});

test('Zyklusphasen ergeben zusammen einen ganzen Zyklus', () => {
  for (const w of [0, 5, 12.9, 13, 26, 60, 150]) {
    const p = phasesAt(w);
    assert.ok(Math.abs(p.reduce((n, x) => n + x.share, 0) - 1) < 1e-9);
    assert.ok(p.every((x) => x.share > 0));
  }
  assert.equal(phasesAt(4)[0].key, 'active');
  assert.equal(phasesAt(30)[0].key, 'light');
});

test('Zyklus: Nummer, Phase und Übergang', () => {
  const s = at('2026-12-25T10:00');
  const a = cycleAt(4, s, s + 5 * MIN);
  assert.equal(a.number, 1);
  assert.equal(a.phase, 'active');
  assert.equal(a.cycleEnd, s + 50 * MIN);
  const b = cycleAt(4, s, s + 80 * MIN);
  assert.equal(b.number, 2);
  assert.equal(b.phase, 'quiet');
  assert.ok(b.phaseEnd > s + 80 * MIN && b.phaseEnd <= b.cycleEnd);
});

test('Ohne Daten gilt der Altersrichtwert', () => {
  const c = child('2026-06-25');
  const now = at('2026-12-25T10:00');
  const m = learn(c, [], now);
  assert.equal(m.wake, m.norms.wake);
  assert.equal(m.ownWake, null);
  assert.equal(statusOf(c, [], now).state, 'unknown');
});

test('Lernt ein Kind, das länger wach bleibt', () => {
  const c = child('2026-06-25');
  const now = at('2026-12-25T07:00');
  const events = simulateBaby(c, now, 14, { wake: 1.25, nap: 0.7 });
  const m = learn(c, events, now);
  assert.ok(m.wake / m.norms.wake > 1.12 && m.wake / m.norms.wake < 1.3, `Faktor ${m.wake / m.norms.wake}`);
  assert.ok(m.nap / m.norms.nap < 0.85);
});

test('Lernt ein Kind, das früher müde wird, und bleibt gegen Ausreißer stabil', () => {
  const c = child('2026-06-25');
  const now = at('2026-12-25T07:00');
  const events = simulateBaby(c, now, 14, { wake: 0.8 });
  // vergessene Einträge erzeugen riesige Lücken
  events.splice(10, 3);
  events.splice(25, 2);
  const m = learn(c, events, now);
  assert.ok(m.wake / m.norms.wake < 0.92, `Faktor ${m.wake / m.norms.wake}`);
});

test('Bettzeit wird gelernt, feste Bettzeit gewinnt', () => {
  const c = child('2026-06-25');
  const now = at('2026-12-25T07:00');
  const events = simulateBaby(c, now, 12, { bed: 1260 });
  assert.ok(learn(c, events, now).bed > 1215);
  assert.equal(learn({ ...c, bedtime: 1140 }, events, now).bed, 1140);
});

test('Status: vor, im und nach dem Schlaffenster', () => {
  const c = child('2026-06-25');
  const day = at('2026-12-25T00:00');
  const events = [ev(c, 'sleep', atMinute(day, -240 + 0) , atMinute(day, 420))];
  const st = statusOf(c, events, atMinute(day, 430));
  assert.equal(st.state, 'awake');
  assert.equal(st.phase, 'before');
  assert.equal(st.next.kind, 'nap');
  const mid = (st.next.from + st.next.to) / 2;
  assert.equal(statusOf(c, events, mid).phase, 'open');
  assert.equal(statusOf(c, events, st.next.to + MIN).phase, 'over');
});

test('Nachts aufgewacht ist keine neue Tages-Wachphase', () => {
  const c = child('2026-06-25');
  const day = at('2026-12-25T00:00');
  const events = [ev(c, 'sleep', atMinute(addDays(day, -1), 1170), atMinute(day, 150))];
  const st = statusOf(c, events, atMinute(day, 170));
  assert.equal(st.state, 'nightwake');
  assert.deepEqual(planDay(st, atMinute(day, 170)), []);
  // Morgens um 7 dagegen beginnt der Tag
  const later = [...events, ev(c, 'sleep', atMinute(day, 180), atMinute(day, 415))];
  assert.equal(statusOf(c, later, atMinute(day, 425)).state, 'awake');
});

test('Tagesplan passt in jedem Alter zur üblichen Zahl an Nickerchen', () => {
  const day = at('2026-12-25T00:00');
  for (let w = 5; w <= 156; w++) {
    const c = child('2026-01-01');
    c.birth = isoBefore(day, w);
    const events = [ev(c, 'sleep', atMinute(addDays(day, -1), 1200), atMinute(day, 420))];
    const now = atMinute(day, 421);
    const plan = planDay(statusOf(c, events, now), now);
    assert.equal(plan.at(-1).kind, 'night', `Woche ${w}`);
    const naps = plan.filter((p) => p.kind === 'nap').length;
    const n = normsAt(w).naps;
    assert.ok(naps >= n[0] - 1 && naps <= n[1] + 1, `Woche ${w}: ${naps} Nickerchen, üblich ${n}`);
    for (let i = 1; i < plan.length; i++) assert.ok(plan[i].from > plan[i - 1].to, 'Plan überlappt');
    const bed = new Date(plan.at(-1).from).getHours() + new Date(plan.at(-1).from).getMinutes() / 60;
    assert.ok(bed >= 17.9 && bed <= 23, `Woche ${w}: Nachtschlaf ${clock(plan.at(-1).from)}`);
  }
});
function isoBefore(day, w) {
  const d = new Date(addDays(day, -w * 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

test('Plan während eines Nickerchens rechnet ab dem vermuteten Ende', () => {
  const c = child('2026-06-25');
  const day = at('2026-12-25T00:00');
  const events = [ev(c, 'sleep', atMinute(addDays(day, -1), 1170), atMinute(day, 420)), ev(c, 'sleep', atMinute(day, 560), null)];
  const now = atMinute(day, 580);
  const st = statusOf(c, events, now);
  assert.equal(st.state, 'asleep');
  assert.equal(st.night, false);
  const plan = planDay(st, now);
  assert.equal(plan[0].running, true);
  assert.ok(plan[0].to > now);
  assert.equal(plan.at(-1).kind, 'night');
});

test('Überfälliges Schlaffenster plant ab jetzt weiter', () => {
  const c = child('2026-06-25');
  const day = at('2026-12-25T00:00');
  const events = [ev(c, 'sleep', atMinute(addDays(day, -1), 1170), atMinute(day, 420))];
  const now = atMinute(day, 700);
  const plan = planDay(statusOf(c, events, now), now);
  assert.ok(plan[0].from > now);
});

test('Tageswerte teilen Nachtschlaf an Mitternacht', () => {
  const c = child('2026-06-25');
  const day = at('2026-12-24T00:00');
  const now = at('2026-12-25T12:00');
  const events = [ev(c, 'sleep', atMinute(day, 1200), atMinute(addDays(day, 1), 360)), ev(c, 'sleep', atMinute(day, 600), atMinute(day, 660))];
  const m = learn(c, events, now);
  const a = dayStats(c, events, day, now, m);
  const b = dayStats(c, events, addDays(day, 1), now, m);
  assert.equal(a.sleepNight, 4 * HOUR);
  assert.equal(a.sleepDay, HOUR);
  assert.equal(a.naps, 1);
  assert.equal(b.sleepNight, 6 * HOUR);
  assert.equal(b.naps, 0);
});

test('Trinken und Windeln zählen richtig', () => {
  const c = child('2026-11-02');
  const day = at('2026-12-25T00:00');
  const now = atMinute(day, 900);
  const t = atMinute(day, 480);
  const events = [
    ev(c, 'breast', t, t + 20 * MIN, { segments: [{ side: 'L', start: t, end: t + 12 * MIN }, { side: 'R', start: t + 13 * MIN, end: t + 20 * MIN }] }),
    ev(c, 'bottle', t + 3 * HOUR, t + 3 * HOUR, { ml: 90 }),
    ev(c, 'solid', t + 4 * HOUR, t + 4 * HOUR, {}),
    ev(c, 'diaper', t, t, { wet: true, dirty: false }),
    ev(c, 'diaper', t + HOUR, t + HOUR, { wet: true, dirty: true }),
    ev(c, 'diaper', t + 2 * HOUR, t + 2 * HOUR, { wet: false, dirty: true }, true),
  ];
  const s = dayStats(c, events, day, now, learn(c, events, now));
  assert.deepEqual([s.feeds, s.breast, s.bottles, s.ml, s.solids], [2, 1, 1, 90, 1]);
  assert.deepEqual([s.left / MIN, s.right / MIN], [12, 7]);
  assert.deepEqual([s.diapers, s.wet, s.dirty], [2, 2, 1]);
  assert.equal(suggestedSide(events, c.id), 'L');
  assert.deepEqual([last24h(events, c.id, now).feeds, last24h(events, c.id, now).wet], [2, 2]);
});

test('Ereignisse anderer Kinder bleiben außen vor', () => {
  const a = child('2026-11-02', 'a');
  const b = child('2024-07-10', 'b');
  const now = at('2026-12-25T10:00');
  const events = [ev(b, 'sleep', now - HOUR, null)];
  assert.equal(statusOf(a, events, now).state, 'unknown');
  assert.equal(statusOf(b, events, now).state, 'asleep');
});

test('Sommerzeit: Nacht der Umstellung hat 23 Stunden', () => {
  const c = child('2026-10-02');
  const day = at('2027-03-28T00:00');
  const events = [ev(c, 'sleep', atMinute(addDays(day, -1), 1200), atMinute(day, 420))];
  const s = dayStats(c, events, day, at('2027-03-28T12:00'), learn(c, events, at('2027-03-28T12:00')));
  assert.equal(s.sleepNight, 6 * HOUR);
});

test('Dauertexte', () => {
  assert.equal(duration(52 * MIN), '52 min');
  assert.equal(duration(65 * MIN), '1 h 05');
  assert.equal(duration(2 * HOUR), '2 h');
});

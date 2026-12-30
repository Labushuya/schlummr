// Gesundheit: Medikamente, Temperatur, Vorsorge und Bericht.
import test from 'node:test';
import assert from 'node:assert/strict';
import { careItems, careState, doseWarning, medState, partName, tempHint, addMonths } from '../app/src/main/assets/web/js/health.js';
import { buildReport } from '../app/src/main/assets/web/js/report.js';
import { buildLive, kidsOf } from '../app/src/main/assets/web/js/live.js';
import { Store } from '../app/src/main/assets/web/js/store.js';
import { looksDouble } from '../app/src/main/assets/web/js/merge.js';

process.env.TZ = 'Europe/Berlin';
const at = (s) => new Date(s).getTime();
const iso = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const kid = (birth, more = {}) => ({ id: 'k', kind: 'child', name: 'Mila', birth, updatedAt: 1, ...more });
const plan = (data, start = at('2026-12-01T09:00')) => ({ id: 'p', kind: 'event', type: 'plan', child: 'k', start, end: start, data: { name: 'Mittel', ...data }, updatedAt: 1 });
let n = 0;
const dose = (s) => ({ id: `d${n++}`, kind: 'event', type: 'med', child: 'k', start: at(s), end: at(s), data: { plan: 'p', name: 'Mittel' }, updatedAt: 1 });

test('Täglich: offen ab der Uhrzeit, nach der Gabe wieder am nächsten Tag', () => {
  const p = plan({ mode: 'daily', times: [480] });
  const before = medState(p, [dose('2026-12-24T08:05')], at('2026-12-25T07:30'));
  assert.equal(before.due, 0);
  assert.equal(before.next, at('2026-12-25T08:00'));
  const open = medState(p, [dose('2026-12-24T08:05')], at('2026-12-25T09:30'));
  assert.equal(open.due, at('2026-12-25T08:00'));
  const done = medState(p, [dose('2026-12-24T08:05'), dose('2026-12-25T09:31')], at('2026-12-25T10:00'));
  assert.equal(done.due, 0);
  assert.ok(done.doneToday);
  assert.equal(done.next, at('2026-12-26T08:00'));
});

test('Täglich: früher oder später gegeben zählt für die richtige Uhrzeit', () => {
  const p = plan({ mode: 'daily', times: [480, 1200] });
  // Morgens vergessen, am Nachmittag nachgeholt: abends wird trotzdem erinnert
  const late = medState(p, [dose('2026-12-25T15:00')], at('2026-12-25T16:00'));
  assert.equal(late.due, 0);
  assert.equal(late.next, at('2026-12-25T20:00'));
  // Eine Stunde zu früh ist die Abendgabe
  const early = medState(p, [dose('2026-12-25T08:00'), dose('2026-12-25T19:00')], at('2026-12-25T20:30'));
  assert.equal(early.due, 0);
  assert.equal(early.next, at('2026-12-26T08:00'));
  // Die Abendgabe kurz nach Mitternacht gehört noch zum Vortag
  const midnight = medState(plan({ mode: 'daily', times: [1320] }), [dose('2026-12-25T00:15')], at('2026-12-25T22:30'));
  assert.equal(midnight.due, at('2026-12-25T22:00'));
});

test('Neu angelegt gilt nichts rückwirkend, beendet und abgelaufen gilt nichts mehr', () => {
  const p = plan({ mode: 'daily', times: [480] }, at('2026-12-25T15:00'));
  assert.equal(medState(p, [], at('2026-12-25T15:01')).due, 0);
  assert.equal(medState(p, [], at('2026-12-25T15:01')).next, at('2026-12-26T08:00'));
  const over = plan({ mode: 'daily', times: [480], until: '2026-12-24' });
  assert.deepEqual([medState(over, [], at('2026-12-25T09:00')).running, medState(over, [], at('2026-12-25T09:00')).next], [false, 0]);
  assert.equal(medState(plan({ mode: 'daily', times: [480], ended: true }), [], at('2026-12-25T09:00')).ahead.length, 0);
});

test('Bei Bedarf: Abstand und Höchstzahl nach den eigenen Angaben', () => {
  const p = plan({ mode: 'need', gap: 6, max: 3 });
  const list = [dose('2026-12-25T02:00'), dose('2026-12-25T09:00')];
  assert.equal(medState(p, list, at('2026-12-25T10:00')).freeAt, at('2026-12-25T15:00'));
  assert.match(doseWarning(p, list, at('2026-12-25T10:00')), /09:00 gegeben, vor 1 h\. Ihr habt mindestens 6 h Abstand/);
  assert.equal(doseWarning(p, list, at('2026-12-25T15:00')), '');
  assert.match(doseWarning(p, [dose('2026-12-25T15:00:40')], at('2026-12-25T15:00')), /gerade eben/, 'gleiche Minute');
  assert.match(doseWarning(p, [dose('2026-12-25T15:00')], at('2026-12-25T11:00')), /Um 15:00 steht schon die nächste Gabe/);
  const three = [...list, dose('2026-12-25T15:00')];
  // Frei wird es erst, wenn die Gabe von 02:00 einen Tag her ist
  assert.equal(medState(p, three, at('2026-12-25T22:00')).freeAt, at('2026-12-26T02:00'));
  assert.match(doseWarning(p, three, at('2026-12-25T22:00')), /4\. Gabe in 24 Stunden\. Ihr habt höchstens 3/);
  assert.equal(doseWarning(plan({ mode: 'need' }), three, at('2026-12-25T15:05')), '', 'ohne Angabe keine Warnung');
});

test('Täglich: warnt nur, wenn für heute nichts mehr eingeplant ist', () => {
  const p = plan({ mode: 'daily', times: [480] });
  assert.equal(doseWarning(p, [dose('2026-12-24T08:00')], at('2026-12-25T08:10')), '');
  assert.match(doseWarning(p, [dose('2026-12-25T08:00')], at('2026-12-25T11:00')), /Mehr ist für heute nicht eingeplant/);
  const two = plan({ mode: 'daily', times: [480, 1200] });
  assert.equal(doseWarning(two, [dose('2026-12-25T08:00')], at('2026-12-25T19:00')), '');
  assert.match(doseWarning(two, [dose('2026-12-25T08:00')], at('2026-12-25T08:01')), /gerade eben/);
});

test('Fieber: unter drei Monaten ab 38,0 dringend, danach ab 38,5', () => {
  const c = kid('2026-10-08');
  assert.ok(tempHint(380, 'po', c, at('2027-01-07T12:00')).urgent);
  assert.ok(!tempHint(379, 'po', c, at('2027-01-07T12:00')).urgent);
  assert.ok(!tempHint(380, 'po', c, at('2027-01-08T12:00')).urgent);
  assert.equal(tempHint(384, 'po', c, at('2027-02-08T12:00')).level, 'raised');
  assert.equal(tempHint(385, 'po', c, at('2027-02-08T12:00')).level, 'fever');
  assert.equal(tempHint(390, 'po', c, at('2027-02-08T12:00')).level, 'high');
  assert.match(tempHint(385, 'po', c, at('2027-02-08T12:00')).text, /länger als einen Tag/);
  assert.match(tempHint(385, 'po', c, at('2028-12-08T12:00')).text, /länger als drei Tage/);
  assert.equal(tempHint(370, 'po', c, at('2027-02-08T12:00')).text, '');
});

test('U-Untersuchungen: Zeiträume und Toleranzen wie in der Kinder-Richtlinie', () => {
  const items = Object.fromEntries(careItems(kid('2026-10-08')).map((i) => [i.key, [iso(i.from), iso(i.to), iso(i.last)]]));
  assert.deepEqual(items.u2, ['2026-10-10', '2026-10-17', '2026-10-21']); // 3. bis 10., Toleranz bis 14. Lebenstag
  assert.deepEqual(items.u3, ['2026-10-29', '2026-11-11', '2026-12-02']); // 4. bis 5., Toleranz bis 8. Lebenswoche
  assert.deepEqual(items.u4, ['2026-12-08', '2027-02-07', '2027-02-22']); // 3. bis 4., Toleranz bis 4½ Lebensmonate
  assert.deepEqual(items.u6, ['2027-07-08', '2027-10-07', '2027-12-07']);
  assert.deepEqual(items.u7a, ['2029-07-08', '2029-10-07', '2029-12-07']);
  // Monatsende: aus dem 31. wird der letzte Tag, nicht der Folgemonat
  assert.equal(iso(addMonths(at('2026-12-31'), 2)), '2027-02-28');
});

test('Impfungen: Frühgeborene bekommen die Zusatzdosis, RSV richtet sich nach der Jahreszeit', () => {
  const get = (c, k) => careItems(c).find((i) => i.key === k);
  assert.deepEqual(get(kid('2026-10-08'), 'i3m').parts, ['rota-2']);
  assert.deepEqual(get(kid('2026-10-08', { due: '2026-11-20' }), 'i3m').parts, ['rota-2', 'hexa-f', 'pcv-f']);
  assert.equal(iso(get(kid('2026-10-08'), 'rsv').from), '2026-10-08');
  assert.equal(iso(get(kid('2027-05-08'), 'rsv').from), '2027-10-01');
  assert.equal(iso(get(kid('2027-02-08'), 'rsv').last), '2027-03-31');
  assert.equal(new Set(careItems(kid('2026-10-08')).flatMap((i) => i.parts)).size, careItems(kid('2026-10-08')).flatMap((i) => i.parts).length, 'nichts doppelt');
  assert.equal(partName('hexa-2'), '6-fach (2. Dosis)');
  // Zweijähriges Kind, App frisch aktualisiert: nichts drängt sich auf
  const now = at('2026-12-30T12:00');
  assert.deepEqual(careItems(kid('2024-07-10')).filter((i) => careState(i, null, now) === 'open').map((i) => i.key), []);
});

test('Vorsorge: Termin, vorbei, erledigt', () => {
  const s = new Store(() => at('2026-12-25T12:00'));
  s.records.set('k', kid('2026-10-08'));
  s.version++;
  const u4 = careItems(kid('2026-10-08')).find((i) => i.key === 'u4');
  s.saveCare('k', 'u4', { planned: at('2027-01-05T10:30'), note: 'Frage' });
  assert.equal(careState(u4, s.care('k').get('u4'), s.now()), 'planned');
  assert.equal(careState(u4, s.care('k').get('u4'), at('2027-01-05T11:00')), 'waiting');
  assert.equal(s.events.length, 0, 'ein geplanter Termin ist kein Ereignis im Verlauf');
  assert.ok(buildLive(s, kidsOf(s, s.now()), s.now()).reminders.some((r) => r.key === 'care.u4.k' && r.at === at('2027-01-04T18:00') && r.what === 'health'));
  s.saveCare('k', 'u4', { planned: null, done: s.now() });
  assert.equal(s.care('k').size, 1);
  assert.equal(s.care('k').get('u4').note, 'Frage');
  assert.equal(careState(u4, s.care('k').get('u4'), s.now()), 'done');
  assert.equal(s.events.length, 1);
});

test('Erinnerungen an Medikamente reichen Tage voraus und verschwinden nach der Gabe', () => {
  let now = at('2026-12-25T07:00');
  const s = new Store(() => now);
  s.records.set('k', kid('2026-10-08'));
  s.records.set('p', { ...plan({ mode: 'daily', times: [480], dose: '1 Tablette', remind: true }), child: 'k' });
  s.version++;
  const live = () => buildLive(s, kidsOf(s, now), now);
  let l = live();
  const meds = l.reminders.filter((r) => r.tag === 'med.p');
  assert.deepEqual(meds.map((r) => r.at), ['2026-12-25T08:00', '2026-12-26T08:00', '2026-12-27T08:00'].map(at));
  assert.equal(new Set(meds.map((r) => r.key)).size, 3);
  assert.deepEqual(meds[0].entry, { plan: 'p', name: 'Mittel', dose: '1 Tablette' });
  now = at('2026-12-25T08:02');
  l = live();
  assert.deepEqual(l.due, ['med.p']);
  assert.ok(l.reminders.some((r) => r.at === at('2026-12-25T08:00')), 'fällig bleibt kurz stehen, falls der Alarm sich verspätet');
  s.add('k', 'med', now, now, { plan: 'p', name: 'Mittel' });
  l = live();
  assert.deepEqual(l.due, []);
  assert.ok(!l.reminders.some((r) => r.at === at('2026-12-25T08:00')));
  now = at('2026-12-26T09:00');
  s.set({ medSkip: { p: at('2026-12-26T08:00') } });
  assert.deepEqual(live().due, [], '„Diesmal nicht“ räumt die Meldung weg');
});

test('Beide Handys tragen dieselbe Gabe ein: Rückfrage', () => {
  const a = { ...dose('2026-12-25T08:00'), by: 'a' };
  const b = { ...dose('2026-12-25T08:20'), by: 'b' };
  assert.ok(looksDouble(a, b, at('2026-12-25T09:00')));
  assert.ok(!looksDouble(a, { ...b, data: { plan: 'anderes', name: 'Mittel' } }, at('2026-12-25T09:00')));
});

test('Bericht: Eingaben sind maskiert, leere Abschnitte fehlen, 90 Tage stehen je Woche', () => {
  const now = at('2026-12-25T15:00');
  const s = new Store(() => now);
  s.records.set('k', kid('2026-10-08', { name: 'Mi<b>la & "Co"' }));
  s.version++;
  assert.match(buildReport(s, s.child, 14, now, '0.6.0'), /nichts eingetragen/);
  for (let d = 0; d < 60; d++) { const t = now - d * 864e5; s.add('k', 'sleep', t - 5 * 36e5, t - 4 * 36e5); s.add('k', 'bottle', t - 36e5, t - 36e5, { ml: 100, what: 'pre' }); }
  s.add('k', 'temp', now - 36e5, now - 36e5, { c: 384, site: 'ear' }, '<script>alert(1)</script>');
  s.add('k', 'plan', now - 36e5, now - 36e5, { name: '<img src=x>', dose: "a'b", mode: 'need', gap: 6 });
  const html = buildReport(s, s.child, 14, now, '0.6.0');
  assert.doesNotMatch(html, /<script|<img|<b>la/);
  assert.match(html, /38,4 °C/);
  assert.match(html, /&#60;script/);
  assert.match(html, /Tag für Tag/);
  assert.doesNotMatch(html, /Gewicht und Größe|Auffällige Windeln|undefined|NaN|\[object/);
  const quarter = buildReport(s, s.child, 90, now, '0.6.0');
  assert.match(quarter, /Woche für Woche/);
  assert.ok((quarter.match(/ bis \d\d\.\d\d\./g) ?? []).length <= 14);
});

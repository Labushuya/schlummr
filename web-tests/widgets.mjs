// Zustände für die Prüfung der Widgets im Emulator, mit erfundenen Daten: node web-tests/widgets.mjs > widgets.json
import { seed } from './seed.mjs';

process.env.TZ = 'Europe/Berlin';
const mem = {};
globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => (mem[k] = v) };
const JS = '../app/src/main/assets/web/js/';
const { Store } = await import(`${JS}store.js`);
const { buildLive, kidsOf } = await import(`${JS}live.js`);
const MIN = 60_000;

/** @param {string} name @param {string} at @param {'awake'|'asleep'|'night'} state @param {(s:any, now:number)=>void} [more] @param {any} [extra] */
function scene(name, at, state, more, extra) {
  const now = new Date(at).getTime();
  const s = new Store(() => now);
  s.settings.deviceId = 'test';
  s.commit(seed(now, '2026-09-15', { state }).filter((e) => e.kind === 'child' || e.start <= now));
  s.set({ currentChild: 'kind-1' });
  more?.(s, now);
  return { name, now, state: buildLive(s, kidsOf(s, now), now).widget, ...extra };
}

const list = [
  scene('schläft', '2026-12-30T13:38:24', 'asleep', undefined, { preview: 'sleep ring' }),
  scene('wach', '2026-12-30T15:20:05', 'awake', (s, now) => s.add('kind-1', 'diaper', now - 20 * MIN, now - 20 * MIN, { wet: true, dirty: false }), { preview: 'today quick' }),
  scene('jetzt müde', '2026-12-30T16:12:00', 'awake', undefined, { undo: 'wet' }),
  scene('Nacht', '2026-12-31T01:48:30', 'night', (s, now) => {
    const from = now - 5 * 60 * MIN - 4 * MIN;
    for (const e of [...s.records.values()]) if (e.type === 'sleep' && e.end > from) s.remove(e.id);
    s.startSleep('kind-1', from);
  }, { panel: { mode: 'bottle', ml: 120 } }),
  scene('länger wach, Geschwister', '2026-12-30T17:02:00', 'awake', (s, now) => {
    s.saveChild({ ...s.child, palette: 'pflaume' });
    const big = s.saveChild({ name: 'Maximilian', birth: '2024-07-10' });
    s.startSleep(big.id, now - 50 * MIN);
    s.set({ currentChild: 'kind-1' });
  }, { panel: { mode: 'breast' } }),
  scene('trinkt', '2026-12-30T15:20:05', 'awake', (s, now) => s.startBreast('kind-1', 'L', now - 7 * MIN)),
  scene('Essen', '2026-12-30T12:20:05', 'awake', (s, now) => {
    s.saveChild({ ...s.child, birth: '2025-05-15' });
    for (const e of [...s.records.values()]) if (e.type === 'breast') s.remove(e.id);
    for (let d = 0; d < 9; d++) for (const [meal, food, h] of [['breakfast', 'Brot mit Frischkäse', 4.5], ['dinner', 'Nudeln mit Tomatensoße und Erbsen', 18]]) s.add('kind-1', 'solid', now - d * 24 * 60 * MIN - h * 60 * MIN, now - d * 24 * 60 * MIN - h * 60 * MIN, { food, amount: 'lots', meal });
  }),
  scene('Brei', '2026-12-30T15:20:05', 'awake', (s, now) => { for (let d = 0; d < 9; d++) s.add('kind-1', 'solid', now - d * 24 * 60 * MIN - 3 * 60 * MIN, now - d * 24 * 60 * MIN - 3 * 60 * MIN, { food: 'Pastinake mit Kartoffel', amount: 'lots' }); }, { panel: { mode: 'solid' } }),
];
// Ganz neu
const now = new Date('2026-12-30T10:00').getTime();
const s = new Store(() => now);
s.records.clear();
s.saveChild({ name: 'Mila', birth: '2026-12-20' });
list.push({ name: 'neu', now, state: buildLive(s, kidsOf(s, now), now).widget });
// Hinten angehängt, damit die Nummern der anderen bleiben
list.push(scene('Töpfchen und Milchvorrat', '2026-12-30T15:20:05', 'awake', (s, now) => {
  const day = 24 * 60 * MIN;
  s.saveChild({ ...s.child, potty: true, birth: '2025-05-15' });
  for (let d = 0; d < 7; d++) for (const [h, where, wet, dirty] of [[2, 'potty', true, false], [5, 'missed', true, false], [7.5, 'potty', true, true]]) s.add('kind-1', 'diaper', now - d * day - h * 60 * MIN, now - d * day - h * 60 * MIN, { wet, dirty, where });
  for (const [ago, place, ml] of [[80 * 60 * MIN, 'fridge', 90], [60 * 60 * MIN, 'fridge', 120], [5 * 60 * MIN, 'fridge', 130], [9 * day, 'icebox', 110], ...[10, 24, 31, 52, 77].map((n, i) => [n * day, 'freezer', 100 + i * 20])]) s.add('kind-1', 'milk', now - ago, now - ago, { ml, place, at: now - ago });
}, { panel: { mode: 'wet' } }));
list.push(scene('Milchvorrat', '2026-12-30T15:20:05', 'awake', (s, now) => {
  for (const [h, place, ml] of [[60, 'fridge', 120], [30, 'fridge', 90], [5, 'fridge', 130], ...[10, 24, 31, 52, 77].map((n, i) => [n * 24, 'freezer', 100 + i * 20])]) s.add('kind-1', 'milk', now - h * 60 * MIN, now - h * 60 * MIN, { ml, place, at: now - h * 60 * MIN });
}));
process.stdout.write(JSON.stringify(list));

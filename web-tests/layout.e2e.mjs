// Prüft jede Ansicht und jedes Blatt auf saubere Darstellung: nichts überlappt, läuft über, ist abgeschnitten oder liegt unter den Systemtasten.
// Aufruf: npm run layout (braucht das Paket „playwright“). Mit BILDER=ordner entstehen zusätzlich Bildschirmfotos.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { seed, asStorage } from './seed.mjs';
const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright');
const root = new URL('..', import.meta.url).pathname;
const PORT = '18912';
const TOKEN = 'layout-pruefung-0123456789';
const shots = process.env.BILDER;
if (shots) mkdirSync(shots, { recursive: true });
const srv = spawn('python3', [`${root}sync-server/server.py`], { env: { ...process.env, SCHLUMMR_TOKEN: TOKEN, SCHLUMMR_DB: ':memory:', SCHLUMMR_PORT: PORT, SCHLUMMR_WEB: `${root}app/src/main/assets/web` }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));
const browser = await chromium.launch();
const NOW = Date.parse('2026-12-25T15:20:00+01:00');
const DAY = 864e5;
const NAV = 48; // Höhe der Systemtasten
const STATUS = 32;

/** Bildschirme: Breite, Höhe, Schriftgröße in Android */
const SCREENS = process.env.SCHNELL ? [[356, 800, 1]] : [[320, 640, 1], [356, 800, 1], [356, 800, 1.3], [356, 800, 1.6], [412, 915, 1.15], [760, 830, 1], [760, 830, 1.3]];

/** Handy mit nachgebildeter Android-Hülle: alle Hinweise an, Name und Notizen lang. */
async function phone([w, h, zoom], { data = true, birth = '2026-10-08', state = 'awake', at = NOW, kv = {}, more = [], update = true, sync = 'ok' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: 'de-DE', timezoneId: 'Europe/Berlin', hasTouch: true, reducedMotion: 'reduce' });
  const p = await ctx.newPage();
  await p.clock.install({ time: at });
  const recs = data ? [...seed(at, birth, { state }), ...more] : [];
  await p.addInitScript(([list, conf, up, mode, nav, status, zoom]) => {
    const s = (globalThis.__fake = { recs: new Map(list.map((r) => [r.id, r])) });
    const later = (f) => setTimeout(f, 0);
    const devices = [{ id: 'ich', name: 'Papas Handy', app: '0.8.0', seen: Date.now() }, { id: 'zwei', name: 'Mamas sehr langes Zweithandy', app: '0.4.1', seen: Date.now() - 3 * 864e5 }];
    globalThis.SchlummrNative = {
      load: () => JSON.stringify({ records: [...s.recs.values()], kv: { theme: 'dark', deviceId: 'ich', seenVersion: '0.8.0', ...conf } }),
      put: (j) => { for (const r of JSON.parse(j)) s.recs.set(r.id, r); }, setKv: () => {}, setLive: () => {}, setBars: () => {}, haptic: () => {},
      ready: () => later(() => globalThis.__schlummr.onInsets(status, nav, 0, 0)), systemDark: () => true, textZoom: () => zoom * 100, version: () => '0.8.0', openUrl: () => {}, copy: () => {},
      updatesSupported: () => true, installAllowed: () => false, openInstallSettings: () => {}, installUpdate: () => {},
      checkUpdate: (id) => later(() => globalThis.__schlummr.resolve(id, up ? { version: '9.9.9', notes: '- Erste Neuerung mit einem etwas längeren Satz dahinter\n- Zweite Neuerung\n- Dritte Neuerung', size: 820000 } : null)),
      notificationsAllowed: () => false, requestNotifications: () => {}, exactAlarmsAllowed: () => false, openExactAlarmSettings: () => {}, batteryFree: () => false, openBatterySettings: () => {},
      canPinWidget: () => true, pinWidget: () => {}, plan: () => {}, backupState: () => JSON.stringify({ on: true, name: 'Dokumente schlummr', at: Date.now() - 9e7, error: true }), backupOff: () => {}, chooseBackupFolder: () => {}, backupNow: () => {},
      exportFile: (id) => later(() => globalThis.__schlummr.resolve(id, true)), importFile: () => {},
      post: (id) => later(() => (mode === 'error' || mode === 'foreign' ? globalThis.__schlummr.reject(id, mode === 'foreign' ? mode : 'ConnectException') : mode === '401' ? globalThis.__schlummr.resolve(id, { status: 401, body: '' }) : globalThis.__schlummr.resolve(id, { status: 200, body: JSON.stringify({ v: 2, join: mode !== 'old', server: 'x', version: mode === 'old' ? '' : '0.5.1', built: Date.now() - (mode === 'tired' ? 140 : 9) * 864e5, saved: Date.now() - (mode === 'tired' ? 9 : 0.4) * 864e5, folder: mode === 'old' ? '' : '/srv/beispiel/stacks/schlummr/sync-server', free: mode === 'tired' ? 312 : 14200, low: mode === 'tired', now: Date.now() - (mode === 'old' ? 9e5 : 0), cursor: 1, changes: [], conflicts: [], devices }) }))),
    };
  }, [recs, kv, update, sync, NAV, STATUS, zoom]);
  // Wie textZoom in Android: Nur die Schrift wächst, alle anderen Maße bleiben
  if (zoom !== 1) await p.route('**/app.css', async (route) => {
    const res = await route.fetch();
    const css = (await res.text()).replace(/(font-size:\s*|font: 400 )([^;}]+)/g, (_, a, v) => a + v.replace(/([\d.]+)(rem|px|vw)/g, (_m, n, u) => `${(n * zoom).toFixed(4)}${u}`));
    await route.fulfill({ response: res, body: css });
  });
  await p.goto(`http://127.0.0.1:${PORT}/index.html`);
  await p.waitForSelector('h1');
  await p.evaluate(() => document.fonts.ready);
  await p.clock.runFor(1500);
  // Eine Störung zeigt die App erst nach mehreren vergeblichen Versuchen
  if (sync === 'error' || sync === 'foreign') for (let i = 0; i < 5; i++) await p.clock.runFor(8000);
  return p;
}

/** Läuft im Browser: alle Mängel der gerade sichtbaren Oberfläche. */
function inspect([nav, status, normal]) {
  const out = [];
  const name = (el) => `${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/).join('.')}` : ''}`;
  const cut = (s) => s.replace(/\s+/g, ' ').trim().slice(0, 44);
  const sheet = document.querySelector('.sheet');
  const area = sheet ?? document.querySelector('#app');
  const shown = (el) => { const c = getComputedStyle(el); return c.visibility !== 'hidden' && c.display !== 'none' && Number(c.opacity) > 0; };
  const inBox = (el) => { const b = el.closest('.sheet-body, .scroll')?.getBoundingClientRect(); const r = el.getBoundingClientRect(); return !b || (r.top >= b.top - 1 && r.bottom <= b.bottom + 1); };
  // Kreis und Diagramme sind gezeichnet, dort liegen Beschriftungen absichtlich auf Flächen. Das Zeitrad zeigt Nachbarzahlen angeschnitten.
  const skip = '.wheel, .toast, svg, select';
  /** @type {{t:string, r:DOMRect, el:Element}[]} */ const texts = [];
  const walk = document.createTreeWalker(area, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const n = walk.currentNode;
    const el = n.parentElement;
    if (!n.nodeValue.trim() || !el || el.closest(skip) || !shown(el)) continue;
    if (!sheet && el.closest('.scrim')) continue;
    const range = document.createRange();
    // Kein Wort bricht mitten entzwei
    if (!el.closest('.cmd')) for (const m of n.nodeValue.matchAll(/[\p{L}\d]{3,}/gu)) {
      range.setStart(n, m.index);
      range.setEnd(n, m.index + m[0].length);
      if (new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size > 1) out.push(`Wort zerbrochen: „${m[0]}“ in „${cut(n.nodeValue)}“`);
    }
    range.selectNodeContents(n);
    const box = el.closest('.sheet-body, .scroll')?.getBoundingClientRect();
    // Nur was nicht aus dem Scrollbereich herausgerollt ist
    for (const r of range.getClientRects()) if (r.width > 1 && r.height > 1 && (!box || (r.top >= box.top - 1 && r.bottom <= box.bottom + 1))) texts.push({ t: cut(n.nodeValue), r, el });
  }
  for (const el of area.querySelectorAll('input:not([type=checkbox]):not([type=range]):not(.datepill input)')) if (shown(el) && !el.closest('.datepill') && inBox(el)) texts.push({ t: `Eingabefeld ${el.value || el.placeholder}`, r: el.getBoundingClientRect(), el });
  if (!sheet) for (const el of area.querySelectorAll('.ring .hour')) texts.push({ t: `Uhrzeit ${el.textContent} im Kreis`, r: el.getBoundingClientRect(), el });
  // 1. Texte und Felder liegen nicht aufeinander. Zeilen dürfen sich um die Unterlängen berühren.
  const foot = document.querySelector('.foot');
  for (let i = 0; i < texts.length; i++) for (let k = i + 1; k < texts.length; k++) {
    const [a, b] = [texts[i], texts[k]];
    if (foot && (foot.contains(a.el) !== foot.contains(b.el))) continue;
    const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
    const y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    // Beschriftungen zweier Tasten nebeneinander brauchen Luft
    const [ba, bb] = [a.el.closest('button'), b.el.closest('button')];
    if (ba && bb && ba !== bb && y > 6 && x <= 2 && x > -4) out.push(`klebt aneinander: „${a.t}“ und „${b.t}“`);
    if (x > 2 && y > Math.max(4, 0.3 * Math.min(a.r.height, b.r.height))) out.push(`überlappt: „${a.t}“ und „${b.t}“`);
  }
  for (const el of area.querySelectorAll('*')) {
    if (el.closest('svg') || el.closest('.wheel') || !shown(el)) continue;
    const c = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const scrolls = /auto|scroll/.test(c.overflowY);
    // 2. Inhalt passt in sein Element
    if (!scrolls && c.display !== 'inline' && el.scrollHeight > el.clientHeight + Math.max(3, el.childElementCount ? 0 : 0.3 * parseFloat(c.fontSize)) && el.clientHeight > 0 && !el.matches('input, .datepill, .wheels, .events.line li, .sign')) out.push(`Inhalt höher als ${name(el)} (${el.scrollHeight} statt ${el.clientHeight}): „${cut(el.textContent)}“`);
    if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0 && c.display !== 'inline' && !el.matches('input, .datepill, .sign')) out.push(`Inhalt breiter als ${name(el)} (${el.scrollWidth} statt ${el.clientWidth}): „${cut(el.textContent)}“`);
    if (r.right > innerWidth + 1 || r.left < -1) out.push(`ragt seitlich hinaus: ${name(el)}`);
    // Eine einzelne Taste, die allein in die nächste Zeile rutscht, sieht nach Fehler aus
    if (normal && el.matches('.chips, .choice, .pills, .timeset, .tabs, .quick, .palettes, .toggles') && el.childElementCount > 2) {
      const rows = {};
      for (const k of el.children) rows[Math.round(k.getBoundingClientRect().top)] = (rows[Math.round(k.getBoundingClientRect().top)] ?? 0) + 1;
      const counts = Object.values(rows);
      if (counts.length > 1 && counts.at(-1) === 1 && Math.max(...counts) > 2) out.push(`einzelne Taste in eigener Zeile: ${name(el)} „${cut(el.textContent)}“`);
    }
    // 3. Tasten sind groß genug
    if (el.matches('button, input:not([type=range])') && !el.closest('.datepill') && !el.matches('.link.inline') && (r.height < 40 || r.width < 32) && !el.matches('[type=checkbox]')) out.push(`zu klein zum Tippen: ${name(el)} ${Math.round(r.width)}×${Math.round(r.height)} „${cut(el.textContent)}“`);
  }
  // Text und Taste in der Mitte bleiben innerhalb des Rings
  const ring = !sheet && document.querySelector('.ring');
  if (ring) {
    const b = ring.getBoundingClientRect();
    const [cx, cy, rad] = [b.left + b.width / 2, b.top + b.height / 2, (116 / 360) * b.width];
    const inside = (x, y) => Math.hypot(x - cx, y - cy) <= rad + 1;
    for (const { t, r } of texts) if (r.top > b.top && r.bottom < b.bottom && ring.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) && ![[r.left, r.top + 3], [r.right, r.top + 3], [r.left, r.bottom - 3], [r.right, r.bottom - 3]].every(([x, y]) => inside(x, y))) out.push(`ragt in den Ring: „${t}“`);
    const btn = ring.querySelector('.main-btn')?.getBoundingClientRect();
    if (btn && ![[btn.left, btn.top + btn.height / 2], [btn.right, btn.top + btn.height / 2], [btn.left + btn.height / 2, btn.bottom], [btn.right - btn.height / 2, btn.bottom]].every(([x, y]) => inside(x, y))) out.push('ragt in den Ring: große Taste');
  }
  // 4. Scrollbereiche enden über den Systemtasten, feste Leisten auch
  for (const el of [sheet?.querySelector('.sheet-body') ?? document.querySelector('.scroll'), ...(sheet ? [] : [document.querySelector('.tabs')])]) {
    if (el && el.getBoundingClientRect().bottom > innerHeight - nav + 1 && innerWidth < 680) out.push(`liegt unter den Systemtasten: ${name(el)}`);
  }
  const top = (sheet?.querySelector('.sheet-head') ?? document.querySelector('.page > *, .pane > *'))?.getBoundingClientRect().top ?? 99;
  if (!sheet && document.querySelector('.scroll')?.scrollTop === 0 && top < status - 1) out.push('liegt unter der Statusleiste');
  return [...new Set(out)];
}

let checks = 0;
const bad = [];
async function check(p, screen, name) {
  await p.clock.runFor(400);
  const label = `${screen[0]}x${screen[1]}${screen[2] !== 1 ? ` Schrift ${screen[2]}` : ''}`;
  const area = (await p.locator('.sheet-body').count()) ? '.sheet-body' : '.scroll';
  // In Schritten von oben bis unten
  const found = new Set();
  const [full, page] = await p.locator(area).evaluate((e) => [e.scrollHeight, e.clientHeight]);
  const stops = [...new Set([...Array.from({ length: Math.ceil(full / (page * 0.6)) }, (_, i) => Math.min(i * page * 0.6, full - page)), full - page])].map(Math.round);
  for (const [n, pos] of [...new Set(stops)].entries()) {
    await p.locator(area).evaluate((e, y) => e.scrollTo(0, y), pos);
    await p.clock.runFor(60);
    for (const f of await p.evaluate(inspect, [NAV, STATUS, screen[2] === 1 && screen[0] >= 356])) found.add(f);
    if (shots) await p.screenshot({ path: `${shots}/${name.replace(/[^\p{L}\d]+/gu, '-')}-${label.replace(/\s/g, '-')}${n ? `-${n}` : ''}.png` });
  }
  await p.locator(area).evaluate((e) => e.scrollTo(0, 0));
  checks++;
  for (const f of found) bad.push(`${name} [${label}]: ${f}`);
}
const close = async (p) => { await p.locator('.sheet-head').getByLabel('Schließen').click(); await p.clock.runFor(100); };
const ev = (id, type, ago, data, p = {}) => ({ id, kind: 'event', child: 'kind-1', type, start: NOW - ago, end: NOW - ago, data, note: '', by: 'ich', updatedAt: NOW - ago, ...p });
const on = { syncUrl: 'http://192.0.2.10:8787', syncToken: TOKEN, deviceName: 'Papas Handy', syncedAt: NOW, devices: [{ id: 'ich', name: 'Papas Handy', app: '0.8.0', seen: NOW }, { id: 'zwei', name: 'Mamas sehr langes Zweithandy', app: '0.4.1', seen: NOW - 3 * DAY }] };
const note = 'In der Trage eingeschlafen, vorher sehr unruhig und mehrfach aufgewacht';
const extra = [
  ev('g1', 'growth', 40 * DAY, { g: 4080, mm: 530, head: 371 }), ev('g2', 'growth', 9 * DAY, { g: 5110, mm: 570 }), ev('g3', 'growth', 5 * 36e5, { g: 5420, mm: 585, head: 392 }, { by: 'zwei', note: note }),
  ev('p1', 'pump', 2 * 36e5, { ml: 120, side: 'B' }, { by: 'zwei' }), ev('p2', 'pump', DAY, { ml: 480, side: 'L' }), ev('s1', 'solid', 4 * 36e5, { food: 'Pastinake mit Kartoffel und etwas Rapsöl', amount: 'taste' }, { note: note }),
  ev('d1', 'diaper', 3 * 36e5, { wet: true, dirty: true, color: 'pale', texture: 'liquid' }, { by: 'zwei', note: note }),
];
const long2 = 'Nasentropfen mit Kochsalz für Säuglinge';
const plan = (id, data, p = {}) => ev(id, 'plan', 30 * DAY, { dose: '1 Tropfen in jedes Nasenloch', ended: false, ...data }, p);
const med = (id, plan, ago, p = {}) => ev(id, 'med', ago, { plan, name: plan === 'm2' ? 'Fieberzäpfchen' : long2, dose: 'wie verordnet' }, p);
const sick = [
  plan('m1', { name: long2, mode: 'daily', times: [480, 720, 900, 1200], remind: true }), plan('m2', { name: 'Fieberzäpfchen', mode: 'need', gap: 6, max: 4 }),
  plan('m3', { name: 'Vitamin D', mode: 'daily', times: [480], remind: true }), plan('m4', { name: 'Hustensaft', mode: 'daily', times: [480], ended: true }),
  med('a1', 'm1', 3.2 * 36e5), med('a2', 'm2', 2.5 * 36e5, { by: 'zwei', note }), ev('a3', 'med', 7 * 36e5, { plan: 'm3', name: 'Vitamin D', dose: '1 Tablette' }),
  ...[[52, 368], [41, 379], [30, 386], [18, 391], [7, 384], [1, 382]].map(([h, c], i) => ev(`t${i}`, 'temp', h * 36e5, { c, site: i % 2 ? 'ear' : 'po' }, i === 5 ? { note } : {})),
  ev('v1', 'care', 48 * DAY, { key: 'u3', done: NOW - 48 * DAY }), ev('v2', 'care', 15 * DAY, { key: 'i2m', done: NOW - 15 * DAY, got: ['hexa-1', 'pcv-1', 'menb-1'] }, { note }),
];

for (const screen of SCREENS) {
  // Startseite, frisch installiert
  let p = await phone(screen, { data: false });
  await check(p, screen, 'Ersteinrichtung');
  await p.getByRole('button', { name: 'Mit einem anderen Handy verbinden' }).click();
  await check(p, screen, 'Ersteinrichtung, Handy verbinden');
  await close(p);
  if (await p.getByLabel(/^Einstellungen/).count()) {
    await p.getByLabel(/^Einstellungen/).click();
    await check(p, screen, 'Einstellungen ohne Kind');
  } else bad.push(`Ersteinrichtung [${screen}]: kein Weg in die Einstellungen`);
  await p.evaluate(([u, t]) => globalThis.__schlummr.onInvite(u, t), [on.syncUrl, TOKEN]);
  await check(p, screen, 'Einladung');
  await p.close();

  // Hauptansichten mit viel Inhalt
  p = await phone(screen, { more: extra, kv: on });
  await check(p, screen, 'Heute');
  for (const t of ['Verlauf', 'Rhythmus', 'Auswertung']) { await p.locator('.tabs').getByText(t).click(); await check(p, screen, t); }
  await p.getByRole('radio', { name: '30 Tage' }).click();
  await check(p, screen, 'Auswertung 30 Tage');
  await p.locator('.tabs').getByText('Heute').click();
  for (const [i, n] of [[0, 'Stillen'], [1, 'Flasche'], [2, 'Brei']]) { await p.locator('.quick button').nth(i).click(); await check(p, screen, `Blatt ${n}`); await close(p); }
  await p.getByLabel('Kind wechseln oder bearbeiten').click();
  await check(p, screen, 'Blatt Kinder');
  await p.getByRole('button', { name: 'Mila bearbeiten' }).click();
  await p.getByText('Kind und Einträge löschen').click();
  await check(p, screen, 'Blatt Kind bearbeiten');
  await close(p);
  await p.getByText('Nachtragen').click();
  await check(p, screen, 'Blatt Nachtragen');
  await close(p);
  for (const n of ['Schlaf', 'Stillen', 'Flasche', 'Brei', 'Windel', 'Abpumpen', 'Gewicht, Größe', 'Aufgewacht', 'Temperatur', 'Medikament']) {
    await p.getByText('Nachtragen').click();
    await p.locator('.grid3').getByText(n, { exact: true }).click();
    await check(p, screen, `Nachtragen ${n}`);
    await p.locator('.timefield .time').first().click();
    await check(p, screen, `Nachtragen ${n} mit Zeiträdern`);
    await close(p);
  }
  for (const id of ['d1', 'g3', 'p1', 's1']) {
    await p.evaluate((i) => { [...document.querySelectorAll('.day .event')].find((b) => b.textContent.includes({ d1: 'klein und groß', g3: 'kg', p1: 'Abgepumpt', s1: 'Pastinake' }[i]))?.click(); }, id);
    await check(p, screen, `Eintrag ändern ${id}`);
    await close(p);
  }
  // Einstellungen und alle Blätter darin
  await p.getByLabel(/^Einstellungen/).click();
  await check(p, screen, 'Einstellungen');
  for (const n of ['Weiteres Kind', 'Zwei Handys', 'Erinnerungen', 'Aussehen', 'Widgets', 'Automatisch sichern', 'Version 0.8.0', 'Was ist neu?']) {
    await p.locator('.group').getByText(n, { exact: true }).click();
    await check(p, screen, `Einstellungen, ${n}`);
    if (n === 'Zwei Handys') {
      await p.getByRole('button', { name: /^QR-Code/ }).click();
      await check(p, screen, 'Zwei Handys mit QR-Code');
      await p.getByRole('button', { name: 'Serverdaten ändern' }).click();
      await check(p, screen, 'Zwei Handys, Serverdaten');
    }
    await close(p);
  }
  await p.close();
  // Größeres Kind mit richtigen Mahlzeiten
  p = await phone(screen, { birth: '2025-05-15', more: [ev('e1', 'solid', 3 * 36e5, { meal: 'lunch', food: 'Nudeln mit Tomatensoße, Erbsen und etwas geriebenem Käse', amount: 'lots' }, { note }), ev('e2', 'solid', 8 * 36e5, { meal: 'breakfast', food: 'Brot', amount: 'some' }), ev('e3', 'solid', DAY, { meal: 'snack', food: '', amount: 'taste' })] });
  await check(p, screen, 'Heute, größeres Kind');
  await p.locator('.quick button').nth(2).click();
  await check(p, screen, 'Blatt Essen');
  await close(p);
  await p.locator('.day .event', { hasText: 'Mittagessen' }).click();
  await check(p, screen, 'Essen ändern');
  await close(p);
  for (const t of ['Verlauf', 'Auswertung']) { await p.locator('.tabs').getByText(t).click(); await check(p, screen, `${t}, größeres Kind`); }
  await p.close();
  // Töpfchen, Zähne und Meilensteine
  const grown = { id: 'kind-1', kind: 'child', name: 'Mila', birth: '2025-02-15', palette: 'violett', potty: true, updatedAt: NOW };
  const teeth = ['81', '71', '51', '61', '52', '62', '82', '72', '54', '64', '84', '74', '53'].map((t, i) => ev(`tooth-kind-1-${t}`, 'tooth', (400 - i * 22) * DAY, { tooth: t }, i ? {} : { note }));
  const steps = [ev('ms1', 'milestone', 300 * DAY, { key: 'walk' }, { note }), ev('ms2', 'milestone', 30 * DAY, { title: 'Erste Fahrt mit der Dampfeisenbahn im Tierpark' })];
  const spots = [[1, { wet: true, dirty: true, where: 'potty' }], [3, { wet: true, where: 'missed' }], [6, { wet: false, dirty: false, where: 'potty' }], [26, { wet: true, where: 'diaper' }], [28, { dirty: true, where: 'potty' }], [50, { wet: true, where: 'potty' }]];
  p = await phone(screen, { birth: '2025-02-15', update: false, more: [grown, ...teeth, ...steps, ...spots.map(([h, d], i) => ev(`pt${i}`, 'diaper', h * 36e5, { dirty: false, ...d }))], kv: { pottyHours: 1.5 } });
  await p.locator('.quick button').nth(3).click();
  await p.clock.runFor(5000);
  await check(p, screen, 'Heute mit Töpfchen');
  await p.locator('.last-main').first().click();
  await check(p, screen, 'Töpfchen ändern');
  await p.locator('.toggles button').first().click();
  await check(p, screen, 'Töpfchen, nichts gekommen');
  await close(p);
  await p.getByText('Nachtragen').click();
  await check(p, screen, 'Blatt Nachtragen mit Töpfchen');
  await p.locator('.grid3').getByText('Meilenstein', { exact: true }).click();
  await check(p, screen, 'Blatt eigener Meilenstein');
  await close(p);
  await p.getByText('Nachtragen').click();
  await p.locator('.grid3').getByText('Zahn', { exact: true }).click();
  await p.getByRole('button', { name: /^Alle \d+ zeigen/ }).click();
  await check(p, screen, 'Entwicklung');
  await p.getByRole('button', { name: 'Oben rechts, zweiter Backenzahn' }).click();
  await check(p, screen, 'Blatt Zahn neu');
  await close(p);
  await p.getByRole('button', { name: /^Unten rechts, mittlerer Schneidezahn/ }).click();
  await check(p, screen, 'Blatt Zahn ändern');
  await close(p);
  await p.locator('.pills').getByText('Sitzt frei').click();
  await check(p, screen, 'Blatt Meilenstein');
  await close(p);
  await p.locator('.event', { hasText: 'Dampfeisenbahn' }).click();
  await check(p, screen, 'Blatt Meilenstein ändern');
  await close(p);
  for (const t of ['Verlauf', 'Auswertung']) { await p.locator('.tabs').getByText(t).click(); await check(p, screen, `${t} mit Töpfchen`); }
  await p.getByLabel(/^Einstellungen/).click().catch(() => {});
  await p.locator('.tabs').getByText('Heute').click();
  await p.getByLabel(/^Einstellungen/).click();
  await p.locator('.group').getByText('Erinnerungen', { exact: true }).click();
  await check(p, screen, 'Erinnerungen mit Töpfchen');
  await close(p);
  await p.close();
  // Zähne noch leer
  p = await phone(screen, { update: false });
  await p.locator('.tabs').getByText('Gesundheit').click();
  await p.getByRole('radio', { name: 'Entwicklung' }).click();
  await check(p, screen, 'Entwicklung, noch leer');
  await p.close();

  // Milchvorrat
  const bag = (id, ago, place, ml, more = {}) => ev(id, 'milk', ago, { ml, place, at: NOW - ago, ...more });
  const bags = [bag('b1', 80 * 36e5, 'fridge', 90), bag('b2', 65 * 36e5, 'fridge', 120), bag('b3', 30 * DAY, 'thawed', 150, { at: NOW - 3 * 36e5 }), bag('b4', 9 * DAY, 'icebox', 110), ...Array.from({ length: 9 }, (_, i) => bag(`f${i}`, (i * 11 + 4) * DAY, 'freezer', 80 + i * 15)), ev('pp', 'pump', 36e5, { ml: 130, side: 'B' }), ev('bp', 'milk', 36e5, { pump: 'pp', place: 'fridge', at: NOW - 36e5 })];
  p = await phone(screen, { update: false, more: bags, kv: { bottleKind: 'mumi' } });
  await check(p, screen, 'Heute mit Milchvorrat');
  await p.locator('.card', { hasText: 'Milchvorrat' }).locator('button').click();
  await check(p, screen, 'Blatt Milchvorrat');
  await p.locator('.event', { hasText: '90 ml' }).first().click();
  await check(p, screen, 'Blatt Portion über der Zeit');
  await close(p);
  for (const [n, ml] of [['im Kühlschrank', '130 ml'], ['aufgetaut', '150 ml'], ['gefroren', '200 ml']]) {
    await p.locator('.card', { hasText: 'Milchvorrat' }).locator('button').click();
    await p.locator('.sheet .event', { hasText: ml }).first().click();
    await p.getByRole('button', { name: '10 ml mehr' }).click();
    await check(p, screen, `Blatt Portion ${n}`);
    await close(p);
  }
  await p.locator('.card', { hasText: 'Milchvorrat' }).locator('button').click();
  await p.getByRole('button', { name: 'Portion dazulegen' }).click();
  await check(p, screen, 'Blatt Portion dazulegen');
  await close(p);
  await p.locator('.quick button').nth(1).click();
  await p.locator('.stock button').nth(2).click();
  await check(p, screen, 'Blatt Flasche aus dem Vorrat');
  await close(p);
  await p.evaluate(() => [...document.querySelectorAll('.day .event')].find((b) => b.textContent.includes('Abgepumpt'))?.click());
  await check(p, screen, 'Abpumpen mit Portion ändern');
  await p.close();

  const long = { error: 'Server weg', old: 'alter Server und falsche Uhr', tired: 'Server braucht Pflege', foreign: 'fremdes WLAN', 401: 'ausgesperrt' };
  for (const mode of ['error', 'old', 'tired', 'foreign', '401']) {
    p = await phone(screen, { kv: { ...on, syncSealed: mode !== 'old', syncedAt: mode === 'error' || mode === 'foreign' ? NOW - 40 * 36e5 : NOW }, sync: mode });
    await check(p, screen, `Heute, ${long[mode]}`);
    await p.locator('.ask').getByText(/Was tun|Mehr dazu/).click();
    await check(p, screen, `Hinweis, ${long[mode]}`);
    await close(p);
    await p.getByLabel(/^Einstellungen/).click();
    await p.locator('.group').getByText('Zwei Handys').click();
    await check(p, screen, `Zwei Handys, ${long[mode]}`);
    await p.close();
  }
  p = await phone(screen, { kv: { ...on, syncSealed: true, server: { version: '0.5.1', join: true }, serverUpdated: { since: '' } } });
  await check(p, screen, 'Heute, Server aktualisiert');
  await p.close();
  p = await phone(screen, { kv: { ...on, seenVersion: '0.3.0' }, update: false });
  await check(p, screen, 'Neu in dieser Version, mit Server');
  await p.close();
  p = await phone(screen, { kv: { ...on, syncSealed: true } });
  await p.getByLabel(/^Einstellungen/).click();
  await p.locator('.group').getByText('Zwei Handys').click();
  await p.locator('button.device').click();
  await p.getByText(/^Verloren oder/).click();
  await check(p, screen, 'Blatt Handy aussperren');
  await p.close();

  // Geschwister und vergessene Timer
  const kids = [{ id: 'kind-3', kind: 'child', name: 'Maximilian-Alexander', birth: '2024-07-10', palette: 'pflaume', updatedAt: 6 }, { id: 'kind-4', kind: 'child', name: 'Krümel', birth: '2027-03-05', updatedAt: 7 }];
  p = await phone(screen, { more: [...kids, ev('k1', 'sleep', 6 * 36e5, {}, { child: 'kind-3', end: null })], kv: { ...on, currentChild: 'kind-1', feedHours: 3 } });
  await check(p, screen, 'Heute mit Geschwistern');
  await p.locator('.kids').getByText('Maximilian-Alexander').click();
  await check(p, screen, 'Heute, vergessener Timer');
  await p.getByRole('button', { name: 'Nein, Ende eintragen' }).click();
  await check(p, screen, 'Schlaf beenden');
  await close(p);
  await p.getByLabel(/^Einstellungen/).click();
  await p.locator('.group').getByText('Erinnerungen', { exact: true }).click();
  await check(p, screen, 'Erinnerungen mit Geschwistern');
  await p.close();

  // Gesundheit
  p = await phone(screen, { more: [...sick, ev('v3', 'care', -20 * 36e5, { key: 'u4', planned: NOW + 20 * 36e5 })], kv: { ...on, syncedAt: NOW - 3 * 36e5 }, sync: 'error' });
  await check(p, screen, 'Heute, Medikament offen und Termin morgen');
  await p.locator('.tabs').getByText('Gesundheit').click();
  for (const n of [/^Alle \d+ zeigen/, /^Erledigt und vergangen/, /^Beendet/]) await p.getByRole('button', { name: n }).click();
  await check(p, screen, 'Gesundheit');
  await p.locator('.toast').waitFor({ state: 'detached' }).catch(() => {});
  for (const [n, open] of [
    ['Medikament täglich', () => p.getByLabel(`${long2} ändern`).click()], ['Medikament bei Bedarf', () => p.getByLabel('Fieberzäpfchen ändern').click()],
    ['Medikament zu früh', () => p.locator('.med', { hasText: 'Fieberzäpfchen' }).getByText('Eintragen').click()], ['Temperatur ändern', () => p.locator('.reading').click()],
    ['U4 mit Termin', () => p.locator('.event', { hasText: 'U4' }).first().click()], ['Bericht', () => p.getByRole('button', { name: 'Bericht' }).click()],
  ]) { await open(); await check(p, screen, `Blatt ${n}`); await close(p); }
  await p.locator('.event', { hasText: '4 Monaten' }).first().click();
  await check(p, screen, 'Blatt Impfungen offen');
  await p.getByRole('radio', { name: 'Erledigt' }).click();
  await check(p, screen, 'Blatt Impfungen erledigt');
  await close(p);
  await p.locator('.event', { hasText: 'RSV' }).first().click();
  await check(p, screen, 'Blatt RSV');
  await close(p);
  await p.locator('.tabs').getByText('Verlauf').click();
  await p.getByRole('radio', { name: 'Gesundheit' }).click();
  await check(p, screen, 'Verlauf Gesundheit');
  await p.close();
  p = await phone(screen, { more: [ev('v3', 'care', 26 * 36e5, { key: 'u4', planned: NOW - 26 * 36e5 })], update: false });
  await check(p, screen, 'Heute, war die U4 schon');
  await p.locator('.tabs').getByText('Gesundheit').click();
  await check(p, screen, 'Gesundheit, noch leer');
  await p.close();

  // Zustände der Startseite
  const twin = { id: 'kind-2', kind: 'child', name: 'Mila', birth: '2026-10-08', updatedAt: 5 };
  p = await phone(screen, { more: [twin], kv: { ...on, currentChild: 'kind-1' } });
  await check(p, screen, 'Rückfrage doppeltes Kind');
  await p.close();
  p = await phone(screen, { more: [ev('x1', 'diaper', 6e4, { wet: true, dirty: false }), ev('x2', 'diaper', 2 * 6e4, { wet: false, dirty: true }, { by: 'zwei', note: note })], kv: on });
  await check(p, screen, 'Rückfrage doppelter Eintrag');
  await p.close();
  const b = ev('c1', 'bottle', 26 * 36e5, { ml: 150, what: 'mumi' }, { updatedAt: NOW - 100 });
  p = await phone(screen, { more: [b], kv: { ...on, clashes: [{ id: 'c1', at: NOW - 100, mine: b, theirs: { ...b, data: { ml: 60, what: 'pre' }, note: note } }] } });
  await check(p, screen, 'Rückfrage zwei Stände');
  await p.close();
  p = await phone(screen, { state: 'asleep', at: Date.parse('2026-12-25T13:40:00+01:00'), kv: { theme: 'light' } });
  await check(p, screen, 'Heute, schläft');
  await p.close();
  p = await phone(screen, { state: 'night', at: Date.parse('2026-12-25T03:20:00+01:00'), kv: { theme: 'red' } });
  await check(p, screen, 'Heute, nachts mit Rotlicht');
  await p.locator('.quick button').nth(0).click();
  await p.locator('.side').first().click();
  await p.clock.runFor(65_000);
  await check(p, screen, 'Blatt Stillen läuft');
  await close(p);
  await check(p, screen, 'Heute, Stilltimer läuft');
  await p.close();
  p = await phone(screen, { data: false, update: false });
  await p.getByLabel('Name').fill('Krümel-Annabelle');
  await p.getByLabel('Geburtsdatum oder errechneter Termin').fill('2027-03-05');
  await p.getByRole('button', { name: 'Los geht’s' }).click();
  await check(p, screen, 'Ungeborenes Kind');
  await p.close();
  p = await phone(screen, { data: false, update: false });
  await p.getByLabel('Name').fill('Mila');
  await p.getByLabel('Geburtsdatum oder errechneter Termin').fill('2026-12-20');
  await p.getByRole('button', { name: 'Los geht’s' }).click();
  await check(p, screen, 'Seit wann wach');
  await p.close();
  p = await phone(screen, { kv: { seenVersion: '0.1.0' }, update: false });
  await check(p, screen, 'Neu in dieser Version');
  await p.close();
}
await browser.close();
srv.kill();
console.log(`${checks} Ansichten geprüft, ${bad.length} Mängel`);
for (const b of bad) console.log(' ✗', b);
process.exit(bad.length ? 1 : 0);

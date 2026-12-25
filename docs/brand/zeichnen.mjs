// Zeichnet Banner, Vorschaubild und App-Symbol aus denselben Formen wie die App.
//   npm i -D playwright && node docs/brand/zeichnen.mjs
import { readFileSync, writeFileSync } from 'node:fs';
const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright');
const root = new URL('../../', import.meta.url);
const web = new URL('app/src/main/assets/web/', root);
const font = readFileSync(new URL('fonts/atkinson-next.woff2', web)).toString('base64');
const icons = readFileSync(new URL('js/ui/icons.js', web), 'utf8');
/** Form eines Symbols aus icons.js holen, damit es nur eine Zeichnung gibt. */
const glyph = (name) => icons.slice(icons.indexOf('const SOLID')).match(new RegExp(`  ${name}: html\`(.*?)\`,`))[1];

const C = { bg: '#1c1722', top: '#594f63', track: '#6a5c78', night: '#3a3046', sleep: '#a996e4', ink: '#f4f0f8', muted: '#cbbfd6', window: '#f0b35c', breast: '#ec6a94', bottle: '#4fa3d8', solid: '#6db56b', wet: '#d8b431', dirty: '#b0703f', on: '#1a1420' };
const rad = (d) => (d * Math.PI) / 180;

/** Ringstück um (cx, cy); Winkel in Grad, 0 = oben. */
function arc(cx, cy, r0, r1, a0, a1, corner) {
  const p = (a, r) => `${(cx + r * Math.sin(rad(a))).toFixed(1)} ${(cy - r * Math.cos(rad(a))).toFixed(1)}`;
  const o = (corner / r1) * (180 / Math.PI);
  const i = (corner / r0) * (180 / Math.PI);
  const big = a1 - a0 > 180 ? 1 : 0;
  return `M${p(a0 + o, r1)}A${r1} ${r1} 0 ${big} 1 ${p(a1 - o, r1)}Q${p(a1, r1)} ${p(a1, r1 - corner)}L${p(a1, r0 + corner)}Q${p(a1, r0)} ${p(a1 - i, r0)}A${r0} ${r0} 0 ${big} 0 ${p(a0 + i, r0)}Q${p(a0, r0)} ${p(a0, r0 + corner)}L${p(a0, r1 - corner)}Q${p(a0, r1)} ${p(a0 + o, r1)}Z`;
}
const icon = (name, x, y, size, color) => `<g transform="translate(${x - size / 2} ${y - size / 2}) scale(${size / 24})" fill="${color}" color="${color}">${glyph(name)}</g>`;

/** Der Tageskreis als Bogen über die ganze Breite: links der Morgen, rechts die Nacht. */
function banner(W, H, { title = 190, y = 0.735, sub = true } = {}) {
  const cx = W / 2;
  const R = W * 0.452;
  const cy = R + H * 0.3;
  const t = W * 0.034;
  const [r0, r1] = [R - t, R + t];
  const at = (a, r) => [cx + r * Math.sin(rad(a)), cy - r * Math.cos(rad(a))];
  const sleeps = [[-92, -61], [-40, -25], [-4, 13]];
  const next = [44, 60];
  const marks = [['breast', -56], ['wet', -48.5], ['breast', -19], ['dirty', -11.5], ['bottle', 19], ['solid', 27]];
  let s = `<rect width="${W}" height="${H}" fill="url(#g)"/>`;
  s += `<path d="${arc(cx, cy, r0, r1, -100, 100, 0.1)}" fill="${C.track}"/><path d="${arc(cx, cy, r0, r1, 74, 100, 0.1)}" fill="${C.night}"/>`;
  for (const [a, b] of sleeps) {
    const [x, yy] = at(Math.max(-58, (a + b) / 2), R);
    s += `<path d="${arc(cx, cy, r0, r1, a, b, t * 0.5)}" fill="${C.sleep}"/>${a > -80 ? icon('sleep', x, yy, t * 1.35, C.on) : ''}`;
  }
  s += `<path d="${arc(cx, cy, r0 - t * 0.2, r1 + t * 0.2, 39.5, 47, t * 0.55)}" fill="${C.window}" fill-opacity=".38" stroke="${C.window}" stroke-width="${t * 0.09}"/>`;
  s += `<path d="${arc(cx, cy, r0 + t * 0.12, r1 - t * 0.12, ...next, t * 0.5)}" fill="${C.sleep}" fill-opacity=".2" stroke="${C.sleep}" stroke-width="${t * 0.09}" stroke-dasharray="${t * 0.24} ${t * 0.2}"/>`;
  s += `<path d="${arc(cx, cy, r0 + t * 0.12, r1 - t * 0.12, 78, 99, t * 0.5)}" fill="${C.sleep}" fill-opacity=".2" stroke="${C.sleep}" stroke-width="${t * 0.09}" stroke-dasharray="${t * 0.24} ${t * 0.2}"/>`;
  for (const [tone, a] of marks) {
    const [x, yy] = at(a, r1 + t * 1.02);
    s += `<circle cx="${x}" cy="${yy}" r="${t * 0.82}" fill="${C[tone]}"/>${icon(tone, x, yy, t * 1.02, C.on)}`;
  }
  const [hx1, hy1] = at(33.5, r0 - t * 0.35);
  const [hx2, hy2] = at(33.5, r1 + t * 0.35);
  s += `<path d="M${hx1} ${hy1}L${hx2} ${hy2}" stroke="${C.ink}" stroke-width="${t * 0.17}" stroke-linecap="round"/><circle cx="${hx2}" cy="${hy2}" r="${t * 0.3}" fill="${C.ink}"/>`;
  s += `<text x="${cx}" y="${H * y}" text-anchor="middle" font-size="${title}" font-weight="700" letter-spacing="${-title * 0.028}" fill="${C.ink}">schlummr</text>`;
  if (sub) s += `<text x="${cx}" y="${H * y + title * 0.5}" text-anchor="middle" font-size="${title * 0.2}" font-weight="420" fill="${C.muted}">Schlaf, Trinken und Windeln. Und wann euer Baby wieder müde wird.</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Atkinson Next"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="${C.top}"/><stop offset="1" stop-color="${C.bg}"/></linearGradient></defs>${s}</svg>`;
}

/** App-Symbol: Tageskreis mit geschlossenem Auge. Koordinaten im 108er-Raster von Android. */
export const ICON = {
  track: arc(54, 54, 20.5, 29, 0, 359.9, 0.05),
  arcs: [arc(54, 54, 20.5, 29, -128, -48, 3), arc(54, 54, 20.5, 29, -26, 20, 3)],
  window: arc(54, 54, 20.5, 29, 46, 66, 3),
  eye: 'M42.500 52c3.300 4.800 7.200 7.200 11.500 7.200s8.200-2.400 11.500-7.200M46.600 56.200l-2.300 3.200M54 59.200v4M61.400 56.200l2.300 3.200'.replace(/(\d)\.(\d)00/g, '$1.$2'),
};
const iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="18 18 72 72" width="512" height="512"><rect x="18" y="18" width="72" height="72" fill="#3a3145"/><path d="${ICON.track}" fill="#5d5069"/>${ICON.arcs.map((d) => `<path d="${d}" fill="${C.sleep}"/>`).join('')}<path d="${ICON.window}" fill="${C.window}"/><path d="${ICON.eye}" fill="none" stroke="${C.ink}" stroke-width="3" stroke-linecap="round"/></svg>`;

const vector = (body) => `<?xml version="1.0" encoding="utf-8"?>\n<!-- Erzeugt von docs/brand/zeichnen.mjs -->\n<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">\n${body}</vector>\n`;
const fill = (d, c) => `    <path android:fillColor="${c}" android:pathData="${d}" />\n`;
const stroke = (d, c) => `    <path android:pathData="${d}" android:strokeColor="${c}" android:strokeLineCap="round" android:strokeWidth="3" />\n`;
const res = new URL('app/src/main/res/drawable/', root);
writeFileSync(new URL('ic_launcher_foreground.xml', res), vector(fill(ICON.track, '#5D5069') + ICON.arcs.map((d) => fill(d, '#A996E4')).join('') + fill(ICON.window, '#F0B35C') + stroke(ICON.eye, '#F4F0F8')));
writeFileSync(new URL('ic_launcher_mono.xml', res), vector(ICON.arcs.map((d) => fill(d, '#FFFFFFFF')).join('') + fill(ICON.window, '#FFFFFFFF') + stroke(ICON.eye, '#FFFFFFFF')));

const browser = await chromium.launch();
async function shoot(svg, w, h, file, scale) {
  const p = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
  await p.setContent(`<style>@font-face{font-family:'Atkinson Next';src:url(data:font/woff2;base64,${font});font-weight:200 800}body{margin:0;background:transparent}svg{display:block}</style>${svg}`);
  await p.evaluate(() => document.fonts.load('700 100px "Atkinson Next"').then(() => document.fonts.ready));
  await p.screenshot({ path: new URL(file, import.meta.url).pathname, omitBackground: true });
  await p.close();
}
const main = banner(1600, 640, { title: 166, y: 0.785 });
writeFileSync(new URL('banner.svg', import.meta.url), main);
writeFileSync(new URL('icon.svg', import.meta.url), iconSvg);
await shoot(main, 1600, 640, '../banner.png', 1.25);
await shoot(banner(1280, 640, { title: 138, y: 0.72 }), 1280, 640, '../vorschau.png', 1);
await shoot(iconSvg, 512, 512, 'icon.png', 1);
await browser.close();

import { html } from '../../vendor/preact-htm.js';

// Eigene Zeichnungen. Zwei Sorten: Linien für die Bedienung, gefüllte Formen für Einträge.

/** @type {Record<string, any>} */
const LINE = {
  sleep: html`<path d="M3 9.6c2.6 3.8 5.6 5.7 9 5.7s6.4-1.9 9-5.7M6.2 13l-1.9 2.5M12 15.3v3.1M17.8 13l1.9 2.5"/>`,
  wake: html`<path d="M3 12.5c2.6-3.8 5.6-5.7 9-5.7s6.4 1.9 9 5.7c-2.6 3.6-5.6 5.4-9 5.4s-6.4-1.8-9-5.4Z"/><circle cx="12" cy="12.4" r="2.6"/>`,
  today: html`<circle cx="12" cy="12" r="8.2"/><path d="M12 3.8a8.2 8.2 0 0 1 8.2 8.2" stroke-width="4"/>`,
  history: html`<path d="M8.5 6.5H20M8.5 12H20M8.5 17.5H20"/><path d="M4 6.5h.01M4 12h.01M4 17.5h.01" stroke-width="3"/>`,
  rhythm: html`<path d="M3 15.5c2.2 0 2.8-7 5-7s2.8 7 5 7 2.8-7 5-7c1.3 0 2 2.3 3 4.2"/>`,
  stats: html`<path d="M5.5 19v-6M12 19V5M18.5 19v-9"/>`,
  health: html`<path d="M12 20c-5-3.300-8-6.600-8-10.300A4.300 4.300 0 0 1 12 7.500a4.300 4.300 0 0 1 8 2.200C20 13.400 17 16.700 12 20Z"/>`,
  print: html`<path d="M7.500 8.500V4h9v4.500M7.500 16.500h-3v-8h15v8h-3M7.500 13.500h9V20h-9z"/>`,
  shot: html`<path d="m15.500 3.500 5 5M18 6l-2.700 2.700M11.500 5.700l6.800 6.800M13 7.200 5.800 14.400v3.800h3.800L16.800 11M5.800 18.200l-2.300 2.300M9.300 10.900l1.900 1.900"/>`,
  gear: html`<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>`,
  lamp: html`<path d="M8.8 15.6C7 14.5 6 12.7 6 10.6a6 6 0 0 1 12 0c0 2.1-1 3.9-2.8 5v1.9H8.8v-1.9ZM10 20.4h4"/>`,
  plus: html`<path d="M12 5v14M5 12h14"/>`,
  back: html`<path d="M14.5 5.5 8 12l6.5 6.5"/>`,
  next: html`<path d="M9.5 5.5 16 12l-6.5 6.5"/>`,
  down: html`<path d="M6 9.5 12 15l6-5.5"/>`,
  close: html`<path d="m6 6 12 12M18 6 6 18"/>`,
  check: html`<path d="m5 12.5 4.5 4.5L19 7.5"/>`,
  edit: html`<path d="M4.5 19.5 5.6 15 15.8 4.8a1.6 1.6 0 0 1 2.3 0l1.1 1.1a1.6 1.6 0 0 1 0 2.3L9 18.4l-4.5 1.1ZM14 6.6l3.4 3.4"/>`,
  trash: html`<path d="M5 7h14M9.5 7V4.5h5V7M7 7l.8 12.5h8.4L17 7M10.3 10.5v5.5M13.7 10.5v5.5"/>`,
  swap: html`<path d="M4 8.5h14l-3.5-3.5M20 15.5H6l3.5 3.5"/>`,
  bell: html`<path d="M6.5 16.500V11a5.500 5.500 0 0 1 11 0v5.500l1.500 1.700H5l1.500-1.700ZM10 20.800h4M12 5.500V3.500"/>`,
  look: html`<path d="M12 3.800a8.200 8.200 0 1 0 0 16.400c1.500 0 2-.9 1.700-2-.4-1.500.5-2.700 2-2.700h1.700c1.700 0 2.800-1.300 2.800-3.200 0-4.700-3.700-8.500-8.200-8.500Z"/><path d="M8 10h.01M12 7.700h.01M16 9.700h.01" stroke-width="2.800"/>`,
  phone: html`<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M12 17.5h.01"/>`,
  qr: html`<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.500v2.500H14zM18 18h2v2h-2zM18 14h2M14 19.500h1"/>`,
  widget: html`<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M4 11h16M9.3 11v9M14.700 11v9"/>`,
  clock: html`<circle cx="12" cy="12" r="8.2"/><path d="M12 7.300V12l3.200 2"/>`,
  phones: html`<rect x="3.500" y="4" width="8" height="14" rx="2"/><path d="M14.500 6.500h4a2 2 0 0 1 2 2v9.500a2 2 0 0 1-2 2h-4a2 2 0 0 1-1.900-1.400M7.500 15.300h.01M16.500 17.300h.01"/>`,
  save: html`<path d="M4 7.500h16v12H4zM5.500 4.500h13l1.500 3H4l1.500-3ZM12 10.500v5.500M9.500 13.700l2.500 2.500 2.500-2.500"/>`,
  open: html`<path d="M4 7.500h16v12H4zM5.500 4.500h13l1.500 3H4l1.500-3ZM12 16.500V11M9.500 13.300 12 10.800l2.500 2.500"/>`,
  table: html`<rect x="4" y="5" width="16" height="14" rx="1.800"/><path d="M4 10h16M4 14.500h16M10 5v14"/>`,
  news: html`<path d="M5 4.500h10.500V19.500H7a2 2 0 0 1-2-2v-13ZM15.500 9H19v8.500a2 2 0 0 1-2 2h-1.500M8 8.500h4.500M8 12h4.500M8 15.500h3"/>`,
  code: html`<path d="M8.500 7 3.500 12l5 5M15.500 7l5 5-5 5"/>`,
  lock: html`<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.300v2"/>`,
  update: html`<path d="M12 4v11M7.5 10.8 12 15.3l4.5-4.5M5 19.5h14"/>`,
};

/** @type {Record<string, any>} */
const SOLID = {
  sleep: html`<path d="M3 9.6c2.6 3.8 5.6 5.7 9 5.7s6.4-1.9 9-5.7M6.2 13l-1.9 2.5M12 15.3v3.1M17.8 13l1.9 2.5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>`,
  wake: html`<path d="M12 6c4 0 7.2 2.2 9.6 6.2C19.2 16.2 16 18.4 12 18.4s-7.2-2.2-9.6-6.2C4.8 8.2 8 6 12 6Zm0 2.9a3.3 3.3 0 1 0 0 6.6 3.3 3.3 0 0 0 0-6.6Z" fill-rule="evenodd"/>`,
  breast: html`<circle cx="8.6" cy="4.9" r="3.3"/><path d="M8.3 9.200c3 0 4.7 1.6 5.5 4.100l-3.4 1.500c-.5-.9-1-1.3-1.7-1.300v3.600h9.500a2.2 2.2 0 0 1 0 4.500H5.200c-1.3 0-2.2-.9-2.2-2.200v-5c0-3.3 2-5.2 5.3-5.200Z"/><circle cx="17.2" cy="12.2" r="3"/>`,
  bottle: html`<path d="M10.3 2.6c.4-.7 1-1.1 1.7-1.1s1.3.4 1.7 1.1l.5 2.2H9.8l.5-2.2ZM8.3 5.9h7.4v2.3H8.3zM8.7 9.3h6.6c1.4 1.1 2.1 2.4 2.1 4v6.2a2.8 2.8 0 0 1-2.8 2.8H9.4a2.8 2.8 0 0 1-2.8-2.8v-6.2c0-1.6.7-2.9 2.1-4Zm3.7 3.7v1.5h2.8V13h-2.8Zm0 3.4v1.5h2.8v-1.5h-2.8Z" fill-rule="evenodd"/>`,
  solid: html`<path d="M2.8 11.2h18.4c0 4.3-2.5 7.5-6.2 8.6v1.4H9v-1.4c-3.7-1.1-6.2-4.3-6.2-8.6ZM13.3 9.7l4.5-6.3a1.3 1.3 0 0 1 2.1 1.5l-3.4 4.8h-3.2Z"/>`,
  wet: html`<path d="M9.3 3.2c3 3.8 4.7 6.7 4.7 9.2a4.7 4.7 0 0 1-9.4 0c0-2.5 1.7-5.4 4.7-9.2ZM17.2 12.2c1.9 2.4 2.9 4.2 2.9 5.8a2.9 2.9 0 0 1-5.8 0c0-1.6 1-3.4 2.9-5.8Z"/>`,
  dirty: html`<path d="M12.9 2.8c.5 2.1-.9 3-2.4 3.8-1.3.7-1.7 1.9-1.2 3h6.2c.9-2.8-.3-5.4-2.6-6.8ZM8.3 10.7c-1.9.2-3 1.9-2.3 3.9h12c.7-2-.4-3.7-2.3-3.9H8.3ZM5.3 15.7c-1.8.3-2.9 1.6-2.7 3.2.2 1.5 1.5 2.4 3.4 2.4h12c1.9 0 3.2-.9 3.4-2.4.2-1.6-.9-2.9-2.7-3.2H5.3Z"/>`,
  pump: html`<path d="M2.6 3.200c4.200.5 7 1.900 8.600 4.100h3.600a1.500 1.500 0 0 1 1.500 1.500v1.500H8.700v-.700C7.300 8.700 5.200 8.300 2.600 8.300V3.200Z"/><path d="M8.300 11.500h8.400c1.400 1 2.100 2.300 2.100 3.800v3.800a2.500 2.500 0 0 1-2.500 2.500H8.700a2.500 2.500 0 0 1-2.500-2.500v-3.800c0-1.500.7-2.800 2.100-3.800Zm3.900 3.300v1.500h3v-1.500h-3Zm0 2.900v1.500h3v-1.500h-3Z" fill-rule="evenodd"/>`,
  growth: html`<path d="M4 2.500h7.500v19H4v-19Zm4 3.200v1.500h3.500V5.700H8Zm1.500 3.700v1.500h2V9.400h-2ZM8 13.100v1.500h3.500v-1.500H8Zm1.500 3.700v1.500h2v-1.500h-2Z" fill-rule="evenodd"/><path d="m17.300 3.500 4 5.200h-2.600v12h-2.800v-12h-2.600l4-5.200Z"/>`,
  temp: html`<path d="M12 1.800A3.400 3.400 0 0 0 8.600 5.200v7.700a5.200 5.200 0 1 0 6.800 0V5.200A3.400 3.400 0 0 0 12 1.800Zm0 1.900c.8 0 1.500.7 1.500 1.500v8.600l.4.300a3.300 3.300 0 1 1-3.800 0l.4-.300V5.200c0-.8.7-1.500 1.500-1.500Zm-.8 4.300v7a2 2 0 1 0 1.600 0V8h-1.600Z" fill-rule="evenodd"/>`,
  med: html`<path d="M13.600 3.900a4.600 4.600 0 0 1 6.500 6.500l-3.300 3.300-6.500-6.500 3.300-3.300ZM9.300 8.200l6.500 6.500-5.400 5.400a4.600 4.600 0 0 1-6.500-6.500l5.400-5.400Z"/>`,
  care: html`<path d="M12 2 20 4.800v6.300c0 5-3.200 8.700-8 10.700-4.800-2-8-5.700-8-10.700V4.800L12 2Zm-1.500 5.700v2.900H7.600v3h2.900v2.900h3v-2.900h2.900v-3h-2.900V7.700h-3Z" fill-rule="evenodd"/>`,
  potty: html`<path d="M5.800 10.200V5.600A3.600 3.600 0 0 1 9.400 2h5.200a3.600 3.600 0 0 1 3.600 3.600v4.600H5.800ZM2.800 11.600h18.400v1.600c0 1-.6 1.700-1.600 1.900-.4 2.500-1.600 4.100-3.500 4.900v2H7.900v-2c-1.900-.8-3.100-2.400-3.500-4.900-1-.2-1.600-.9-1.600-1.900v-1.600Z"/>`,
  tooth: html`<path d="M7.800 2.400c1.600 0 2.700.9 4.200.9s2.600-.9 4.200-.9c2.700 0 4.600 2.200 4.600 5.200 0 2.500-1.200 4.200-1.700 6.700-.5 2.600-.7 7.200-2.700 7.200-2.200 0-1.700-6.300-4.400-6.300s-2.200 6.300-4.400 6.300c-2 0-2.200-4.600-2.700-7.200-.5-2.500-1.700-4.200-1.700-6.700 0-3 1.900-5.200 4.600-5.200Z"/>`,
  milestone: html`<path d="m12 2.200 2.900 6.100 6.700.9-4.900 4.600 1.200 6.700-5.900-3.300-5.900 3.300 1.200-6.700-4.900-4.600 6.700-.9L12 2.200Z"/>`,
  milk: html`<path d="M7 2.300h10v3H7v-3ZM6.200 6.500h11.600l1.400 13.300a1.700 1.700 0 0 1-1.700 1.900h-11a1.700 1.700 0 0 1-1.700-1.900L6.200 6.500ZM12 9.800c-2 2.500-3 4.200-3 5.700a3 3 0 0 0 6 0c0-1.500-1-3.200-3-5.700Z" fill-rule="evenodd"/>`,
  dry: html`<path d="M3 6.5h18v4c-4.2.4-6.4 3-6.8 7.5H9.8c-.4-4.5-2.6-7.1-6.8-7.5v-4Z"/>`,
};

/** Linien-Symbol. @param {{name:string, size?:number}} p */
export const Icon = ({ name, size = 24 }) => html`<svg class="icon" width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${LINE[name]}</svg>`;

/** Gefülltes Symbol für Einträge. @param {{name:string, size?:number}} p */
export const Glyph = ({ name, size = 24 }) => html`<svg class="icon" width=${size} height=${size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${SOLID[name]}</svg>`;

/** Form ohne Rahmen, zum Einsetzen in den Tageskreis. @param {string} name */
export const glyphShape = (name) => SOLID[name];

/** Farbiger Kreis mit Symbol: überall dasselbe Zeichen für dieselbe Art Eintrag. @param {{tone:string, name?:string, size?:number, outline?:boolean}} p */
export const Badge = ({ tone, name = tone, size = 42, outline = false }) => html`<span class=${`badge ${outline ? 'outline' : ''}`} data-tone=${tone} data-size=${size}><${Glyph} name=${name} size=${Math.round(size * 0.58)} /></span>`;

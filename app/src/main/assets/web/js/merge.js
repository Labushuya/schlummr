// Zusammenführen verschiedener Stände. Reine Funktionen, ohne Speicher und Oberfläche.
//
// `base` ist der Stand, den beide Handys zuletzt gemeinsam hatten. Hat nur eine Seite ein Feld geändert, gilt diese
// Änderung. Haben beide dasselbe Feld verschieden geändert, gilt vorerst die neuere und die App fragt nach.

import { MIN } from './time.js';

/** So weit dürfen Zeiten auseinanderliegen, ohne dass nachgefragt wird: Zwei Leute tippen nie gleichzeitig. */
const CLOSE = 5 * MIN;

/** Text mit fester Reihenfolge der Schlüssel. Fehlend, null und leer zählen gleich. @param {any} v @returns {string} */
function canon(v) {
  if (v == null || v === '' || v === false) return '-';
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (typeof v === 'object') return `{${Object.keys(v).sort().map((k) => [k, canon(v[k])]).filter((p) => p[1] !== '-').map((p) => p.join(':')).join(',')}}`;
  return JSON.stringify(v);
}
/** @param {any} a @param {any} b */
export const same = (a, b) => canon(a) === canon(b);

/** Zerlegt einen Datensatz in Felder, die einzeln zusammengeführt werden. Beim Stillen gehören Zeiten und Seiten zusammen. @param {any} r @returns {Record<string, any>} */
function fields(r) {
  const { id, kind, updatedAt, deleted, data, ...rest } = r;
  /** @type {Record<string, any>} */ const out = { ...rest };
  for (const [k, v] of Object.entries(data ?? {})) out[`data.${k}`] = v;
  if (r.type === 'breast') {
    out.time = { start: r.start, end: r.end ?? null, segments: data?.segments ?? [] };
    delete out.start;
    delete out.end;
    delete out['data.segments'];
  }
  return out;
}

/** Inhalt ohne Verwaltungsfelder. @param {any} a @param {any} b */
export const sameContent = (a, b) => !!a.deleted === !!b.deleted && same(fields(a), fields(b));

/** @param {string} k @param {any} a @param {any} b */
function closeEnough(k, a, b) {
  if (k === 'start' || k === 'end') return a != null && b != null && Math.abs(a - b) <= CLOSE;
  if (k === 'time') return a.segments.length === b.segments.length && Math.abs(a.start - b.start) <= CLOSE && (a.end == null) === (b.end == null) && Math.abs((a.end ?? 0) - (b.end ?? 0)) <= CLOSE;
  return false;
}

/**
 * Führt zwei Stände desselben Eintrags zusammen.
 * @param {any} base gemeinsamer Stand oder null, wenn unbekannt
 * @param {any} mine @param {any} theirs
 * @returns {{rec:any, clash:boolean}} clash: Beide Seiten haben dasselbe verschieden geändert
 */
export function merge3(base, mine, theirs) {
  const newer = mine.updatedAt >= theirs.updatedAt ? mine : theirs;
  // Zusammengelegte Einträge und Kinder bleiben zusammengelegt
  const joined = [mine, theirs].find((r) => r.mergedInto);
  if (joined) return { rec: joined, clash: false };
  if (!base || sameContent(mine, theirs)) return { rec: newer, clash: false };
  if (!!mine.deleted !== !!theirs.deleted) {
    const gone = mine.deleted ? mine : theirs;
    const kept = mine.deleted ? theirs : mine;
    // Auf einem Handy gelöscht, auf dem anderen geändert: nichts verlieren, sondern fragen
    return same(fields(kept), fields(base)) && !base.deleted ? { rec: gone, clash: false } : { rec: kept, clash: !base.deleted };
  }
  const [b, m, t, n] = [base, mine, theirs, newer].map(fields);
  /** @type {any} */ const out = { ...newer, data: newer.data ? {} : undefined };
  let clash = false;
  for (const k of new Set([...Object.keys(m), ...Object.keys(t)])) {
    let v = n[k];
    if (same(m[k], b[k])) v = t[k];
    else if (same(t[k], b[k])) v = m[k];
    else if (k === 'distinct') v = [...new Set([...(m[k] ?? []), ...(t[k] ?? [])])];
    else if (!same(m[k], t[k]) && !closeEnough(k, m[k], t[k])) clash = true;
    if (k === 'time') {
      out.start = v.start;
      out.end = v.end;
      out.data.segments = v.segments;
    } else if (k.startsWith('data.')) {
      if (v !== undefined) out.data[k.slice(5)] = v;
    } else out[k] = v;
  }
  if (!out.data) delete out.data;
  // Beginn hier und Ende dort geändert kann zusammen unmöglich sein
  if (out.end != null && out.end < out.start) return { rec: newer, clash: true };
  return { rec: out, clash };
}

/** Haben zwei Handys wahrscheinlich dasselbe eingetragen? @param {any} a @param {any} b @param {number} now */
export function looksDouble(a, b, now) {
  if (a.type !== b.type || a.child !== b.child || !a.by || !b.by || a.by === b.by) return false;
  if (a.distinct?.includes(b.id) || b.distinct?.includes(a.id)) return false;
  const gap = Math.abs(a.start - b.start);
  switch (a.type) {
    // Erst daneben, dann doch aufs Töpfchen: Das sind zwei
    case 'diaper': return gap <= 10 * MIN && (!a.data.where || !b.data.where || a.data.where === b.data.where);
    case 'milestone': return !!a.data.title && (a.data.title ?? '').trim().toLowerCase() === (b.data.title ?? '').trim().toLowerCase();
    case 'bottle': return gap <= 15 * MIN;
    case 'pump': return gap <= 15 * MIN;
    // Dieselbe Mahlzeit trägt das zweite Handy oft erst nach dem Abräumen ein. Mittagessen und Snack sind zweierlei.
    case 'solid': return a.data.meal && b.data.meal ? a.data.meal === b.data.meal && gap <= (a.data.meal === 'snack' ? 20 : 60) * MIN : gap <= 20 * MIN;
    case 'growth': return gap <= 60 * MIN;
    case 'temp': return gap <= 5 * MIN;
    // Dasselbe Mittel kurz hintereinander: Hier lohnt sich die Frage besonders
    case 'med': return gap <= 60 * MIN && (a.data.plan ? a.data.plan === b.data.plan : (a.data.name ?? '').trim().toLowerCase() === (b.data.name ?? '').trim().toLowerCase());
    case 'sleep':
    case 'breast': {
      const [ea, eb] = [a.end ?? now, b.end ?? now];
      const overlap = Math.min(ea, eb) - Math.max(a.start, b.start);
      return overlap > 0 && overlap >= 0.5 * Math.min(ea - a.start, eb - b.start);
    }
    default: return false;
  }
}

/** Dasselbe Kind auf beiden Handys angelegt? Zwillinge haben denselben Geburtstag, aber verschiedene Namen. @param {any} a @param {any} b */
export const looksTwin = (a, b) => a.id !== b.id && !a.distinct?.includes(b.id) && !b.distinct?.includes(a.id) && a.birth === b.birth && a.name.trim().toLowerCase() === b.name.trim().toLowerCase();

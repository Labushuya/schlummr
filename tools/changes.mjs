// Überträgt CHANGELOG.md in die App: npm run changes
import { readFileSync, writeFileSync } from 'node:fs';

const file = (/** @type {string} */ p) => new URL(`../${p}`, import.meta.url);
/** @param {string} md @returns {{version:string, items:string[]}[]} */
export function parse(md) {
  return md.split(/^## /m).slice(1).map((s) => ({ version: s.split('\n')[0].trim(), items: [...s.matchAll(/^- (.+)$/gm)].map((m) => m[1].trim()) }));
}
export const render = (/** @type {string} */ md) => `// Erzeugt aus CHANGELOG.md mit „npm run changes“, nicht von Hand ändern.\n\n/** @type {{version:string, items:string[]}[]} */\nexport const CHANGES = ${JSON.stringify(parse(md), null, 2)};\n`;
export const TARGET = file('app/src/main/assets/web/js/changes.js');
if (process.argv[1] === new URL(import.meta.url).pathname) writeFileSync(TARGET, render(readFileSync(file('CHANGELOG.md'), 'utf8')));

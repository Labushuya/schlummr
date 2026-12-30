// Überträgt CHANGELOG.md in die App: npm run changes
import { readFileSync, writeFileSync } from 'node:fs';

const file = (/** @type {string} */ p) => new URL(`../${p}`, import.meta.url);
const bullets = (/** @type {string} */ text) => [...text.matchAll(/^- (.+)$/gm)].map((m) => m[1].trim());
/** Unter „### Server“ steht, was sich nur am Abgleich-Server ändert. @param {string} md @returns {{version:string, items:string[], server:string[]}[]} */
export function parse(md) {
  return md.split(/^## /m).slice(1).map((s) => {
    const [app, server = ''] = s.split(/^### Server$/m);
    return { version: s.split('\n')[0].trim(), items: bullets(app), server: bullets(server) };
  });
}
export const render = (/** @type {string} */ md) => `// Erzeugt aus CHANGELOG.md mit „npm run changes“, nicht von Hand ändern.\n\n/** @type {{version:string, items:string[], server:string[]}[]} */\nexport const CHANGES = ${JSON.stringify(parse(md), null, 2)};\n`;
export const TARGET = file('app/src/main/assets/web/js/changes.js');
if (process.argv[1] === new URL(import.meta.url).pathname) writeFileSync(TARGET, render(readFileSync(file('CHANGELOG.md'), 'utf8')));

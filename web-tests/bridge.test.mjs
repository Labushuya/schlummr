// Hält beide Seiten der Brücke zusammen: Namen und Zahl der Parameter in Bridge.kt und native.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../app/src/main/${p}`, import.meta.url), 'utf8');
const kt = read('kotlin/io/github/labushuya/schlummr/Bridge.kt');
const main = read('kotlin/io/github/labushuya/schlummr/MainActivity.kt');
const receiver = readFileSync(new URL('../app/src/github/kotlin/io/github/labushuya/schlummr/Updater.kt', import.meta.url), 'utf8');
const js = read('assets/web/js/native.js');

test('Jeder Aufruf aus native.js existiert in Bridge.kt mit gleicher Parameterzahl', () => {
  const methods = new Map([...kt.matchAll(/@JavascriptInterface\s+fun (\w+)\(([^)]*)\)/g)].map((m) => [m[1], m[2].trim() ? m[2].split(',').length : 0]));
  const calls = [...js.matchAll(/\bN\??\.(\w+)\(((?:[^()]|\([^()]*\))*)\)/g)];
  assert.ok(calls.length > 12);
  for (const [, name, args] of calls) {
    assert.ok(methods.has(name), `${name} fehlt in Bridge.kt`);
    const n = args.trim() ? args.replace(/\([^()]*\)/g, '').split(',').length : 0;
    assert.equal(n, methods.get(name), `${name}: Parameterzahl`);
  }
  for (const name of methods.keys()) assert.ok(calls.some((c) => c[1] === name), `${name} wird nicht benutzt`);
});

test('Jeder Rückruf aus Kotlin existiert in __schlummr', () => {
  const back = [...(kt + main + receiver).matchAll(/__schlummr\.(\w+)\(/g)].map((m) => m[1]);
  assert.ok(back.length >= 6);
  const block = js.slice(js.indexOf('w.__schlummr = {'), js.indexOf('/** @param {(id:number)=>void} start'));
  for (const name of back) assert.match(block, new RegExp(`\\b${name}: `), name);
});

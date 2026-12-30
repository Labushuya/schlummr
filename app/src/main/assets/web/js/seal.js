// Verschlüsselung zwischen App und Server im Browser (Entwicklung und Tests). Auf dem Handy übernimmt das Seal.kt.
// Aufbau und Begründung stehen in sync-server/server.py, Klasse Seal. Alle drei Fassungen prüft web-tests/seal.json.

const enc = new TextEncoder();
export const NONE = new Uint8Array(16);

/** @param {Uint8Array} raw @param {string} hash */
const hmacKey = (raw, hash) => crypto.subtle.importKey('raw', /** @type {any} */ (raw), { name: 'HMAC', hash }, false, ['sign']);
/** @param {CryptoKey} key @param {Uint8Array} data */
const sign = async (key, data) => new Uint8Array(await crypto.subtle.sign('HMAC', key, /** @type {any} */ (data)));
/** @param {...Uint8Array} parts */
function join(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
/** @param {Uint8Array} data @param {'deflate'} kind @param {boolean} pack */
async function zip(data, kind, pack) {
  const stream = new Blob([/** @type {any} */ (data)]).stream().pipeThrough(pack ? new CompressionStream(kind) : new DecompressionStream(kind));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
/** @param {string} token @param {string} way */
async function keys(token, way) {
  const root = await hmacKey(enc.encode(token), 'SHA-256');
  const [e, m] = await Promise.all(['enc', 'mac'].map((k) => sign(root, enc.encode(`schlummr/1/${way}-${k}`))));
  return { enc: await hmacKey(e, 'SHA-512'), mac: await hmacKey(m, 'SHA-256') };
}
/** @param {CryptoKey} key @param {Uint8Array} nonce @param {Uint8Array} data */
async function xor(key, nonce, data) {
  const out = new Uint8Array(data);
  const blocks = await Promise.all(Array.from({ length: Math.ceil(data.length / 64) }, (_, i) => {
    const count = new Uint8Array(8);
    new DataView(count.buffer).setBigUint64(0, BigInt(i));
    return sign(key, join(nonce, count));
  }));
  blocks.forEach((b, i) => { for (let k = i * 64; k < Math.min(out.length, (i + 1) * 64); k++) out[k] ^= b[k - i * 64]; });
  return out;
}

/** @param {string} token @param {'c2s'|'s2c'} way @param {Uint8Array} about Bezug: bei Antworten der Zufallswert der Anfrage @param {string} text */
export async function seal(token, way, about, text) {
  const k = await keys(token, way);
  const nonce = crypto.getRandomValues(new Uint8Array(16));
  const body = await xor(k.enc, nonce, await zip(enc.encode(text), 'deflate', true));
  return join(nonce, body, await sign(k.mac, join(about, nonce, body)));
}
/** Klartext oder null, wenn der Schlüssel nicht passt. @param {string} token @param {'c2s'|'s2c'} way @param {Uint8Array} about @param {Uint8Array} data */
export async function open(token, way, about, data) {
  if (data.length < 48) return null;
  const k = await keys(token, way);
  const [nonce, body, tag] = [data.slice(0, 16), data.slice(16, -32), data.slice(-32)];
  const want = await sign(k.mac, join(about, nonce, body));
  let diff = 0;
  for (let i = 0; i < 32; i++) diff |= want[i] ^ tag[i];
  return diff ? null : new TextDecoder().decode(await zip(await xor(k.enc, nonce, body), 'deflate', false));
}

/* Minimal PNG metadata reader/writer (tEXt / iTXt chunks). */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const latin1 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return s;
};

const encoder = new TextEncoder();

function decodeText(data, type) {
  if (type === 'tEXt') {
    const z = data.indexOf(0);
    if (z < 0) return null;
    return { key: latin1(data.slice(0, z)), value: latin1(data.slice(z + 1)) };
  }
  if (type === 'iTXt') {
    const z = data.indexOf(0);
    if (z < 0) return null;
    const key = latin1(data.slice(0, z));
    const compFlag = data[z + 1];
    let p = z + 3;
    const langEnd = data.indexOf(0, p); p = langEnd + 1;
    const transEnd = data.indexOf(0, p); p = transEnd + 1;
    if (compFlag === 1) return { key, value: null };
    return { key, value: new TextDecoder('utf-8').decode(data.slice(p)) };
  }
  return null;
}

/** Read all text chunks of a PNG. Returns a plain object (values are strings). */
export function readPngMetadata(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const out = {};
  if (bytes.length < 8 || bytes[0] !== 0x89 || bytes[1] !== 0x50) return out;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 8;
  while (p + 8 <= bytes.length) {
    const len = dv.getUint32(p);
    const type = String.fromCharCode(bytes[p + 4], bytes[p + 5], bytes[p + 6], bytes[p + 7]);
    const data = bytes.slice(p + 8, p + 8 + len);
    if (type === 'tEXt' || type === 'iTXt') {
      const kv = decodeText(data, type);
      if (kv && kv.value != null) out[kv.key] = kv.value;
    }
    p += 12 + len;
    if (type === 'IEND') break;
  }
  return out;
}

export function parseComment(meta) {
  if (!meta || !meta.Comment) return null;
  try { return JSON.parse(meta.Comment); } catch (_) { return null; }
}

function textChunk(key, value) {
  const k = encoder.encode(key);
  const v = encoder.encode(value);
  const data = new Uint8Array(k.length + 1 + v.length);
  data.set(k, 0);
  data[k.length] = 0;
  data.set(v, k.length + 1);
  const type = encoder.encode('tEXt');
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  out.set(type, 4);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.slice(4, 8 + data.length)));
  return out;
}

/** Return a copy of the PNG with the given text entries written (existing keys are replaced). */
export function writePngMetadata(input, entries) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes[0] !== 0x89 || bytes[1] !== 0x50) return bytes;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks = [];
  let p = 8;
  const keys = new Set(Object.keys(entries));
  while (p + 8 <= bytes.length) {
    const len = dv.getUint32(p);
    const type = String.fromCharCode(bytes[p + 4], bytes[p + 5], bytes[p + 6], bytes[p + 7]);
    const end = p + 12 + len;
    if (type === 'tEXt' || type === 'iTXt') {
      const kv = decodeText(bytes.slice(p + 8, p + 8 + len), type);
      if (kv && keys.has(kv.key)) { p = end; continue; }
    }
    chunks.push(bytes.slice(p, end));
    p = end;
    if (type === 'IEND') break;
  }
  const extra = Object.entries(entries).map(([k, v]) => textChunk(k, String(v)));
  const iendIdx = chunks.findIndex((c) => String.fromCharCode(c[4], c[5], c[6], c[7]) === 'IEND');
  const head = chunks.slice(0, iendIdx < 0 ? chunks.length : iendIdx);
  const tail = iendIdx < 0 ? [] : chunks.slice(iendIdx);
  const all = [...head, ...extra, ...tail];
  const total = all.reduce((a, c) => a + c.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of all) { out.set(c, o); o += c.length; }
  return out;
}

export function bytesToBase64(bytes) {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(s);
}

export function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function dataUrlToBytes(dataUrl) {
  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return base64ToBytes(b64);
}

export function bytesToDataUrl(bytes, mime = 'image/png') {
  return `data:${mime};base64,${bytesToBase64(bytes)}`;
}

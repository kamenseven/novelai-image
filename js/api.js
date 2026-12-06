/* Thin API client.
   - Default: the local proxy (which adds the NovelAI token server-side).
   - Direct mode: when runtime.js sets window.NAI_DIRECT, calls image.novelai.net
     from the browser (used by the GitHub Pages build). */

const UPSTREAM = 'https://image.novelai.net';

function directCfg() {
  return (typeof window !== 'undefined' && window.NAI_DIRECT && window.NAI_DIRECT.token)
    ? window.NAI_DIRECT
    : null;
}

/** The proxy may live on another origin (e.g. a tunnel); direct mode ignores it. */
function apiBase() {
  let stored = '';
  try { stored = localStorage.getItem('nai-api-base') || ''; } catch (_) { /* ignore */ }
  return (stored || (typeof window !== 'undefined' && window.NAI_API_BASE) || '').replace(/\/+$/, '');
}

async function jsonFetch(path, opts = {}) {
  const url = path.startsWith('/api/') ? apiBase() + path : path;
  const res = await fetch(url, opts);
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (_) { data = null; }
  if (!res.ok) {
    const msg = (data && (data.message || data.error)) || text || `HTTP ${res.status}`;
    const err = new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
    err.status = res.status;
    throw err;
  }
  return data;
}

/* ------------------------------------------------------------ direct mode */

function bytesToBase64(bytes) {
  let out = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(out);
}

function mimeOf(bytes) {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes[0] === 0x52 && bytes[1] === 0x49) return 'image/webp';
  return 'application/octet-stream';
}

async function inflateRaw(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot unpack NovelAI ZIP responses. Please use a recent Chrome, Edge or Safari.');
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** NovelAI returns a ZIP of PNGs; also tolerate JSON responses. */
async function extractImages(buf) {
  const bytes = new Uint8Array(buf);
  const out = [];
  if (bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const dv = new DataView(buf);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= 0 && i > bytes.length - 70000; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) return out;
    const total = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    for (let n = 0; n < total && p + 46 <= bytes.length; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true);
      const compSize = dv.getUint32(p + 20, true);
      const nameLen = dv.getUint16(p + 28, true);
      const extraLen = dv.getUint16(p + 30, true);
      const commentLen = dv.getUint16(p + 32, true);
      const localOff = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
      if (/\.(png|webp|jpe?g)$/i.test(name) && localOff + 30 <= bytes.length) {
        const start = localOff + 30 + dv.getUint16(localOff + 26, true) + dv.getUint16(localOff + 28, true);
        const raw = bytes.subarray(start, start + compSize);
        try { out.push(method === 0 ? raw : await inflateRaw(raw)); } catch (_) { /* skip entry */ }
      }
      p += 46 + nameLen + extraLen + commentLen;
    }
    return out;
  }
  try {
    const j = JSON.parse(new TextDecoder().decode(bytes));
    for (const it of (j.images || [])) {
      const b64 = typeof it === 'string' ? it : (it.image || it.data);
      if (b64) out.push(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
    }
    return out;
  } catch (_) { /* not JSON */ }
  if (bytes[0] === 0x89 && bytes[1] === 0x50) out.push(bytes);
  return out;
}

async function directFetch(path, { method = 'GET', body = null, signal = null } = {}) {
  const cfg = directCfg();
  const headers = { Authorization: 'Bearer ' + cfg.token };
  if (body != null) headers['Content-Type'] = 'application/json';
  const res = await fetch(UPSTREAM + path, {
    method,
    headers,
    body: body != null ? JSON.stringify(body) : undefined,
    signal,
  });
  if (!res.ok) {
    let text = '';
    try { text = await res.text(); } catch (_) { /* ignore */ }
    let msg = text;
    try { const j = JSON.parse(text); msg = j.message || j.error || text; } catch (_) { /* raw */ }
    const err = new Error(msg || ('HTTP ' + res.status));
    err.status = res.status;
    throw err;
  }
  return res;
}

async function directImages(path, payload, signal) {
  const res = await directFetch(path, { method: 'POST', body: payload, signal });
  const imgs = await extractImages(await res.arrayBuffer());
  if (!imgs.length) throw new Error('The API returned no images.');
  return { images: imgs.map((b) => ({ mime: mimeOf(b), data: bytesToBase64(b) })) };
}

/* --------------------------------------------------------------- exports */

export const getUser = async () => {
  if (!directCfg()) return jsonFetch('/api/user');
  const [d, i] = await Promise.all([directFetch('/user/data'), directFetch('/user/information')]);
  const data = await d.json();
  try { data.information = await i.json(); } catch (_) { data.information = {}; }
  return data;
};

export const suggestTags = async ({ model, prompt, type, lang }) => {
  const q = new URLSearchParams({ model, prompt });
  if (type) q.set('type', type);
  if (lang) q.set('lang', lang);
  if (!directCfg()) return jsonFetch('/api/suggest-tags?' + q.toString());
  const res = await directFetch('/ai/generate-image/suggest-tags?' + q.toString());
  return res.json();
};

export const generate = (body, signal) => directCfg()
  ? directImages('/ai/generate-image', body, signal)
  : jsonFetch('/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });

export const upscale = (payload) => directCfg()
  ? directImages('/ai/upscale', payload)
  : jsonFetch('/api/upscale', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

export const augment = (payload) => directCfg()
  ? directImages('/ai/augment-image', payload)
  : jsonFetch('/api/augment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

export const encodeVibe = async (payload) => {
  if (!directCfg()) return jsonFetch('/api/encode-vibe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const res = await directFetch('/ai/encode-vibe', { method: 'POST', body: payload });
  const text = await res.text();
  let data = text.trim();
  try {
    const j = JSON.parse(text);
    data = j.data || j.image || j.result || text;
  } catch (_) { /* raw base64 body */ }
  return { data };
};

/* Thin client for the local proxy (which adds the NovelAI token). */

/** The proxy may live on another origin (e.g. GitHub Pages + tunnel). */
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

export const getUser = () => jsonFetch('/api/user');

export const suggestTags = ({ model, prompt, type, lang }) => {
  const q = new URLSearchParams({ model, prompt });
  if (type) q.set('type', type);
  if (lang) q.set('lang', lang);
  return jsonFetch('/api/suggest-tags?' + q.toString());
};

export const generate = (body, signal) => jsonFetch('/api/generate', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
  signal,
});

export const upscale = (payload) => jsonFetch('/api/upscale', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(payload),
});

export const augment = (payload) => jsonFetch('/api/augment', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(payload),
});

export const encodeVibe = (payload) => jsonFetch('/api/encode-vibe', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(payload),
});

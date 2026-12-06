/* State container, localStorage persistence and IndexedDB image history. */

const LS_KEY = 'nai-replica-state-v1';
const DB_NAME = 'nai-replica';
const DB_VERSION = 1;
const STORE = 'images';

export const DEFAULT_STATE = {
  model: 'nai-diffusion-5-curated',
  effort: 'medium',
  mode: 'anime',
  prompt: '',
  negative: '',
  quality: 'standard',
  uc: 'heavy',
  transparent: false,
  width: 832,
  height: 1216,
  resCategory: 'normal',
  orientation: 'portrait',
  nSamples: 1,
  steps: 23,
  scale: 7,
  sampler: 'k_euler_ancestral',
  seed: '',
  cfgRescale: 0,
  noiseSchedule: 'karras',
  cfgDelay: false,
  sm: false,
  smDyn: false,
  dyn: false,
  autoSmea: false,
  characters: [],
  charPosMode: 'ai',
  i2i: { image: null, strength: 0.7, noise: 0 },
  inpaint: { mask: null, strength: 0.7 },
  refs: [],
  vibes: [],
  normalizeVibes: true,
  tagSuggestions: true,
  autoDownload: false,
  aiSettingsOpen: false,
  advancedOpen: false,
  historyOpen: false,
};

function clone(o) { return JSON.parse(JSON.stringify(o)); }

export function createStore() {
  let state = clone(DEFAULT_STATE);
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      state = Object.assign(clone(DEFAULT_STATE), saved);
      state.i2i = Object.assign(clone(DEFAULT_STATE.i2i), saved.i2i || {});
      state.inpaint = Object.assign(clone(DEFAULT_STATE.inpaint), saved.inpaint || {});
    }
  } catch (_) { /* ignore */ }

  const listeners = new Set();
  let saveTimer = null;

  function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const slim = clone(state);
      const heavy = [];
      for (const r of slim.refs || []) if (r.dataUrl) { heavy.push(r); r.dataUrl = null; }
      for (const v of slim.vibes || []) if (v.dataUrl) { heavy.push(v); v.dataUrl = null; }
      if (slim.i2i && slim.i2i.image) { heavy.push(slim.i2i.image); slim.i2i.image = { width: slim.i2i.image.width, height: slim.i2i.image.height, name: slim.i2i.image.name }; }
      if (slim.inpaint && slim.inpaint.mask) slim.inpaint.mask = null;
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(slim));
      } catch (_) {
        try {
          slim.refs = []; slim.vibes = []; slim.i2i.image = null;
          localStorage.setItem(LS_KEY, JSON.stringify(slim));
        } catch (__) { /* storage full */ }
      }
      void heavy;
    }, 250);
  }

  return {
    get state() { return state; },
    set(patch) {
      state = Object.assign(state, patch);
      persist();
      for (const fn of listeners) fn(state);
    },
    update(fn) {
      fn(state);
      persist();
      for (const l of listeners) l(state);
    },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    reset() {
      state = clone(DEFAULT_STATE);
      persist();
      for (const fn of listeners) fn(state);
    },
  };
}

/* --------------------------------------------------------------- image store */

function openDb() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) { reject(new Error('IndexedDB unavailable')); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const os = db.createObjectStore(STORE, { keyPath: 'id' });
        os.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export class ImageStore {
  constructor() { this.items = []; this.db = null; }

  async init() {
    try {
      this.db = await openDb();
      this.items = await this.all();
    } catch (_) {
      this.db = null;
      this.items = [];
    }
    this.items.sort((a, b) => b.createdAt - a.createdAt);
    return this.items;
  }

  all() {
    if (!this.db) return Promise.resolve([]);
    return new Promise((resolve) => {
      const tx = this.db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
  }

  async add(item) {
    this.items.unshift(item);
    if (!this.db) return item;
    return new Promise((resolve) => {
      const tx = this.db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(item);
      tx.oncomplete = () => resolve(item);
      tx.onerror = () => resolve(item);
    });
  }

  async update(item) {
    const i = this.items.findIndex((x) => x.id === item.id);
    if (i >= 0) this.items[i] = item;
    if (!this.db) return item;
    return new Promise((resolve) => {
      const tx = this.db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(item);
      tx.oncomplete = () => resolve(item);
      tx.onerror = () => resolve(item);
    });
  }

  async remove(id) {
    this.items = this.items.filter((x) => x.id !== id);
    if (!this.db) return;
    return new Promise((resolve) => {
      const tx = this.db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async clear() {
    this.items = [];
    if (!this.db) return;
    return new Promise((resolve) => {
      const tx = this.db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

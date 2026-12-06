/* NovelAI Image Generation — replica front-end. */

import {
  MODELS, MODEL_MAP, EFFORT_MODEL_INFO, capsFor, defaultsFor, qualityPresets, ucPresets,
  samplerGroups, samplerName, schedulesFor, defaultSchedule, RESOLUTIONS, RESOLUTION_CATEGORIES,
  ORIENTATIONS, categoryForSize, validateSize, REFERENCE_TYPES, estimateCost, TIERS, LIMITS,
  mapUcPreset, mapQualityPreset, FIXED_SETTINGS,
} from './config.js';
import { icon } from './icons.js';
import * as api from './api.js';
import * as png from './png.js';
import { buildZip } from './zip.js';
import * as P from './prompt.js';
import { buildRequest, effectiveModel, effectiveParams, stripDataUrl } from './payload.js';
import { createStore, ImageStore, uid } from './store.js';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => Array.from(root.querySelectorAll(s));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const store = createStore();
const images = new ImageStore();
let user = null;
let sessionItems = [];
let generating = false;
let abortCtl = null;
let samples = [];
let historySelectMode = false;
const historySelection = new Set();
let placeholders = [];

/* ------------------------------------------------------------------ toasts */

function toast(message, kind = 'info', ms = 4200) {
  const node = el(`<div class="toast ${kind === 'error' ? 'error' : ''}">${icon(kind === 'error' ? 'warning' : 'info', 'ico-sm')}<div>${esc(message)}</div></div>`);
  $('#toasts').appendChild(node);
  setTimeout(() => node.remove(), ms);
}

/* ------------------------------------------------------- overlay primitives */

/* Overlay stack: modals, dropdown menus, popovers and the tag-suggestion popup. */

const overlayStack = [];

function pushOverlay(node, { onClose, anchor = null } = {}) {
  const entry = {
    node,
    anchor,
    close() {
      const i = overlayStack.indexOf(entry);
      if (i < 0) return;
      overlayStack.splice(i, 1);
      node.remove();
      onClose?.();
    },
  };
  overlayStack.push(entry);
  return entry.close;
}

const closeTopOverlay = () => { const top = overlayStack[overlayStack.length - 1]; if (top) top.close(); };
const closeAllOverlays = () => { while (overlayStack.length) overlayStack[overlayStack.length - 1].close(); };

document.addEventListener('pointerdown', (e) => {
  const top = overlayStack[overlayStack.length - 1];
  if (!top) return;
  if (top.node.contains(e.target)) return;
  if (top.anchor && (top.anchor === e.target || top.anchor.contains(e.target))) return;
  top.close();
}, true);

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && overlayStack.length) { closeTopOverlay(); e.stopPropagation(); }
});

function openModal(html, { onClose, cls = '' } = {}) {
  const backdrop = el(`<div class="modal-backdrop"><div class="modal ${cls}">${html}</div></div>`);
  $('#overlayRoot').appendChild(backdrop);
  const close = pushOverlay(backdrop, { onClose });
  backdrop.addEventListener('pointerdown', (e) => { if (e.target === backdrop) close(); });
  backdrop.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act=close]');
    if (b) close();
  });
  return { node: backdrop, close };
}

function placeFloating(node, rect) {
  document.body.appendChild(node);
  const h = node.offsetHeight;
  const w = node.offsetWidth;
  node.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - w - 8)) + 'px';
  node.style.top = (rect.bottom + h > window.innerHeight - 8 ? Math.max(8, rect.top - h - 4) : rect.bottom + 4) + 'px';
}

/** Custom dropdown menu anchored to an element. groups: [{label?, options:[{value,name,description?}]}] */
function openSelectMenu(anchor, groups, current, onPick) {
  const menu = el('<div class="select-menu"></div>');
  for (const g of groups) {
    if (g.label) menu.appendChild(el(`<div class="grp">${esc(g.label)}</div>`));
    for (const o of g.options) {
      const b = el(`<button class="opt ${o.value === current ? 'active' : ''}">
        <span class="row">${esc(o.name)}</span>
        ${o.description ? `<small>${esc(o.description)}</small>` : ''}
      </button>`);
      b.addEventListener('click', () => { closeTopOverlay(); onPick(o.value); });
      menu.appendChild(b);
    }
  }
  menu.style.minWidth = Math.max(160, anchor.getBoundingClientRect().width) + 'px';
  placeFloating(menu, anchor.getBoundingClientRect());
  pushOverlay(menu, { anchor });
}

function openPopover(anchor, html, onClick) {
  const pop = el(`<div class="popover">${html}</div>`);
  pop.addEventListener('click', (e) => {
    const item = e.target.closest('[data-act]');
    if (!item) return;
    const act = item.getAttribute('data-act');
    closeTopOverlay();
    onClick?.(act, item);
  });
  placeFloating(pop, anchor.getBoundingClientRect());
  pushOverlay(pop, { anchor });
  return pop;
}

/* ------------------------------------------------------------------ labels */

const QUALITY_LABEL = { standard: 'Standard', light: 'Light', none: 'None' };
const UC_LABEL = { heavy: 'Heavy', light: 'Light', humanFocus: 'Human Focus', furryFocus: 'Furry Focus', none: 'None' };
const prettyName = (id) => id === 'none' ? 'None' : id.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());

function modelLabel(id) { return (MODEL_MAP[id] || EFFORT_MODEL_INFO).shortName; }

/* --------------------------------------------------------------- rendering */

function renderNav() {
  $('#logoBtn').innerHTML = icon('logo', 'ico-lg');
  $('#anlasPlusBtn').innerHTML = icon('plus', 'ico-sm');
  $('#menuBtn').innerHTML = icon('menu');
  $('#anlasIcon').innerHTML = icon('anlas', 'ico-sm');
  $('#generateCostIcon').innerHTML = icon('anlas', 'ico-sm');
  $('#historyTab').innerHTML = `<span>History</span>${icon('caretRight', 'ico-sm')}`;
  $('#historyDownloadBtn').innerHTML = icon('download', 'ico-sm');
  $('#historyClearBtn').innerHTML = icon('trash', 'ico-sm');
  $('#historyCloseBtn').innerHTML = icon('x', 'ico-sm');
  $('#promptImportBtn').innerHTML = icon('image', 'ico-sm');
  $('#promptExpandBtn').innerHTML = icon('maximize', 'ico-sm');
  $('#ucDetachBtn').innerHTML = icon('unlink', 'ico-sm');
  $('#addCharBtn').innerHTML = icon('plus');
  const anlas = formatAnlas(user);
  $('#anlasValue').textContent = anlas;
  $('#anlasValue').parentElement.parentElement.title = anlas === '—'
    ? 'The Anlas balance is served by /user/inventory, which rejects persistent access tokens.'
    : 'Anlas';
  renderOpus();
}

function formatAnlas(u) {
  if (!u) return '—';
  const sub = u.subscription || {};
  const raw = sub.anlas ?? u.anlas ?? u.inventory?.anlas ?? null;
  return raw == null ? '—' : Number(raw).toLocaleString('en-US');
}

function renderOpus() {
  const bar = $('#opusBar');
  const usage = user && user.subscription && user.subscription.usage;
  if (!usage || typeof usage.percent !== 'number') { bar.classList.add('hidden'); return; }
  bar.classList.remove('hidden');
  $('#opusFill').style.width = Math.max(0, Math.min(100, usage.percent)) + '%';
  $('#opusText').textContent = `${usage.percent}% of Opus Generations remaining`;
}

function renderModelMode() {
  const s = store.state;
  const eff = effectiveModel(s);
  const caps = capsFor(eff);
  const sel = $('#modelSelect');
  sel.innerHTML = `<button type="button"><span>${esc(modelLabel(s.model))}</span>${icon('chevronDown', 'ico-sm caret')}</button>`;
  sel.firstElementChild.addEventListener('click', () => {
    openSelectMenu(sel.firstElementChild, MODELS.map((g) => ({
      label: g.label,
      options: g.options.map((o) => ({ value: o.id, name: o.name, description: o.description })),
    })), s.model, (id) => setModel(id));
  });

  const modeBtn = $('#modeBtn');
  if (caps.hasFurryMode) {
    modeBtn.classList.remove('hidden');
    modeBtn.innerHTML = `${icon(s.mode === 'furry' ? 'other' : 'sparkles', 'ico-sm')}<span>${s.mode === 'furry' ? 'Furry' : 'Anime'}</span>`;
    modeBtn.title = `You are currently using ${s.mode === 'furry' ? 'Furry' : 'Anime'} mode.\nThe mode changes the tag suggestions and adds a dataset tag to the prompt. You can click the icon to switch.`;
  } else {
    modeBtn.classList.add('hidden');
  }

  const effortField = $('#effortField');
  if (s.model === 'nai-diffusion-5-full') {
    effortField.classList.remove('hidden');
    $$('#effortSeg button').forEach((b) => b.classList.toggle('on', b.dataset.effort === s.effort));
  } else {
    effortField.classList.add('hidden');
  }
}

function setModel(id) {
  const s = store.state;
  const from = effectiveModel(s);
  const to = id;
  const patch = { model: id };
  patch.uc = mapUcPreset(from, s.uc, to);
  patch.quality = mapQualityPreset(from, s.quality, to);
  const d = defaultsFor(to);
  const caps = capsFor(to);
  patch.scale = d.scale;
  patch.steps = d.steps;
  patch.sampler = d.sampler;
  patch.cfgRescale = 0;
  patch.noiseSchedule = defaultSchedule(d.sampler);
  if (!caps.transparency) patch.transparent = false;
  if (!caps.characterPrompts) { patch.characters = []; patch.charPosMode = 'ai'; }
  if ((s.characters || []).length > caps.maxCharacters) patch.characters = s.characters.slice(0, caps.maxCharacters);
  if (!caps.vibetransfer) patch.vibes = [];
  if (!caps.characterReferences) patch.refs = [];
  store.set(patch);
  renderAll();
}

/* --------------------------------------------------------- prompt editors */

function bindEditor(textareaId, highlightId, field) {
  const ta = $(textareaId);
  const hl = $(highlightId);
  const sync = () => {
    hl.innerHTML = P.highlightHTML(ta.value) + '\n';
    hl.scrollTop = ta.scrollTop;
  };
  ta.addEventListener('input', () => {
    store.update((st) => { st[field] = ta.value; });
    sync();
    renderTokens();
    renderGenerate();
    if (field === 'prompt') syncMobilePreview();
  });
  ta.addEventListener('scroll', () => { hl.scrollTop = ta.scrollTop; });
  ta.addEventListener('keydown', (e) => tagKeydown(e, ta));
  ta.addEventListener('input', () => scheduleSuggest(ta));
  ta.addEventListener('blur', () => setTimeout(() => { if (suggestFor === ta) hideSuggest(); }, 160));
  return { ta, sync };
}

let promptEd, ucEd;

function renderPromptBoxes() {
  const s = store.state;
  const eff = effectiveModel(s);
  const caps = capsFor(eff);
  if (promptEd.ta.value !== s.prompt) { promptEd.ta.value = s.prompt; promptEd.sync(); }
  if (ucEd.ta.value !== s.negative) { ucEd.ta.value = s.negative; ucEd.sync(); }

  // transparent toggle
  const tb = $('#transparentBtn');
  if (caps.transparency) {
    tb.classList.remove('hidden');
    tb.classList.toggle('on', !!s.transparent);
    tb.innerHTML = `${icon(s.transparent ? 'check' : 'x', 'ico-sm')}<span>Transparent BG</span>`;
  } else {
    tb.classList.add('hidden');
  }

  // quality select
  const qSel = $('#qualitySelect');
  const qList = qualityPresets(eff);
  if (!qList.some((p) => p.id === s.quality)) store.update((st) => { st.quality = qList[0].id; });
  qSel.innerHTML = `<button type="button"><span>Quality Tags: ${esc(QUALITY_LABEL[s.quality] || prettyName(s.quality))}</span>${icon('chevronDown', 'ico-sm caret')}</button>`;
  qSel.firstElementChild.addEventListener('click', () => {
    openSelectMenu(qSel.firstElementChild, [{ options: qList.map((p) => ({ value: p.id, name: QUALITY_LABEL[p.id] || prettyName(p.id) })) }], s.quality, (v) => { store.set({ quality: v }); renderPromptBoxes(); renderGenerate(); });
  });

  // uc select
  const uSel = $('#ucSelect');
  const uList = ucPresets(eff);
  if (!uList.some((p) => p.id === s.uc)) store.update((st) => { st.uc = uList[0].id; });
  const fixed = FIXED_SETTINGS[eff];
  uSel.classList.toggle('hidden', !!fixed);
  uSel.innerHTML = `<button type="button"><span>UC Preset: ${esc(UC_LABEL[s.uc] || prettyName(s.uc))}</span>${icon('chevronDown', 'ico-sm caret')}</button>`;
  uSel.firstElementChild.addEventListener('click', () => {
    openSelectMenu(uSel.firstElementChild, [{ options: uList.map((p) => ({ value: p.id, name: UC_LABEL[p.id] || prettyName(p.id) })) }], s.uc, (v) => { store.set({ uc: v }); renderPromptBoxes(); renderGenerate(); });
  });

  // uc box visibility (hidden for fixed-settings models)
  $('#ucBox').classList.toggle('hidden', !!fixed);
  $('#ucDetachBtn').classList.toggle('on', !!s.ucDetached);
  $('#ucBox').style.opacity = s.ucDetached ? 0.45 : 1;

  renderTokens();
  syncMobilePreview();
}

function renderTokens() {
  const s = store.state;
  const eff = effectiveModel(s);
  const tokens = P.estimateTokens(s.prompt);
  const limit = P.tokenLimit(eff);
  const node = $('#promptTokens');
  node.textContent = `${tokens} / ${limit} tokens`;
  node.classList.toggle('over', tokens > limit);
  node.title = `${tokens} tokens out of ${limit} tokens used`;
}

/* ------------------------------------------------------- tag suggestions */

let suggestFor = null;
let suggestTimer = null;
let suggestItems = [];
let suggestIndex = -1;
let suggestNode = null;

function scheduleSuggest(ta) {
  if (!store.state.tagSuggestions) return;
  clearTimeout(suggestTimer);
  suggestTimer = setTimeout(() => runSuggest(ta), 380);
}

async function runSuggest(ta) {
  const frag = P.tagFragmentAt(ta.value, ta.selectionStart);
  if (!frag) { hideSuggest(); return; }
  const s = store.state;
  const eff = effectiveModel(s);
  const isV5 = eff.includes('-5-');
  const model = isV5 ? eff : (s.mode === 'furry' ? 'nai-diffusion-furry-3' : eff);
  const type = isV5 ? (s.mode === 'furry' ? 'furryv5' : 'animev5') : undefined;
  showSuggest(ta, null);
  try {
    const res = await api.suggestTags({ model, prompt: frag.query.replace(/[/[{}]]/g, '').trim(), type });
    const tags = Array.isArray(res) ? res.map((t) => ({ tag: t.en_tag || t.tag, count: t.power ?? t.count })) : (res.tags || []).map((t) => ({ tag: t.tag, count: t.count }));
    if (suggestFor !== ta) return;
    suggestItems = tags.slice(0, 12);
    suggestIndex = -1;
    renderSuggest(ta, frag);
  } catch (_) {
    if (suggestFor === ta) hideSuggest();
  }
}

function showSuggest(ta, items) {
  suggestFor = ta;
  if (!suggestNode) {
    suggestNode = el('<div class="tag-suggest"></div>');
    document.body.appendChild(suggestNode);
    suggestNode.addEventListener('mousedown', (e) => {
      const item = e.target.closest('[data-tag]');
      if (!item) return;
      e.preventDefault();
      applySuggest(item.getAttribute('data-tag'));
    });
  }
  const r = ta.getBoundingClientRect();
  suggestNode.style.left = Math.min(r.left + 8, window.innerWidth - 260) + 'px';
  suggestNode.style.top = Math.min(r.bottom + 2, window.innerHeight - 280) + 'px';
  suggestNode.style.width = Math.max(220, Math.min(320, r.width - 16)) + 'px';
  suggestNode.classList.remove('hidden');
  renderSuggest(ta, null, items);
}

function renderSuggest(ta, frag, items) {
  if (!suggestNode) return;
  const list = items || suggestItems;
  if (!list.length) {
    suggestNode.innerHTML = `<div class="head"><span class="spinner"></span>Did you mean?</div>`;
    return;
  }
  suggestNode.innerHTML = `<div class="head">Did you mean?</div>` + list.map((t, i) => `
    <button class="item ${i === suggestIndex ? 'focus' : ''}" data-tag="${esc(t.tag)}">
      <span>${esc(t.tag)}</span><span class="cnt">${t.count ? Number(t.count).toLocaleString('en-US') : ''}</span>
    </button>`).join('');
  void frag;
}

function hideSuggest() {
  suggestFor = null;
  suggestItems = [];
  suggestIndex = -1;
  if (suggestNode) suggestNode.classList.add('hidden');
}

function applySuggest(tag) {
  const ta = suggestFor;
  if (!ta) return;
  const { text, caret } = P.insertTag(ta.value, ta.selectionStart, tag);
  ta.value = text;
  ta.selectionStart = ta.selectionEnd = caret;
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  hideSuggest();
  ta.focus();
}

function tagKeydown(e, ta) {
  if (!suggestNode || suggestFor !== ta || suggestNode.classList.contains('hidden')) return;
  if (e.key === 'ArrowDown') { e.preventDefault(); suggestIndex = Math.min(suggestItems.length - 1, suggestIndex + 1); renderSuggest(ta); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); suggestIndex = Math.max(0, suggestIndex - 1); renderSuggest(ta); }
  else if ((e.key === 'Enter' || e.key === 'Tab') && suggestIndex >= 0) { e.preventDefault(); applySuggest(suggestItems[suggestIndex].tag); }
  else if (e.key === 'Escape') { hideSuggest(); }
}

/* ------------------------------------------------------ character prompts */

const RANDOM_CHARS = {
  female: ['1girl, solo, long hair, twin tails, blue eyes', '1girl, solo, short hair, bob cut, green eyes', '1girl, solo, ponytail, red hair, freckles', '1girl, solo, silver hair, long hair, violet eyes'],
  male: ['1boy, solo, short hair, black hair, brown eyes', '1boy, solo, messy hair, blonde hair, blue eyes', '1boy, solo, long hair, white hair, red eyes'],
  other: ['1other, solo, short hair, teal hair, amber eyes', '1other, solo, androgynous, grey hair, long hair'],
};

function renderCharacters() {
  const s = store.state;
  const eff = effectiveModel(s);
  const caps = capsFor(eff);
  const wrap = $('#charPrompts');
  wrap.classList.toggle('hidden', !caps.characterPrompts);
  if (!caps.characterPrompts) return;

  const list = $('#charList');
  list.innerHTML = '';
  (s.characters || []).forEach((c, i) => {
    const card = el(`<div class="char-card">
      <div class="head">
        <span class="name">${esc(c.random ? `Random Character ${i + 1}` : `Character ${i + 1}`)}</span>
        <span class="spacer"></span>
        <button class="icon-btn ghost" data-act="toggle" title="${c.enabled === false ? 'Enable' : 'Disable'}">${icon(c.enabled === false ? 'x' : 'check', 'ico-sm')}</button>
        <button class="icon-btn ghost" data-act="remove" title="Remove">${icon('trash', 'ico-sm')}</button>
      </div>
      <div class="mini"><div class="lbl">Character ${i + 1} Prompt</div><textarea data-field="prompt" spellcheck="false" placeholder="Click to edit a character.">${esc(c.prompt || '')}</textarea></div>
      <div class="mini"><div class="lbl">Character ${i + 1} UC</div><textarea data-field="uc" spellcheck="false"></textarea></div>
    </div>`);
    const promptTa = $('[data-field=prompt]', card);
    const ucTa = $('[data-field=uc]', card);
    ucTa.value = c.uc || '';
    promptTa.addEventListener('input', () => store.update((st) => { st.characters[i].prompt = promptTa.value; }));
    ucTa.addEventListener('input', () => store.update((st) => { st.characters[i].uc = ucTa.value; }));
    for (const ta of [promptTa, ucTa]) {
      ta.addEventListener('input', () => scheduleSuggest(ta));
      ta.addEventListener('keydown', (e) => tagKeydown(e, ta));
      ta.addEventListener('blur', () => setTimeout(() => { if (suggestFor === ta) hideSuggest(); }, 160));
    }
    $('[data-act=toggle]', card).addEventListener('click', () => {
      store.update((st) => { st.characters[i].enabled = st.characters[i].enabled === false; });
      renderCharacters();
    });
    $('[data-act=remove]', card).addEventListener('click', () => {
      store.update((st) => { st.characters.splice(i, 1); });
      renderCharacters(); renderGenerate();
    });
    list.appendChild(card);
  });

  // position panel
  const pos = $('#charPosPanel');
  const chars = s.characters || [];
  if (!chars.length) { pos.classList.add('hidden'); pos.innerHTML = ''; return; }
  pos.classList.remove('hidden');
  pos.innerHTML = `
    <div class="pos-canvas" id="posCanvas"><div class="grid"></div></div>
    <div class="col grow">
      <div class="seg" id="posModeSeg">
        <button data-mode="ai" class="${s.charPosMode !== 'custom' ? 'on' : ''}">AI’s Choice</button>
        <button data-mode="custom" class="${s.charPosMode === 'custom' ? 'on' : ''}">Adjust</button>
      </div>
      <div class="hint">${s.charPosMode === 'custom' ? 'Click the canvas to place the selected character.' : 'The model decides where characters go.'}</div>
      <div class="seg hidden" id="posCharSeg"></div>
    </div>`;
  const seg = $('#posModeSeg');
  $$('button', seg).forEach((b) => b.addEventListener('click', () => {
    store.set({ charPosMode: b.dataset.mode });
    renderCharacters();
  }));
  const canvas = $('#posCanvas');
  const charSeg = $('#posCharSeg');
  if (s.charPosMode === 'custom') {
    charSeg.classList.remove('hidden');
    charSeg.innerHTML = chars.map((c, i) => `<button data-i="${i}" class="${i === (s.posCharIndex || 0) ? 'on' : ''}">${i + 1}</button>`).join('');
    $$('button', charSeg).forEach((b) => b.addEventListener('click', () => {
      store.set({ posCharIndex: Number(b.dataset.i) });
      renderCharacters();
    }));
  }
  const activeIdx = Math.min(chars.length - 1, s.posCharIndex || 0);
  const dot = el('<div class="dot"></div>');
  const place = (c) => {
    dot.style.left = (Number(c.x ?? 0.5) * 100) + '%';
    dot.style.top = (Number(c.y ?? 0.5) * 100) + '%';
  };
  place(chars[activeIdx]);
  canvas.appendChild(dot);
  canvas.addEventListener('pointerdown', (e) => {
    if (store.state.charPosMode !== 'custom') return;
    const r = canvas.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    store.update((st) => { st.characters[activeIdx].x = x; st.characters[activeIdx].y = y; });
    place(store.state.characters[activeIdx]);
  });
}

function addCharacter(randomGender) {
  const s = store.state;
  const caps = capsFor(effectiveModel(s));
  if ((s.characters || []).length >= caps.maxCharacters) {
    toast(`Maximum characters is ${caps.maxCharacters}.`, 'error');
    return;
  }
  const prompt = randomGender ? RANDOM_CHARS[randomGender][Math.floor(Math.random() * RANDOM_CHARS[randomGender].length)] : '';
  store.update((st) => {
    st.characters.push({ id: uid(), prompt, uc: '', x: 0.5, y: 0.5, enabled: true, random: !!randomGender });
  });
  renderCharacters();
  renderGenerate();
}

/* -------------------------------------------------------- reference images */

function renderRefs() {
  const s = store.state;
  const eff = effectiveModel(s);
  const caps = capsFor(eff);
  const root = $('#refRows');
  root.innerHTML = '';

  /* Image2Image */
  const i2i = s.i2i || {};
  const row = el(`<div class="ref-row image-gen-input-image">
    <div class="main">
      ${i2i.image ? `<img class="thumb" src="${i2i.image.dataUrl}" alt="">` : `<div class="ico">${icon('baseImage', 'ico-lg')}</div>`}
      <div class="txt">
        <div class="title">Image2Image</div>
        <div class="sub">${i2i.image ? `${i2i.image.width}×${i2i.image.height}${i2i.image.name ? ' · ' + esc(i2i.image.name) : ''}` : 'Transform your image.'}</div>
      </div>
      <div class="btns">
        ${i2i.image ? `<button class="square-btn sm" data-act="opts" title="Strength & Noise">${icon('sliders', 'ico-sm')}</button>
        <button class="square-btn sm" data-act="edit" title="Inpaint Image">${icon('pencil', 'ico-sm')}</button>
        <button class="square-btn sm" data-act="clear" title="Clear">${icon('trash', 'ico-sm')}</button>`
    : `<button class="square-btn sm" data-act="upload" title="Upload Image">${icon('upload', 'ico-sm')}</button>`}
      </div>
    </div>
    <div class="opts ${s.i2iOptsOpen && i2i.image ? '' : 'hidden'}">
      ${sliderHtml('Strength', 'i2iStrength', i2i.strength ?? 0.7, 0, 1, 0.01)}
      ${sliderHtml('Noise', 'i2iNoise', i2i.noise ?? 0, 0, 1, 0.01)}
    </div>
  </div>`);
  root.appendChild(row);
  $('[data-act=upload]', row)?.addEventListener('click', () => pickImage('i2i'));
  $('[data-act=clear]', row)?.addEventListener('click', () => {
    store.update((st) => { st.i2i.image = null; st.inpaint.mask = null; });
    renderRefs(); renderImageSettings(); renderGenerate();
  });
  $('[data-act=opts]', row)?.addEventListener('click', () => { store.set({ i2iOptsOpen: !s.i2iOptsOpen }); renderRefs(); });
  $('[data-act=edit]', row)?.addEventListener('click', () => openMaskEditor(i2i.image, (mask) => {
    store.update((st) => { st.inpaint.mask = mask; });
    toast('Inpainting mask saved. Press Generate to inpaint.');
    renderGenerate();
  }));
  bindSliders(row, (key, val) => {
    store.update((st) => {
      if (key === 'i2iStrength') st.i2i.strength = val;
      if (key === 'i2iNoise') st.i2i.noise = val;
    });
  });

  /* Precise Reference */
  if (caps.characterReferences) {
    const refs = s.refs || [];
    const wrap = el(`<div class="ref-row image-gen-character-references">
      <div class="main">
        ${refs.length ? `<img class="thumb" src="${refs[0].dataUrl}" alt="">` : `<div class="ico">${icon('user', 'ico-lg')}</div>`}
        <div class="txt">
          <div class="title">Precise Reference</div>
          <div class="sub">${refs.length ? `${refs.length} reference image${refs.length > 1 ? 's' : ''}` : 'Add a reference image for a character or style.'}</div>
        </div>
        <div class="btns">
          <button class="square-btn sm" data-act="add" title="Add Precise Reference">${icon('plus', 'ico-sm')}</button>
        </div>
      </div>
      <div class="opts ${refs.length ? '' : 'hidden'}" id="refOpts"></div>
    </div>`);
    root.appendChild(wrap);
    $('[data-act=add]', wrap).addEventListener('click', () => pickImage('ref'));
    const opts = $('#refOpts', wrap);
    refs.forEach((r, i) => {
      const item = el(`<div class="col" style="gap:6px">
        <div class="row">
          <img class="thumb" src="${r.dataUrl}" alt="">
          <div class="select sm grow" data-ref-select="${i}"></div>
          <button class="square-btn sm" data-act="rm" title="Remove">${icon('trash', 'ico-sm')}</button>
        </div>
        <label class="check"><input type="checkbox" data-act="outfit" ${r.preferOutfit !== false ? 'checked' : ''}> Prefer same outfit</label>
        ${sliderHtml('Strength', 'refStrength' + i, r.strength ?? 0.6, 0, caps.characterReferenceStrengthMax, 0.01)}
        ${caps.characterReferenceFidelity ? sliderHtml('Fidelity', 'refFidelity' + i, r.fidelity ?? 1, 0, 1, 0.01) : ''}
      </div>`);
      opts.appendChild(item);
      const selEl = $('[data-ref-select]', item);
      const renderSel = () => {
        const cur = REFERENCE_TYPES.find((t) => t.id === r.type) || REFERENCE_TYPES[0];
        selEl.innerHTML = `<button type="button"><span>${esc(cur.name)}</span>${icon('chevronDown', 'ico-sm caret')}</button>`;
        selEl.firstElementChild.addEventListener('click', () => {
          openSelectMenu(selEl.firstElementChild, [{ options: REFERENCE_TYPES.map((t) => ({ value: t.id, name: t.name })) }], r.type, (v) => {
            store.update((st) => { st.refs[i].type = v; });
            renderRefs(); renderGenerate();
          });
        });
      };
      renderSel();
      $('[data-act=rm]', item).addEventListener('click', () => {
        store.update((st) => { st.refs.splice(i, 1); });
        renderRefs(); renderGenerate(); enforceEffort();
      });
      $('[data-act=outfit]', item).addEventListener('change', (e) => {
        store.update((st) => { st.refs[i].preferOutfit = e.target.checked; });
      });
      bindSliders(item, (key, val) => {
        store.update((st) => {
          if (key.startsWith('refStrength')) st.refs[i].strength = val;
          if (key.startsWith('refFidelity')) st.refs[i].fidelity = val;
        });
      });
    });
  }

  /* Vibe Transfer */
  if (caps.vibetransfer) {
    const vibes = s.vibes || [];
    const wrap = el(`<div class="ref-row">
      <div class="main">
        ${vibes.length ? `<img class="thumb" src="${vibes[0].dataUrl}" alt="">` : `<div class="ico">${icon('sparkles', 'ico-lg')}</div>`}
        <div class="txt">
          <div class="title">Vibe Transfer</div>
          <div class="sub">${vibes.length ? `${vibes.length} reference image${vibes.length > 1 ? 's' : ''}` : 'Change the image, keep the vision.'}</div>
        </div>
        <div class="btns">
          <button class="square-btn sm" data-act="add" title="Add Vibe Transfer reference">${icon('plus', 'ico-sm')}</button>
        </div>
      </div>
      <div class="opts ${vibes.length ? '' : 'hidden'}"></div>
    </div>`);
    root.appendChild(wrap);
    $('[data-act=add]', wrap).addEventListener('click', () => pickImage('vibe'));
    const opts = $('.opts', wrap);
    vibes.forEach((v, i) => {
      const item = el(`<div class="col" style="gap:6px">
        <div class="row">
          <img class="thumb" src="${v.dataUrl}" alt="">
          <span class="grow muted" style="font-size:12px">${v.encoded ? 'Encoded' : 'Encoding required'}</span>
          <button class="square-btn sm" data-act="rm" title="Remove">${icon('trash', 'ico-sm')}</button>
        </div>
        ${sliderHtml('Reference Strength', 'vibeStrength' + i, v.strength ?? 0.6, 0, 1, 0.01)}
        ${sliderHtml('Information Extracted', 'vibeInfo' + i, v.info ?? 1, 0, 1, 0.01)}
      </div>`);
      opts.appendChild(item);
      $('[data-act=rm]', item).addEventListener('click', () => {
        store.update((st) => { st.vibes.splice(i, 1); });
        renderRefs(); renderGenerate();
      });
      bindSliders(item, (key, val) => {
        store.update((st) => {
          if (key.startsWith('vibeStrength')) st.vibes[i].strength = val;
          if (key.startsWith('vibeInfo')) st.vibes[i].info = val;
        });
      });
    });
  }
}

function sliderHtml(label, key, value, min, max, step) {
  return `<div class="slider-row">
    <div class="top"><span class="lbl">${esc(label)}</span><input class="num" type="number" data-num="${key}" min="${min}" max="${max}" step="${step}" value="${value}"></div>
    <input type="range" data-range="${key}" min="${min}" max="${max}" step="${step}" value="${value}">
  </div>`;
}

function bindSliders(root, onChange) {
  $$('[data-range]', root).forEach((r) => {
    const key = r.getAttribute('data-range');
    const num = $(`[data-num="${key}"]`, root);
    r.addEventListener('input', () => { num.value = r.value; onChange(key, Number(r.value)); });
    num.addEventListener('input', () => { r.value = num.value; onChange(key, Number(num.value)); });
  });
}

function enforceEffort() {
  const s = store.state;
  if (s.model === 'nai-diffusion-5-full' && (s.refs || []).length && s.effort === 'medium') {
    store.set({ effort: 'high' });
    toast('Precise Reference needs High effort, so generations use High effort while a Precise Reference image is set. Remove them to go back to Medium.');
    renderModelMode(); renderPromptBoxes(); renderAiSettings(); renderGenerate();
  }
}

/* ------------------------------------------------------------ image settings */

function renderImageSettings() {
  const s = store.state;
  const eff = effectiveModel(s);
  const w = $('#widthInput');
  const h = $('#heightInput');
  if (document.activeElement !== w) w.value = s.width;
  if (document.activeElement !== h) h.value = s.height;

  const cat = categoryForSize(s.width, s.height);
  const catSel = $('#resCategorySelect');
  catSel.innerHTML = `<button type="button"><span>${esc(RESOLUTION_CATEGORIES.find((c) => c.id === cat.category)?.name || 'Custom')}</span>${icon('chevronDown', 'ico-sm caret')}</button>`;
  catSel.firstElementChild.addEventListener('click', () => {
    openSelectMenu(catSel.firstElementChild, [{ options: RESOLUTION_CATEGORIES.map((c) => ({ value: c.id, name: c.name })) }], cat.category, (v) => {
      if (v === 'custom') return;
      const sizes = RESOLUTIONS[v];
      const orient = sizes[cat.orientation] ? cat.orientation : Object.keys(sizes)[0];
      const [nw, nh] = sizes[orient];
      store.set({ width: nw, height: nh });
      renderImageSettings(); renderGenerate();
    });
  });

  const og = $('#orientGroup');
  og.innerHTML = ORIENTATIONS.map((o) => `<button class="square-btn ${cat.orientation === o.id ? 'on' : ''}" data-orient="${o.id}" title="${o.name}">${icon(o.id, 'ico-sm')}</button>`).join('');
  $$('[data-orient]', og).forEach((b) => b.addEventListener('click', () => {
    const orient = b.dataset.orient;
    const sizes = RESOLUTIONS[cat.category];
    if (sizes && sizes[orient]) {
      store.set({ width: sizes[orient][0], height: sizes[orient][1] });
    } else {
      const base = RESOLUTIONS.normal;
      const target = base[orient] || base.portrait;
      const scale = Math.sqrt((s.width * s.height) / (target[0] * target[1]));
      const nw = Math.max(64, Math.round((target[0] * scale) / 64) * 64);
      const nh = Math.max(64, Math.round((target[1] * scale) / 64) * 64);
      store.set({ width: nw, height: nh });
    }
    renderImageSettings(); renderGenerate();
  }));

  const errs = validateSize(Number(s.width), Number(s.height), eff);
  $('#resWarning').textContent = errs[0] || '';

  const max = s.i2i?.image ? LIMITS.maxSamplesImg2Img : LIMITS.maxSamples;
  const row = $('#countRow');
  row.innerHTML = Array.from({ length: max }, (_, i) => `<button data-n="${i + 1}" class="${Number(s.nSamples) === i + 1 ? 'on' : ''}">${i + 1}</button>`).join('');
  $$('[data-n]', row).forEach((b) => b.addEventListener('click', () => { store.set({ nSamples: Number(b.dataset.n) }); renderImageSettings(); renderGenerate(); }));
}

/* --------------------------------------------------------------- ai settings */

function renderAiSettings() {
  const s = store.state;
  const eff = effectiveModel(s);
  const caps = capsFor(eff);
  const ep = effectiveParams(s);
  const fixed = FIXED_SETTINGS[eff];
  const root = $('#aiSettings');

  if (!s.aiSettingsOpen) {
    root.innerHTML = `<div class="ai-collapsed">
      ${fixed ? '' : `<div class="cell"><span class="lbl">Steps</span><span class="val">${ep.steps}</span></div>`}
      <div class="cell"><span class="lbl">Guidance</span><span class="val">${ep.scale}</span></div>
      <div class="cell"><span class="lbl">Seed</span><span class="val">${s.seed === '' ? icon('dice', 'ico-sm') : esc(s.seed)}</span></div>
      ${fixed ? '' : `<div class="cell sampler"><span class="lbl">Sampler</span><span class="val">${esc(samplerName(ep.sampler))}</span></div>`}
      <button class="expand" id="aiExpandBtn" title="AI Settings">${icon('caretRight', 'ico-sm')}</button>
    </div>`;
    $('#aiExpandBtn').addEventListener('click', () => { store.set({ aiSettingsOpen: true }); renderAiSettings(); });
    return;
  }

  const samplerGroupsList = samplerGroups(eff);
  const schedules = schedulesFor(eff);
  root.innerHTML = `<div class="ai-expanded">
    <div class="head">
      <span>AI Settings</span><span class="spacer"></span>
      <button class="icon-btn" id="aiResetBtn" title="Reset Settings">${icon('reset', 'ico-sm')}</button>
      <button class="icon-btn" id="aiCollapseBtn" title="Collapse">${icon('caretDown', 'ico-sm')}</button>
    </div>
    ${fixed ? '' : sliderHtml('Steps', 'steps', ep.steps, 1, 50, 1)}
    ${sliderHtml('Prompt Guidance', 'scale', ep.scale, 0, caps.scaleMax, 0.1)}
    <div class="seed-row">
      <div class="field grow">
        <span class="lbl">Seed</span>
        <input class="num-input" id="seedInput" type="text" inputmode="numeric" placeholder="Enter a seed" value="${esc(s.seed)}">
      </div>
      <button class="square-btn sm" id="seedDiceBtn" title="Randomize">${icon('dice', 'ico-sm')}</button>
      ${fixed ? '' : `<div class="field grow"><span class="lbl">Sampler</span><div class="select" id="samplerSelect"></div></div>`}
    </div>
    <button class="adv-toggle" id="advToggle">${icon(s.advancedOpen ? 'caretDown' : 'caretRight', 'ico-sm')}<span>Advanced Settings</span></button>
    <div class="col ${s.advancedOpen ? '' : 'hidden'}" id="advPanel">
      ${caps.cfgRescale ? sliderHtml('Prompt Guidance Rescale', 'cfgRescale', s.cfgRescale ?? 0, 0, 1, 0.01) : ''}
      ${schedules.length ? `<div class="field"><span class="lbl">Noise Schedule</span><div class="select" id="scheduleSelect"></div></div>` : ''}
      ${caps.cfgDelay ? `<label class="check" title="Enable guidance only after body has been formed, to improve diversity and saturation of samples. May reduce relevance."><input type="checkbox" id="cfgDelayChk" ${s.cfgDelay ? 'checked' : ''}> Variety+</label>` : ''}
      ${caps.dynamicThresholding ? `<label class="check" title="Reduce artifacts caused by high prompt guidance values."><input type="checkbox" id="dynChk" ${s.dyn ? 'checked' : ''}> Decrisp</label>` : ''}
      ${caps.smea ? `<label class="check"><input type="checkbox" id="smChk" ${s.sm ? 'checked' : ''}> SMEA</label>
      ${caps.smeaDyn ? `<label class="check"><input type="checkbox" id="smDynChk" ${s.smDyn ? 'checked' : ''}> SMEA DYN</label>` : ''}
      ${caps.autoSmea ? `<label class="check"><input type="checkbox" id="autoSmeaChk" ${s.autoSmea ? 'checked' : ''}> Auto nai_smea</label>` : ''}` : ''}
    </div>
  </div>`;

  $('#aiCollapseBtn').addEventListener('click', () => { store.set({ aiSettingsOpen: false }); renderAiSettings(); });
  $('#aiResetBtn').addEventListener('click', () => {
    const d = defaultsFor(eff);
    store.set({ steps: d.steps, scale: d.scale, sampler: d.sampler, cfgRescale: 0, cfgDelay: false, sm: false, smDyn: false, dyn: false, autoSmea: !!d.autoSmea, noiseSchedule: defaultSchedule(d.sampler), seed: '' });
    renderAiSettings(); renderGenerate();
  });
  bindSliders(root, (key, val) => {
    store.update((st) => { st[key] = val; });
    renderAiSettings(); renderGenerate();
  });
  $('#seedInput').addEventListener('input', (e) => {
    store.update((st) => { st.seed = e.target.value.replace(/[^\d]/g, ''); });
    renderGenerate();
  });
  $('#seedDiceBtn').addEventListener('click', () => {
    store.update((st) => { st.seed = String(Math.floor(Math.random() * 4294967295)); });
    renderAiSettings(); renderGenerate();
  });
  const sSel = $('#samplerSelect');
  if (sSel) {
    sSel.innerHTML = `<button type="button"><span>${esc(samplerName(ep.sampler))}</span>${icon('chevronDown', 'ico-sm caret')}</button>`;
    sSel.firstElementChild.addEventListener('click', () => {
      openSelectMenu(sSel.firstElementChild, samplerGroupsList, ep.sampler, (v) => {
        store.set({ sampler: v, noiseSchedule: defaultSchedule(v) });
        renderAiSettings(); renderGenerate();
      });
    });
  }
  const schSel = $('#scheduleSelect');
  if (schSel) {
    schSel.innerHTML = `<button type="button"><span>${esc(prettyName(s.noiseSchedule || defaultSchedule(ep.sampler)))}</span>${icon('chevronDown', 'ico-sm caret')}</button>`;
    schSel.firstElementChild.addEventListener('click', () => {
      openSelectMenu(schSel.firstElementChild, [{ options: schedules.map((x) => ({ value: x, name: prettyName(x) })) }], s.noiseSchedule, (v) => { store.set({ noiseSchedule: v }); renderAiSettings(); });
    });
  }
  $('#advToggle').addEventListener('click', () => { store.set({ advancedOpen: !s.advancedOpen }); renderAiSettings(); });
  $('#cfgDelayChk')?.addEventListener('change', (e) => store.set({ cfgDelay: e.target.checked }));
  $('#dynChk')?.addEventListener('change', (e) => store.set({ dyn: e.target.checked }));
  $('#smChk')?.addEventListener('change', (e) => store.set({ sm: e.target.checked }));
  $('#smDynChk')?.addEventListener('change', (e) => store.set({ smDyn: e.target.checked }));
  $('#autoSmeaChk')?.addEventListener('change', (e) => store.set({ autoSmea: e.target.checked }));
}

/* ---------------------------------------------------------------- generate */

function renderGenerate() {
  const s = store.state;
  const btn = $('#generateBtn');
  const n = effectiveParams(s).nSamples;
  const label = generating ? 'Generating…' : (n === 1 ? 'Generate 1 Image' : `Generate ${n} Images`);
  $('#generateLabel').textContent = label;
  const { info } = buildRequest(s, { action: 'generate' });
  $('#generateCost').textContent = info.cost;
  btn.classList.toggle('busy', generating);
  btn.disabled = generating;

  const mBtn = $('#mGenerateBtn');
  if (mBtn) {
    $('#mGenerateLabel').textContent = label;
    $('#mGenerateCost').textContent = info.cost;
    mBtn.classList.toggle('busy', generating);
    mBtn.disabled = generating;
  }
}

async function generate(opts = {}) {
  if (generating) return;
  const s = store.state;
  const eff = effectiveModel(s);
  const errs = validateSize(Number(s.width), Number(s.height), eff);
  if (errs.length) { toast(errs[0], 'error'); return; }

  let action = opts.action;
  let image = opts.image;
  let mask = opts.mask;
  if (!action) {
    if (s.inpaint?.mask && s.i2i?.image) { action = 'infill'; image = s.i2i.image; mask = s.inpaint.mask; }
    else if (s.i2i?.image) { action = 'img2img'; image = s.i2i.image; }
    else action = 'generate';
  }

  let built;
  try {
    built = buildRequest(s, { action, image, mask, seed: opts.seed });
  } catch (e) { toast(e.message, 'error'); return; }

  generating = true;
  abortCtl = new AbortController();
  renderGenerate();
  placeholders = [];
  for (let i = 0; i < built.info.nSamples; i++) {
    placeholders.push(el('<div class="result-item loading"><div class="spinner"></div></div>'));
  }
  renderStage();

  try {
    await encodeVibes();
    built = buildRequest(store.state, { action, image, mask, seed: opts.seed });
    const res = await api.generate(built.body, abortCtl.signal);
    const items = [];
    for (const img of res.images) {
      const bytes = png.base64ToBytes(img.data);
      const meta = png.readPngMetadata(bytes);
      const comment = png.parseComment(meta) || {};
      const dataUrl = `data:${img.mime};base64,${img.data}`;
      const item = {
        id: uid(),
        createdAt: Date.now(),
        dataUrl,
        mime: img.mime,
        width: built.info.width,
        height: built.info.height,
        meta,
        comment,
        info: built.info,
        params: snapshotParams(store.state),
        pinned: false,
      };
      await images.add(item);
      items.push(item);
      sessionItems.unshift(item);
    }
    sessionItems = sessionItems.slice(0, 200);
    refreshUser();
    if (store.state.autoDownload) items.forEach((it) => downloadImage(it));
  } catch (e) {
    if (e.name !== 'AbortError') toast(e.message || String(e), 'error', 7000);
  } finally {
    generating = false;
    abortCtl = null;
    placeholders = [];
    renderStage();
    renderHistory();
    renderGenerate();
    if (mobileQuery.matches) setMobileSheet(false);
  }
}

function snapshotParams(s) {
  const copy = JSON.parse(JSON.stringify(s));
  if (copy.i2i) copy.i2i.image = null;
  if (copy.inpaint) copy.inpaint.mask = null;
  copy.refs = (copy.refs || []).map((r) => ({ ...r, dataUrl: null }));
  copy.vibes = (copy.vibes || []).map((v) => ({ ...v, dataUrl: null, encoded: null }));
  return copy;
}

async function encodeVibes() {
  const s = store.state;
  for (const v of s.vibes || []) {
    if (v.encoded || !v.dataUrl) continue;
    const res = await api.encodeVibe({
      image: stripDataUrl(v.dataUrl),
      model: effectiveModel(s),
      information_extracted: Number(v.info ?? 1),
    });
    v.encoded = res.data;
  }
}

/* ------------------------------------------------------------------- stage */

const STAR_SVG = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 1.2l2.3 7.3 7.3 2.3-7.3 2.3-2.3 7.3-2.3-7.3-7.3-2.3 7.3-2.3z"/></svg>';

function sparklesHtml() {
  const stars = [[8, 44, 22, 0.24], [58, 6, 36, 0.46], [112, 46, 18, 0.28], [140, -6, 52, 0.6], [204, 28, 30, 0.42], [246, 0, 44, 0.56], [298, 40, 24, 0.32], [322, 10, 16, 0.22], [100, 12, 14, 0.2]];
  return stars.map(([x, y, s, o]) => `<span style="position:absolute;left:${x}px;top:${y}px;width:${s}px;height:${s}px;opacity:${o};color:var(--accent)">${STAR_SVG}</span>`).join('');
}

function renderStage() {
  const out = $('#output');
  if (!sessionItems.length && !placeholders.length) {
    out.innerHTML = `
      <div class="empty-state">
        <div class="sparkles">${sparklesHtml()}</div>
        <h1>Get Started</h1>
        <div class="sub">Get Inspiration from our quick start gallery!</div>
        <div class="hint">Click an image to copy the prompt.</div>
      </div>
      <div class="gallery-grid" id="galleryGrid"></div>`;
    const grid = $('#galleryGrid');
    for (const smp of samples) {
      const img = el(`<img src="${smp.src}" alt="" title="${esc(smp.prompt)}">`);
      img.addEventListener('click', () => {
        navigator.clipboard?.writeText(smp.prompt).catch(() => {});
        store.update((st) => { st.prompt = smp.prompt; });
        renderPromptBoxes(); renderGenerate();
        toast('Copied!');
      });
      grid.appendChild(img);
    }
    return;
  }

  out.innerHTML = '<div class="results-grid" id="resultsGrid"></div>';
  const grid = $('#resultsGrid');
  for (const ph of placeholders) grid.appendChild(ph);
  for (const item of sessionItems) grid.appendChild(resultNode(item));
}

function resultNode(item) {
  const node = el(`<div class="result-item ${item.pinned ? 'pinned' : ''}">
    <img src="${item.dataUrl}" alt="">
    <div class="overlay">
      <div class="row">
        <button data-act="copy" title="Copy to Clipboard">${icon('clipboard', 'ico-sm')}</button>
        <button data-act="seed" title="Copy to Seed">${icon('seed', 'ico-sm')}</button>
        <button data-act="pin" title="${item.pinned ? 'Remove Pinned Image' : 'Pin Image'}">${icon('pin', 'ico-sm')}</button>
      </div>
      <div class="row end">
        <button data-act="upscale" title="Upscale">${icon('upscale', 'ico-sm')}</button>
        <button data-act="variations" title="Variations">${icon('variations', 'ico-sm')}</button>
        <button data-act="base" title="Use as Base">${icon('baseImage', 'ico-sm')}</button>
        <button data-act="inpaint" title="Inpaint Image">${icon('inpaint', 'ico-sm')}</button>
        <button data-act="download" title="Download Image">${icon('download', 'ico-sm')}</button>
        <button data-act="delete" title="Delete">${icon('trash', 'ico-sm')}</button>
      </div>
    </div>
  </div>`);
  node.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (btn) { e.stopPropagation(); itemAction(btn.dataset.act, item); return; }
    if (e.ctrlKey || e.metaKey) { importSettings(item); return; }
    openDetail(item);
  });
  return node;
}

async function itemAction(act, item) {
  switch (act) {
    case 'copy': {
      await copyImage(item);
      break;
    }
    case 'seed':
      navigator.clipboard?.writeText(String(item.info.seed ?? '')).catch(() => {});
      toast('Copied seed from image.');
      break;
    case 'pin':
      item.pinned = !item.pinned;
      await images.update(item);
      renderStage(); renderHistory();
      break;
    case 'download': downloadImage(item); break;
    case 'delete':
      await images.remove(item.id);
      sessionItems = sessionItems.filter((x) => x.id !== item.id);
      renderStage(); renderHistory();
      break;
    case 'upscale': await upscaleItem(item); break;
    case 'import': importSettings(item); break;
    case 'variations': await generate({ seed: Math.floor(Math.random() * 4294967295) }); break;
    case 'base':
      store.update((st) => {
        st.i2i.image = { dataUrl: item.dataUrl, width: item.width, height: item.height, name: '' };
        st.width = item.width; st.height = item.height;
        st.inpaint.mask = null;
      });
      renderRefs(); renderImageSettings(); renderGenerate();
      toast('Image set as base.');
      break;
    case 'inpaint':
      openMaskEditor({ dataUrl: item.dataUrl, width: item.width, height: item.height }, (mask) => {
        store.update((st) => {
          st.i2i.image = { dataUrl: item.dataUrl, width: item.width, height: item.height, name: '' };
          st.inpaint.mask = mask;
          st.width = item.width; st.height = item.height;
        });
        renderRefs(); renderImageSettings(); renderGenerate();
        generate({ action: 'infill', image: store.state.i2i.image, mask });
      });
      break;
    case 'enhance':
      store.update((st) => {
        st.i2i.image = { dataUrl: item.dataUrl, width: item.width, height: item.height, name: '' };
        st.i2i.strength = 0.7; st.i2i.noise = 0.1;
        st.width = item.width; st.height = item.height;
      });
      renderRefs(); renderImageSettings(); renderGenerate();
      generate({ action: 'img2img', image: store.state.i2i.image });
      break;
    default: break;
  }
}

async function upscaleItem(item) {
  const s = store.state;
  const scale = 2;
  toast('Upscaling…');
  try {
    const res = await api.upscale({
      image: stripDataUrl(item.dataUrl),
      width: item.width,
      height: item.height,
      scale,
      model: effectiveModel(s),
    });
    const img = res.images[0];
    const bytes = png.base64ToBytes(img.data);
    const meta = png.readPngMetadata(bytes);
    const newItem = {
      id: uid(),
      createdAt: Date.now(),
      dataUrl: `data:${img.mime};base64,${img.data}`,
      mime: img.mime,
      width: item.width * scale,
      height: item.height * scale,
      meta,
      comment: png.parseComment(meta) || {},
      info: Object.assign({}, item.info, { width: item.width * scale, height: item.height * scale, upscaled: true }),
      params: item.params,
      pinned: false,
    };
    await images.add(newItem);
    sessionItems.unshift(newItem);
    renderStage(); renderHistory();
    toast('Upscale finished.');
  } catch (e) { toast(e.message, 'error'); }
}

function downloadImage(item) {
  const bytes = png.dataUrlToBytes(item.dataUrl);
  const withMeta = item.mime === 'image/png'
    ? png.writePngMetadata(bytes, {
      Title: 'NovelAI generated image',
      Description: item.info.prompt || '',
      Software: 'NovelAI',
      Source: item.meta?.Source || '',
      Comment: JSON.stringify(item.comment || {}),
    })
    : bytes;
  const blob = new Blob([withMeta], { type: item.mime || 'image/png' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${P.plainPrompt(item.info.prompt || 'image')}_${item.info.seed ?? 0}.png`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}

async function copyImage(item) {
  try {
    const bytes = png.dataUrlToBytes(item.dataUrl);
    const blob = new Blob([bytes], { type: item.mime || 'image/png' });
    await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
    toast('Copied to clipboard.');
  } catch (_) {
    navigator.clipboard?.writeText(item.info.prompt || '').catch(() => {});
    toast('Copied prompt to clipboard.');
  }
}

function importSettings(item) {
  const p = item.params || {};
  const patch = {};
  for (const k of ['model', 'effort', 'mode', 'prompt', 'negative', 'quality', 'uc', 'transparent', 'width', 'height', 'nSamples', 'steps', 'scale', 'sampler', 'cfgRescale', 'noiseSchedule', 'cfgDelay', 'sm', 'smDyn', 'dyn', 'autoSmea', 'characters', 'charPosMode']) {
    if (p[k] !== undefined) patch[k] = p[k];
  }
  patch.seed = String(item.info.seed ?? '');
  store.set(patch);
  renderAll();
  toast('Copied settings and seed from image.');
}

/* ------------------------------------------------------------ detail modal */

function openDetail(item) {
  const info = item.info || {};
  const rows = [
    ['Model', modelLabel(info.model)],
    ['Prompt', info.rawPrompt ?? info.prompt ?? ''],
    ['Undesired Content', info.rawUc ?? info.uc ?? ''],
    ['Resolution', `${item.width}×${item.height}`],
    ['Steps', info.steps],
    ['Prompt Guidance', info.scale],
    ['Sampler', samplerName(info.sampler)],
    ['Seed', info.seed],
    ['Images', info.nSamples],
    ['Quality Tags', info.quality],
    ['UC Preset', info.ucPreset],
    ['Cost', info.cost ? `${info.cost} Anlas` : ''],
  ];
  const { node, close } = openModal(`
    <div class="img-pane"><img src="${item.dataUrl}" alt=""></div>
    <div class="side">
      <div class="m-head">
        <span class="title">Image</span><span class="spacer"></span>
        <button class="icon-btn" data-act="close" title="Close">${icon('x', 'ico-sm')}</button>
      </div>
      <div class="actions">
        <button class="btn sm" data-act="copy">${icon('clipboard', 'ico-sm')}Copy</button>
        <button class="btn sm" data-act="download">${icon('download', 'ico-sm')}Download</button>
        <button class="btn sm" data-act="seed">${icon('seed', 'ico-sm')}Copy Seed</button>
        <button class="btn sm" data-act="import">${icon('sliders', 'ico-sm')}Import Settings</button>
        <button class="btn sm" data-act="upscale">${icon('upscale', 'ico-sm')}Upscale</button>
        <button class="btn sm" data-act="variations">${icon('variations', 'ico-sm')}Variations</button>
        <button class="btn sm" data-act="base">${icon('baseImage', 'ico-sm')}Use as Base</button>
        <button class="btn sm" data-act="inpaint">${icon('inpaint', 'ico-sm')}Inpaint</button>
        <button class="btn sm" data-act="tools">${icon('zap', 'ico-sm')}Director Tools</button>
        <button class="btn sm danger" data-act="delete">${icon('trash', 'ico-sm')}Delete</button>
      </div>
      <div class="meta">
        <table>${rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="v">${esc(v ?? '')}</td></tr>`).join('')}</table>
      </div>
    </div>`, { cls: 'detail-modal' });
  node.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'close') { close(); return; }
    if (act === 'tools') { close(); openDirectorTools(item); return; }
    close();
    await itemAction(act, item);
  });
}

/* ------------------------------------------------------------ mask editor */

function openMaskEditor(image, onSave) {
  const w = image.width;
  const h = image.height;
  const maxW = Math.min(900, window.innerWidth - 80);
  const maxH = Math.min(640, window.innerHeight - 240);
  const scale = Math.min(maxW / w, maxH / h, 1);
  const cw = Math.round(w * scale);
  const ch = Math.round(h * scale);

  const { node, close } = openModal(`
    <div class="m-head"><span class="title">Inpaint Image</span><span class="spacer"></span>
      <button class="icon-btn" data-act="close">${icon('x', 'ico-sm')}</button></div>
    <div class="m-body">
      <div class="mask-editor">
        <div class="canvas-wrap"><canvas id="maskCanvas" width="${cw}" height="${ch}" style="width:${cw}px;height:${ch}px"></canvas></div>
        <div class="tools">
          <div class="seg" id="maskToolSeg">
            <button data-tool="draw" class="on">Draw Mask</button>
            <button data-tool="erase">Erase Mask</button>
          </div>
          <span class="muted">Pen Size:</span>
          <input type="range" id="maskSize" min="4" max="120" value="40" style="width:160px">
          <button class="btn sm" id="maskClearBtn">Clear</button>
        </div>
      </div>
    </div>
    <div class="m-foot">
      <button class="btn" data-act="cancel">Cancel</button>
      <button class="btn primary" data-act="save">Save &amp; Close</button>
    </div>`, { cls: '' });

  const canvas = $('#maskCanvas', node);
  const ctx = canvas.getContext('2d');
  const base = new Image();
  base.src = image.dataUrl;
  const maskC = document.createElement('canvas');
  maskC.width = cw; maskC.height = ch;
  const mctx = maskC.getContext('2d');
  let tool = 'draw';
  let size = 40;
  let drawing = false;

  const redraw = () => {
    ctx.clearRect(0, 0, cw, ch);
    if (base.complete && base.naturalWidth) ctx.drawImage(base, 0, 0, cw, ch);
    ctx.globalAlpha = 0.55;
    ctx.drawImage(maskC, 0, 0);
    ctx.globalAlpha = 1;
  };
  base.onload = redraw;
  redraw();

  const pos = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (cw / r.width), y: (e.clientY - r.top) * (ch / r.height) };
  };
  const stroke = (from, to) => {
    mctx.lineCap = 'round';
    mctx.lineJoin = 'round';
    mctx.lineWidth = size * scale;
    mctx.strokeStyle = tool === 'draw' ? '#ffffff' : '#000000';
    mctx.globalCompositeOperation = tool === 'draw' ? 'source-over' : 'destination-out';
    mctx.beginPath();
    mctx.moveTo(from.x, from.y);
    mctx.lineTo(to.x, to.y);
    mctx.stroke();
    redraw();
  };
  let last = null;
  canvas.addEventListener('pointerdown', (e) => {
    drawing = true;
    last = pos(e);
    try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* synthetic events */ }
    stroke(last, last);
  });
  canvas.addEventListener('pointermove', (e) => { if (!drawing) return; const p = pos(e); stroke(last, p); last = p; });
  canvas.addEventListener('pointerup', () => { drawing = false; });
  $$('#maskToolSeg button', node).forEach((b) => b.addEventListener('click', () => {
    tool = b.dataset.tool;
    $$('#maskToolSeg button', node).forEach((x) => x.classList.toggle('on', x === b));
  }));
  $('#maskSize', node).addEventListener('input', (e) => { size = Number(e.target.value); });
  $('#maskClearBtn', node).addEventListener('click', () => { mctx.clearRect(0, 0, cw, ch); redraw(); });

  node.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'close' || act === 'cancel') { close(); return; }
    if (act === 'save') {
      // scale mask up to the image resolution
      const out = document.createElement('canvas');
      out.width = w; out.height = h;
      const octx = out.getContext('2d');
      octx.fillStyle = '#000';
      octx.fillRect(0, 0, w, h);
      octx.drawImage(maskC, 0, 0, w, h);
      close();
      onSave(out.toDataURL('image/png'));
    }
  });
}

/* --------------------------------------------------------------- history */

function renderHistory() {
  const panel = $('#historyPanel');
  renderMobileMini();
  panel.classList.toggle('open', !!store.state.historyOpen);
  $('#historyTab').classList.toggle('on', !!store.state.historyOpen);
  const list = $('#historyList');
  if (!images.items.length) {
    list.innerHTML = '<div class="empty">No images yet.</div>';
    return;
  }
  list.innerHTML = '';
  for (const item of images.items) {
    const node = el(`<div class="item ${historySelection.has(item.id) ? 'sel' : ''}"><img src="${item.dataUrl}" alt=""></div>`);
    node.addEventListener('click', (e) => {
      if (historySelectMode) {
        if (historySelection.has(item.id)) historySelection.delete(item.id); else historySelection.add(item.id);
        renderHistory();
        return;
      }
      if (e.ctrlKey || e.metaKey) { importSettings(item); return; }
      openDetail(item);
    });
    list.appendChild(node);
  }
  $('#historySelectBtn').textContent = historySelectMode ? 'Done' : 'Select';
}

async function downloadZip(items) {
  if (!items.length) return;
  if (items.length === 1) { downloadImage(items[0]); return; }
  toast(`Downloading ${items.length} images…`);
  const files = items.map((item) => ({
    name: `${P.plainPrompt(item.info.prompt || 'image')}_${item.info.seed ?? 0}_${item.id}.png`,
    data: png.dataUrlToBytes(item.dataUrl),
  }));
  const zipBytes = buildZip(files);
  const blob = new Blob([zipBytes], { type: 'application/zip' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `novelai-images-${Date.now()}.zip`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  toast('Images downloaded');
}

/* --------------------------------------------------------- import / upload */

let pickTarget = null;

function pickImage(target) {
  pickTarget = target;
  const picker = $('#filePicker');
  picker.value = '';
  picker.click();
}

function handleFile(file, target) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const dataUrl = reader.result;
    const img = new Image();
    img.onload = () => {
      const image = { dataUrl, width: img.naturalWidth, height: img.naturalHeight, name: file.name };
      const meta = png.readPngMetadata(png.dataUrlToBytes(dataUrl));
      const comment = png.parseComment(meta);
      openImportModal(image, meta, comment, target);
    };
    img.onerror = () => toast('Importing image failed. Invalid image.', 'error');
    img.src = dataUrl;
  };
  reader.readAsDataURL(file);
}

function openImportModal(image, meta, comment, target) {
  const s = store.state;
  const eff = effectiveModel(s);
  const caps = capsFor(eff);
  const choices = [];
  if (target !== 'i2i') choices.push(['i2i', 'Image2Image']);
  if (caps.vibetransfer && target !== 'vibe') choices.push(['vibe', 'Vibe Transfer']);
  if (caps.characterReferences && target !== 'ref') choices.push(['ref', 'Precise Reference']);

  const { node, close } = openModal(`
    <div class="m-head"><span class="title">What do you want to do with this image?</span><span class="spacer"></span>
      <button class="icon-btn" data-act="close">${icon('x', 'ico-sm')}</button></div>
    <div class="m-body">
      <img class="preview" src="${image.dataUrl}" alt="">
      <div class="choices">
        ${choices.map(([id, name]) => `<button class="btn primary" data-target="${id}">${icon(id === 'i2i' ? 'baseImage' : id === 'vibe' ? 'sparkles' : 'user', 'ico-sm')}${name}</button>`).join('')}
      </div>
      ${comment ? `<div class="meta-title">This image has metadata!</div>
      <div class="meta-sub">Did you want to import that instead?</div>
      <div class="meta-grid">
        <label class="check"><input type="checkbox" data-meta="prompt" checked> Prompt</label>
        <label class="check"><input type="checkbox" data-meta="uc" checked> Undesired Content</label>
        <label class="check"><input type="checkbox" data-meta="characters" checked> Characters</label>
        <label class="check"><input type="checkbox" data-meta="append"> Append</label>
        <label class="check"><input type="checkbox" data-meta="settings"> Settings</label>
        <label class="check"><input type="checkbox" data-meta="seed"> Seed</label>
      </div>
      <div class="row">
        <button class="btn" data-act="importMeta">Import Metadata</button>
        <label class="check"><input type="checkbox" data-meta="clean"> Clean Imports</label>
      </div>` : ''}
    </div>`, { cls: 'import-modal' });

  node.addEventListener('click', (e) => {
    const t = e.target.closest('[data-target]');
    if (t) {
      const target2 = t.dataset.target;
      close();
      applyImport(image, target2);
      return;
    }
    const act = e.target.closest('[data-act]');
    if (!act) return;
    if (act.dataset.act === 'close') { close(); return; }
    if (act.dataset.act === 'importMeta') {
      const opts = {};
      $$('[data-meta]', node).forEach((c) => { opts[c.dataset.meta] = c.checked; });
      close();
      importMetadata(image, comment, opts);
    }
  });
}

function applyImport(image, target) {
  const s = store.state;
  if (target === 'i2i') {
    store.update((st) => {
      st.i2i.image = image;
      st.inpaint.mask = null;
      st.width = clampDim(image.width);
      st.height = clampDim(image.height);
    });
    renderRefs(); renderImageSettings(); renderGenerate();
    return;
  }
  if (target === 'ref') {
    store.update((st) => {
      st.refs.push({ id: uid(), dataUrl: image.dataUrl, type: 'character&style', preferOutfit: true, strength: 0.6, fidelity: 1, info: 1 });
    });
    renderRefs(); renderGenerate(); enforceEffort();
    return;
  }
  if (target === 'vibe') {
    store.update((st) => {
      st.vibes.push({ id: uid(), dataUrl: image.dataUrl, encoded: null, strength: 0.6, info: 1 });
    });
    renderRefs(); renderGenerate();
    if (s.vibes.length >= 4) toast('Each Vibe Transfer reference image after the fourth costs an additional Anlas per image.');
  }
}

function clampDim(v) {
  return Math.max(64, Math.min(2048, Math.round(v / 64) * 64));
}

function importMetadata(image, comment, opts) {
  if (!comment) return;
  const patch = {};
  const clean = (txt) => (opts.clean ? String(txt || '').replace(/[[\]]/g, '').replace(/\{|\}/g, '').replace(/,\s*/g, ', ') : String(txt || ''));
  if (opts.prompt) patch.prompt = clean(comment.prompt || comment.v4_prompt?.caption?.base_caption || '');
  if (opts.uc) patch.negative = clean(comment.uc || comment.v4_negative_prompt?.caption?.base_caption || '');
  if (opts.seed && comment.seed != null) patch.seed = String(comment.seed);
  if (opts.settings) {
    for (const k of ['steps', 'scale', 'sampler', 'width', 'height', 'cfg_rescale', 'noise_schedule']) {
      if (comment[k] !== undefined) {
        const key = k === 'cfg_rescale' ? 'cfgRescale' : (k === 'noise_schedule' ? 'noiseSchedule' : k);
        patch[key] = comment[k];
      }
    }
  }
  if (opts.characters && Array.isArray(comment.v4_prompt?.caption?.char_captions)) {
    patch.characters = comment.v4_prompt.caption.char_captions.map((c, i) => ({
      id: uid(),
      prompt: c.char_caption || '',
      uc: comment.v4_negative_prompt?.caption?.char_captions?.[i]?.char_caption || '',
      x: c.centers?.[0]?.x ?? 0.5,
      y: c.centers?.[0]?.y ?? 0.5,
      enabled: true,
    }));
  }
  if (opts.append && patch.prompt) {
    patch.prompt = (store.state.prompt ? store.state.prompt + ', ' : '') + patch.prompt;
  }
  store.set(patch);
  renderAll();
  toast('Prompt and settings imported.');
}

/* ------------------------------------------------------------ director tools */

const DIRECTORS = [
  { id: 'bg-removal', name: 'Remove Background', desc: 'Remove the background of an image.' },
  { id: 'lineart', name: 'Line Art', desc: 'Reduce an image to line art.' },
  { id: 'sketch', name: 'Sketch', desc: 'Generate an early sketch version.' },
  { id: 'declutter', name: 'Declutter', desc: 'Remove text and other clutter.' },
  { id: 'colorize', name: 'Colorize', desc: 'Colorize a line art image.', params: ['prompt'] },
  { id: 'emotion', name: 'Emotion', desc: 'Change the emotion of a character.', params: ['emotion'] },
];

function openDirectorTools(item) {
  const { node, close } = openModal(`
    <div class="m-head"><span class="title">Director Tools</span><span class="spacer"></span>
      <button class="icon-btn" data-act="close">${icon('x', 'ico-sm')}</button></div>
    <div class="m-body">
      <div class="muted">Use a variety of AI tools to edit your images.</div>
      <div class="col">
        ${DIRECTORS.map((d) => `<button class="btn" data-tool="${d.id}" style="justify-content:flex-start">
          <span class="grow" style="text-align:left"><b>${esc(d.name)}</b><br><span class="muted" style="font-size:12px">${esc(d.desc)}</span></span>
        </button>`).join('')}
      </div>
      <div class="col hidden" id="toolParams"></div>
    </div>`, { cls: '' });

  node.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-tool]');
    if (!b) {
      if (e.target.closest('[data-act=close]')) close();
      return;
    }
    const tool = DIRECTORS.find((d) => d.id === b.dataset.tool);
    const paramsBox = $('#toolParams', node);
    if (tool.params?.includes('prompt')) {
      paramsBox.classList.remove('hidden');
      paramsBox.innerHTML = `<div class="field"><span class="lbl">Prompt</span><input class="num-input" id="toolPrompt" style="width:100%;text-align:left" placeholder="Describe the colors"></div>
        <button class="btn primary" id="toolRun">Run</button>`;
      $('#toolRun', node).onclick = () => runTool(item, tool.id, { prompt: $('#toolPrompt', node).value });
    } else if (tool.params?.includes('emotion')) {
      paramsBox.classList.remove('hidden');
      paramsBox.innerHTML = `<div class="field"><span class="lbl">Emotion</span><div class="select" id="toolEmotion"></div></div>
        <button class="btn primary" id="toolRun">Run</button>`;
      const emotions = ['neutral', 'happy', 'sad', 'angry', 'surprised', 'excited', 'shy', 'worried', 'scared', 'disgusted'];
      const sel = $('#toolEmotion', node);
      sel.innerHTML = `<button type="button"><span>neutral</span>${icon('chevronDown', 'ico-sm caret')}</button>`;
      let cur = 'neutral';
      sel.firstElementChild.addEventListener('click', () => openSelectMenu(sel.firstElementChild, [{ options: emotions.map((x) => ({ value: x, name: x })) }], cur, (v) => { cur = v; sel.firstElementChild.firstElementChild.textContent = v; }));
      $('#toolRun', node).onclick = () => runTool(item, tool.id, { emotion: cur });
    } else {
      runTool(item, tool.id, {});
    }
  });
}

async function runTool(item, reqType, extra) {
  toast('Processing…');
  try {
    const res = await api.augment(Object.assign({
      image: stripDataUrl(item.dataUrl),
      req_type: reqType,
      width: item.width,
      height: item.height,
    }, extra));
    const img = res.images[0];
    const bytes = png.base64ToBytes(img.data);
    const meta = png.readPngMetadata(bytes);
    const newItem = {
      id: uid(),
      createdAt: Date.now(),
      dataUrl: `data:${img.mime};base64,${img.data}`,
      mime: img.mime,
      width: item.width,
      height: item.height,
      meta,
      comment: png.parseComment(meta) || {},
      info: Object.assign({}, item.info, { tool: reqType }),
      params: item.params,
      pinned: false,
    };
    await images.add(newItem);
    sessionItems.unshift(newItem);
    renderStage(); renderHistory();
    toast('Images downloaded');
  } catch (e) { toast(e.message, 'error'); }
}

/* ------------------------------------------------------------------ menus */

function openMainMenu(anchor) {
  const tier = user && user.subscription ? TIERS[user.subscription.tier] : 'Unknown';
  openPopover(anchor, `
    <div class="grp">Account</div>
    <button class="item" data-act="account">${icon('user', 'ico-sm')}Account</button>
    <button class="item" data-act="subscription">${icon('anlas', 'ico-sm')}Manage Subscription</button>
    <div class="grp">Other</div>
    <button class="item" data-act="gallery">${icon('image', 'ico-sm')}Quick Start Gallery</button>
    <button class="item" data-act="inspect">${icon('search', 'ico-sm')}Inspect Image Metadata</button>
    <button class="item" data-act="apiserver">${icon('zap', 'ico-sm')}Set API Server…</button>
    <button class="item" data-act="reset">${icon('reset', 'ico-sm')}Reset all settings</button>
    <div class="grp">Help</div>
    <a class="item" data-act="docs" href="https://docs.novelai.net/" target="_blank" rel="noopener">${icon('book', 'ico-sm')}Documentation</a>
    <div class="sep"></div>
    <div class="item muted" style="cursor:default">${esc(tier)} · ${user ? formatAnlas(user) : 0} Anlas</div>
  `, (act) => {
    if (act === 'account') openAccountModal();
    if (act === 'subscription') window.open('https://novelai.net/manage-subscription', '_blank', 'noopener');
    if (act === 'gallery') { sessionItems = []; renderStage(); }
    if (act === 'inspect') { pickImage('inspect'); }
    if (act === 'apiserver') {
      let cur = '';
      try { cur = localStorage.getItem('nai-api-base') || ''; } catch (_) { /* ignore */ }
      const next = window.prompt('API server URL (empty = same origin):', cur);
      if (next !== null) {
        try {
          if (next.trim()) localStorage.setItem('nai-api-base', next.trim());
          else localStorage.removeItem('nai-api-base');
        } catch (_) { /* ignore */ }
        location.reload();
      }
    }
    if (act === 'reset') { store.reset(); renderAll(); toast('Settings reset.'); }
  });
}

function openAccountModal() {
  const sub = (user && user.subscription) || {};
  const info = (user && user.information) || {};
  openModal(`
    <div class="m-head"><span class="title">Account</span><span class="spacer"></span>
      <button class="icon-btn" data-act="close">${icon('x', 'ico-sm')}</button></div>
    <div class="m-body">
      <table style="width:100%;font-size:14px">
        <tr><td class="muted">Tier</td><td>${esc(TIERS[sub.tier] ?? 'Unknown')}</td></tr>
        <tr><td class="muted">Anlas</td><td>${user ? formatAnlas(user) : 0}</td></tr>
        <tr><td class="muted">Email verified</td><td>${info.emailVerified ? 'Yes' : 'No'}</td></tr>
        <tr><td class="muted">Login method</td><td>${esc(info.loginMethod || '—')}</td></tr>
        <tr><td class="muted">Subscription active</td><td>${sub.active ? 'Yes' : 'No'}</td></tr>
        ${sub.usage ? `<tr><td class="muted">Opus usage</td><td>${sub.usage.percent}% remaining</td></tr>` : ''}
      </table>
    </div>
    <div class="m-foot"><button class="btn" data-act="close">Close</button></div>`, {});
}

function openInspectModal(meta, comment) {
  openModal(`
    <div class="m-head"><span class="title">Inspect Image Metadata</span><span class="spacer"></span>
      <button class="icon-btn" data-act="close">${icon('x', 'ico-sm')}</button></div>
    <div class="m-body">
      ${meta && Object.keys(meta).length ? `<table style="width:100%;font-size:13px">${Object.entries(meta).map(([k, v]) => `<tr><td class="muted" style="width:30%;vertical-align:top">${esc(k)}</td><td style="word-break:break-all">${esc(String(v).slice(0, 4000))}</td></tr>`).join('')}</table>`
    : '<div class="muted">No generation metadata found in this image.</div>'}
    </div>
    <div class="m-foot"><button class="btn" data-act="close">Close</button></div>`, {});
  void comment;
}

/* ----------------------------------------------------------------- mobile */

const mobileQuery = window.matchMedia('(max-width: 820px)');

function setMobileSheet(open) {
  const aside = $('.image-gen-panel-sidebar');
  aside.classList.toggle('open', open);
  if (open) renderMobileMini();
}

function setMobileTab(tab) {
  const aside = $('.image-gen-panel-sidebar');
  aside.classList.remove('mtab-prompt', 'mtab-refs', 'mtab-chunks');
  aside.classList.add('mtab-' + tab);
  $$('#mobileTabs .m-tab').forEach((b) => b.classList.toggle('on', b.dataset.mtab === tab));
}

function syncMobilePreview() {
  const node = $('#mobilePromptText');
  if (!node) return;
  const p = String(store.state.prompt || '').replace(/\s+/g, ' ').trim();
  node.textContent = p || 'Tap to add a prompt...';
  node.classList.toggle('has', !!p);
}

function renderMobileMini() {
  const row = $('#mobileMiniRow');
  if (!row) return;
  const items = (images.items.length ? images.items : sessionItems).slice(0, 3);
  row.innerHTML = '';
  for (const it of items) {
    const img = el(`<img src="${it.dataUrl}" alt="">`);
    img.addEventListener('click', () => { setMobileSheet(false); openDetail(it); });
    row.appendChild(img);
  }
}

/** The sheet uses transform, which would re-anchor fixed children, so the top nav
    lives outside the sheet on mobile and back inside on desktop. */
function applyResponsiveLayout() {
  const page = $('.image-gen-page');
  const aside = $('.image-gen-panel-sidebar');
  const nav = $('.image-gen-nav-row');
  const opus = $('#opusBar');
  if (mobileQuery.matches) {
    if (nav.parentElement !== page) page.insertBefore(nav, page.firstChild);
    if (opus && opus.parentElement !== page) page.insertBefore(opus, nav.nextSibling);
    if (!aside.classList.contains('mtab-refs') && !aside.classList.contains('mtab-chunks')) {
      aside.classList.add('mtab-prompt');
    }
  } else {
    aside.classList.remove('open');
    if (nav.parentElement !== aside) aside.insertBefore(nav, aside.firstChild.nextSibling);
    if (opus && opus.parentElement !== aside) aside.insertBefore(opus, nav.nextSibling);
  }
}

/* ------------------------------------------------------------------- init */

function renderAll() {
  renderNav();
  renderModelMode();
  renderPromptBoxes();
  renderCharacters();
  renderRefs();
  renderImageSettings();
  renderAiSettings();
  renderGenerate();
  renderStage();
  renderHistory();
  renderMobileMini();
}

async function refreshUser() {
  try {
    user = await api.getUser();
    renderNav();
  } catch (_) { /* keep last value */ }
}

async function loadSamples() {
  try {
    const res = await fetch('samples/index.json', { cache: 'no-cache' });
    if (!res.ok) return;
    samples = await res.json();
    if (!sessionItems.length) renderStage();
  } catch (_) { /* optional */ }
}

function bindGlobal() {
  promptEd = bindEditor('#promptInput', '#promptHighlight', 'prompt');
  ucEd = bindEditor('#ucInput', '#ucHighlight', 'negative');

  $('#generateBtn').addEventListener('click', () => generate());
  $('#modeBtn').addEventListener('click', () => {
    const next = store.state.mode === 'furry' ? 'anime' : 'furry';
    store.set({ mode: next });
    renderModelMode(); renderPromptBoxes(); renderGenerate();
    toast(`Model mode switched to ${next === 'furry' ? 'Furry' : 'Anime'}.`);
  });
  $$('#effortSeg button').forEach((b) => b.addEventListener('click', () => {
    store.set({ effort: b.dataset.effort });
    renderModelMode(); renderPromptBoxes(); renderAiSettings(); renderGenerate();
  }));
  $('#transparentBtn').addEventListener('click', () => {
    store.set({ transparent: !store.state.transparent });
    renderPromptBoxes(); renderGenerate();
  });
  $('#ucDetachBtn').addEventListener('click', () => {
    const next = !store.state.ucDetached;
    store.set({ ucDetached: next });
    renderPromptBoxes();
    toast(next ? 'Detached Undesired Content.' : 'Reattached Undesired Content.');
  });
  $('#addCharBtn').addEventListener('click', (e) => {
    openPopover(e.currentTarget, `
      <button class="item" data-act="add">${icon('plus', 'ico-sm')}Add Character</button>
      <div class="grp">Random Character</div>
      <button class="item" data-act="female">${icon('female', 'ico-sm')}Female</button>
      <button class="item" data-act="male">${icon('male', 'ico-sm')}Male</button>
      <button class="item" data-act="other">${icon('other', 'ico-sm')}Other</button>
    `, (act) => addCharacter(act === 'add' ? null : act));
  });
  $('#promptImportBtn').addEventListener('click', () => pickImage('i2i'));
  $('#promptExpandBtn').addEventListener('click', () => {
    const box = $('#promptBox');
    const big = box.classList.toggle('expanded');
    box.style.minHeight = big ? '420px' : '';
  });
  $('#widthInput').addEventListener('change', (e) => {
    store.set({ width: Number(e.target.value) || 64 });
    renderImageSettings(); renderGenerate();
  });
  $('#heightInput').addEventListener('change', (e) => {
    store.set({ height: Number(e.target.value) || 64 });
    renderImageSettings(); renderGenerate();
  });
  $('#logoBtn').addEventListener('click', () => { sessionItems = []; renderStage(); });
  $('#anlasPlusBtn').addEventListener('click', () => openAccountModal());
  $('#menuBtn').addEventListener('click', (e) => openMainMenu(e.currentTarget));
  $('#historyTab').addEventListener('click', () => { store.set({ historyOpen: !store.state.historyOpen }); renderHistory(); });
  $('#historyCloseBtn').addEventListener('click', () => { store.set({ historyOpen: false }); renderHistory(); });
  $('#historyClearBtn').addEventListener('click', async () => {
    if (!confirm('Are you sure you want to clear your image history? This action cannot be undone.')) return;
    await images.clear();
    sessionItems = [];
    renderStage(); renderHistory();
  });
  $('#historyDownloadBtn').addEventListener('click', () => downloadZip(historySelectMode ? images.items.filter((i) => historySelection.has(i.id)) : images.items));
  $('#historySelectBtn').addEventListener('click', () => { historySelectMode = !historySelectMode; historySelection.clear(); renderHistory(); });
  $('#historyDeleteSelBtn').addEventListener('click', async () => {
    if (!historySelection.size) return;
    if (!confirm(`Are you sure you want to delete the ${historySelection.size} selected generation(s) from your image history? This action cannot be undone.`)) return;
    for (const id of historySelection) await images.remove(id);
    sessionItems = sessionItems.filter((i) => !historySelection.has(i.id));
    historySelection.clear();
    renderStage(); renderHistory();
  });

  // mobile sheet & bottom bar
  $('#mobileCollapseBtn').innerHTML = icon('chevronDown', 'ico-sm');
  $('#mImportBtn').innerHTML = icon('image');
  $('#mHistoryBtn').innerHTML = icon('history');
  $('#mGenerateCostIcon').innerHTML = icon('anlas', 'ico-sm');
  $('#mobilePromptRow').addEventListener('click', () => setMobileSheet(true));
  $('#mHandle').addEventListener('click', () => {
    const aside = $('.image-gen-panel-sidebar');
    setMobileSheet(!aside.classList.contains('open'));
  });
  $('#mobileCollapseBtn').addEventListener('click', (e) => { e.stopPropagation(); setMobileSheet(false); });
  $('#mobileTabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-mtab]');
    if (!b) return;
    setMobileTab(b.dataset.mtab);
    setMobileSheet(true);
  });
  $('#mGenerateBtn').addEventListener('click', () => generate());
  $('#mImportBtn').addEventListener('click', () => pickImage('i2i'));
  $('#mHistoryBtn').addEventListener('click', () => {
    store.set({ historyOpen: !store.state.historyOpen });
    renderHistory();
  });
  $('#mChunksAddBtn')?.addEventListener('click', () => toast('Prompt Chunks are not part of this replica.'));
  mobileQuery.addEventListener('change', applyResponsiveLayout);
  applyResponsiveLayout();
  setMobileTab('prompt');

  $('#filePicker').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    if (pickTarget === 'inspect') {
      const reader = new FileReader();
      reader.onload = () => {
        const meta = png.readPngMetadata(png.dataUrlToBytes(reader.result));
        openInspectModal(meta, png.parseComment(meta));
      };
      reader.readAsDataURL(file);
      pickTarget = null;
      return;
    }
    handleFile(file, pickTarget);
    pickTarget = null;
  });

  // drag & drop images anywhere
  window.addEventListener('dragover', (e) => { e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    const file = e.dataTransfer?.files?.[0];
    if (file && /^image\//.test(file.type)) handleFile(file, null);
  });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); generate(); }
  });
}

async function main() {
  bindGlobal();
  await images.init();
  renderAll();
  refreshUser();
  loadSamples();
}

main();

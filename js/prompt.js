/* Prompt composition + editor helpers (mirrors the official app's prompt pipeline). */

import { capsFor, qualityPreset, ucPreset, ucPresets, addsNsfw } from './config.js';

const PLACEHOLDER_PIPE = '\u{103B9}';
const PLACEHOLDER_DBL = '\u{121F7}';

/** Split a prompt into multi-prompt segments on single "|" (randomizer "||a|b||" blocks stay intact). */
export function splitSegments(text) {
  const masked = (text || '')
    .split('||')
    .map((part, i) => (i % 2 === 1 ? part.split('|').join(PLACEHOLDER_PIPE) : part))
    .join(PLACEHOLDER_DBL);
  const parts = masked.split('|');
  const out = parts.slice(0, 5);
  if (parts.length > 5) out.push(parts.slice(5).join('|'));
  return out.map((s) => s.split(PLACEHOLDER_PIPE).join('|').split(PLACEHOLDER_DBL).join('||'));
}

function applyPreset(text, preset) {
  let out = text;
  const prefix = preset.prefix ?? '';
  const suffix = preset.suffix ?? '';
  if (prefix) out = out ? `${prefix}, ${out}` : prefix;
  if (suffix) out = out ? `${out}, ${suffix}` : suffix;
  return out;
}

const TEXT_RE = /(?:^|\s|[,.:[\]{}、。])text:(?!:)/i;

/** Add the quality tags of the selected preset to the prompt. */
export function applyQuality(prompt, modelId, presetId, transparent = false) {
  let preset = qualityPreset(modelId, presetId);
  if (!preset) return prompt;
  const caps = capsFor(modelId);
  if (transparent && caps.transparency) {
    preset = { ...preset, suffix: preset.suffix ? `transparent background, ${preset.suffix}` : 'transparent background' };
  }
  if (!preset.prefix && !preset.suffix) return prompt;

  if (caps.characterPrompts) {
    return splitSegments(prompt).map((seg, i) => {
      if (i !== 0) return seg;
      if (!caps.text) return applyPreset(seg, preset);
      const m = TEXT_RE.exec(seg);
      if (!m) return applyPreset(seg, preset);
      const head = seg.slice(0, m.index);
      const tail = seg.slice(m.index);
      return applyPreset(head, preset) + tail;
    }).join('|');
  }

  return (prompt || '').split('|').map((seg) => {
    const m = /(:[\d.]+$)/.exec(seg);
    const tail = m ? m[0] : '';
    const body = tail ? seg.slice(0, -tail.length) : seg;
    return applyPreset(body, preset) + tail;
  }).join('|');
}

/** Prepend the UC preset to the undesired-content prompt. */
export function applyUc(negPrompt, modelId, presetId, prompt = '') {
  const list = ucPresets(modelId);
  if (!list.length) return negPrompt;
  const preset = list.find((p) => p.id === presetId) || list.find((p) => p.id === 'none') || list[list.length - 1];
  const prefix = preset.prefix ?? '';
  const nsfw = addsNsfw(modelId) && preset.id !== 'none' && prefix !== '' && !(prompt || '').toLowerCase().includes('nsfw');
  const caps = capsFor(modelId);

  if (caps.characterPrompts) {
    const out = (negPrompt || '').split('|').map((seg, i) => {
      if (i !== 0 || prefix === '') return seg;
      return seg === '' ? prefix : `${prefix}, ${seg}`;
    }).join('|');
    return nsfw ? `nsfw, ${out}` : out;
  }

  let out;
  if (negPrompt) {
    const p = preset.id === 'none' ? '' : prefix;
    out = p === '' ? negPrompt : `${p}, ${negPrompt}`;
  } else {
    out = prefix;
  }
  if (nsfw) out = out === '' ? 'nsfw' : `nsfw, ${out}`;
  return out;
}

/** Furry mode adds a dataset tag in front of the prompt. */
export function applyMode(prompt, modelId, mode) {
  const caps = capsFor(modelId);
  if (!caps.hasFurryMode || mode !== 'furry') return prompt;
  const p = prompt || '';
  if (p.startsWith('fur dataset') || p.startsWith('background dataset')) return p;
  return 'fur dataset, ' + p;
}

/** Expand NovelAI `||a|b|c||` randomizer sections (one random option each). */
export function expandRandomizer(text) {
  if (!text || !text.includes('||')) return text;
  let out = '';
  let i = 0;
  while (i < text.length) {
    if (text.startsWith('||', i)) {
      const end = text.indexOf('||', i + 2);
      if (end === -1) { out += text.slice(i); break; }
      const options = text.slice(i + 2, end).split('|');
      out += options[Math.floor(Math.random() * options.length)] ?? '';
      i = end + 2;
    } else {
      out += text[i++];
    }
  }
  return out;
}

/** Rough token estimate, good enough for the budget counter. */
export function estimateTokens(text) {
  if (!text) return 0;
  const cjk = (text.match(/[\u3000-\u9fff\uff00-\uffef]/g) || []).length;
  const latin = text.replace(/[\u3000-\u9fff\uff00-\uffef]/g, ' ');
  const words = latin.split(/[\s,;|()\[\]{}]+/).filter(Boolean).length;
  return Math.ceil(cjk + words * 1.35);
}

export function tokenLimit(modelId) {
  const f = modelId.includes('5-') ? 'v5' : (modelId.includes('4-5') || modelId.includes('4-full') || modelId.includes('4-curated') ? 'v4' : 'v3');
  if (f === 'v5') return modelId.includes('curated') ? 703 : 1471;
  if (f === 'v4') return 512;
  return 225;
}

/* ------------------------------------------------------------- syntax highlight */

const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

export function highlightHTML(text) {
  if (!text) return '';
  let out = '';
  let strong = 0;
  let weak = 0;
  let num = 0;
  let i = 0;
  const n = text.length;
  const open = (cls) => { out += `<span class="hl ${cls}">`; };
  const close = () => { out += '</span>'; };

  while (i < n) {
    if (text.startsWith('||', i)) {
      const end = text.indexOf('||', i + 2);
      if (end > i) {
        out += `<span class="hl hl-rand">${esc(text.slice(i, end + 2))}</span>`;
        i = end + 2;
        continue;
      }
    }
    const m = /^(-?\d+(?:\.\d+)?)::/.exec(text.slice(i));
    if (m && num === 0) {
      out += `<span class="hl hl-num">${esc(m[0])}`;
      num = 1;
      i += m[0].length;
      continue;
    }
    if (num > 0 && text.startsWith('::', i)) {
      out += '::</span>';
      num = 0;
      i += 2;
      continue;
    }
    const ch = text[i];
    if (ch === '{') { strong++; open('hl-strong'); i++; continue; }
    if (ch === '}' && strong > 0) { strong--; close(); i++; continue; }
    if (ch === '[') { weak++; open('hl-weak'); i++; continue; }
    if (ch === ']' && weak > 0) { weak--; close(); i++; continue; }
    if (!num && !strong && !weak && /^text:\s/i.test(text.slice(i, i + 6))) {
      const end = text.indexOf('\n', i);
      const stop = end === -1 ? n : end;
      out += `<span class="hl hl-text">${esc(text.slice(i, stop))}</span>`;
      i = stop;
      continue;
    }
    let j = i + 1;
    while (j < n) {
      const c = text[j];
      if (c === '{' || c === '}' || c === '[' || c === ']') break;
      if (text.startsWith('||', j) || text.startsWith('::', j)) break;
      if (/^-?\d+(?:\.\d+)?::/.test(text.slice(j, j + 20))) break;
      if (!num && !strong && !weak && /^text:\s/i.test(text.slice(j, j + 6))) break;
      j++;
    }
    out += esc(text.slice(i, j));
    i = j;
  }
  while (strong-- > 0) close();
  while (weak-- > 0) close();
  if (num) close();
  return out;
}

/* ----------------------------------------------------------------- tag suggest */

const SPLIT_RE = /[#,[{|、]|(\. )|(::)/;

/** The unfinished tag before the caret, or null when nothing should be suggested. */
export function tagFragmentAt(text, caret) {
  const before = (text || '').slice(0, caret);
  const chunk = before.split(SPLIT_RE).pop() || '';
  const trimmed = chunk.trim();
  if (!trimmed || trimmed.length > 48) return null;
  if (/[.!?。！？]/.test(trimmed)) return null;
  return { start: caret - chunk.length, end: caret, query: trimmed };
}

export function insertTag(text, caret, tag) {
  const frag = tagFragmentAt(text, caret);
  if (!frag) return { text, caret };
  const before = text.slice(0, frag.start);
  const after = text.slice(frag.end);
  const sep = before && !/[\s,]$/.test(before) ? ', ' : '';
  const insert = sep + tag + ', ';
  return { text: before + insert + after, caret: before.length + insert.length };
}

/** Strip emphasis markers for filenames. */
export function plainPrompt(prompt, max = 90) {
  return (prompt || '')
    .replace(/\|\|/g, '')
    .replace(/[{}[\]]/g, '')
    .replace(/-?\d+(?:\.\d+)?::/g, '')
    .replace(/\bText:.*$/gis, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

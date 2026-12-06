/* Builds the /ai/generate-image request body from UI state. */

import {
  capsFor, defaultsFor, FIXED_SETTINGS, INPAINT_MODEL, EFFORT_MODEL, estimateCost, defaultSchedule,
} from './config.js';
import { applyQuality, applyUc, applyMode, expandRandomizer, estimateTokens } from './prompt.js';

export function effectiveModel(state) {
  if (state.model === 'nai-diffusion-5-full' && state.effort === 'medium') return EFFORT_MODEL.medium;
  return state.model;
}

export function effectiveParams(state) {
  const model = effectiveModel(state);
  const caps = capsFor(model);
  const d = defaultsFor(model);
  const fixed = FIXED_SETTINGS[model];
  return {
    model,
    steps: fixed ? fixed.steps : Math.max(1, Math.min(50, Math.round(Number(state.steps) || d.steps))),
    scale: Math.max(0, Math.min(caps.scaleMax, Number(state.scale ?? d.scale))),
    sampler: fixed ? fixed.sampler : (state.sampler || d.sampler),
    uc: fixed ? fixed.ucPresetId : (state.uc || d.ucPresetId),
    quality: state.quality || d.qualityPresetId,
    cfgRescale: caps.cfgRescale ? (Number(state.cfgRescale) || 0) : 0,
    schedule: caps.noiseSchedule ? (state.noiseSchedule || defaultSchedule(state.sampler || d.sampler)) : defaultSchedule(state.sampler || d.sampler),
    nSamples: Math.max(1, Math.min(state.i2i?.image ? 8 : 4, Number(state.nSamples) || 1)),
  };
}

/**
 * @param {object} state UI state
 * @param {object} [opts]
 * @param {'generate'|'img2img'|'infill'} [opts.action]
 * @param {object} [opts.image] {dataUrl,width,height} base image
 * @param {string} [opts.mask] mask data URL
 * @param {number} [opts.seed] explicit seed override
 */
export function buildRequest(state, opts = {}) {
  const model = effectiveModel(state);
  const caps = capsFor(model);
  const ep = effectiveParams(state);
  const action = opts.action || (state.inpaint?.mask ? 'infill' : (state.i2i?.image ? 'img2img' : 'generate'));
  const fixed = FIXED_SETTINGS[model];

  const rawPrompt = state.prompt || '';
  const rawUc = state.negative || '';

  let prompt = applyMode(rawPrompt, model, state.mode);
  prompt = applyQuality(prompt, model, ep.quality, !!state.transparent);
  prompt = expandRandomizer(prompt).trim();

  let uc = fixed ? applyUc('', model, ep.uc, prompt) : applyUc(rawUc, model, ep.uc, prompt);

  const chars = (state.characters || []).filter((c) => c && (c.prompt || '').trim());
  const customPos = !!state.charPosMode && state.charPosMode === 'custom' && caps.characterPrompts;
  const centers = chars.map((c) => ({ x: Number(c.x ?? 0.5) || 0.5, y: Number(c.y ?? 0.5) || 0.5 }));

  const seed = opts.seed != null
    ? opts.seed
    : (state.seed === '' || state.seed == null ? undefined : (Math.trunc(Number(state.seed)) || 0));

  const params = {
    params_version: 4,
    width: Number(state.width),
    height: Number(state.height),
    scale: ep.scale,
    sampler: ep.sampler,
    steps: ep.steps,
    n_samples: ep.nSamples,
    seed,
    ucPreset: 0,
    ucPresetId: ep.uc,
    qualityToggle: ep.quality !== 'none',
    qualityPresetId: ep.quality,
    autoSmea: caps.autoSmea ? !!state.autoSmea : false,
    dynamic_thresholding: caps.dynamicThresholding ? !!state.dyn : false,
    controlnet_strength: 1,
    legacy: false,
    add_original_image: true,
    legacy_v3_extend: false,
    use_coords: customPos,
    negative_prompt: uc,
    reference_image_multiple: [],
    reference_information_extracted_multiple: [],
    reference_strength_multiple: [],
    normalize_reference_strength_multiple: state.normalizeVibes !== false,
    skip_cfg_above_sigma: caps.cfgDelay && state.cfgDelay ? caps.cfgDelaySigma : null,
  };

  if (caps.cfgRescale) params.cfg_rescale = ep.cfgRescale;
  if (caps.noiseSchedule || caps.v4Prompts) params.noise_schedule = ep.schedule;
  if (caps.smea) {
    params.sm = !!state.sm;
    params.sm_dyn = caps.smeaDyn ? !!state.smDyn : false;
    if (params.sm_dyn) params.sm = true;
  }
  if (caps.legacyUC) params.legacy_uc = true;
  if (caps.transparency) {
    params.straight_alpha = !!state.transparent;
    params.tag_hint_transparent_background = !!state.transparent;
  }

  if (caps.characterPrompts) {
    params.characterPrompts = chars.map((c, i) => ({
      prompt: (c.prompt || '').trim(),
      uc: fixed ? '' : (c.uc || '').trim(),
      center: centers[i],
      enabled: c.enabled !== false,
    }));
    params.v4_prompt = {
      use_coords: customPos,
      use_order: true,
      caption: {
        base_caption: prompt,
        char_captions: chars.map((c, i) => ({ char_caption: (c.prompt || '').trim(), centers: [centers[i]] })),
      },
    };
    params.v4_negative_prompt = {
      use_coords: customPos,
      use_order: true,
      caption: {
        base_caption: uc,
        char_captions: chars.map((c, i) => ({ char_caption: fixed ? '' : (c.uc || '').trim(), centers: [centers[i]] })),
      },
    };
  }

  // Vibe Transfer
  const vibes = (state.vibes || []).filter((v) => v && (v.encoded || v.dataUrl));
  if (vibes.length && caps.vibetransfer) {
    params.reference_image_multiple = vibes.map((v) => v.encoded || stripDataUrl(v.dataUrl));
    params.reference_information_extracted_multiple = vibes.map((v) => Number(v.info ?? 1));
    params.reference_strength_multiple = vibes.map((v) => Number(v.strength ?? 0.6));
  }

  // Precise Reference
  const refs = (state.refs || []).filter((r) => r && r.dataUrl && caps.characterReferences && r.type !== '');
  if (refs.length && action !== 'infill') {
    params.director_reference_images = refs.map((r) => stripDataUrl(r.dataUrl));
    params.director_reference_descriptions = refs.map((r) => ({
      caption: { base_caption: referenceCaption(r), char_captions: [] },
      legacy_uc: false,
    }));
    params.director_reference_information_extracted = refs.map((r) => Number(r.info ?? 1));
    params.director_reference_strength_values = refs.map((r) => Number(r.strength ?? 0.6));
    params.director_reference_secondary_strength_values = refs.map((r) => (caps.characterReferenceFidelity ? 1 - Number(r.fidelity ?? 1) : 0));
  }

  if (action === 'infill') {
    if (!opts.image || !opts.mask) throw new Error('Inpainting needs a base image and a mask.');
    params.image = stripDataUrl(opts.image.dataUrl);
    params.mask = stripDataUrl(opts.mask);
    const strength = Number(state.inpaint?.strength ?? 0.7);
    params.img2img = { strength };
    params.inpaintImg2ImgStrength = strength;
    params.add_original_image = true;
  } else if (action === 'img2img') {
    if (!opts.image) throw new Error('Image2Image needs a base image.');
    params.image = stripDataUrl(opts.image.dataUrl);
    params.strength = Number(state.i2i?.strength ?? 0.7);
    params.noise = Number(state.i2i?.noise ?? 0);
  }

  const sendModel = action === 'infill' ? (INPAINT_MODEL[model] || model) : model;
  const body = { input: prompt, model: sendModel, action, parameters: params };

  return {
    body,
    info: {
      model,
      sendModel,
      action,
      prompt,
      uc,
      rawPrompt,
      rawUc,
      characters: chars.map((c) => ({ prompt: c.prompt, uc: c.uc, x: c.x, y: c.y })),
      steps: ep.steps,
      scale: ep.scale,
      sampler: ep.sampler,
      schedule: ep.schedule,
      cfgRescale: ep.cfgRescale,
      width: params.width,
      height: params.height,
      seed,
      nSamples: ep.nSamples,
      quality: ep.quality,
      ucPreset: ep.uc,
      mode: state.mode,
      transparent: !!state.transparent,
      tokens: estimateTokens(prompt),
      cost: estimateCost({
        width: params.width, height: params.height, steps: ep.steps, nSamples: ep.nSamples,
        refs: refs.length, vibes: vibes.length,
      }),
    },
  };
}

function referenceCaption(r) {
  let type = r.type || 'character';
  if (r.preferOutfit === false) {
    if (type === 'character') type = 'character_mainoutfit';
    else if (type === 'character&style') type = 'character&style_anyoutfit';
  }
  return type;
}

export function stripDataUrl(dataUrl) {
  if (!dataUrl) return '';
  const i = dataUrl.indexOf(',');
  return i >= 0 ? dataUrl.slice(i + 1) : dataUrl;
}

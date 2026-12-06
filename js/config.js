/* NovelAI image generation — models, presets and constants (mirrors the official V5-era app). */

export const MODELS = [
  {
    label: 'New',
    options: [
      { id: 'nai-diffusion-5-curated', name: 'NAI Diffusion V5 Curated', shortName: 'V5 Curated', description: 'Our newest model, trained on a curated subset of images.  Recommended for streaming.' },
      { id: 'nai-diffusion-5-full', name: 'NAI Diffusion V5 Full', shortName: 'V5 Full', description: 'Our newest and best model.' },
    ],
  },
  {
    label: 'Legacy',
    options: [
      { id: 'nai-diffusion-4-5-curated', name: 'NAI Diffusion V4.5 Curated', shortName: 'V4.5 Curated', description: 'Our V4.5 model trained on a curated subset of images. No longer recommended for use.' },
      { id: 'nai-diffusion-4-5-full', name: 'NAI Diffusion V4.5 Full', shortName: 'V4.5 Full', description: 'Our V4.5 model. No longer recommended for use.' },
      { id: 'nai-diffusion-4-curated-preview', name: 'NAI Diffusion V4 Curated', shortName: 'V4 Curated', description: 'Our V4 model trained on a curated subset of images. No longer recommended for use.' },
      { id: 'nai-diffusion-4-full', name: 'NAI Diffusion V4 Full', shortName: 'V4 Full', description: 'Our V4 model. No longer recommended for use.' },
      { id: 'nai-diffusion-3', name: 'NAI Diffusion Anime V3', shortName: 'Anime V3', description: 'Our previous model. No longer recommended for use.' },
      { id: 'nai-diffusion-furry-3', name: 'NAI Diffusion Furry V3', shortName: 'Furry V3', description: 'Our previous model. No longer recommended for use.' },
    ],
  },
];

/* The "Medium Effort" variant of V5 Full is a separate model id. */
export const EFFORT_MODEL = { medium: 'nai-diffusion-5-full-medium', high: 'nai-diffusion-5-full' };
export const EFFORT_MODEL_INFO = {
  id: 'nai-diffusion-5-full-medium',
  name: 'NAI Diffusion V5 Full (Medium Effort)',
  shortName: 'V5 Full Medium',
  description: 'Faster and cheaper, with some settings unavailable.',
};

export const MODEL_MAP = {};
for (const g of MODELS) for (const o of g.options) MODEL_MAP[o.id] = Object.assign({ group: g.label }, o);
MODEL_MAP[EFFORT_MODEL_INFO.id] = Object.assign({ group: 'New' }, EFFORT_MODEL_INFO);

export const FAMILY = {
  'nai-diffusion-5-curated': 'v5',
  'nai-diffusion-5-full': 'v5',
  'nai-diffusion-5-full-medium': 'v5',
  'nai-diffusion-4-5-curated': 'v45',
  'nai-diffusion-4-5-full': 'v45',
  'nai-diffusion-4-curated-preview': 'v4',
  'nai-diffusion-4-full': 'v4',
  'nai-diffusion-3': 'v3',
  'nai-diffusion-furry-3': 'furry3',
};

export const familyOf = (id) => FAMILY[id] || 'v5';

/* Inpainting model used for each generation model (V5 Curated has none of its own). */
export const INPAINT_MODEL = {
  'nai-diffusion-5-curated': 'nai-diffusion-4-5-curated-inpainting',
  'nai-diffusion-5-full': 'nai-diffusion-5-full-inpainting',
  'nai-diffusion-5-full-medium': 'nai-diffusion-5-full-medium-inpainting',
  'nai-diffusion-4-5-curated': 'nai-diffusion-4-5-curated-inpainting',
  'nai-diffusion-4-5-full': 'nai-diffusion-4-5-full-inpainting',
  'nai-diffusion-4-curated-preview': 'nai-diffusion-4-curated-inpainting',
  'nai-diffusion-4-full': 'nai-diffusion-4-full-inpainting',
  'nai-diffusion-3': 'nai-diffusion-3-inpainting',
  'nai-diffusion-furry-3': 'nai-diffusion-furry-3-inpainting',
};

/* --------------------------------------------------------------- capabilities */

const BASE_CAPS = {
  vibetransfer: false,
  encodedVibes: false,
  scaleMax: 25,
  negativePromptGuidance: false,
  noiseSchedule: false,
  excludeNativeSchedule: false,
  cfgRescale: false,
  cfgDelay: false,
  inpainting: true,
  characterPrompts: false,
  maxCharacters: 0,
  v4Prompts: false,
  smea: false,
  smeaDyn: false,
  autoSmea: false,
  text: false,
  dynamicThresholding: false,
  legacyUC: false,
  numericEmphasis: false,
  enhancePromptAdd: false,
  hasFurryMode: false,
  img2imgInpainting: false,
  characterReferences: false,
  charRefInpainting: false,
  characterReferenceFidelity: false,
  characterReferenceStrengthMax: 1,
  outfitReferences: false,
  freeformCharacterPosition: false,
  transparency: false,
  maxEnhance: false,
  opusUsageLimit: false,
  scaleRecommendedMin: 0,
  scaleRecommendedMax: 99,
  cfgDelaySigma: 19,
  maxPixels: 2166785,
};

const CAPS = {
  v5: {
    ...BASE_CAPS,
    vibetransfer: false, scaleMax: 10, negativePromptGuidance: true, cfgRescale: true,
    characterPrompts: true, maxCharacters: 32, v4Prompts: true, text: true, numericEmphasis: true,
    enhancePromptAdd: true, hasFurryMode: true, img2imgInpainting: true,
    characterReferences: true, charRefInpainting: false, characterReferenceFidelity: false,
    characterReferenceStrengthMax: 5, outfitReferences: true, freeformCharacterPosition: true,
    transparency: true, maxEnhance: true, opusUsageLimit: true, cfgDelaySigma: 58,
    scaleRecommendedMin: 0, scaleRecommendedMax: 99,
  },
  v45: {
    ...BASE_CAPS,
    vibetransfer: true, encodedVibes: true, scaleMax: 10, negativePromptGuidance: true,
    noiseSchedule: true, excludeNativeSchedule: true, cfgRescale: true, cfgDelay: true,
    characterPrompts: true, maxCharacters: 6, v4Prompts: true, text: true, numericEmphasis: true,
    enhancePromptAdd: true, hasFurryMode: true, img2imgInpainting: true,
    characterReferences: true, charRefInpainting: true, characterReferenceFidelity: true,
    characterReferenceStrengthMax: 1, freeformCharacterPosition: false,
    transparency: false, maxEnhance: false, opusUsageLimit: false, cfgDelaySigma: 58,
  },
  v4: {
    ...BASE_CAPS,
    vibetransfer: true, encodedVibes: true, scaleMax: 10, negativePromptGuidance: true,
    noiseSchedule: true, excludeNativeSchedule: true, cfgRescale: true, cfgDelay: true,
    characterPrompts: true, maxCharacters: 6, v4Prompts: true, text: true, numericEmphasis: true,
    hasFurryMode: true, img2imgInpainting: true, legacyUC: true, cfgDelaySigma: 19,
    scaleRecommendedMin: 2, scaleRecommendedMax: 6,
  },
  v3: {
    ...BASE_CAPS,
    vibetransfer: true, scaleMax: 10, negativePromptGuidance: true, noiseSchedule: true,
    cfgRescale: true, cfgDelay: true, smea: true, smeaDyn: true, autoSmea: true,
    dynamicThresholding: true, cfgDelaySigma: 19, scaleRecommendedMin: 2, scaleRecommendedMax: 8,
  },
  furry3: {
    ...BASE_CAPS,
    vibetransfer: true, scaleMax: 10, negativePromptGuidance: true, noiseSchedule: true,
    cfgRescale: true, cfgDelay: true, smea: true, smeaDyn: true, autoSmea: true,
    dynamicThresholding: true, cfgDelaySigma: 19, scaleRecommendedMin: 3, scaleRecommendedMax: 9,
  },
};

export const capsFor = (id) => CAPS[familyOf(id)];

/* Fixed settings for the medium-effort model. */
export const FIXED_SETTINGS = {
  'nai-diffusion-5-full-medium': { steps: 14, sampler: 'k_euler_ancestral', ucPresetId: 'heavy' },
};

export function defaultsFor(id) {
  const f = familyOf(id);
  const d = {
    width: 832, height: 1216, scale: 7, sampler: 'k_euler_ancestral', steps: 23,
    ucPresetId: 'heavy', qualityPresetId: 'standard', cfgRescale: 0,
  };
  if (f === 'v45') d.scale = 5;
  if (f === 'v4') d.scale = 5.5;
  if (f === 'v3') d.scale = 5;
  if (f === 'furry3') d.scale = 6.2;
  if (f === 'v3' || f === 'furry3') { d.autoSmea = true; }
  const fixed = FIXED_SETTINGS[id];
  if (fixed) { d.steps = fixed.steps; d.sampler = fixed.sampler; d.ucPresetId = fixed.ucPresetId; }
  return d;
}

/* ------------------------------------------------------------- quality presets */

const NONE_Q = { id: 'none', name: 'none' };
const QUALITY = {
  v5: [
    { id: 'standard', name: 'standard', suffix: 'very aesthetic, masterpiece, no text' },
    { id: 'light', name: 'light', suffix: 'very aesthetic, amazing quality, no text' },
    NONE_Q,
  ],
  'v45-full': [{ id: 'standard', name: 'standard', suffix: 'very aesthetic, masterpiece, no text' }, NONE_Q],
  'v45-curated': [{ id: 'standard', name: 'standard', suffix: 'very aesthetic, masterpiece, no text, -0.8::feet::, rating:general' }, NONE_Q],
  'v4-full': [{ id: 'standard', name: 'standard', suffix: 'no text, best quality, very aesthetic, absurdres' }, NONE_Q],
  'v4-curated': [{ id: 'standard', name: 'standard', suffix: 'rating:general, best quality, very aesthetic, absurdres' }, NONE_Q],
  v3: [{ id: 'standard', name: 'standard', suffix: 'best quality, amazing quality, very aesthetic, absurdres' }, NONE_Q],
  furry3: [{ id: 'standard', name: 'standard', suffix: '{best quality}, {amazing quality}' }, NONE_Q],
};

function qualityGroupFor(id) {
  const f = familyOf(id);
  if (f === 'v5') return 'v5';
  if (f === 'v45') return id.includes('curated') ? 'v45-curated' : 'v45-full';
  if (f === 'v4') return id.includes('curated') ? 'v4-curated' : 'v4-full';
  return f;
}

export const qualityPresets = (id) => QUALITY[qualityGroupFor(id)] || QUALITY.v5;
export const qualityPreset = (id, presetId) => qualityPresets(id).find((p) => p.id === presetId) || null;

/* ------------------------------------------------------------------ UC presets */

const UC = {
  v5: [
    { id: 'heavy', name: 'heavy', category: 'heavy', prefix: 'lowres, artistic error, film grain, scan artifacts, worst quality, bad quality, jpeg artifacts, very displeasing, chromatic aberration, dithering, halftone, screentone, multiple views, logo, too many watermarks, negative space, blank page' },
    { id: 'light', name: 'light', category: 'light', prefix: 'lowres, bad hands, bad anatomy, artistic error, sepia, white haze, worst quality, very displeasing, jpeg artifacts, 0::ai-generated::' },
    { id: 'furryFocus', name: 'furryFocus', category: 'furry', prefix: '{worst quality}, distracting watermark, unfinished, bad quality, {widescreen}, upscale, {sequence}, {{grandfathered content}}, blurred foreground, chromatic aberration, sketch, everyone, [sketch background], simple, [flat colors], ych (character), outline, multiple scenes, [[horror (theme)]], comic' },
    { id: 'humanFocus', name: 'humanFocus', category: 'human', prefix: 'lowres, artistic error, film grain, scan artifacts, worst quality, bad quality, jpeg artifacts, very displeasing, chromatic aberration, dithering, halftone, screentone, multiple views, logo, too many watermarks, negative space, blank page, @_@, mismatched pupils, glowing eyes, bad anatomy' },
    { id: 'none', name: 'none', category: 'none' },
  ],
  'v45-full': [
    { id: 'heavy', name: 'heavy', category: 'heavy', prefix: 'lowres, artistic error, film grain, scan artifacts, worst quality, bad quality, jpeg artifacts, very displeasing, chromatic aberration, dithering, halftone, screentone, multiple views, logo, too many watermarks, negative space, blank page' },
    { id: 'light', name: 'light', category: 'light', prefix: 'lowres, artistic error, scan artifacts, worst quality, bad quality, jpeg artifacts, multiple views, very displeasing, too many watermarks, negative space, blank page' },
    { id: 'furryFocus', name: 'furryFocus', category: 'furry', prefix: '{worst quality}, distracting watermark, unfinished, bad quality, {widescreen}, upscale, {sequence}, {{grandfathered content}}, blurred foreground, chromatic aberration, sketch, everyone, [sketch background], simple, [flat colors], ych (character), outline, multiple scenes, [[horror (theme)]], comic' },
    { id: 'humanFocus', name: 'humanFocus', category: 'human', prefix: 'lowres, artistic error, film grain, scan artifacts, worst quality, bad quality, jpeg artifacts, very displeasing, chromatic aberration, dithering, halftone, screentone, multiple views, logo, too many watermarks, negative space, blank page, @_@, mismatched pupils, glowing eyes, bad anatomy' },
    { id: 'none', name: 'none', category: 'none' },
  ],
  'v45-curated': [
    { id: 'heavy', name: 'heavy', category: 'heavy', prefix: 'blurry, lowres, upscaled, artistic error, film grain, scan artifacts, worst quality, bad quality, jpeg artifacts, very displeasing, chromatic aberration, halftone, multiple views, logo, too many watermarks, negative space, blank page' },
    { id: 'light', name: 'light', category: 'light', prefix: 'blurry, lowres, upscaled, artistic error, scan artifacts, jpeg artifacts, logo, too many watermarks, negative space, blank page' },
    { id: 'humanFocus', name: 'humanFocus', category: 'human', prefix: 'blurry, lowres, upscaled, artistic error, film grain, scan artifacts, bad anatomy, bad hands, worst quality, bad quality, jpeg artifacts, very displeasing, chromatic aberration, halftone, multiple views, logo, too many watermarks, @_@, mismatched pupils, glowing eyes, negative space, blank page' },
    { id: 'none', name: 'none', category: 'none' },
  ],
  'v4-full': [
    { id: 'heavy', name: 'heavy', category: 'heavy', prefix: 'blurry, lowres, error, film grain, scan artifacts, worst quality, bad quality, jpeg artifacts, very displeasing, chromatic aberration, multiple views, logo, too many watermarks, white blank page, blank page' },
    { id: 'light', name: 'light', category: 'light', prefix: 'blurry, lowres, error, worst quality, bad quality, jpeg artifacts, very displeasing, white blank page, blank page' },
    { id: 'none', name: 'none', category: 'none' },
  ],
  'v4-curated': [
    { id: 'heavy', name: 'heavy', category: 'heavy', prefix: 'blurry, lowres, error, film grain, scan artifacts, worst quality, bad quality, jpeg artifacts, very displeasing, chromatic aberration, logo, dated, signature, multiple views, gigantic breasts, white blank page, blank page' },
    { id: 'light', name: 'light', category: 'light', prefix: 'blurry, lowres, error, worst quality, bad quality, jpeg artifacts, very displeasing, logo, dated, signature, white blank page, blank page' },
    { id: 'none', name: 'none', category: 'none' },
  ],
  v3: [
    { id: 'heavy', name: 'heavy', category: 'heavy', prefix: 'lowres, {bad}, error, fewer, extra, missing, worst quality, jpeg artifacts, bad quality, watermark, unfinished, displeasing, chromatic aberration, signature, extra digits, artistic error, username, scan, [abstract]' },
    { id: 'light', name: 'light', category: 'light', prefix: 'lowres, jpeg artifacts, worst quality, watermark, blurry, very displeasing' },
    { id: 'humanFocus', name: 'humanFocus', category: 'human', prefix: 'lowres, {bad}, error, fewer, extra, missing, worst quality, jpeg artifacts, bad quality, watermark, unfinished, displeasing, chromatic aberration, signature, extra digits, artistic error, username, scan, [abstract], bad anatomy, bad hands, @_@, mismatched pupils, heart-shaped pupils, glowing eyes' },
    { id: 'none', name: 'none', category: 'none', prefix: 'lowres' },
  ],
  furry3: [
    { id: 'heavy', name: 'heavy', category: 'heavy', prefix: '{{worst quality}}, [displeasing], {unusual pupils}, guide lines, {{unfinished}}, {bad}, url, artist name, {{tall image}}, mosaic, {sketch page}, comic panel, impact (font), [dated], {logo}, ych, {what}, {where is your god now}, {distorted text}, repeated text, {floating head}, {1994}, {widescreen}, absolutely everyone, sequence, {compression artifacts}, hard translated, {cropped}, {commissioner name}, unknown text, high contrast' },
    { id: 'light', name: 'light', category: 'light', prefix: '{worst quality}, guide lines, unfinished, bad, url, tall image, widescreen, compression artifacts, unknown text' },
    { id: 'none', name: 'none', category: 'none', prefix: 'lowres' },
  ],
};

function ucGroupFor(id) {
  const f = familyOf(id);
  if (f === 'v45') return id.includes('curated') ? 'v45-curated' : 'v45-full';
  if (f === 'v4') return id.includes('curated') ? 'v4-curated' : 'v4-full';
  return f;
}

export const ucPresets = (id) => UC[ucGroupFor(id)] || UC.v5;
export const ucPreset = (id, presetId) => ucPresets(id).find((p) => p.id === presetId) || null;

/* Models whose UC preset is not prefixed with "nsfw". */
const NO_NSFW = new Set([
  'nai-diffusion-4-curated-preview', 'nai-diffusion-4-curated-inpainting',
  'nai-diffusion-4-5-curated', 'nai-diffusion-4-5-curated-inpainting',
  'nai-diffusion-5-curated', 'nai-diffusion-5-curated-inpainting',
]);
export const addsNsfw = (id) => !NO_NSFW.has(id);

/* Map a UC preset id between models by category (used when switching models). */
export function mapUcPreset(fromModel, presetId, toModel) {
  if (fromModel === toModel) return presetId;
  const from = ucPreset(fromModel, presetId);
  if (!from) return 'none';
  const toList = ucPresets(toModel);
  const order = { heavy: ['heavy'], light: ['light'], human: ['human', 'heavy'], furry: ['furry', 'heavy'], none: ['none'] }[from.category] || ['none'];
  for (const cat of order) {
    const hit = toList.find((p) => p.category === cat);
    if (hit) return hit.id;
  }
  return 'none';
}

export function mapQualityPreset(fromModel, presetId, toModel) {
  if (fromModel === toModel) return presetId;
  const from = qualityPreset(fromModel, presetId);
  if (!from) return 'none';
  const toList = qualityPresets(toModel);
  const hit = toList.find((p) => p.id === from.id);
  return hit ? hit.id : (toList[0] ? toList[0].id : 'none');
}

/* -------------------------------------------------------------------- samplers */

export const SAMPLERS = {
  v5: [
    { label: 'Recommended', options: [{ name: 'Euler Ancestral', value: 'k_euler_ancestral' }] },
    { label: 'Other', options: [
      { name: 'Euler', value: 'k_euler' },
      { name: 'DPM++ 2S Ancestral', value: 'k_dpmpp_2s_ancestral' },
      { name: 'DPM++ 2M SDE', value: 'k_dpmpp_2m_sde' },
      { name: 'DPM++ 2M', value: 'k_dpmpp_2m' },
      { name: 'DPM++ SDE', value: 'k_dpmpp_sde' },
    ] },
  ],
  v45: [
    { label: 'Recommended', options: [{ name: 'Euler Ancestral', value: 'k_euler_ancestral' }] },
    { label: 'Other', options: [
      { name: 'Euler', value: 'k_euler' },
      { name: 'DPM++ 2S Ancestral', value: 'k_dpmpp_2s_ancestral' },
      { name: 'DPM++ 2M SDE', value: 'k_dpmpp_2m_sde' },
      { name: 'DPM++ 2M', value: 'k_dpmpp_2m' },
      { name: 'DPM++ SDE', value: 'k_dpmpp_sde' },
    ] },
  ],
  v4: [
    { label: 'Recommended', options: [{ name: 'Euler Ancestral', value: 'k_euler_ancestral' }] },
    { label: 'Other', options: [
      { name: 'Euler', value: 'k_euler' },
      { name: 'DPM++ 2S Ancestral', value: 'k_dpmpp_2s_ancestral' },
      { name: 'DPM++ 2M SDE', value: 'k_dpmpp_2m_sde' },
      { name: 'DPM++ 2M', value: 'k_dpmpp_2m' },
      { name: 'DPM++ SDE', value: 'k_dpmpp_sde' },
    ] },
  ],
  v3: [
    { label: 'Recommended', options: [
      { name: 'Euler', value: 'k_euler' },
      { name: 'Euler Ancestral', value: 'k_euler_ancestral' },
      { name: 'DPM++ 2S Ancestral', value: 'k_dpmpp_2s_ancestral' },
      { name: 'DPM++ 2M SDE', value: 'k_dpmpp_2m_sde' },
    ] },
    { label: 'Other', options: [
      { name: 'DPM++ 2M', value: 'k_dpmpp_2m' },
      { name: 'DPM++ SDE', value: 'k_dpmpp_sde' },
      { name: 'DDIM', value: 'ddim_v3' },
    ] },
  ],
};
SAMPLERS.furry3 = SAMPLERS.v3;

export const samplerGroups = (id) => SAMPLERS[familyOf(id)] || SAMPLERS.v5;
export const samplerName = (value) => {
  for (const g of Object.values(SAMPLERS)) for (const grp of g) for (const o of grp.options) if (o.value === value) return o.name;
  return value;
};

export const NOISE_SCHEDULES = ['native', 'karras', 'exponential', 'polyexponential'];
export function defaultSchedule(sampler) {
  switch (sampler) {
    case 'k_euler': case 'k_euler_ancestral': case 'k_dpmpp_sde':
    case 'k_dpmpp_2s_ancestral': case 'k_dpmpp_2m_sde': return 'karras';
    case 'k_dpm_2': case 'k_dpmpp_2m': return 'exponential';
    default: return 'native';
  }
}
export function schedulesFor(id) {
  const c = capsFor(id);
  if (!c.noiseSchedule) return [];
  return c.excludeNativeSchedule ? NOISE_SCHEDULES.filter((s) => s !== 'native') : NOISE_SCHEDULES.slice();
}

/* ----------------------------------------------------------------- resolutions */

export const RESOLUTION_CATEGORIES = [
  { id: 'normal', name: 'Normal' },
  { id: 'large', name: 'Large' },
  { id: 'wallpaper', name: 'Wallpaper' },
  { id: 'small', name: 'Small' },
  { id: 'custom', name: 'Custom' },
];

export const RESOLUTIONS = {
  normal: { portrait: [832, 1216], landscape: [1216, 832], square: [1024, 1024] },
  large: { portrait: [1024, 1536], landscape: [1536, 1024], square: [1472, 1472] },
  wallpaper: { portrait: [1088, 1920], landscape: [1920, 1088] },
  small: { portrait: [512, 768], landscape: [768, 512], square: [640, 640] },
};

export const ORIENTATIONS = [
  { id: 'landscape', name: 'Landscape' },
  { id: 'portrait', name: 'Portrait' },
  { id: 'square', name: 'Square' },
];

export function categoryForSize(w, h) {
  for (const [cat, sizes] of Object.entries(RESOLUTIONS)) {
    for (const [o, [sw, sh]] of Object.entries(sizes)) if (sw === w && sh === h) return { category: cat, orientation: o };
  }
  return { category: 'custom', orientation: h > w ? 'portrait' : (w > h ? 'landscape' : 'square') };
}

export const LIMITS = { minDim: 64, maxDim: 2048, maxSamples: 4, maxSamplesImg2Img: 8 };

export function validateSize(w, h, modelId) {
  const errs = [];
  const maxPixels = capsFor(modelId).maxPixels;
  if (!Number.isFinite(w) || !Number.isFinite(h)) errs.push('Invalid');
  if (w % 64 !== 0 || h % 64 !== 0) errs.push('Width and height must be multiples of 64');
  if (w < LIMITS.minDim || h < LIMITS.minDim) errs.push('Image is too small');
  if (w > LIMITS.maxDim || h > LIMITS.maxDim) errs.push('Image is too large');
  if (w * h > maxPixels) errs.push('These settings would take too long to generate.');
  return errs;
}

/* ------------------------------------------------------- precise reference types */

export const REFERENCE_TYPES = [
  { id: '', name: 'None' },
  { id: 'character', name: 'Character' },
  { id: 'style', name: 'Style' },
  { id: 'costume', name: 'Outfit' },
  { id: 'character&style', name: 'Character & Style' },
];

/* ------------------------------------------------------------------ anlas cost */

export function estimateCost({ width, height, steps, nSamples, refs = 0, vibes = 0 }) {
  const px = Math.max(1, width) * Math.max(1, height);
  const st = Math.max(1, steps);
  const n = Math.max(1, nSamples);
  let cost = Math.floor((px * st * n * 1.18) / 1048576);
  cost += refs * 5;
  if (vibes > 4) cost += (vibes - 4) * 2;
  return Math.max(1, cost);
}

export const TIERS = { 0: 'Free', 1: 'Paper', 2: 'Tablet', 3: 'Opus' };

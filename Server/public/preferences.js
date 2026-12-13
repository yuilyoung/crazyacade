import { normalizeBindings, validateBindings } from './controls.js';
import { ITEM_STYLES } from './cosmetics.js';
import { updateWardrobe } from './wardrobe.js';
import { PRACTICE_ITEMS } from './practice-items.js';

const STORAGE_KEY = 'popPop:playPreferences';
const choice = (value, choices, fallback) => choices.includes(value) ? value : fallback;
const catalogChoice = (value, catalog, fallback) => catalog.some(item => item.id === value) ? value : fallback;
const normalize = value => ({
  bindings: normalizeBindings(value?.bindings),
  graphicsStyle: choice(value?.graphicsStyle, ['2d', '3d'], '3d'),
  highContrast: value?.highContrast === true,
  leftHanded: value?.leftHanded === true,
  mobileOverview: value?.mobileOverview === true,
  quality: choice(value?.quality, ['auto', 'low', 'high'], 'auto'),
  fontScale: choice(value?.fontScale, [100, 115, 130], 100),
  effects: choice(value?.effects, ['full', 'calm', 'minimal'], 'full'),
  captions: value?.captions !== false,
  passGuide: value?.passGuide !== false,
  itemStyle: catalogChoice(value?.itemStyle, ITEM_STYLES, 'classic'),
  focus: value?.focus === true,
  movementMode: choice(value?.movementMode, ['continuous', 'step'], 'continuous'),
  touchControl: choice(value?.touchControl, ['arrows', 'stick'], 'arrows'),
  stickSpeed: choice(value?.stickSpeed, ['slow', 'normal', 'fast'], 'normal'),
  loadout: {
    ...updateWardrobe(null, value?.loadout ?? {}),
    practiceItemId: catalogChoice(value?.loadout?.practiceItemId, PRACTICE_ITEMS, 'none')
  }
});
function copy(value) {
  const loadout = { ...value.loadout };
  if (loadout.skinsByCharacter) loadout.skinsByCharacter = { ...loadout.skinsByCharacter };
  return { ...value, bindings:{...value.bindings}, loadout };
}

// Storage is optional: restricted/embedded browsers keep the same controls for this visit.
export function createPreferences(storage) {
  let value = normalize(null);
  try {
    if (storage === undefined) storage = globalThis.localStorage;
    value = normalize(JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null'));
  } catch { /* Keep defaults if storage is corrupt or unavailable. */ }
  function save(next) {
    value = next;
    try { storage?.setItem(STORAGE_KEY, JSON.stringify(value)); } catch { /* In-memory choices remain usable. */ }
    return copy(value);
  }
  return {
    get value() { return copy(value); },
    update(patch = {}) {
      if (Object.hasOwn(patch, 'bindings')) {
        const validation = validateBindings(patch.bindings);
        if (!validation.valid) throw new Error(validation.error);
      }
      const loadout = {...updateWardrobe(value.loadout, patch.loadout ?? {}),
        practiceItemId:patch.loadout?.practiceItemId ?? value.loadout.practiceItemId};
      return save(normalize({ ...value, ...patch, loadout }));
    },
    reset() { return save(normalize(null)); }
  };
}

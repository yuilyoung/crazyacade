import { CHARACTERS, SKINS, ORB_SKINS } from './cosmetics.js';

const characters = new Set(CHARACTERS.map(item => item.id));
const skins = new Set(SKINS.map(item => item.id));
const orbs = new Set(ORB_SKINS.map(item => item.id));

export function outfit({characterId, skinId, orbSkinId}) {
  return {characterId, skinId, orbSkinId};
}

export function skinFor(loadout, characterId) {
  if (!characters.has(characterId)) return 'classic';
  const skin = characterId === loadout?.characterId ? loadout.skinId : loadout?.skinsByCharacter?.[characterId];
  return skins.has(skin) ? skin : 'classic';
}

export function validWardrobe(value) {
  if (!value || !characters.has(value.characterId) || !skins.has(value.skinId) || !orbs.has(value.orbSkinId)) return false;
  if (Object.keys(value).some(key => !['characterId','skinId','orbSkinId','skinsByCharacter'].includes(key))) return false;
  if (!Object.hasOwn(value, 'skinsByCharacter')) return true;
  const map = value.skinsByCharacter;
  return map !== null && typeof map === 'object' && !Array.isArray(map) &&
    Object.entries(map).every(([character,skin]) => characters.has(character) && skins.has(skin)) &&
    (!Object.hasOwn(map, value.characterId) || map[value.characterId] === value.skinId);
}

// Flat records remember just the selected character. Classic is always the
// fallback, so an additional map is only needed to retain other outfits.
export function updateWardrobe(previous, patch = {}) {
  const characterId = characters.has(patch.characterId) ? patch.characterId :
    characters.has(previous?.characterId) ? previous.characterId : 'momo';
  const orbSkinId = orbs.has(patch.orbSkinId) ? patch.orbSkinId :
    orbs.has(previous?.orbSkinId) ? previous.orbSkinId : 'bubble';
  const choices = {};
  for (const id of characters) {
    const proposed = patch.skinsByCharacter?.[id];
    const skin = skins.has(proposed) ? proposed : skinFor(previous, id);
    if (skin !== 'classic') choices[id] = skin;
  }
  if (skins.has(patch.skinId)) {
    if (patch.skinId === 'classic') delete choices[characterId];
    else choices[characterId] = patch.skinId;
  }
  const record = {characterId, skinId:choices[characterId] ?? 'classic', orbSkinId};
  if (Object.keys(choices).some(id => id !== characterId)) record.skinsByCharacter = choices;
  return record;
}

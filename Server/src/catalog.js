import { CHARACTERS, SKINS, ORB_SKINS } from '../public/cosmetics.js';
import { FRIENDS } from '../public/friend-journal.js';
export { resolveMap, createLayout } from '../public/map-catalog.js';

// Accept identifiers only; cosmetic metadata never contributes combat stats.
const characters = new Set(CHARACTERS.map(character => character.id));
const skins = new Set(SKINS.map(skin => skin.id));
const orbSkins = new Set(ORB_SKINS.map(skin => skin.id));
const friends = new Set(FRIENDS.map(friend => friend.id));

export function resolveAppearance(characterId = 'momo', skinId = 'classic', orbSkinId = 'bubble', friendId) {
  if (!characters.has(characterId) || !skins.has(skinId) || !orbSkins.has(orbSkinId)) return null;
  if (friendId === undefined) return { characterId, skinId, orbSkinId };
  return friends.has(friendId) ? { characterId, skinId, orbSkinId, friendId } : null;
}

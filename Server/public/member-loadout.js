import { outfit, skinFor, updateWardrobe, validWardrobe } from './wardrobe.js';

function checkedLoadout(value) {
  if (!validWardrobe(value)) throw Error('Invalid member loadout');
  return updateWardrobe(null, value);
}

// Device preferences own the guest outfit. Member outfits are read from the account only.
export function createMemberLoadout({client, preferences, onChange}) {
  let member = null;
  const outstandingWrites = new Map();
  function selected() {
    const saved = member?.saved ?? preferences.value.loadout;
    const visible = member?.sent ? updateWardrobe(saved, member.sent) : saved;
    return updateWardrobe(visible, member?.edits ?? {});
  }

  function isCurrent(scope) {
    if (scope !== member) return false;
    const id = client.getSession()?.user.id ?? null;
    if (id === scope.id) return true;
    setMember(id);
    return false;
  }

  function write(scope) {
    if (!isCurrent(scope) || scope.saved === undefined || !scope.edits || scope.writing) return scope.writing;
    scope.writing = (async () => {
      try {
        while (scope.edits && isCurrent(scope)) {
          const edits = scope.edits;
          scope.sent = edits;
          scope.edits = null;
          const current = updateWardrobe(scope.saved ?? preferences.value.loadout, edits);
          scope.status = 'saving';
          onChange();
          const updates = {...(scope.saved === null ? current.skinsByCharacter : {}), ...edits.skinsByCharacter};
          // The active pair is already in the legacy fields. Only send explicit
          // edits for other characters, so another device's selections survive.
          delete updates[current.characterId];
          const payload = outfit(current);
          if (Object.keys(updates).length) payload.skinsByCharacter = updates;
          const {loadout} = await client.saveLoadout(payload);
          if (!isCurrent(scope)) return;
          scope.saved = checkedLoadout(loadout);
          scope.sent = null;
        }
        scope.status = 'saved';
      } catch {
        scope.edits = {...scope.sent, ...scope.edits,
          skinsByCharacter:{...scope.sent?.skinsByCharacter, ...scope.edits?.skinsByCharacter}};
        scope.sent = null;
        scope.status = 'save-error';
      } finally {
        if (outstandingWrites.get(scope.id) === scope.writing) outstandingWrites.delete(scope.id);
        scope.writing = null;
        if (isCurrent(scope)) onChange();
      }
    })();
    outstandingWrites.set(scope.id, scope.writing);
    return scope.writing;
  }

  function read(scope) {
    scope.status = 'loading';
    onChange();
    scope.reading = (async () => {
      try {
        // A fast sign-out/sign-in of the same account should observe its last sent update.
        const previous = outstandingWrites.get(scope.id);
        if (previous) await previous;
        if (!isCurrent(scope)) return;
        const {loadout} = await client.getLoadout();
        if (!isCurrent(scope)) return;
        scope.saved = loadout === null ? null : checkedLoadout(loadout);
        scope.status = scope.saved ? 'saved' : 'new';
      } catch {
        scope.status = 'read-error';
      } finally {
        scope.reading = null;
        if (isCurrent(scope)) {
          onChange();
          if (scope.edits && scope.saved !== undefined) void write(scope);
        }
      }
    })();
    return scope.reading;
  }

  function setMember(id) {
    if (id === (member?.id ?? null)) return member?.reading;
    if (!id) { member = null; onChange(); return; }
    member = {id, saved: undefined, sent: null, edits: null, reading: null, writing: null};
    return read(member);
  }

  function equip(patch) {
    if (!member) { preferences.update({loadout:patch}); onChange(); return; }
    const edits = {...member.edits};
    if (patch.characterId) edits.characterId = patch.characterId;
    if (patch.orbSkinId) edits.orbSkinId = patch.orbSkinId;
    if (patch.skinsByCharacter || patch.skinId) {
      // Resolve a skin click against the visibly selected character, including
      // clicks made before an account read or an earlier write finishes.
      const target = patch.characterId ?? selected().characterId;
      edits.skinsByCharacter = {...edits.skinsByCharacter, ...patch.skinsByCharacter};
      if (patch.skinId) {
        edits.characterId = target;
        edits.skinsByCharacter[target] = patch.skinId;
      }
    }
    member.edits = edits;
    onChange();
    return write(member);
  }

  return {
    setMember, equip,
    get appearance() { return outfit(selected()); },
    skinFor(characterId) { return skinFor(selected(), characterId); },
    get status() { return member?.status ?? 'guest'; },
    saveCurrent() { return equip(selected()); },
    async retry() {
      if (!member) return;
      const scope = member;
      if (scope.status === 'read-error') await read(scope);
      else if (scope.status === 'save-error') await write(scope);
      await scope.writing;
    }
  };
}

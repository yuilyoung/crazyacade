import test from 'node:test';
import assert from 'node:assert/strict';
import { createFriendCard, mountFriendCard } from '../public/friend-card.js';

function journal(has, bonded) {
  return { has: () => has, bonded: () => bonded, email: 'someone@private.example', room: 'private' };
}

test('only discovered catalog friends have cards and only an earned bond stamps one', () => {
  assert.equal(createFriendCard(journal(false, true), 'mist-otter'), null);
  assert.equal(createFriendCard(journal(true, true), '__proto__'), null);
  for (const id of ['mist-otter', 'sprout-snail', 'star-ray']) {
    const basic = createFriendCard(journal(true, false), id);
    const bonded = createFriendCard(journal(true, true), id);
    assert.deepEqual(Object.keys(basic).sort(), ['bonded', 'description', 'id', 'label', 'species']);
    assert.equal(basic.bonded, false);
    assert.deepEqual(bonded, { ...basic, bonded: true });
    assert.ok(basic.label && basic.species && basic.description);
  }
});

function cardHost() {
  const downloads = [];
  class Element {
    constructor(tagName) {
      this.tagName = tagName;
      this.children = [];
      this.actions = {};
      this.dataset = {};
    }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; }
    addEventListener(name, fn) { this.actions[name] = fn; }
    setAttribute(key, value) { this[key] = value; }
    removeAttribute(key) { delete this[key]; }
    remove() {}
    click() {
      if (this.download) downloads.push(this.download);
      return this.actions.click?.();
    }
  }
  const host = new Element('div');
  host.ownerDocument = { createElement: tag => new Element(tag) };
  return { host, downloads, button: () => host.children.find(node => node.id === 'friend-card-save') };
}

test('changing the selected friend during PNG encoding cannot deliver the previous card', async () => {
  const { host, downloads, button } = cardHost();
  let selected = 'mist-otter', finish;
  const instance = mountFriendCard(host, { journal: journal(true, false), getSelected: () => selected,
    createPng: () => new Promise(resolve => { finish = resolve; }) });
  const saving = button().click();
  selected = 'star-ray';
  instance.refresh();
  finish(new Blob(['obsolete'], { type: 'image/png' }));
  await saving;
  assert.deepEqual(downloads, []);
  assert.equal(button().disabled, false);
  assert.equal(button().dataset.friendId, 'star-ray');
  instance.destroy();
});

test('a failed export allows another attempt and the opening link expires when the view is disposed', async () => {
  const { host, downloads, button } = cardHost();
  let failed = false;
  const instance = mountFriendCard(host, { journal: journal(true, true), getSelected: () => 'star-ray',
    async createPng() {
      if (!failed) { failed = true; throw new Error('Render failed'); }
      return new Blob(['card'], { type: 'image/png' });
    } });
  await button().click();
  assert.deepEqual(downloads, []);
  assert.equal(button().disabled, false);
  await button().click();
  assert.deepEqual(downloads, ['friends-star-ray-bonded.png']);
  const link = host.children.find(node => node.tagName === 'a' && !node.download);
  const url = link.href;
  assert.equal(await (await fetch(url)).text(), 'card');
  instance.destroy();
  await assert.rejects(fetch(url));
});

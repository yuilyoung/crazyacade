"""Earn, befriend and walk a collectible through the browser's public controls."""
import base64
import json
import time

from playwright.async_api import expect


FRIENDS = ('mist-otter', 'sprout-snail', 'star-ray')
OTTER = FRIENDS[0]
HALL = '#screen-friends'
ATLAS_OBSERVER = """() => {
  const original = CanvasRenderingContext2D.prototype.drawImage;
  const counts = [0, 0, 0];
  Object.defineProperty(window, 'observedFriendDraws', {value: counts});
  const portraits = new Set();
  Object.defineProperty(window, 'observedFriendPortraits', {value: portraits});
  CanvasRenderingContext2D.prototype.drawImage = function(image, ...args) {
    const result = original.call(this, image, ...args);
    if (this.canvas.id === 'friend-portrait' && image.currentSrc?.endsWith('/assets/friends/portraits.webp')
        && args.length === 8) portraits.add(Math.floor(args[1] / args[3]));
    if (this.canvas.id === 'arena' && image.currentSrc?.endsWith('/assets/friends/poses.webp')
        && args.length === 8) {
      const row = Math.floor(args[1] / args[3]);
      if (row >= 0 && row < counts.length) counts[row]++;
    }
    return result;
  };
}"""


def specimen(page, friend_id):
    return page.locator(f'{HALL} [data-friend-select="{friend_id}"]')


async def hall(page, shell):
    await page.locator('#screen-lobby [data-screen="friends"]').first.click()
    await shell.screen(page, 'friends')


async def lobby(page, shell):
    await page.locator(f'{HALL} [data-screen="lobby"]').first.click()
    await shell.screen(page, 'lobby')


async def leave(page, shell):
    await shell.click_match_control(page, '#leave-button')
    await shell.screen(page, 'lobby')


async def open_fresh(page, base, shell):
    await page.goto(base, wait_until='domcontentloaded')
    await shell.open_lobby(page)
    await hall(page, shell)


async def check_earned_in_lobby(page, ids):
    await page.locator('#screen-lobby [data-screen="friends"]').first.click()
    for friend_id in ids:
        await expect(specimen(page, friend_id)).to_have_attribute('data-state', 'discovered')
    await page.locator(f'{HALL} [data-screen="lobby"]').first.click()
    await expect(page.locator('#screen-lobby')).to_be_visible()


async def verify_portrait(page, contrast=False):
    await page.wait_for_function('row => observedFriendPortraits.has(row)', arg=3 if contrast else 0)
    size = await page.locator('#friend-portrait').evaluate("""el => {
      const portrait = el.getBoundingClientRect(), area = el.parentElement.getBoundingClientRect();
      return {width: portrait.width, height: portrait.height, fits: portrait.top >= area.top - 1
          && portrait.bottom <= area.bottom + 1 && portrait.left >= area.left - 1 && portrait.right <= area.right + 1};
    }""")
    assert size['fits'] and min(size['width'], size['height']) >= 100, f'Clipped friend portrait: {size}'


async def discover_otter_in_practice(page, observed, shell, touch=False):
    await lobby(page, shell)
    await page.locator('#quick-practice').click()
    await shell.screen(page, 'battle')
    await shell.until(lambda: observed.state.get('practice') and observed.me()
                      and observed.state.get('phase') == 'playing', 'AI practice ready')
    assert observed.me()['bombsPlaced'] == 0
    if touch:
        await page.locator('.touch-controls [data-action="place_orb"]').tap()
    else:
        await page.locator('#arena').focus()
        await page.keyboard.press('Space')
    await shell.until(lambda: observed.me().get('bombsPlaced') == 1
                      and any(orb.get('ownerId') == observed.player_id for orb in observed.state['orbs']),
                      'server confirms the player placed a water bomb')
    await leave(page, shell)
    await hall(page, shell)
    await expect(specimen(page, OTTER)).to_have_attribute('data-state', 'discovered')
    await specimen(page, OTTER).click()
    for friend_id in FRIENDS[1:]:
        await expect(specimen(page, friend_id)).to_have_attribute('data-state', 'locked')


async def download_card(page, bonded):
    async with page.expect_download() as download_event:
        await page.locator('#friend-card-save').click()
    download = await download_event.value
    expected = f'friends-{OTTER}{"-bonded" if bonded else ""}.png'
    assert download.suggested_filename == expected, download.suggested_filename
    assert await download.failure() is None
    data = (await download.path()).read_bytes()
    assert data.startswith(b'\x89PNG\r\n\x1a\n')
    return base64.b64encode(data).decode('ascii')


async def check_card_pixels(page, discovered_card, bonded_card):
    # Decode the two actual downloads. Compression or metadata differences alone
    # cannot satisfy this check. Node's CI does not need an extra image library.
    return await page.evaluate("""async ([before, after]) => {
      async function pixels(png) {
        const data = Uint8Array.from(atob(png), character => character.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([data], {type:'image/png'}));
        if (bitmap.width !== 800 || bitmap.height !== 1000)
          throw new Error('Unexpected friend card dimensions');
        const ctx = new OffscreenCanvas(800, 1000).getContext('2d');
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        return ctx.getImageData(580, 790, 150, 150).data;
      }
      const [first, second] = await Promise.all([pixels(before), pixels(after)]);
      let changed = 0;
      for (let i = 0; i < first.length; i += 4) {
        if (first[i] !== second[i] || first[i+1] !== second[i+1] || first[i+2] !== second[i+2]) changed++;
      }
      return changed;
    }""", [discovered_card, bonded_card])


async def bond(page):
    panel = page.locator('#friend-play-panel')
    await page.locator('#friend-play-start').focus()
    await page.keyboard.press('Enter')
    await expect(panel).to_have_attribute('data-phase', 'preview')
    cues = await page.locator('#friend-play-clues [data-cue]').evaluate_all(
        '(els) => els.map(el => el.dataset.cue)')
    assert len(cues) == 3 and all(cue in ('tap', 'circle', 'wave') for cue in cues), cues
    await page.locator('#friend-play-recall').click()
    await expect(panel).to_have_attribute('data-phase', 'recall')
    wrong = next(cue for cue in ('tap', 'circle', 'wave') if cue != cues[0])
    await page.locator(f'[data-friend-signal="{wrong}"]').click()
    await expect(panel).to_have_attribute('data-phase', 'mistake')
    await expect(specimen(page, OTTER)).to_have_attribute('data-state', 'discovered')
    await page.locator('#friend-play-retry').click()
    await expect(panel).to_have_attribute('data-phase', 'recall')
    for cue in cues:
        await page.locator(f'[data-friend-signal="{cue}"]').focus()
        await page.keyboard.press('Enter')
    await expect(panel).to_have_attribute('data-phase', 'success')
    await expect(specimen(page, OTTER)).to_have_attribute('data-state', 'bonded')
    return cues


async def join_duel(page, room):
    await page.locator('#quick-friends').click()
    await page.locator('#mode').select_option('duel')
    await page.locator('#room-id').fill(room)
    await page.locator('#join-button').click()


async def peer_walk(browser, base, shell, owner, observed, evidence):
    context = await browser.new_context(viewport={'width': 1440, 'height': 900})
    await context.add_init_script(script=f'({ATLAS_OBSERVER})()')
    try:
        peer = await context.new_page()
        peer_state = shell.PublicState(peer)
        await peer.goto(base)
        await shell.open_lobby(peer)
        room = f'friends-{time.time_ns()}'
        await join_duel(owner, room)
        await shell.screen(owner, 'waiting')
        await join_duel(peer, room)
        for page, state in ((owner, observed), (peer, peer_state)):
            await shell.screen(page, 'battle')
            await shell.until(lambda: state.state.get('roomId') == room and state.state.get('phase') == 'playing',
                              'two guests in the same duel')
        for state in (observed, peer_state):
            players = state.state['players']
            assert len(players) == 2 and all(not player['isBot'] for player in players)
            assert [p['id'] for p in players if p.get('friendId') == OTTER] == [observed.player_id]
            assert all(not p.get('friendId') for p in players if p['id'] != observed.player_id)
        for page in (owner, peer):
            await page.wait_for_function('observedFriendDraws[0] >= 2')
        await peer.screenshot(path=str(evidence.directory / 'friend-walk-peer.jpg'), type='jpeg', quality=86)
        await leave(owner, shell)
        assert not peer_state.errors, peer_state.errors
    finally:
        await context.close()


async def verify_mobile(browser, base, shell, evidence):
    context = await browser.new_context(viewport={'width': 390, 'height': 844}, screen={'width': 390, 'height': 844},
                                        is_mobile=True, device_scale_factor=1, has_touch=True,
                                        reduced_motion='reduce', locale='ko-KR')
    await context.add_init_script(script=f'({ATLAS_OBSERVER})()')
    try:
        page = await context.new_page()
        observed = shell.PublicState(page)
        await open_fresh(page, base, shell)
        await discover_otter_in_practice(page, observed, shell, touch=True)
        await page.locator('#settings-open').tap()
        await page.locator('#contrast-toggle').tap()
        await page.locator('#settings-close').tap()
        await expect(page.locator('body')).to_have_attribute('data-high-contrast', 'true')
        assert await page.evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches")
        await verify_portrait(page, contrast=True)
        await specimen(page, OTTER).scroll_into_view_if_needed()
        await page.screenshot(path=str(evidence.directory / 'friend-journal-mobile.jpg'), type='jpeg', quality=88)
        await page.locator('#friend-play-start').tap()
        await expect(page.locator('#friend-play-panel')).to_have_attribute('data-phase', 'preview')
        await expect(page.locator('#friend-play-clues [data-cue]')).to_have_count(3)
        await page.locator('#friend-play-recall').tap()
        await expect(page.locator('#friend-play-panel')).to_have_attribute('data-phase', 'recall')
        await page.locator('#friend-play-review').tap()
        await expect(page.locator('#friend-play-panel')).to_have_attribute('data-phase', 'preview')
        assert await page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        await page.screenshot(path=str(evidence.directory / 'friend-greeting-mobile.jpg'), type='jpeg', quality=88)
        assert not observed.errors, observed.errors
    finally:
        await context.close()


async def verify_friend_journal(browser, base, shell, evidence):
    context = await browser.new_context(viewport={'width': 1440, 'height': 900}, locale='ko-KR',
                                        accept_downloads=True)
    await context.add_init_script(script=f'({ATLAS_OBSERVER})()')
    try:
        page = await context.new_page()
        page.set_default_timeout(8000)
        observed = shell.PublicState(page)
        await open_fresh(page, base, shell)
        hints = []
        for friend_id in FRIENDS:
            button = specimen(page, friend_id)
            await expect(button).to_have_attribute('data-state', 'locked')
            await button.click()
            hints.append((await page.locator('#friend-specimen-hint').inner_text()).strip())
            for selector in ('#friend-walk-toggle', '#friend-play-start', '#friend-card-save'):
                action = page.locator(selector)
                assert not await action.is_visible() or await action.is_disabled(), selector
        assert all(hints) and len(set(hints)) == 3, hints
        await discover_otter_in_practice(page, observed, shell)
        await verify_portrait(page)
        original = await download_card(page, bonded=False)
        cues = await bond(page)
        bonded = await download_card(page, bonded=True)
        changed_pixels = await check_card_pixels(page, original, bonded)
        assert changed_pixels > 500, f'Bond did not visibly alter the saved card: {changed_pixels}'
        (evidence.directory / 'friend-keepsake-bonded.png').write_bytes(base64.b64decode(bonded))
        walk = page.locator('#friend-walk-toggle')
        await walk.click()
        await expect(walk).to_have_attribute('aria-pressed', 'true')
        await page.screenshot(path=str(evidence.directory / 'friend-journal-desktop.jpg'), type='jpeg', quality=88)
        await page.reload(wait_until='domcontentloaded')
        await shell.open_lobby(page)
        await hall(page, shell)
        await specimen(page, OTTER).click()
        await expect(specimen(page, OTTER)).to_have_attribute('data-state', 'bonded')
        await expect(walk).to_have_attribute('aria-pressed', 'true')
        await lobby(page, shell)
        await peer_walk(browser, base, shell, page, observed, evidence)
        await hall(page, shell)
        await specimen(page, OTTER).click()
        await walk.click()
        await expect(walk).to_have_attribute('aria-pressed', 'false')
        await lobby(page, shell)
        await page.locator('#quick-practice').click()
        await shell.until(lambda: observed.state.get('practice') and observed.state.get('phase') == 'playing',
                          'ordinary practice after removing the friend')
        assert not observed.me().get('friendId'), observed.me()
        before = await page.evaluate('observedFriendDraws.slice()')
        start_tick = observed.state['tick']
        await shell.until(lambda: observed.state.get('tick', 0) >= start_tick + 3, 'unequipped battle frames')
        assert await page.evaluate('observedFriendDraws.slice()') == before
        assert not observed.errors, observed.errors
        await verify_mobile(browser, base, shell, evidence)
        result = {'lockedHints': hints, 'ownBombConfirmed': True, 'cues': cues, 'wrongCueRetry': True,
                  'persistedBondAndWalk': True, 'ownerAndPeerDrewFriend': True, 'stowedInMatch': True,
                  'cardDimensions': [800, 1000], 'changedStampPixels': changed_pixels,
                  'mobile': {'viewport': [390, 844], 'touch': True, 'reducedMotion': True, 'highContrast': True}}
        (evidence.directory / 'friend-journal.json').write_text(json.dumps(result, indent=2, ensure_ascii=False) + '\n')
        return result
    finally:
        await context.close()

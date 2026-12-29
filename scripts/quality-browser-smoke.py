"""Exercise the skin shop, keyboard input, reload recovery and ranked queue rejection in real browsers.

Run: python3 scripts/quality-browser-smoke.py --browser all
Requires Python Playwright, installed browser engines, and Server dependencies.
Starts isolated guest servers for two-player duels and a capacity-limited queue.
Only public protocol messages are observed; game state and clocks are unchanged.
Evidence is retained on both success and failure. Missing engines fail the gate.
"""
import argparse
import asyncio
from contextlib import AsyncExitStack
from importlib.metadata import version as distribution_version
import importlib.util
import json
import os
import runpy
from pathlib import Path
import shutil
import traceback
import time

from playwright.async_api import async_playwright


SPEC = importlib.util.spec_from_file_location('quality_game_shell', Path(__file__).with_name('game-shell-smoke.py'))
shell = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(shell)
ENGINES = ('chromium', 'firefox', 'webkit')


async def portrait_pixels(canvas):
    """Compare actual canvas artwork within one browser, without platform-specific golden images."""
    return await canvas.evaluate("""canvas => {
        const image = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
        const pixels = new Uint32Array(image.data.buffer);
        if (!pixels.some(pixel => pixel !== pixels[0])) throw new Error('Blank portrait canvas');
        return canvas.toDataURL();
    }""")


async def count_arena_paints(page):
    """Count terrain draws on the visible arena over four animation frames."""
    return await page.locator('#arena').evaluate("""async canvas => {
        const context = canvas.getContext('2d');
        const drawImage = context.drawImage;
        let paints = 0;
        context.drawImage = function (source, ...args) {
            if (source instanceof HTMLCanvasElement) paints++;
            return drawImage.call(this, source, ...args);
        };
        try {
            for (let frame = 0; frame < 4; frame++) await new Promise(requestAnimationFrame);
            return paints;
        } finally {
            delete context.drawImage;
        }
    }""")


async def click_desktop_title_start(page):
    await shell.screen(page, 'title')
    # The desktop start button is already on screen. On a fresh WebKit page the
    # locator's native scroll can stall before it dispatches the first click.
    point = await page.wait_for_function("""() => {
        const button = document.querySelector('#screen-title .shell-title-actions [data-screen="lobby"]');
        if (!button?.matches(':enabled') || button.closest('[hidden], [inert]')) return false;
        const rect = button.getBoundingClientRect();
        const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
        if (!rect.width || !rect.height || x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
        return button.contains(document.elementFromPoint(x, y)) && { x, y };
    }""", timeout=8000)
    center = await point.json_value()
    await page.mouse.click(center['x'], center['y'])
    await shell.screen(page, 'lobby')


async def cat_shop_to_practice(browser, base, evidence):
    page = await browser.new_page(viewport={'width': 1280, 'height': 800}, reduced_motion='reduce')
    page.set_default_timeout(8000)
    observed = shell.PublicState(page)
    try:
        await page.goto(base)
        await shell.screen(page, 'title')
        assert await count_arena_paints(page) == 0, 'Title redraws the hidden arena'
        await click_desktop_title_start(page)
        assert await count_arena_paints(page) == 0, 'Lobby redraws the hidden arena'
        shop_entry = page.locator('#screen-lobby button[data-screen="shop"]')
        assert await shop_entry.is_visible(), 'Missing item shop entry on the lobby screen'
        await shop_entry.click()
        await shell.screen(page, 'shop')
        assert await count_arena_paints(page) == 0, 'Shop redraws the hidden arena'
        preview, equip = page.locator('#shop-preview'), page.locator('#shop-equip')
        assert await preview.is_visible(), 'The shop portrait is hidden'
        selected = page.locator('#join-form input[name="skinId"]:checked')
        classic = page.locator('[data-shop-skin="classic"]')
        await classic.click()
        assert await selected.input_value() == 'classic' and await equip.is_disabled()
        portraits = {await portrait_pixels(preview)}
        thumbnails = {await portrait_pixels(classic.locator('canvas'))}
        loadouts = {await portrait_pixels(page.locator('#appearance-preview'))}
        previous = 'classic'
        for skin_id, name in [('tabby', '치즈태비'), ('tuxedo', '턱시도 고양이'), ('cat', '삼색 고양이')]:
            card = page.locator(f'[data-shop-skin="{skin_id}"]')
            await card.click()
            assert await card.get_attribute('aria-pressed') == 'true', f'{name} is not selected for preview'
            assert await page.locator('#shop-name').text_content() == name
            assert await selected.input_value() == previous and await equip.is_enabled(), f'Preview equipped {name}'
            portrait = await portrait_pixels(preview)
            canvas = card.locator('canvas')
            assert await canvas.is_visible(), f'Missing shop thumbnail for {name}'
            thumbnail = await portrait_pixels(canvas)
            assert portrait not in portraits and thumbnail not in thumbnails, f'Duplicate shop artwork for {name}'
            portraits.add(portrait)
            thumbnails.add(thumbnail)

            await equip.click()
            assert await selected.input_value() == skin_id, f'Join form did not equip {name}'
            assert await equip.is_disabled() and await card.get_attribute('data-equipped') == 'true'
            loadout = await portrait_pixels(page.locator('#appearance-preview'))
            assert loadout not in loadouts, f'Loadout portrait did not change to {name}'
            loadouts.add(loadout)
            previous = skin_id

        # The shop previews the selected character. Equip by keyboard and verify
        # the live announcement and both outfits through the public loadout UI.
        cast = page.locator('.shell-nav [data-screen="loadout"]')
        shop = page.locator('#screen-loadout .shop-loadout-link')
        await cast.click()
        await page.locator('[name="characterId"][value="nori"]').check()
        assert await selected.input_value() == 'classic', 'Nori inherited Momo’s equipped calico'
        await shop.click()
        assert await page.locator('#shop-target').inner_text() == '노리'
        await page.locator('[data-shop-skin="tabby"]').click()
        await equip.focus()
        await page.keyboard.press('Enter')
        assert await selected.input_value() == 'tabby'
        assert '노리에게 치즈태비 장착 완료' in await page.locator('.shop-details > [role="status"]').inner_text()
        await cast.click()
        await page.locator('[name="characterId"][value="momo"]').check()
        assert await selected.input_value() == 'cat', 'Equipping Nori replaced Momo’s calico'
        await shop.click()
        assert await page.locator('#shop-target').inner_text() == '모모'
        assert await page.locator('[data-shop-skin="cat"]').get_attribute('data-equipped') == 'true'

        turn, walk = page.locator('#shop-turn'), page.locator('#shop-walk')
        front = await portrait_pixels(preview)
        await turn.click()
        assert '오른쪽' in await preview.get_attribute('aria-label')
        side = await portrait_pixels(preview)
        assert side != front and await walk.text_content() == '한 걸음 보기'
        await walk.click()
        assert side != await portrait_pixels(preview), 'Stepping the fitting preview should change the pose'
        await page.emulate_media(reduced_motion='no-preference')
        await page.wait_for_function("document.querySelector('#shop-walk').textContent === '걷기 재생'")
        await walk.click()
        assert await walk.get_attribute('aria-pressed') == 'true'
        await walk.click()
        assert await walk.get_attribute('aria-pressed') == 'false'
        await page.emulate_media(reduced_motion='reduce')
        await page.locator('[data-shop-category="orb"]').click()
        assert not await turn.is_visible()
        orb_select = page.locator('#orb-skin')
        orb_cards = page.locator('[data-shop-orb]')
        assert await orb_cards.count() == await orb_select.locator('option').count() == 8
        orb_art = set()
        for card in await orb_cards.all():
            await card.click()
            art = await portrait_pixels(preview)
            assert art not in orb_art, 'Orb skins must have distinct painted previews'
            orb_art.add(art)
            assert await orb_select.input_value() == 'bubble', 'Browsing changed the equipped orb'
        await page.locator('[data-shop-orb="saturn"]').click()
        await equip.focus()
        await page.keyboard.press('Enter')
        assert await orb_select.input_value() == 'saturn' and await equip.is_disabled()
        await page.locator('[data-shop-orb="camera"]').click()
        assert await orb_select.input_value() == 'saturn'
        await shell.capture_layout(page, evidence, 'orb-shop-desktop')
        await page.locator('[data-shop-orb="moon-jelly"]').click()
        assert await page.locator('#shop-name').text_content() == '달빛 해파리'
        await equip.click()
        assert await orb_select.input_value() == 'moon-jelly' and await equip.is_disabled()
        await shell.capture_layout(page, evidence, 'moon-jelly-shop')
        await page.locator('[data-shop-orb="camera"]').click()
        await page.set_viewport_size({'width': 390, 'height': 844})
        await page.locator('[data-shop-category="skin"]').click()
        wave_item = page.locator('#shop-practice-items input[name="practiceItemId"][value="wave"]')
        assert await wave_item.count() == 1, 'Missing wave starter item in the shop'
        await page.get_by_role('button', name='연습 아이템', exact=False).click()
        assert await page.locator('#shop-practice-items fieldset').evaluate('node => node === document.activeElement')
        starter_icons = page.locator('#shop-practice-items label img')
        assert await starter_icons.count() == 6, 'Expected original artwork on all six solo starter cards'
        for icon in await starter_icons.all():
            assert await icon.is_visible()
            assert await icon.evaluate('''async image => {
                await image.decode();
                const id = image.closest('label').querySelector('input').value;
                return image.naturalWidth > 0 && image.alt === '' &&
                    new URL(image.currentSrc).pathname === '/assets/items/' + id + '.webp';
            }'''), 'Each card must show the matching original item'

        await page.locator('#settings-open').click()
        await page.locator('#item-style').select_option('garden')
        field_icons = page.locator('#shop-practice-items canvas:visible')
        assert await field_icons.count() == 6 and await page.locator('#shop-practice-items img:visible').count() == 0
        lobby_cat = page.locator('.shop-lobby-cats canvas').first
        normal_lobby_cat = await portrait_pixels(lobby_cat)
        await page.locator('#contrast-toggle').click()
        assert await portrait_pixels(lobby_cat) != normal_lobby_cat, 'The lobby portrait should update in high contrast'
        await page.locator('#item-style').select_option('classic')
        assert await field_icons.count() == 6, 'High contrast preserves the alternate symbols'
        await page.locator('#contrast-toggle').click()
        await page.locator('#settings-close').click()
        assert await page.locator('#shop-practice-items img:visible').count() == 6
        await wave_item.check()
        await shell.capture_layout(page, evidence, 'cat-shop-phone-equipment')
        await classic.click()
        assert await selected.input_value() == 'cat' and await equip.is_enabled()
        await page.reload()
        await shell.open_lobby(page)
        assert await selected.input_value() == 'cat', 'Reload lost the equipped calico after previewing classic'
        assert await orb_select.input_value() == 'moon-jelly', 'Reload lost the equipped orb after previewing a different orb'
        await page.locator('#screen-lobby [data-screen="loadout"]').click()
        await page.locator('[name="characterId"][value="nori"]').check()
        assert await selected.input_value() == 'tabby', 'Reload lost the inactive character’s tabby'
        await page.locator('[name="characterId"][value="momo"]').check()
        assert await selected.input_value() == 'cat'
        await shop.click()
        await shell.screen(page, 'shop')
        assert await wave_item.is_checked(), 'Reload lost the wave starter item'
        await shell.capture_layout(page, evidence, 'cat-shop-phone')
        await page.set_viewport_size({'width': 1280, 'height': 800})
        await shell.capture_layout(page, evidence, 'cat-shop-desktop')
        await page.locator('[data-shop-skin="cat"]').click()
        assert await equip.is_disabled(), 'Reload lost the shop equipped state'
        await page.locator('#screen-shop button[data-screen="lobby"]').click()
        await shell.screen(page, 'lobby')
        await page.locator('#quick-practice').click()
        await shell.until(lambda: observed.state.get('practice') and observed.state.get('phase') == 'playing'
                          and observed.me(), 'practice state for the shop player')
        await shell.screen(page, 'battle')
        assert await count_arena_paints(page) > 0, 'Practice stopped drawing the visible arena'
        first_state = next(message for message in observed.messages if message.get('type') == 'state')
        player = next(player for player in first_state['players'] if player['id'] == observed.player_id)
        assert player['skinId'] == 'cat', 'Server did not use the equipped calico'
        assert player['range'] == 4, 'The wave starter item did not increase the initial practice range'
        assert player['orbSkinId'] == 'moon-jelly'
        await page.locator('#arena').focus()
        await page.keyboard.press('Space')
        await shell.until(lambda: any(orb['orbSkinId'] == 'moon-jelly' and orb['range'] == 4
                                      for orb in observed.state.get('orbs', [])), 'equipped orb placed in gameplay')
        await page.locator('#leave-button').click()
        await shell.screen(page, 'lobby')
        assert await count_arena_paints(page) == 0, 'Leaving practice kept drawing the hidden arena'
        assert not observed.errors, observed.errors
        evidence.result('cat-shop-to-practice', 'passed', equipped=['tabby', 'tuxedo', 'cat'],
                        practiceSkin=player['skinId'], practiceOrb=player['orbSkinId'], startingRange=player['range'])
    except Exception as error:
        evidence.result('cat-shop-to-practice', 'failed', error=str(error), traceback=traceback.format_exc())
        await evidence.capture(page, 'cat-shop-FAILURE')
        raise
    finally:
        await page.close()


async def practice_after_full_queue(browser, base, evidence):
    """A rejected ranked search releases the connection slot needed to start practice."""
    pages = []

    async def start_ranked_search():
        page = await browser.new_page()
        pages.append(page)
        page.set_default_timeout(8000)
        observed = shell.PublicState(page)
        await page.goto(base)
        await shell.open_lobby(page)
        await page.locator('#quick-friends').click()
        await page.locator('#rankedButton').click()
        return page, observed

    try:
        _, waiting = await start_ranked_search()
        await shell.until(lambda: any(m.get('status') == 'searching' for m in waiting.messages), 'first ranked ticket')
        page, observed = await start_ranked_search()
        await shell.until(lambda: any(m.get('code') == 'queue_full' for m in observed.messages), 'full ranked queue')
        await shell.screen(page, 'lobby')
        await page.locator('#quick-practice').click()
        await shell.until(lambda: observed.state.get('practice') and observed.state.get('phase') == 'playing',
                          'practice after ranked queue rejection')
        await shell.screen(page, 'battle')
        assert not observed.errors, observed.errors
        evidence.result('practice-after-full-queue', 'passed')
    except Exception as error:
        evidence.result('practice-after-full-queue', 'failed', error=str(error))
        raise
    finally:
        for page in pages:
            await page.close()


async def practice_with_pending_invite(browser, base, evidence):
    """Recover the current match first, then explicitly accept a different invite."""
    scenario = 'practice-with-pending-invite'
    phone = dict(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True)
    host, guest = await browser.new_page(**phone), await browser.new_page(**phone)
    first, second = shell.PublicState(host), shell.PublicState(guest)
    try:
        await host.goto(base)
        await host.tap('#screen-title [data-play=friends]')
        await host.fill('#room-id', 'friend-arena')
        await host.select_option('#mode', 'duel')
        await host.locator('input[name=mapId][value=harbor]').check()
        await host.locator('#item-mode').uncheck()
        await host.tap('#join-button')
        await shell.screen(host, 'waiting')
        await host.tap('#invite-button')
        link = await host.input_value('#invite-url')

        await guest.goto(base)
        await guest.tap('#screen-title [data-play=practice]')
        await shell.screen(guest, 'battle')
        practice = second.state['matchId'], second.player_id

        # Keep config pending until this unauthenticated practice resumes.
        # Release before the normal 5s timeout even on the broken path.
        resumed = asyncio.Event()
        order = []

        async def hold_config(route):
            try:
                await asyncio.wait_for(resumed.wait(), timeout=3)
            except asyncio.TimeoutError:
                pass
            order.append('config')
            await route.continue_()

        await guest.route('**/api/config', hold_config, times=1)
        async with guest.expect_response(base + '/api/config') as response:
            await guest.goto(link, wait_until='domcontentloaded')
            await shell.screen(guest, 'battle')
            order.append('practice')
            resumed.set()
        assert (await response.value).ok
        assert second.state['practice'] and (second.state['matchId'], second.player_id) == practice
        assert first.state['phase'] == 'waiting'
        await shell.click_match_control(guest, '#leave-button', touch=True)
        await shell.screen(guest, 'lobby')
        await guest.tap('#quick-friends')
        await shell.screen(guest, 'maps')
        await evidence.capture(guest, 'pending-invite')
        selection = (await guest.input_value('#room-id'), await guest.input_value('#mode'),
                     await guest.input_value('input[name=mapId]:checked'), await guest.is_checked('#item-mode'))
        assert (selection, order) == ((first.state['roomId'], 'duel', 'harbor', False),
                                      ['practice', 'config']), (selection, order)
        await guest.tap('#join-button')
        await shell.screen(guest, 'battle')
        await shell.screen(host, 'battle')
        assert first.state['matchId'] == second.state['matchId'] != practice[0]
        assert len(second.state['players']) == 2 and not any(p['isBot'] for p in second.state['players'])
        await guest.tap('[data-action=place_orb]')
        await shell.until(lambda: second.me().get('bombsPlaced') == 1 and any(
            p['id'] == second.player_id and p['bombsPlaced'] == 1 for p in first.state['players']),
            'both players see the invited player place one bomb')
        assert not first.errors and not second.errors, [first.errors, second.errors]
        await evidence.capture(guest, 'invited-duel')
        evidence.result(scenario, 'passed', order=order, samePractice=True, sameDuel=True, sharedBomb=True)
    except Exception as error:
        evidence.result(scenario, 'failed', error=str(error), traceback=traceback.format_exc())
        raise
    finally:
        await guest.close()
        await host.close()


async def exercise(browser, base, evidence):
    contexts, pages, observations = [], [], []
    room = f'quality-browser-{time.time_ns()}'
    try:
        for index in range(2):
            context = await browser.new_context(viewport={'width': 1280, 'height': 720})
            contexts.append(context)
            page = await context.new_page()
            pages.append(page)
            page.set_default_timeout(8000)
            observed = shell.PublicState(page)
            observations.append(observed)
            await page.goto(base, wait_until='domcontentloaded')
            await shell.capture_layout(page, evidence, f'player-{index}-title')
            await shell.open_lobby(page)
            await page.locator('#quick-friends').click()
            await shell.screen(page, 'maps')
            await page.locator('#mode').select_option('duel')
            await page.locator('#room-id').fill(room)
            await page.locator('input[name="mapId"][value="lagoon"]').check()
            await page.locator('#item-mode').uncheck()
            await page.locator('#join-button').click()
            if index == 0:
                await shell.screen(page, 'waiting')
        for page, observed in zip(pages, observations):
            await shell.until(lambda: observed.state.get('phase') == 'playing', 'two-human browser match')
            await shell.screen(page, 'battle')
            assert len(observed.state['players']) == 2 and not any(p.get('isBot') for p in observed.state['players'])

        page, observed = pages[0], observations[0]
        identity, match = observed.player_id, observed.state['matchId']

        async def move(key, x, y):
            await page.locator('#arena').focus()
            await page.keyboard.press(key)
            await shell.until(lambda: (observed.me().get('x'), observed.me().get('y')) == (x, y), f'keyboard {key} to {x},{y}')

        async def bomb(count):
            await page.locator('#arena').focus()
            await page.keyboard.press('Space')
            await shell.until(lambda: observed.me().get('bombsPlaced') == count, 'keyboard bomb placement')

        await page.bring_to_front()
        await bomb(1)
        for key, x, y in [('ArrowUp', 1, 2), ('ArrowUp', 1, 3), ('ArrowRight', 2, 3)]:
            await move(key, x, y)
        await shell.until(lambda: not observed.state.get('orbs') and not observed.state.get('waves'), 'natural bomb fuse and wave expiry')
        assert observed.me()['alive'] and not observed.me()['bubbleTicks']
        await shell.capture_layout(page, evidence, 'input-before-reload', battle=True)
        previous = {key: observed.me()[key] for key in ('id', 'x', 'y', 'bombsPlaced')}
        previous_joins = sum(m.get('type') == 'joined' for m in observed.messages)

        await page.reload(wait_until='domcontentloaded')
        await shell.until(lambda: sum(m.get('type') == 'joined' for m in observed.messages) > previous_joins, 'real reload resume message')
        joined = next(m for m in reversed(observed.messages) if m.get('type') == 'joined')
        assert joined.get('resumed') is True and joined['playerId'] == identity, 'reload must resume the same participant'
        await page.locator('#arena[data-connection="connected"]').wait_for()
        await shell.screen(page, 'battle')
        await shell.until(lambda: observed.state.get('matchId') == match and observed.me().get('connected') is True, 'resumed match state')
        assert all(observed.me()[key] == value for key, value in previous.items()), 'reload lost authoritative progress'
        assert len(observed.state['players']) == 2, 'reload duplicated a player'
        await shell.capture_layout(page, evidence, 'resumed-after-reload', battle=True)

        await move('ArrowRight', 3, 3)
        await bomb(2)
        for key, x, y in [('ArrowLeft', 2, 3), ('ArrowLeft', 1, 3), ('ArrowDown', 1, 2)]:
            await move(key, x, y)
        await shell.until(lambda: not observed.state.get('orbs') and not observed.state.get('waves'), 'post-reload natural bomb fuse')
        assert observed.me()['alive'] and not observed.me()['bubbleTicks']
        assert observed.player_id == identity and observed.state['matchId'] == match
        await shell.capture_layout(page, evidence, 'input-after-reload', battle=True)
        assert not any(o.errors for o in observations), [o.errors for o in observations]
        evidence.result('two-human-reload-input', 'passed', humanPlayers=2, bots=0,
                        resumedSamePlayer=True, preservedMatchAndProgress=True,
                        keyboardMovementBeforeAndAfter=True, keyboardBombBeforeAndAfter=True,
                        pageErrors=[o.errors for o in observations])
    except Exception as error:
        for index, page in enumerate(pages):
            try:
                await evidence.capture(page, f'player-{index}-FAILURE')
            except Exception:
                pass  # Retain the original failure if a closed page cannot be captured.
        evidence.result('two-human-reload-input', 'failed', error=str(error),
                        pageErrors=[o.errors for o in observations], traceback=traceback.format_exc())
        raise
    finally:
        for context in contexts:
            await context.close()


async def main(args):
    directory = Path(args.output)
    directory.mkdir(parents=True, exist_ok=True)
    engines = ENGINES if args.browser == 'all' else (args.browser,)
    results = []
    service_evidence = shell.Evidence(directory)
    queue_evidence = shell.Evidence(directory / 'bounded-queue')
    queue_limits = {'RUNTIME_MAX_CONNECTIONS': '2', 'RUNTIME_MAX_QUEUED_PLAYERS': '1'}
    playwright_version = distribution_version('playwright')
    async with AsyncExitStack() as stack:
        pw = await stack.enter_async_context(async_playwright())
        if not args.preflight:
            base = await stack.enter_async_context(shell.server(True, service_evidence))
            queue_base = await stack.enter_async_context(
                shell.server(True, queue_evidence, runtime_limits=queue_limits))
        for engine in engines:
            evidence = shell.Evidence(directory / engine)
            row = dict(browser=engine, playwrightVersion=playwright_version, source='playwright',
                       status='failed', phase='launch')
            browser = None
            try:
                options = {}
                browser_type = getattr(pw, engine)
                if args.require_playwright:
                    # For Chromium, Playwright's executable_path names the full bundled
                    # browser, so preflight and game tests run that exact executable.
                    executable = Path(browser_type.executable_path)
                    if not executable.is_file():
                        row['phase'] = 'missing-executable'
                        raise FileNotFoundError(executable)
                    options['executable_path'] = str(executable)
                if engine == 'chromium':
                    options['args'] = ['--no-sandbox']
                    if not args.require_playwright:
                        system_chromium = args.chromium or shutil.which('chromium')
                        if system_chromium:
                            options['executable_path'] = system_chromium
                            row['source'] = 'system'
                browser = await browser_type.launch(**options)
                row['version'] = browser.version
                if args.preflight:
                    row['phase'] = 'preflight'
                else:
                    row['phase'] = 'scenario'
                    await cat_shop_to_practice(browser, base, evidence)
                    await exercise(browser, base, evidence)
                    await practice_after_full_queue(browser, queue_base, evidence)
                    if engine == 'chromium':
                        await practice_with_pending_invite(browser, base, evidence)
                        item_layout = runpy.run_path(str(Path(__file__).with_name('battle-item-layout-smoke.py')))
                        await item_layout['check'](browser, base, touch=True)
                        await item_layout['check'](browser, base, touch=True, left_handed=True)
                row['status'] = 'passed'
            except Exception as error:
                if not evidence.results:
                    evidence.result(row['phase'], 'failed', error=str(error), traceback=traceback.format_exc())
                row['error'] = str(error)
            finally:
                if browser is not None:
                    await browser.close()
                results.append(row)
                (directory / 'results.json').write_text(json.dumps(results, indent=2) + '\n')
    print(json.dumps(results, indent=2), flush=True)
    return 1 if any(result['status'] != 'passed' for result in results) else 0


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--browser', choices=('all', *ENGINES), default='all')
    parser.add_argument('--output', default='/tmp/crazyacade-quality-browsers')
    parser.add_argument('--chromium', help='Optional Chromium executable path')
    parser.add_argument('--preflight', action='store_true', help='Launch installed Playwright browsers without game servers')
    args = parser.parse_args()
    args.require_playwright = args.preflight or os.getenv('ARENA_REQUIRE_PLAYWRIGHT_BROWSERS') == '1'
    if args.require_playwright and (args.browser != 'all' or args.chromium):
        parser.error('Managed-browser verification requires all three Playwright browsers without an override')
    raise SystemExit(asyncio.run(main(args)))

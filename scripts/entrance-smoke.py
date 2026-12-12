"""Check first paint, reload, direct invites and the map selector with a real browser."""
import asyncio
from pathlib import Path
import runpy
import shutil

from playwright.async_api import async_playwright, expect
from arena_smoke_helpers import assert_map_snapshots

shell = runpy.run_path(str(Path(__file__).with_name('game-shell-smoke.py')))
screen = shell['screen']
OUT = Path('/tmp/poppop-entrance')


async def entry(page, base, width):
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    gate = asyncio.Event()

    async def delayed(route):
        await gate.wait()
        await route.continue_()

    await page.route('**/app.js', delayed)
    await page.add_init_script("""
        window.legacyPaints = [];
        function sample() {
            if (document.querySelector('#game-shell')?.dataset.screen) return;
            for (const e of document.querySelectorAll('.topbar,.quick-start,.setup,.touch-controls,#join-form')) {
                if (e.getClientRects().length) legacyPaints.push(e.id || e.className);
            }
            requestAnimationFrame(sample);
        }
        requestAnimationFrame(sample);
    """)
    try:
        for visit in ('first', 'reload', 'invite'):
            gate.clear()
            if visit == 'reload':
                await page.reload(wait_until='commit')
            else:
                url = base if visit == 'first' else base + '/?room=arrival&mode=duel&map=harbor'
                await page.goto(url, wait_until='commit')
            await page.wait_for_function("document.readyState !== 'loading'")
            await page.evaluate("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))")
            assert await page.evaluate('legacyPaints') == [], 'unmounted controls reached the viewport'
            assert await page.locator('#entry-progress').is_visible()
            await page.locator('#nickname').focus()
            assert not await page.evaluate("document.activeElement.id==='nickname'")
            await page.screenshot(path=OUT / f'{width}-{visit}.png')
            gate.set()
            await screen(page, 'maps' if visit == 'invite' else 'title')
            assert await page.locator('#entry-progress').count() == 0
            assert not await page.evaluate('legacyPaints')
            if visit != 'invite':
                assert await page.locator('#screen-title .shell-title-actions [data-screen=lobby]').is_visible()
                await page.screenshot(path=OUT / f'{width}-home.png')
        assert await page.locator('#room-id').input_value() == 'arrival'
        assert await page.locator('input[name=mapId]:checked').input_value() == 'harbor'
        assert await page.locator('.friend-entry #join-button').is_visible()
        await expect(page.locator('#friend-entry-title')).to_contain_text('arrival')
        await page.fill('#room-id', '')
        await expect(page.locator('.friend-entry #join-button')).to_have_text('상대 찾기')
        await page.fill('#room-id', 'arrival')
        await expect(page.locator('.friend-entry #join-button')).to_have_text('초대방 입장')
        for mode in ['duel', 'team', 'duel']:
            await page.select_option('#mode', mode)
            await assert_map_snapshots(page, mode)
        await page.locator('input[name=mapId][value=canal]').check()
        await page.locator('#map-zoom').click()
        modal = page.locator('#map-viewer')
        assert await modal.is_visible()
        assert (await modal.locator('img').get_attribute('src')).endswith('/canal-duel.webp')
        await page.keyboard.press('Escape')
        assert not await modal.is_visible()
        await page.locator('#screen-maps .shell-scene-heading .shell-back').click()
        await screen(page, 'lobby')
        await page.locator('#quick-friends').click()
        await screen(page, 'maps')
        assert await page.locator('#room-id').input_value() == 'arrival'
        await page.click('.friend-entry .friend-loadout')
        await page.click('#screen-loadout [data-screen=maps]')
        assert await page.locator('.friend-entry #join-button').is_visible()
        await page.click('#screen-maps .shell-scene-heading .shell-back')
        await page.click('#screen-lobby [data-screen=loadout]')
        await page.click('#screen-loadout [data-screen=maps]')
        assert await page.locator('.shell-entry-card #join-button').is_visible()
        assert await page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        assert not errors, errors
        print('PASS', width, 'cold entry, reload, invite, both layouts and map zoom', flush=True)
    finally:
        gate.set()


async def invited_match(browser, base):
    """Join by the actual link. One friend fills the last human seat in both modes."""
    for mode in ['team', 'duel']:
        host = await browser.new_page(viewport={'width':390, 'height':844}, is_mobile=True, has_touch=True)
        peer = await browser.new_page(viewport={'width':844, 'height':390}, is_mobile=True, has_touch=True)
        first, second = shell['PublicState'](host), shell['PublicState'](peer)
        try:
            await host.goto(base)
            await host.tap('#screen-title [data-play=friends]')
            await host.tap('#friend-edit')
            await expect(host.locator('#mode')).to_be_in_viewport()
            await host.select_option('#mode', mode)
            if mode == 'team':
                await host.select_option('#team-preference', 'pink')
                await expect(host.locator('#friend-entry-summary')).to_contain_text('핑크 팀')
            await expect(host.locator('.friend-entry #join-button')).to_be_in_viewport()
            await host.tap('#join-button')
            await screen(host, 'waiting')
            await expect(host.locator('#waiting-ready-count')).to_have_text('1 / 2명 연결 완료')
            seats = 8 if mode == 'team' else 2
            await expect(host.locator('#roster .waiting-seat')).to_have_count(seats)
            if mode == 'team':
                await expect(host.locator('.waiting-vacant', has_text='합류 가능')).to_have_count(2)
                await expect(host.locator('#waiting-rules')).to_contain_text('AI 6명')
            else:
                await expect(host.locator('.waiting-vacant')).to_have_text('+빈자리')
            side = 'pink' if mode == 'team' else 'self'
            await expect(host.locator(f'#roster [data-side={side}] .me')).to_be_visible()
            await expect(host.locator('#waiting-map-preview')).to_have_attribute('src',
                '/assets/map-previews/garden' + ('-duel' if mode == 'duel' else '') + '.webp')
            await host.tap('.waiting-map-art')
            await expect(host.locator('.waiting-map-art')).to_have_attribute('aria-expanded', 'true')
            await host.tap('.waiting-map-art')
            await host.tap('#invite-button')
            link = await host.input_value('#invite-url')
            assert link.startswith(base + '/?room=')
            await host.screenshot(path=OUT / f'waiting-{mode}.png')
            await peer.goto(link)
            await screen(peer, 'maps')
            await expect(peer.locator('.friend-entry #join-button')).to_have_text('초대방 입장')
            await peer.tap('#join-button')
            await screen(peer, 'battle')
            await screen(host, 'battle')
            assert first.state['matchId'] == second.state['matchId']
            assert len(first.state['players']) == seats
            assert sum(bool(p['isBot']) for p in first.state['players']) == seats-2
            assert not first.errors and not second.errors
            print('PASS', mode, 'waiting, invitation and automatic start', flush=True)
        finally:
            await peer.close()
            await host.close()


async def main():
    async with shell['server'](True, shell['Evidence'](OUT)) as base, async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=shutil.which('chromium'))
        for w, h in [(390, 844), (844, 390), (1366, 768), (320, 640)]:
            page = await browser.new_page(viewport={'width': w, 'height': h}, is_mobile=w<1000, has_touch=w<1000)
            page.set_default_timeout(5500)
            await entry(page, base, w)
            await page.close()
        await invited_match(browser, base)
        await browser.close()


if __name__ == '__main__':
    asyncio.run(main())

"""Play the AI partner invite flow against the real local match server.

No auth fixture, server-state mutation, synthetic snapshots, or external AI.
Run with Python Playwright and Chromium installed.
"""
import argparse
import asyncio
import json
import os
from pathlib import Path
import runpy
import shutil

from playwright.async_api import async_playwright

from arena_smoke_helpers import DIRECTIONS, click_match_control

shell = runpy.run_path(str(Path(__file__).with_name('game-shell-smoke.py')))

async def play(browser, base, out, style, mobile):
    viewport = {'width': 390, 'height': 844} if mobile else {'width': 1280, 'height': 720}
    ctx = await browser.new_context(viewport=viewport, is_mobile=mobile, has_touch=mobile)
    await ctx.add_init_script('''(() => {
      window.dotSceneDraws = { sprites: 0, badges: 0 };
      for (const method of ['drawImage', 'fillText']) {
        const original = CanvasRenderingContext2D.prototype[method];
        CanvasRenderingContext2D.prototype[method] = function(...args) {
          if (this.canvas.id === 'arena') {
            if (method === 'drawImage' && args[0]?.src?.endsWith('/dot-sprout-atlas-vivid.png')) window.dotSceneDraws.sprites++;
            if (method === 'fillText' && args[0] === '아군 · dot') window.dotSceneDraws.badges++;
          }
          return original.apply(this, args);
        };
      }
    })()''')
    page = await ctx.new_page()
    incoming, outgoing, errors = [], [], []
    page.on('pageerror', lambda error: errors.append(str(error)))

    def record(frames, frame):
        try:
            frames.append(json.loads(frame))
        except (ValueError, TypeError):
            pass

    def connect(ws):
        ws.on('framereceived', lambda frame: record(incoming, frame))
        ws.on('framesent', lambda frame: record(outgoing, frame))

    page.on('websocket', connect)
    try:
        await page.goto(base, wait_until='domcontentloaded')
        await shell['open_lobby'](page)
        entry = page.locator('#quick-ai-partner')
        assert await entry.count() == 1, 'one obvious invite entry in the lobby'
        await (entry.tap() if mobile else entry.click())
        dialog = page.locator('#ai-partner-dialog')
        await dialog.wait_for(state='visible')
        if not mobile:
            await page.keyboard.press('Escape')
            await dialog.wait_for(state='hidden')
            assert await entry.evaluate('element => document.activeElement === element')
            await entry.click()
            await dialog.wait_for(state='visible')
        await page.locator('input[name="aiPartnerStyle"][value="rescue"]:checked').wait_for(state='attached')
        if style == 'block':
            await page.locator('label:has(input[name="aiPartnerStyle"][value="block"])').click()
        await page.screenshot(path=str(out / f'{style}-invite.png'))
        assert '2대2' in await dialog.inner_text() and '4대4' not in await dialog.inner_text()
        btn = await page.locator('#ai-partner-start').bounding_box()
        assert btn and btn['height'] >= 44 and 0 <= btn['y'] < btn['y'] + btn['height'] <= viewport['height'] + 1
        before_start = [m for m in outgoing if m.get('type') == 'join']
        assert not before_start
        start = page.locator('#ai-partner-start')
        await (start.tap() if mobile else start.click())
        await shell['screen'](page, 'battle')

        def newest_state():
            return next((m for m in reversed(incoming) if m.get('type') == 'state' and m.get('phase') == 'playing'), {})

        def newest_join():
            return next((m for m in reversed(incoming) if m.get('type') == 'joined'), {})

        def me():
            return next((p for p in newest_state().get('players', []) if p['id'] == newest_join().get('playerId')), {})

        await shell['until'](lambda: len(newest_state().get('players', [])) == 4 and me().get('alive'), '2v2 playing')
        current = newest_state()
        match_id, player_id = current['matchId'], me()['id']
        team = me()['team']
        partner = current['aiPartner']
        assert partner['style'] == style
        ally = next(p for p in current['players'] if p['id'] == partner['playerId'])
        assert ally['isBot'] and ally['team'] == team
        await page.wait_for_function('window.dotSceneDraws.sprites > 0 && window.dotSceneDraws.badges > 0', timeout=3500)
        await page.screenshot(path=str(out / f'{style}-dot-actor.png'))
        hud = page.locator('#ai-partner-hud')
        await hud.wait_for(state='visible')
        assert ally['name'] in await hud.inner_text()
        assert sum(p['team'] == team for p in current['players']) == 2
        assert sum(p['isBot'] for p in current['players']) == 3
        assert current['practice'] and current['ranked'] is False
        join = next(m for m in outgoing if m.get('type') == 'join')
        assert join['aiPartnerStyle'] == style and join['practice'] is True and not join.get('accessToken')
        x, y = me()['x'], me()['y']
        blocked = set(current['solid'] + current['soft'])
        key, dx, dy = next(v for v in DIRECTIONS if f'{x + v[1]},{y + v[2]}' not in blocked)
        if mobile:
            await page.locator(f'[data-action="{key.removeprefix("Arrow").lower()}"]').tap()
        else:
            await page.locator('#arena').focus()
            await page.keyboard.press(key)
        await shell['until'](lambda: (me().get('x'), me().get('y')) == (x + dx, y + dy), 'one authoritative move')
        # The actual reconnect path, not an injected/resynthesized join.
        incoming.clear()
        await page.reload(wait_until='domcontentloaded')
        await shell['until'](lambda: newest_join().get('resumed') is True and newest_state().get('aiPartner') == partner, 'same selected partner after reload', 18)
        assert newest_join()['playerId'] == player_id and newest_state()['matchId'] == match_id
        await shell['screen'](page, 'battle')
        await page.wait_for_function('window.dotSceneDraws.sprites > 0 && window.dotSceneDraws.badges > 0', timeout=3500)
        await page.screenshot(path=str(out / f'{style}-battle.png'))
        await click_match_control(page, '#leave-button', touch=mobile)
        assert not errors, errors
        return {'style': style, 'viewport': viewport, 'players': 4, 'bots': 3,
                'sameMatchAndPartnerAfterReload': True, 'actualMove': True, 'pageErrors': errors}
    except Exception:
        await page.screenshot(path=str(out / f'{style}-failure.png'))
        raise
    finally:
        await ctx.close()


async def main(args):
    out = Path(args.output).resolve()
    evidence = shell['Evidence'](out)
    async with shell['server'](False, evidence) as base, async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=args.chromium or shutil.which('chromium'), args=['--no-sandbox'])
        try:
            report = [await play(browser, base, out, 'rescue', True), await play(browser, base, out, 'block', False)]
            (out / 'ai-partner-playtest.json').write_text(json.dumps(report, ensure_ascii=False, indent=2))
            print(json.dumps(report, ensure_ascii=False))
        finally:
            await browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--chromium', default=os.environ.get('CHROMIUM'))
    parser.add_argument('--output', default='/tmp/poppop-ai-partner')
    asyncio.run(main(parser.parse_args()))

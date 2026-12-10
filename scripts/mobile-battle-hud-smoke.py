"""Exercise the mobile battle HUD with real touch input and public server snapshots.

Run python scripts/mobile-battle-hud-smoke.py --output /tmp/mobile-hud. The
local server uses the existing deterministic dart drop fixture for a repeatable
crate pickup. Movement, combat, collection and HUD updates use the game itself.
"""
import argparse
import asyncio
from io import BytesIO
import json
from pathlib import Path
import runpy
import shutil
import tempfile

from PIL import Image
from playwright.async_api import async_playwright

from arena_smoke_helpers import crate_plan, route

shell = runpy.run_path(str(Path(__file__).with_name('game-shell-smoke.py')))
until = shell['until']
screen = shell['screen']
PORTRAIT = {'width': 390, 'height': 844}
LANDSCAPE = {'width': 844, 'height': 390}


async def client(browser, base, viewport):
    page = await browser.new_page(viewport=viewport, device_scale_factor=1, has_touch=True, is_mobile=True)
    observed = shell['PublicState'](page)
    await page.goto(base, wait_until='domcontentloaded')
    try:
        await shell['open_lobby'](page)
    except Exception:
        if observed.errors:
            print(f'Lobby startup failed: {observed.errors}', flush=True)
        raise
    return page, observed


def position(observed):
    me = observed.me()
    return me['x'], me['y']


async def move(page, observed, key, x, y):
    button = page.locator(f'.dpad [data-action="{key.removeprefix("Arrow").lower()}"]')
    await button.tap()
    await until(lambda: position(observed) == (x, y), f'{key} reaches {x},{y}', timeout=3)


async def save_screen(page, output, name):
    png = await page.screenshot()
    with Image.open(BytesIO(png)) as image:
        image.save(output / f'mobile-hud-{name}.webp', 'WEBP', quality=91, method=4)


async def pickup_screen(page, card, output, orientation):
    # Capture the existing card after its entrance motion is complete.
    await card.evaluate('e=>Promise.all(e.getAnimations().map(a=>a.finished))')
    await save_screen(page, output, 'pickup-' + orientation)
    assert await card.is_visible(), (orientation, 'pickup card expired during capture')
    overlaps = await card.evaluate("""card => {
      const r = card.getBoundingClientRect();
      return [...document.querySelectorAll('#event-peek, .dpad, .action-buttons, #field-kit')]
        .filter(el => !el.hidden && el.offsetWidth && el.offsetHeight)
        .filter(el => {
          const t = el.getBoundingClientRect();
          return Math.min(r.right,t.right)-Math.max(r.left,t.left)>1 &&
            Math.min(r.bottom,t.bottom)-Math.max(r.top,t.top)>1;
        }).map(el=>el.id || el.className);
    }""")
    assert not overlaps, (orientation, 'pickup receipt covers another readout or controls', overlaps)


async def geometry(page):
    bounds = await page.evaluate("""() => {
      const box = (node) => {
        const {x,y,width,height,right,bottom}=node.getBoundingClientRect();
        return {x,y,width,height,right,bottom};
      };
      const buttons = [...document.querySelectorAll('.touch-controls button')].filter(b=>!b.disabled && b.offsetWidth);
      return {width:innerWidth, height:innerHeight, scrollWidth:document.documentElement.scrollWidth,
        board:box(document.querySelector('#arena')), hud:box(document.querySelector('#battle-hud')),
        targets:buttons.map(b=>{
          const r=box(b), target=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
          return {action:b.dataset.action, ...r, hittable:b.contains(target), hit:target?.id || target?.className};
        })};
    }""")
    assert bounds['scrollWidth'] == bounds['width'], bounds
    board, hud = bounds['board'], bounds['hud']
    assert board['y'] >= hud['bottom'] - 1 and board['bottom'] <= bounds['height'] + 1, bounds
    assert board['x'] >= -1 and board['right'] <= bounds['width'] + 1, bounds
    assert all(b['hittable'] and b['width'] >= 44 and b['height'] >= 44 for b in bounds['targets']), bounds
    return bounds


async def check_header(page, observed):
    hud = page.locator('#battle-hud')
    assert await hud.locator('#battle-rating').inner_text() == '게스트'
    assert await hud.locator('#battle-ko').inner_text() == str(observed.me()['kills'])
    assert await hud.locator('#battle-score').inner_text() == f"{observed.me()['score']:,}점"
    assert '위' in await hud.locator('#battle-place').inner_text()
    labels = [await hud.locator(f'#{color}-label').inner_text() for color in ('blue', 'pink')]
    if observed.state['mode'] == 'duel':
        assert sorted(labels) == ['나', '상대'], labels
        assert '1대1' in await hud.locator('#battle-objective').inner_text()
    else:
        assert any('우리 팀' in label for label in labels), labels
        assert '팀' in await hud.locator('#battle-objective').inner_text()
    counts = await page.locator('#field-kit .field-kit-slot:visible').evaluate_all(
        "items=>Object.fromEntries(items.map(i=>[i.dataset.kind,i.querySelector('dd').textContent]))")
    assert counts.get('orb') and counts.get('wave'), counts


async def dual_touch(page, observed):
    async def point(selector, finger):
        rect = await page.locator(selector).bounding_box()
        return {'x': rect['x'] + rect['width'] / 2, 'y': rect['y'] + rect['height'] / 2, 'id': finger}

    right = await point('.dpad [data-action="right"]', 1)
    bomb = await point('.touch-controls [data-action="place_orb"]', 2)
    cdp = await page.context.new_cdp_session(page)
    start = position(observed)
    count = observed.me()['bombsPlaced']
    try:
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [right]})
        await until(lambda: position(observed) != start, 'first thumb advances the player')
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [right, bomb]})
        await until(lambda: observed.me()['bombsPlaced'] == count + 1, 'second thumb plants a bomb')
        assert await page.locator('.dpad').get_attribute('data-direction') == 'right'
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
        await until(lambda: ('right', 'release') in observed.inputs, 'direction releases after gesture')
    finally:
        await cdp.detach()


async def team(browser, base, output):
    page, observed = await client(browser, base, PORTRAIT)
    try:
        await page.locator('#screen-lobby button[data-screen="shop"]').tap()
        await screen(page, 'shop')
        await page.get_by_role('button', name='연습 아이템', exact=False).tap()
        await page.locator('input[name="practiceItemId"][value="needle"]').check()
        await page.locator('#screen-shop button[data-screen="lobby"]').tap()
        await screen(page, 'lobby')
        await page.locator('#quick-practice').tap()
        await screen(page, 'battle')
        await until(lambda: observed.state.get('mode') == 'team' and len(observed.state['players']) == 8,
                    'team practice starts')
        assert observed.me()['rescueNeedles'] == 1
        bounds = await geometry(page)
        await check_header(page, observed)
        await page.locator('#held-needle:visible').wait_for()
        assert await page.locator('#held-needle-count').inner_text() == '1'
        await dual_touch(page, observed)
        await save_screen(page, output, 'team-portrait')
        await page.locator('#needle-button:visible').wait_for(timeout=5000)
        assert await page.locator('#rescue-needle-count').inner_text() == '1'
        await page.locator('#needle-button').tap()
        await until(lambda: observed.me()['rescueNeedles'] == 0 and not observed.me()['bubbleTicks'],
                    'primary rescue action consumes the needle')
        assert not observed.errors, observed.errors
        return bounds
    except Exception:
        await save_screen(page, output, 'team-failure')
        raise
    finally:
        await page.close()


async def collect_dart(page, observed):
    collected = observed.me()['itemsCollected']
    def paths_to_drops():
        paths = [route(observed.state, position(observed), (i['x'], i['y']))
                 for i in observed.state['items'] if i['type'] == 'dart']
        return [path for path in paths if path]

    if not paths_to_drops():
        origin, _, escape = crate_plan(observed.state, position(observed), observed.me()['range'])
        for step in route(observed.state, position(observed), origin):
            await move(page, observed, *step)
        await page.locator('[data-action="place_orb"]').tap()
        await until(lambda: bool(observed.state['orbs']), 'bomb planted next to crate')
        for step in escape:
            await move(page, observed, *step)
        await until(lambda: paths_to_drops() and not observed.state['waves'], 'crate releases a reachable dart')
    for step in min(paths_to_drops(), key=len):
        await move(page, observed, *step)
    await until(lambda: observed.me()['itemsCollected'] == collected + 1 and observed.me()['darts'] == 1,
                'server confirms pickup')


async def duel(browser, base, output):
    first, observed = await client(browser, base, LANDSCAPE)
    second, opponent = await client(browser, base, PORTRAIT)
    try:
        for page in (first, second):
            await page.locator('#quick-duel').tap()
        await screen(first, 'battle')
        await until(lambda: observed.state.get('mode') == 'duel' and len(observed.state['players']) == 2,
                    'two guests enter the same duel')
        assert observed.state['roomId'] == opponent.state['roomId']
        await first.bring_to_front()
        bounds = await geometry(first)
        await check_header(first, observed)
        await save_screen(first, output, 'duel-landscape')
        for pickup, orientation in enumerate(('landscape', 'portrait'), start=1):
            if orientation == 'portrait':
                await first.set_viewport_size(PORTRAIT)
            await collect_dart(first, observed)
            card = first.locator('#battle-pickups [data-pickup-card]')
            await card.wait_for(state='visible')
            assert await card.locator('strong').inner_text() == '구조 다트'
            assert '보유 1발' in await card.locator('span').inner_text()
            assert '구조 다트 획득' in await first.locator('#battle-pickups [role="status"]').inner_text()
            assert await second.locator('#battle-pickups [data-pickup-card]').is_hidden()
            await pickup_screen(first, card, output, orientation)
            await first.locator('#dart-button').tap()
            await until(lambda: observed.me()['dartsUsed'] == pickup and not observed.me()['darts'], 'use the acquired dart')
            await card.wait_for(state='hidden', timeout=4000)
        for width, height in [(360, 640), (667, 375)]:
            await first.set_viewport_size({'width': width, 'height': height})
            await geometry(first)
            await check_header(first, observed)
        await first.locator('#settings-open').tap()
        await first.locator('#left-hand-toggle').tap()
        await first.locator('#settings-close').tap()
        mirrored = await geometry(first)
        controls = {entry['action']: entry for entry in mirrored['targets']}
        assert controls['right']['x'] > controls['place_orb']['right'], mirrored
        await first.locator('#settings-open').tap()
        assert await first.locator('#settings-dialog #fullscreen-toggle').is_visible()
        await first.locator('#settings-dialog #leave-button').tap()
        await screen(first, 'lobby')
        assert not (observed.errors or opponent.errors), [observed.errors, opponent.errors]
        return bounds
    except Exception:
        await save_screen(first, output, 'duel-failure')
        raise
    finally:
        await second.close()
        await first.close()


async def run(output):
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='mobile-hud-') as directory:
        evidence = shell['Evidence'](Path(directory))
        options = {'NODE_OPTIONS': '--import ./test/fixtures/dart-drops.mjs'}
        async with shell['server'](True, evidence, runtime_limits=options) as base, async_playwright() as playwright:
            browser = await playwright.chromium.launch(executable_path=shutil.which('chromium'), args=['--no-sandbox'])
            try:
                portrait = await team(browser, base, output)
                landscape = await duel(browser, base, output)
                print(json.dumps({'teamPortrait': portrait, 'duelLandscape': landscape}, ensure_ascii=False))
            finally:
                await browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=Path('/tmp/mobile-hud'))
    asyncio.run(run(parser.parse_args().output))

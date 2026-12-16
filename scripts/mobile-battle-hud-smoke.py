"""Exercise the mobile battle HUD with real touch input and public server snapshots.

Run python scripts/mobile-battle-hud-smoke.py --output /tmp/mobile-hud. The
local server uses the existing deterministic dart drop fixture for a repeatable
crate pickup. Movement, combat, collection and HUD updates use the game itself.
Use --measure-field to save viewport PNGs and painted garden bounds and tile
spacing in CSS pixels at four phone sizes (Chromium emulation at DPR 1).
"""
import argparse
import asyncio
from io import BytesIO
import json
import math
from pathlib import Path
import runpy
import shutil
from statistics import median
import tempfile

from PIL import Image
from playwright.async_api import async_playwright

from arena_smoke_helpers import DUEL_ARENA, assert_arena, blast, crate_plan, route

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


async def walk_to_middle_column(page, observed):
    """The seven live bots can place a bomb on a route after the needle is used."""
    world = observed.state['arena']
    middle = world['width'] // 2
    cells = [(x, y) for x in range(1, world['width'] - 1) for y in range(1, world['height'] - 1)]
    async with asyncio.timeout(15):
        while True:
            state = observed.state
            start = position(observed)
            assert observed.me()['alive'] and not observed.me()['bubbleTicks'], ('captured en route', start, state['tick'])
            waves = {(w['x'], w['y']) for w in state['waves']}
            danger = waves.copy()
            for orb in state['orbs']:
                danger.update(blast(state, (orb['x'], orb['y']), orb['range']))
            if start[0] == middle and start not in danger:
                return
            paths = [route(state, start, goal, danger) for goal in cells if goal[0] == middle]
            if not any(paths) and start in danger:
                # A whole lane can be threatened. Cross it to the nearest safe tile before the fuse ends.
                paths = [route(state, start, goal, waves) for goal in cells if goal not in danger]
            steps = min((p for p in paths if p), key=len, default=None)
            if not steps:
                await until(lambda: observed.state['tick'] > state['tick'], 'next bot or wave update')
                continue
            key, x, y = steps[0]
            button = page.locator(f'.dpad [data-action="{key.removeprefix("Arrow").lower()}"]')
            await button.tap()
            await until(lambda: position(observed) == (x, y) or any(
                (orb['x'], orb['y']) == (x, y) for orb in observed.state['orbs']
            ), f'{key} reaches {x},{y} unless a bot occupies it with a bomb', timeout=3)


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


async def visible_player(page, observed):
    """Verify the local player's yellow marker was painted in the visible map."""
    await page.evaluate("()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")
    layout = await page.evaluate(shell['MEASURE'])
    canvas, visible = layout['canvas'], layout['visibleCanvas']
    world = observed.state['arena']
    tile = canvas['width'] / world['width']
    x, y = position(observed)
    cx = canvas['x'] + (x + .5) * tile
    cy = canvas['y'] + (world['height'] - y - .5) * canvas['height'] / world['height']
    assert visible['x'] <= cx <= visible['right'] and visible['y'] <= cy <= visible['bottom'], (cx, cy, visible)
    # A valid transform alone would miss a thumb control drawn on top of the actor.
    box = (math.floor(max(visible['x'], cx - tile)), math.floor(max(visible['y'], cy - tile)),
           math.ceil(min(visible['right'], cx + tile)), math.ceil(min(visible['bottom'], cy + tile)))
    image = Image.open(BytesIO(await page.screenshot())).convert('RGB').crop(box)
    pixels = image.get_flattened_data() if hasattr(image, 'get_flattened_data') else image.getdata()
    assert sum(r >= 253 and abs(g - 241) <= 2 and abs(b - 163) <= 2 for r, g, b in pixels) >= 5, (x, y, box)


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
    visible = (await page.evaluate(shell['MEASURE']))['visibleCanvas']
    bounds['visibleBoard'] = visible
    assert visible['width'] > 0 and visible['height'] > 0, visible
    assert visible['x'] >= -1 and visible['y'] >= bounds['hud']['bottom'] - 1, bounds
    assert visible['bottom'] <= bounds['height'] + 1 and visible['right'] <= bounds['width'] + 1, bounds
    assert all(b['hittable'] and b['width'] >= 44 and b['height'] >= 44 for b in bounds['targets']), bounds
    return bounds


async def settled_portrait_columns(page, observed):
    """Count complete painted-world columns within the screen clip at rest."""
    await page.locator('.arena-wrap[data-camera="follow"]').wait_for()
    cell = position(observed)
    settled_tick = observed.state['tick'] + 3
    await until(lambda: observed.state['tick'] >= settled_tick, 'camera settles after touch release')
    assert position(observed) == cell and observed.me()['alive'], ('player did not stay at rest', cell)
    layout = await page.evaluate(shell['MEASURE'])
    assert layout['viewport']['height'] > layout['viewport']['width']
    canvas, clip = layout['canvas'], layout['visibleCanvas']
    world_width = observed.state['arena']['width']
    tile = canvas['width'] / world_width
    # A fractional CSS boundary can be rounded by the browser's clientWidth.
    tolerance = .51
    whole = [x for x in range(world_width) if canvas['x'] + x * tile >= clip['x'] - tolerance
             and canvas['x'] + (x + 1) * tile <= clip['right'] + tolerance]
    first = min(max(cell[0] - 4, 0), world_width - 9)
    assert whole == list(range(first, first + 9)), (cell, whole, clip, canvas)
    assert abs(canvas['x'] + first * tile - clip['x']) <= tolerance, (cell, 'partial left column', clip)
    assert abs(canvas['x'] + (first + 9) * tile - clip['right']) <= tolerance, (cell, 'partial right column', clip)
    return {'playerCell': cell, 'firstColumn': first, 'completeColumns': len(whole)}


def floor_boundaries(lines):
    # An antialiased tile boundary can span two pixels. Combine the votes of
    # independent scan lines and locate the centre of each band.
    votes = [0] * len(lines[0])
    for line in lines[::2]:
        for offset, (left, right) in enumerate(zip(line, line[2:]), start=1):
            if left and right and left != right:
                votes[offset] += 1
    peaks, band = [], []
    for offset, weight in enumerate(votes):
        if weight >= max(2, len(lines) * .016):
            band.append((offset, weight))
        elif band:
            peaks.append(sum(p * n for p, n in band) / sum(n for _, n in band))
            band.clear()
    return [b - a for a, b in zip(peaks, peaks[1:]) if b - a > 10]


def garden_pixels(png, visible):
    """Measure painted, visible garden tiles in the actual viewport screenshot."""
    image = Image.open(BytesIO(png)).convert('RGB')
    left = max(0, round(visible['x']))
    top = max(0, round(visible['y']))
    right = min(image.width, round(visible['right']))
    bottom = min(image.height, round(visible['bottom']))
    board = image.crop((left, top, right, bottom))
    width, height = board.size
    pixels = list(board.get_flattened_data() if hasattr(board, 'get_flattened_data') else board.getdata())
    # Garden grass and the contrasting grid are painted in these two colours.
    grass = (217, 237, 196)
    alternate = (209, 231, 185)
    classes = bytearray()
    green = bytearray()
    for r, g, b in pixels:
        value = 0
        for index, (red, grn, blue) in enumerate((grass, alternate), start=1):
            if abs(r - red) <= 2 and abs(g - grn) <= 2 and abs(b - blue) <= 2:
                value = index
                break
        classes.append(value)
        green.append(r > 115 and g > 148 and g >= r > b and 85 < b < 225)
    rows = [classes[i:i + width] for i in range(0, len(classes), width)]
    columns = [classes[x::width] for x in range(width)]
    intervals = floor_boundaries(rows) + floor_boundaries(columns)
    assert len(intervals) > 3, 'too few checkerboard transitions to measure the tile pitch'
    pitch = median(intervals)
    xs = [x for x in range(width) if sum(green[x::width]) > height * .22]
    ys = [y for y in range(height) if sum(green[y * width:(y + 1) * width]) > width * .22]
    assert xs and ys, 'no painted garden visible'
    terrain = [min(xs) + left, min(ys) + top, max(xs) - min(xs) + 1, max(ys) - min(ys) + 1]
    return {'terrain': terrain, 'tilePitch': round(pitch, 2),
            'visibleCells': [round(size / pitch, 1) for size in terrain[2:]]}


async def field_measurements(browser, base, output):
    page, observed = await client(browser, base, PORTRAIT)
    report = []
    try:
        await page.locator('#quick-practice').tap()
        await screen(page, 'battle')
        await until(lambda: observed.state.get('phase') == 'playing', 'team practice starts')
        assert observed.state['mapId'] == 'garden'
        assert_arena(observed.state)
        for width, height in [(390, 844), (844, 390), (360, 640), (667, 375)]:
            await page.set_viewport_size({'width': width, 'height': height})
            await page.evaluate("()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")
            await visible_player(page, observed)
            layout = await geometry(page)
            controls = await page.evaluate("""()=>Object.fromEntries(
              ['.dpad','.pop-button','#field-kit','#battle-hud'].map(selector=>{
                const {width,height}=document.querySelector(selector).getBoundingClientRect();
                return [selector,[width,height].map(n=>Math.round(n*10)/10)];
              }))""")
            png = await page.screenshot()
            (output / f'field-{width}x{height}.png').write_bytes(png)
            measurement = {'viewport': [width, height], 'controls': controls,
                           **garden_pixels(png, layout['visibleBoard'])}
            if width < height:
                measurement.update(await settled_portrait_columns(page, observed))
                assert abs(measurement['visibleCells'][0] - 9) <= .1, measurement
            else:
                assert all(abs(n - round(n)) <= .1 for n in measurement['visibleCells']), measurement
                if width == LANDSCAPE['width']:
                    assert abs(measurement['visibleCells'][0] - observed.state['arena']['width']) <= .1, measurement
            report.append(measurement)
            if (width, height) in [(390, 844), (844, 390)]:
                name = 'field-after' if width < height else 'team-landscape'
                with Image.open(BytesIO(png)) as image:
                    image.save(output / f'mobile-hud-{name}.webp', 'WEBP', quality=91, method=4)
        (output / 'field-measurements.json').write_text(json.dumps(report, indent=2))
        print(json.dumps(report))
    finally:
        await page.close()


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


async def check_touch_control(page, mode):
    assert await page.locator('body').get_attribute('data-touch-control') == mode
    assert await page.locator(f'input[name=touch-control][value={mode}]').is_checked()
    assert await page.locator('.stick-cap').is_visible() == (mode == 'stick')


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
        await check_touch_control(page, 'arrows')
        bounds = await geometry(page)
        await check_header(page, observed)
        await page.locator('#held-needle:visible').wait_for()
        assert await page.locator('#held-needle-count').inner_text() == '1'
        await dual_touch(page, observed)
        await save_screen(page, output, 'team-portrait')
        await shell['take_practice_hit'](page, observed)
        await page.locator('#needle-button:visible').wait_for(timeout=5000)
        assert await page.locator('#rescue-needle-count').inner_text() == '1'
        await page.locator('#needle-button').tap()
        await until(lambda: observed.me()['rescueNeedles'] == 0 and not observed.me()['bubbleTicks'],
                    'primary rescue action consumes the needle')
        await walk_to_middle_column(page, observed)
        await visible_player(page, observed)
        bounds['centerCamera'] = await settled_portrait_columns(page, observed)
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


async def check_camera_options(page, observed):
    wrapper = page.locator('.arena-wrap')
    await page.wait_for_selector('.arena-wrap[data-camera="follow"]')
    # Reach an edge far from spawn using the public walkable cells and real taps.
    width, height = observed.state['arena']['width'], observed.state['arena']['height']
    start = position(observed)
    before = await page.locator('#arena').bounding_box()
    edges = [(x, y) for x in range(1, width - 1) for y in range(1, height - 1)
             if x in (1, width - 2) or y in (1, height - 2)]
    edges.sort(key=lambda p: abs(p[0] - start[0]) + abs(p[1] - start[1]), reverse=True)
    for target in edges:
        path = route(observed.state, start, target)
        if path and len(path) >= 3:
            break
    else:
        raise AssertionError(('no reachable distant corner', start))
    for step in path:
        await move(page, observed, *step)
    await visible_player(page, observed)
    after = await page.locator('#arena').bounding_box()
    assert abs(after['x'] - before['x']) + abs(after['y'] - before['y']) > 5, (start, target, before, after)
    switches = page.locator('#battle-overview')
    await page.locator('#settings-open').tap()
    await switches.check()
    await page.wait_for_function("!document.querySelector('#settings-dialog').open")
    await page.wait_for_selector('.arena-wrap[data-overview="true"]:not([data-camera="follow"])')
    full = await page.evaluate(shell['MEASURE'])
    assert abs(full['visibleCanvas']['width'] - full['canvas']['width']) < 2
    assert abs(full['visibleCanvas']['height'] - full['canvas']['height']) < 2
    await visible_player(page, observed)
    await page.reload(wait_until='domcontentloaded')
    await screen(page, 'battle')
    await page.wait_for_selector('.arena-wrap[data-overview="true"]:not([data-camera="follow"])')
    await check_touch_control(page, 'stick')
    await page.locator('#settings-open').tap()
    assert await page.locator('#left-hand-toggle').get_attribute('aria-pressed') == 'true'
    assert await switches.is_checked()
    await switches.uncheck()
    await page.wait_for_function("!document.querySelector('#settings-dialog').open")
    await page.wait_for_selector('.arena-wrap[data-camera="follow"]')
    assert await wrapper.get_attribute('data-overview') == 'false'
    await visible_player(page, observed)


async def rotate_held_stick(page, observed):
    """Keep a real finger down across rotation, using blocked directions at spawn."""
    pad = page.locator('.dpad')
    session = await page.context.new_cdp_session(page)

    async def touch(kind, dx=0, dy=0):
        box = await pad.bounding_box()
        point = {'x':box['x']+box['width']/2+dx, 'y':box['y']+box['height']/2+dy, 'id':1}
        await session.send('Input.dispatchTouchEvent', {
            'type':kind, 'touchPoints':[] if kind == 'touchEnd' else [point]})

    observed.inputs.clear()
    try:
        await touch('touchStart', dy=30)
        await until(lambda: ('down', 'press') in observed.inputs, 'face the lower edge in portrait')
        await page.wait_for_timeout(600)  # Hold past a stride. No auto-repeat into the border.
        assert list(observed.inputs) == [('down', 'press')], list(observed.inputs)
        await page.set_viewport_size(LANDSCAPE)
        await until(lambda: ('down', 'release') in observed.inputs, 'rotate releases the old direction')
        assert observed.inputs[-1] == ('down', 'release')
        observed.inputs.clear()
        await touch('touchMove')
        await touch('touchMove', dx=-30)
        await until(lambda: ('left', 'press') in observed.inputs, 'same thumb steers from the new center')
        await page.wait_for_timeout(600)
        assert list(observed.inputs) == [('left', 'press')], list(observed.inputs)
        assert await pad.get_attribute('data-direction') == 'left'
        await touch('touchEnd')
        await until(lambda: ('left', 'release') in observed.inputs, 'finger lifted in landscape')
        released = list(observed.inputs)
        await page.wait_for_timeout(600)  # Also spans the slowest stick's first-step delay.
        assert list(observed.inputs) == released and released[-1] == ('left', 'release'), list(observed.inputs)
    finally:
        await session.detach()


async def check_match_menu(page, observed, output, insets):
    async def check_targets(*selectors):
        for selector in selectors:
            safe = await page.locator(selector).evaluate("""(el, inset) => {
              const r = el.getBoundingClientRect();
              const hit = document.elementFromPoint(r.x + r.width/2, r.y + r.height/2);
              return r.width >= 44 && r.height >= 44 && el.contains(hit) &&
                r.left >= inset.left && r.right <= innerWidth - inset.right &&
                r.top >= inset.top && r.bottom <= innerHeight - inset.bottom;
            }""", insets)
            assert safe, (selector, page.viewport_size)

    match = observed.state['matchId']
    await page.locator('#settings-open').tap()
    for size in (PORTRAIT, {'width': 320, 'height': 568}, {'width': 568, 'height': 320}, LANDSCAPE):
        await page.set_viewport_size(size)
        await check_targets('#settings-close', '#fullscreen-toggle', '.battle-camera-option', '#leave-button', '#settings-done')
        assert await page.locator('.settings-scroll').evaluate('el => el.scrollWidth <= el.clientWidth')
        if size in (PORTRAIT, LANDSCAPE):
            await save_screen(page, output, f"menu-{size['width']}")
    speed = page.locator('#stick-speed')
    movement = page.locator('#movement-mode')
    await speed.scroll_into_view_if_needed()
    await check_targets('#stick-speed')
    assert await speed.input_value() == 'normal' and await speed.is_enabled()
    for value in ('slow', 'fast'):
        await speed.select_option(value)
        assert await speed.input_value() == value
    await movement.select_option('step')
    assert await speed.is_disabled()
    await movement.select_option('continuous')
    assert await speed.is_enabled() and await speed.input_value() == 'fast'
    await speed.select_option('normal')
    assert await speed.input_value() == 'normal'
    for mode in ('stick', 'arrows'):
        label = f'.touch-control-choice label:has(input[value={mode}])'
        await page.locator(label).scroll_into_view_if_needed()
        await check_targets(label)
    await page.locator('.touch-control-choice label:has(input[value=arrows])').tap()
    await check_touch_control(page, 'arrows')
    assert await speed.is_hidden()
    await page.locator('.settings-scroll').evaluate('el => el.scrollTop = el.scrollHeight')
    await check_targets('#settings-close', '#leave-button', '#settings-done')
    leave = page.locator('#settings-dialog #leave-button')
    box = await leave.bounding_box()
    await leave.tap()
    await check_targets('#leave-cancel', '#leave-confirm')
    # A fast second tap at the old exit position must never confirm.
    await page.touchscreen.tap(box['x'] + box['width']/2, box['y'] + box['height']/2)
    assert observed.leaves == 0 and observed.state['matchId'] == match
    await page.locator('#leave-cancel').tap()
    await page.locator('#settings-dialog').wait_for(state='hidden')
    await check_touch_control(page, 'arrows')
    controls = {entry['action']: entry for entry in (await geometry(page))['targets']}
    assert controls['left']['x'] > controls['place_orb']['right'], controls
    observed.inputs.clear()
    await page.locator('.dpad [data-action="left"]').tap()
    await until(lambda: ('left', 'press') in observed.inputs, 'touch resumes after cancelling leave')
    await page.locator('#settings-open').tap()
    assert await page.locator('.settings-scroll').evaluate('el => el.scrollTop === 0')
    await leave.tap()
    await page.keyboard.press('Escape')
    await page.locator('#settings-dialog').wait_for(state='hidden')
    assert observed.leaves == 0 and observed.state['matchId'] == match
    await page.locator('#settings-open').tap()
    await leave.tap()
    await page.set_viewport_size(PORTRAIT)
    await check_targets('#leave-cancel', '#leave-confirm')
    await save_screen(page, output, 'leave')
    await page.locator('#leave-confirm').tap()
    await screen(page, 'lobby')
    await until(lambda: observed.leaves == 1, 'exactly one confirmed leave')


async def duel(browser, base, output):
    first, observed = await client(browser, base, LANDSCAPE)
    second, opponent = await client(browser, base, PORTRAIT)
    try:
        for page in (first, second):
            await page.locator('#quick-duel').tap()
        await asyncio.gather(screen(first, 'battle'), screen(second, 'battle'))
        await until(lambda: all(peer.state.get('mode') == 'duel' and len(peer.state['players']) == 2
                                for peer in (observed, opponent)),
                    'two guests enter the same duel')
        assert observed.state['roomId'] == opponent.state['roomId']
        assert_arena(observed.state, DUEL_ARENA)
        await second.bring_to_front()
        right = await settled_portrait_columns(second, opponent)
        await first.bring_to_front()
        await first.set_viewport_size(PORTRAIT)
        left = await settled_portrait_columns(first, observed)
        assert left['firstColumn'] == 0 and right['firstColumn'] == observed.state['arena']['width'] - 9, (left, right)
        await check_touch_control(first, 'arrows')
        await first.locator('#settings-open').tap()
        assert await first.locator('#stick-speed').is_hidden()
        await first.locator('.touch-control-choice label:has(input[value=stick])').tap()
        assert await first.locator('#stick-speed').is_visible()
        await first.locator('#settings-done').tap()
        await check_touch_control(first, 'stick')
        await check_touch_control(second, 'arrows')
        await rotate_held_stick(first, observed)
        bounds = await geometry(first)
        bounds['spawnCameras'] = [left, right]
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
        cdp = await first.context.new_cdp_session(first)
        insets = {'left': 24, 'right': 12, 'bottom': 12, 'top': 6}
        await cdp.send('Emulation.setSafeAreaInsetsOverride', {'insets': insets})
        for target in (await geometry(first))['targets']:
            assert target['x'] >= insets['left'] and target['right'] <= 667 - insets['right'], target
            assert target['bottom'] <= 375 - insets['bottom'], target
        await check_camera_options(first, observed)
        await check_match_menu(first, observed, output, insets)
        await cdp.detach()
        assert not (observed.errors or opponent.errors), [observed.errors, opponent.errors]
        return bounds
    except Exception:
        await save_screen(first, output, 'duel-failure')
        raise
    finally:
        await second.close()
        await first.close()


async def run(output, measure_field):
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='mobile-hud-') as directory:
        evidence = shell['Evidence'](Path(directory))
        options = {'NODE_OPTIONS': '--import ./test/fixtures/dart-drops.mjs'}
        async with shell['server'](True, evidence, runtime_limits=options) as base, async_playwright() as playwright:
            browser = await playwright.chromium.launch(executable_path=shutil.which('chromium'), args=['--no-sandbox'])
            try:
                if measure_field:
                    await field_measurements(browser, base, output)
                    return
                portrait = await team(browser, base, output)
                landscape = await duel(browser, base, output)
                print(json.dumps({'teamPortrait': portrait, 'duelLandscape': landscape}, ensure_ascii=False))
            finally:
                await browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=Path('/tmp/mobile-hud'))
    parser.add_argument('--measure-field', action='store_true', help='Measure actual garden pixels at four mobile screen sizes.')
    args = parser.parse_args()
    asyncio.run(run(args.output, args.measure_field))

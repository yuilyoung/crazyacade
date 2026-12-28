"""Focused real-input acceptance for the bounded game scene shell.

Run: python scripts/game-shell-smoke.py --output /tmp/game-shell-evidence
Requires Python Playwright, Chromium and installed Server dependencies. Starts
isolated localhost servers with guests disabled (practice/auth gate) and enabled
(two-human duel). Observes public WebSocket messages only: never changes game
state, simulation clocks, client stores, or server gameplay. Screenshots and
measurements are retained even on failure. --ready-only checks initial mounting.
"""
import argparse
import asyncio
from collections import deque
from contextlib import asynccontextmanager
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import time
import traceback
import urllib.request

from playwright.async_api import TimeoutError as PlaywrightTimeoutError, async_playwright
from arena_smoke_helpers import CANAL_ARENA, DUEL_ARENA, TEAM_ARENA, assert_arena, blast, click_match_control, route

ROOT = Path(__file__).resolve().parents[1]
VIEWPORTS = [(1920, 1080, False), (1440, 900, False), (1280, 720, False), (390, 844, True), (844, 390, True)]
MEASURE = r"""() => {
 const rect = e => {if(!e)return null;const r=e.getBoundingClientRect(),s=getComputedStyle(e);return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom,clientWidth:e.clientWidth,clientHeight:e.clientHeight,scrollWidth:e.scrollWidth,scrollHeight:e.scrollHeight,scrollTop:e.scrollTop,display:s.display,overflowX:s.overflowX,overflowY:s.overflowY};};
 const shell=document.querySelector('#game-shell'),canvas=document.querySelector('#arena');
 const wrapper=canvas?.closest('.arena-wrap');
 const camera=wrapper?.dataset.camera??null;
 const followAllowed = matchMedia('(any-pointer: coarse)').matches && shell?.dataset.training === 'false'
   && shell?.dataset.spectating !== 'true' && document.body.dataset.reducedMotion !== 'true'
   && wrapper?.dataset.overview !== 'true';
 let clipping=[], visible=canvas ? {...rect(canvas)} : null;
 if(canvas && visible.width && visible.height) for(let e=canvas.parentElement;e;e=e.parentElement){
   const s=getComputedStyle(e),r=e.getBoundingClientRect();
   if(s.overflowX!=='visible' || s.overflowY!=='visible'){
     const box={selector:e.id?'#'+e.id:e.className,left:r.left+e.clientLeft,top:r.top+e.clientTop,right:r.left+e.clientLeft+e.clientWidth,bottom:r.top+e.clientTop+e.clientHeight,overflowX:s.overflowX,overflowY:s.overflowY};clipping.push(box);
     if(s.overflowX!=='visible'){visible.x=Math.max(visible.x,box.left);visible.right=Math.min(visible.right,box.right);}
     if(s.overflowY!=='visible'){visible.y=Math.max(visible.y,box.top);visible.bottom=Math.min(visible.bottom,box.bottom);}
   }
 }
 if(visible){visible.width=Math.max(0,visible.right-visible.x);visible.height=Math.max(0,visible.bottom-visible.y);}
 const worldOverlays = {};
 for (const selector of ['#battle-hud', '.touch-controls .dpad', '.touch-controls .action-buttons', '.field-kit', '.pickup-card']) {
   const box = rect(document.querySelector(selector));
   if (box?.width && box?.height) worldOverlays[selector] = box;
 }
 const controls={};for(const e of document.querySelectorAll('#settings-open,#fullscreen-toggle,#leave-button,.touch-controls [data-action]')){const r=rect(e);if(r.width&&r.height){const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);controls[e.id||e.dataset.action]={...r,inBattle:!!e.closest(".battle"),hit:!!hit&&(e===hit||e.contains(hit))};}}
 const scene=shell?.dataset.screen;
 let saved={};try{saved=JSON.parse(localStorage.getItem('popPop:playPreferences')||'{}');}catch{}
 return {viewport:{width:innerWidth,height:innerHeight,dpr:devicePixelRatio},scene,scrollX,scrollY,
   document:rect(document.documentElement),body:rect(document.body),shell:rect(shell),
   header:rect(document.querySelector('.shell-header')),activeScene:rect(document.querySelector('#screen-'+scene)),
   content:rect(document.querySelector('#screen-'+scene+'>.shell-scene-content')),battle:rect(document.querySelector('.battle')),
   slot:rect(document.querySelector('.shell-arena-slot')),wrapper:rect(wrapper),camera,followAllowed,worldOverlays,
   canvas:rect(canvas),visibleCanvas:visible,clipping,buffer:canvas?[canvas.width,canvas.height]:null,controls,
   fullscreen:document.fullscreenElement?.id||null,settingsOpen:!!document.querySelector('#settings-dialog')?.open,
   dialog:rect(document.querySelector('#settings-dialog')),bodyFocused:document.body.classList.contains('arena-focus'),
   savedFocus:saved.focus??false,focusPressed:document.querySelector('#focus-toggle')?.getAttribute('aria-pressed')};
}"""


async def until(predicate, label, timeout=8):
    deadline = time.monotonic() + timeout
    while not predicate():
        if time.monotonic() >= deadline:
            raise AssertionError(f'Timed out: {label}')
        await asyncio.sleep(.025)


class PublicState:
    def __init__(self, page):
        self.messages = deque(maxlen=240)
        self.inputs = deque(maxlen=240)
        self.leaves = 0
        self.state = {}
        self.player_id = None
        self.errors = []
        page.on('pageerror', lambda error: self.errors.append(str(error)))
        def observe(ws):
            ws.on('framereceived', self.receive)
            ws.on('framesent', self.sent)
        page.on('websocket', observe)

    def sent(self, frame):
        message = json.loads(frame)
        if message.get('type') == 'input':
            self.inputs.append((message['action'], message.get('phase', 'press')))
        elif message.get('type') == 'leave':
            self.leaves += 1

    def receive(self, frame):
        try:
            message = json.loads(frame)
        except (TypeError, ValueError):
            return
        self.messages.append(message)
        if message.get('type') == 'joined':
            self.player_id = message.get('playerId')
        if message.get('type') == 'state':
            self.state = message

    def me(self):
        return next((p for p in self.state.get('players', []) if p['id'] == self.player_id), {})


class Evidence:
    def __init__(self, directory):
        self.directory = directory
        directory.mkdir(parents=True, exist_ok=True)
        self.measurements = {}
        self.results = []

    async def capture(self, page, name):
        data = await page.evaluate(MEASURE)
        self.measurements[name] = data
        (self.directory / 'measurements.json').write_text(json.dumps(self.measurements, ensure_ascii=False, indent=2))
        await page.screenshot(path=str(self.directory / f'{name}.png'))
        return data

    def result(self, name, status, **details):
        value = {'scenario': name, 'status': status, **details}
        self.results.append(value)
        (self.directory / 'results.json').write_text(json.dumps(self.results, ensure_ascii=False, indent=2))
        print(json.dumps(value, ensure_ascii=False), flush=True)


@asynccontextmanager
async def server(guests, evidence, *, runtime_limits=None, log_label=None):
    # The server is isolated from any configured production auth/storage service.
    with socket.socket() as listener:
        listener.bind(('127.0.0.1', 0))
        port = listener.getsockname()[1]
    name = log_label or ('dev-guests' if guests else 'production-guests-off')
    with tempfile.TemporaryDirectory(prefix='poppop-shell-results-') as storage:
        env = dict(os.environ, PORT=str(port), HOST='127.0.0.1', ALLOW_DEV_GUESTS=str(guests).lower(),
                   SUPABASE_URL='', SUPABASE_ANON_KEY='', SUPABASE_SERVICE_ROLE_KEY='', RESULT_OUTBOX_DIR=storage)
        env.update(runtime_limits or {})
        with (evidence.directory / f'{name}-server.log').open('w+') as log:
            process = subprocess.Popen(['node', 'src/index.js'], cwd=ROOT / 'Server', env=env, stdout=log, stderr=log)
            base = f'http://127.0.0.1:{port}'
            try:
                for _ in range(100):
                    if process.poll() is not None:
                        log.seek(0)
                        raise AssertionError(f'{name} server stopped: {log.read()}')
                    try:
                        with urllib.request.urlopen(base + '/health', timeout=.3) as response:
                            if response.status == 200:
                                break
                    except OSError:
                        await asyncio.sleep(.05)
                else:
                    raise AssertionError(f'{name} server did not become healthy')
                yield base
            finally:
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait(timeout=2)


async def screen(page, name):
    await page.wait_for_function('(name)=>document.querySelector("#game-shell")?.dataset.screen===name', arg=name, timeout=8000)
    await page.locator(f'#screen-{name}').wait_for(state='visible')


async def open_lobby(page):
    await screen(page, 'title')
    await page.locator('#screen-title .shell-title-actions [data-screen="lobby"]').click()
    await screen(page, 'lobby')


def assert_document(data):
    width, height = data['viewport']['width'], data['viewport']['height']
    assert abs(data['scrollX']) <= 1 and abs(data['scrollY']) <= 1, f'document scrolled: {data["scrollX"]}, {data["scrollY"]}'
    assert data['document']['scrollWidth'] <= width + 1, f'document horizontal overflow: {data["document"]}'
    assert data['document']['scrollHeight'] <= height + 1, f'document vertical overflow: {data["document"]}'
    assert abs(data['shell']['height'] - height) <= 1, f'shell height differs from viewport: {data["shell"]}'


def assert_board(data, controls=True):
    assert_document(data)
    canvas, visible = data['canvas'], data['visibleCanvas']
    assert visible['width'] > 100 and visible['height'] > 100, f'board collapsed: {visible}'
    if data['camera'] == 'follow':
        assert data['followAllowed'], 'restricted view must show the complete map'
        # The camera crops the world at the inner border of the arena wrapper.
        # A short or misplaced canvas would leave an unpainted strip here.
        wrapper = data['wrapper']
        for dimension, client in [('width', 'clientWidth'), ('height', 'clientHeight')]:
            assert abs(visible[dimension] - wrapper[client]) <= 2, f'world does not fill camera: {visible}, {wrapper}'
        for name, rect in data['worldOverlays'].items():
            overlap_x = min(rect['right'], visible['right']) - max(rect['x'], visible['x'])
            overlap_y = min(rect['bottom'], visible['bottom']) - max(rect['y'], visible['y'])
            assert min(overlap_x, overlap_y) <= 2, f'{name} covers the visible world: {rect}, world={visible}'
        board = wrapper
    else:
        assert visible['width'] >= canvas['width'] - 2 and visible['height'] >= canvas['height'] - 2, f'board clipped: canvas={canvas}, visible={visible}, ancestors={data["clipping"]}'
        board = canvas
    assert (board['x'] >= -1 and board['y'] >= -1 and board['right'] <= data['viewport']['width'] + 1
            and board['bottom'] <= data['viewport']['height'] + 1), f'board outside viewport: {board}'
    if controls:
        for name, rect in data['controls'].items():
            assert rect['x'] >= -1 and rect['y'] >= -1 and rect['right'] <= data['viewport']['width'] + 1 and rect['bottom'] <= data['viewport']['height'] + 1, f'{name} outside viewport: {rect}'
            if rect['inBattle']:
                battle = data['battle']
                assert (rect['x'] >= battle['x'] - 1 and rect['y'] >= battle['y'] - 1
                        and rect['right'] <= battle['right'] + 1 and rect['bottom'] <= battle['bottom'] + 1), f'{name} clipped at battle edge: {rect}, battle={battle}'
            assert rect['hit'], f'{name} is covered or clipped: {rect}'


def assert_local_tile_in_view(data, state, player):
    canvas, arena = data['canvas'], state['arena']
    tile_x, tile_y = canvas['width'] / arena['width'], canvas['height'] / arena['height']
    assert abs(tile_x - tile_y) <= 1, f'distorted map tiles: {tile_x}, {tile_y}'
    x = canvas['x'] + player['x'] * tile_x
    y = canvas['y'] + (arena['height'] - 1 - player['y']) * tile_y
    view = data['visibleCanvas']
    assert (view['x'] - 1 <= x and x + tile_x <= view['right'] + 1 and view['y'] - 1 <= y
            and y + tile_y <= view['bottom'] + 1), f'local tile clipped at {x}, {y} in {view}'


async def capture_layout(page, evidence, name, battle=False):
    data = await evidence.capture(page, name)
    (assert_board if battle else assert_document)(data)
    return data


async def check_internal_scroll(page, evidence, name):
    before = await page.evaluate(MEASURE)
    box = before['content']
    limit = box['scrollHeight'] - box['clientHeight']
    if limit <= 5:
        return False
    start = box['scrollTop']
    direction = 1 if limit - start >= start else -1
    selector = f'#screen-{before["scene"]}>.shell-scene-content'
    await page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
    await page.mouse.wheel(0, direction * 600)
    try:
        await page.wait_for_function(
            '({selector, start, direction}) => direction * (document.querySelector(selector).scrollTop - start) > 0',
            arg={'selector': selector, 'start': start, 'direction': direction}, timeout=5000)
    except PlaywrightTimeoutError as error:
        end = await page.locator(selector).evaluate('element => element.scrollTop')
        raise AssertionError(f'{selector} did not scroll after wheel input (start={start}, end={end}, max={limit}, direction={direction})') from error
    after = await evidence.capture(page, name)
    assert_document(after)
    assert direction * (after['content']['scrollTop'] - start) > 0, 'scene content lost wheel displacement before capture'
    assert after['header']['y'] == before['header']['y'], 'header moved with scene scroll'
    return True


async def settings_round_trip(page, evidence, name, fullscreen=False):
    if fullscreen:
        await page.locator('#settings-open').click()
    else:
        await page.keyboard.down('Escape')
        await page.keyboard.down('Escape')
        await page.keyboard.up('Escape')
    await page.wait_for_function('document.querySelector("#settings-dialog").open')
    await page.locator('#text-scale').select_option('130')
    await page.locator('#effect-level').select_option('minimal')
    data = await evidence.capture(page, name + '-settings')
    assert_document(data)
    assert data['dialog']['width'] > 100 and data['dialog']['bottom'] <= data['viewport']['height'] + 1
    if fullscreen:
        assert data['fullscreen'] == 'game-shell'
        assert await page.locator('#settings-dialog').evaluate('(dialog)=>document.fullscreenElement.contains(dialog)'), 'settings is outside fullscreen subtree'
    await page.locator('#settings-close').click()
    await page.wait_for_function('!document.querySelector("#settings-dialog").open')
    await capture_layout(page, evidence, name + '-large-text-minimal', battle=True)
    await page.locator('#settings-open').click()
    await page.locator('#text-scale').select_option('100')
    await page.locator('#effect-level').select_option('full')
    await page.locator('#settings-close').click()


async def native_escape(page):
    # Headless Chromium needs the platform key code to dispatch the browser's
    # native fullscreen accelerator. This is actual keyboard input, not a DOM
    # event, script call to exitFullscreen(), or a change to application state.
    session = await page.context.new_cdp_session(page)
    try:
        key = {'key': 'Escape', 'code': 'Escape', 'windowsVirtualKeyCode': 27, 'nativeVirtualKeyCode': 27}
        await session.send('Input.dispatchKeyEvent', {'type': 'rawKeyDown', **key})
        await session.send('Input.dispatchKeyEvent', {'type': 'keyUp', **key})
    finally:
        await session.detach()


async def fullscreen_transition(page, action, target, timeout=6000):
    # Chromium may update fullscreenElement before dispatching fullscreenchange.
    # Observe the native event independently of the app state checked in the capture.
    transition = await page.evaluate_handle("""target => {
        const transition = { target, observed: false };
        function changed() {
            if ((document.fullscreenElement?.id ?? null) !== target) return;
            transition.observed = true;
            document.removeEventListener('fullscreenchange', changed);
        }
        document.addEventListener('fullscreenchange', changed);
        return transition;
    }""", target)
    try:
        await action()
        await page.wait_for_function(
            'change => change.observed && (document.fullscreenElement?.id ?? null) === change.target',
            arg=transition, timeout=timeout)
    finally:
        await transition.dispose()


async def touch_steering(page, observed, evidence, label):
    """Use the two blocked directions beside the spawn so the match can continue unchanged."""
    pad = page.locator('.touch-controls .dpad')
    assert await page.locator('body').get_attribute('data-touch-control') == 'arrows'
    assert await pad.locator('.stick-cap').is_hidden()
    arrows = pad.locator('button[data-action]:not(#needle-button)')
    assert await arrows.evaluate_all("""buttons => buttons.length === 4 && buttons.every(button =>
      getComputedStyle(button).opacity === '1' && getComputedStyle(button).visibility === 'visible')""")
    session = await page.context.new_cdp_session(page)

    async def point(locator):
        box = await locator.bounding_box()
        return {'x': box['x'] + box['width'] / 2, 'y': box['y'] + box['height'] / 2, 'id': 1}

    async def touch(kind, position=None):
        await session.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [position] if position else []})

    async def wait_ticks():
        tick = observed.state['tick']
        await until(lambda: observed.state.get('tick', 0) >= tick + 2, 'two server ticks during gesture')

    left = await point(pad.locator('[data-action="left"]'))
    down = await point(pad.locator('[data-action="down"]'))
    center = await point(pad)
    def offset(dx, dy):
        return {**center, 'x': center['x'] + dx, 'y': center['y'] + dy}

    try:
        await page.locator('#arena').focus()
        await touch('touchStart', down)
        await page.keyboard.down('ArrowLeft')
        await wait_ticks()
        assert await pad.get_attribute('data-direction') == 'down'
        assert ('left', 'press') not in observed.inputs and ('down', 'press') in observed.inputs
        # A few pixels across the left/down seam should not send left or drop down.
        for dx, dy in [(-27, 30), (-30, 27), (-27, 30), (-30, 27)]:
            await touch('touchMove', offset(dx, dy))
            assert await pad.get_attribute('data-direction') == 'down', 'diagonal thumb wobble switched arrows'
        assert ('left', 'press') not in observed.inputs
        await touch('touchMove', left)
        await until(lambda: ('left', 'press') in observed.inputs, 'touch slides to a new direction')
        assert await pad.get_attribute('data-direction') == 'left'
        observed.inputs.clear()
        await touch('touchMove', down)
        await until(lambda: ('down', 'press') in observed.inputs, 'touch turns back')
        assert await pad.get_attribute('data-direction') == 'down'
        observed.inputs.clear()
        await touch('touchMove', center)
        await until(lambda: ('down', 'release') in observed.inputs and ('left', 'repeat') in observed.inputs,
                    'held key resumes when thumb enters the neutral hub')
        assert await pad.get_attribute('data-direction') == 'left'
        await page.keyboard.up('ArrowLeft')
        await until(lambda: ('left', 'release') in observed.inputs, 'keyboard fallback released')
        observed.inputs.clear()
        await wait_ticks()
        assert not observed.inputs and not await pad.get_attribute('data-direction'), 'movement continued in the neutral hub'
        await touch('touchMove', down)
        await until(lambda: ('down', 'press') in observed.inputs, 'finger can return to pad without lifting')
        # Moving beyond a digital key must stop motion, even with pointer capture.
        await touch('touchMove', {**center, 'x': center['x'] + 78})
        await until(lambda: ('down', 'release') in observed.inputs, 'sliding outside arrows released the hold')
        assert not await pad.get_attribute('data-direction')
        observed.inputs.clear()
        await touch('touchMove', down)
        await until(lambda: ('down', 'press') in observed.inputs, 'slide back onto a key')
        await capture_layout(page, evidence, label + '-touch-steering', battle=True)
        await touch('touchEnd')
        await until(lambda: ('down', 'release') in observed.inputs, 'finger lift releases direction')
        assert not await pad.get_attribute('data-direction'), 'finger lift left a direction pressed'
    finally:
        await session.detach()


async def tap_inside_arrow_rim(page, observed):
    pad = await page.locator('.touch-controls .dpad').bounding_box()
    edge, y = pad['x'] + pad['width'], pad['y'] + pad['height'] / 2
    initial = observed.me()['x']
    await page.touchscreen.tap(edge + 16, y)
    tick = observed.state['tick']
    await until(lambda: observed.state['tick'] >= tick + 2, 'wait after out-of-range tap')
    assert observed.me()['x'] == initial, 'a distant touch moved the player'
    await page.touchscreen.tap(edge + 12, y)
    await until(lambda: observed.me()['x'] == initial + 1, 'edge tap moves the player one tile')


async def practice_case(browser, base, evidence, width, height, mobile):
    label = f'{width}x{height}'
    context = await browser.new_context(viewport={'width': width, 'height': height}, screen={'width': width, 'height': height},
                                        has_touch=mobile, is_mobile=mobile, device_scale_factor=1)
    page = await context.new_page()
    page.set_default_timeout(6000)
    observed = PublicState(page)
    try:
        await page.goto(base, wait_until='domcontentloaded')
        await capture_layout(page, evidence, label + '-title')
        await open_lobby(page)
        await capture_layout(page, evidence, label + '-lobby')
        await page.locator('#screen-lobby .shell-lobby-menu [data-screen="loadout"]').click()
        await screen(page, 'loadout')
        await page.locator('input[name="characterId"][value="bibi"]').check()
        await page.locator('input[name="skinId"][value="mint"]').check()
        await page.locator('#orb-skin').select_option('duck')
        await capture_layout(page, evidence, label + '-loadout')
        await page.locator('#screen-loadout .shell-scene-actions [data-screen="maps"]').click()
        await screen(page, 'maps')
        await page.locator('input[name="mapId"][value="lagoon"]').check()
        await page.locator('input[name="mapId"][value="garden"]').check()
        await capture_layout(page, evidence, label + '-maps')
        internal_scroll = await check_internal_scroll(page, evidence, label + '-maps-scrolled')
        await page.locator('#practice-button').click()
        await until(lambda: observed.state.get('phase') == 'playing', 'practice playing')
        await screen(page, 'battle')
        state = observed.state
        assert state['practice'] is True
        assert_arena(state)
        assert len(state['players']) == 8 and sum(bool(p.get('isBot')) for p in state['players']) == 7
        assert observed.me()['characterId'] == 'bibi' and observed.me()['skinId'] == 'mint' and observed.me()['orbSkinId'] == 'duck'
        board = await capture_layout(page, evidence, label + '-battle', battle=True)
        visible = board['visibleCanvas']
        coverage = visible['width'] * visible['height'] / (width * height)
        if mobile:
            assert board['camera'] == 'follow', f'{label} did not start in follow mode'
            min_fraction = .45 if width < height else .55
            assert coverage >= min_fraction, f'only {coverage:.1%} of {label} contains the map'
            assert any(visible[dim] < board['canvas'][dim] - 2 for dim in ['width', 'height']), 'follow camera did not magnify the world'
            for name in ('settings-open', 'up', 'left', 'down', 'right', 'place_orb'):
                control = board['controls'].get(name)
                assert control and min(control['width'], control['height']) >= 44, f'{name} needs a visible 44px target: {control}'
            assert_local_tile_in_view(board, state, observed.me())
        else:
            assert board['camera'] is None, 'desktop must show the whole board'
        if width == 1920:
            assert board['visibleCanvas']['height'] >= 960, board['visibleCanvas']
            assert board['buffer'][0] >= board['canvas']['width'] - 1, board['buffer']
            assert board['buffer'][1] >= board['canvas']['height'] - 1, board['buffer']
            assert await page.locator('#settings-dialog #roster .roster-player').count() == 8
        assert await page.locator('.shell-header').is_hidden()
        assert await page.locator('.shell-statusbar').is_hidden()
        assert await page.locator('#player-stats').is_visible()
        assert '위' in await page.locator('#player-stats').inner_text()
        assert await page.locator('.touch-controls').is_visible() == mobile
        up_button = page.locator('.dpad [data-action="up"]')
        assert await up_button.get_attribute('aria-keyshortcuts') == 'w ArrowUp'
        assert await up_button.locator('kbd').is_hidden()
        if mobile:
            await touch_steering(page, observed, evidence, label)
        # Verify an actual tile move, not just a highlighted arrow or a sent message.
        initial = observed.me().copy()
        await page.locator('#arena').focus()
        if mobile:
            await tap_inside_arrow_rim(page, observed)
        else:
            await page.keyboard.press('ArrowRight')
        await until(lambda: observed.me().get('x') == initial['x'] + 1, 'actual player movement')
        bombs = observed.me()['bombsPlaced']
        await page.keyboard.press('Space')
        await until(lambda: observed.me().get('bombsPlaced', 0) > bombs, 'actual bomb placement')
        # Leave the new bomb's blast via the clear spawn corridor before UI checks.
        await page.keyboard.press('ArrowRight')
        await until(lambda: observed.me().get('x') == initial['x'] + 2, 'escape along spawn corridor')
        await page.keyboard.press('ArrowUp')
        await until(lambda: observed.me().get('y') == initial['y'] + 1, 'turn out of blast')
        before = await page.evaluate(MEASURE)
        await page.mouse.move(width / 2, height / 2)
        await page.mouse.wheel(0, 900)
        await page.wait_for_timeout(150)
        after = await capture_layout(page, evidence, label + '-battle-wheel', battle=True)
        wheel_anchor = 'wrapper' if mobile else 'canvas'
        assert abs(after[wheel_anchor]['y'] - before[wheel_anchor]['y']) <= 1, 'wheel moved battle viewport'
        if mobile:
            assert_local_tile_in_view(after, observed.state, observed.me())
        async def toggle_fullscreen():
            await click_match_control(page, '#fullscreen-toggle', touch=mobile)
            assert not await page.locator('#settings-dialog').evaluate('dialog => dialog.open')
        await fullscreen_transition(page, toggle_fullscreen, 'game-shell')
        await capture_layout(page, evidence, label + '-fullscreen', battle=True)
        await settings_round_trip(page, evidence, label + '-fullscreen', fullscreen=True)
        # Use the browser Escape key, never evaluate exitFullscreen() or edit state.
        await fullscreen_transition(page, lambda: native_escape(page), None, timeout=3000)
        exited = await capture_layout(page, evidence, label + '-native-escape', battle=True)
        assert not exited['bodyFocused'] and not exited['savedFocus'] and exited['focusPressed'] == 'false', 'native fullscreen exit leaves stale focus state'
        await settings_round_trip(page, evidence, label + '-windowed')
        assert not (await page.evaluate(MEASURE))['bodyFocused'], 'unrelated settings reapplied stale focus mode'
        await fullscreen_transition(page, toggle_fullscreen, 'game-shell')
        await fullscreen_transition(page, toggle_fullscreen, None)
        await capture_layout(page, evidence, label + '-toggle-exit', battle=True)
        assert not observed.errors, observed.errors
        await click_match_control(page, '#leave-button', touch=mobile)
        await screen(page, 'lobby')
        await page.locator('#screen-lobby .shell-lobby-menu [data-screen="ranking"]').click()
        await screen(page, 'ranking')
        await capture_layout(page, evidence, label + '-ranking')
        evidence.result(label, 'passed', actualMovement=True, actualBomb=True, players=8, arena=TEAM_ARENA,
                        boardView=board['camera'] or 'overview', visibleBoardCss=[round(visible['width']), round(visible['height'])],
                        viewportCoverage=round(coverage, 3), internalSceneScroll=internal_scroll, nativeEscape=True, errors=observed.errors)
    except Exception as error:
        await evidence.capture(page, label + '-FAILURE')
        evidence.result(label, 'failed', error=str(error), pageErrors=observed.errors, traceback=traceback.format_exc())
        raise
    finally:
        await context.close()


async def auth_gate_case(browser, base, evidence):
    context = await browser.new_context(viewport={'width': 1280, 'height': 720})
    page = await context.new_page()
    observed = PublicState(page)
    try:
        await page.goto(base, wait_until='domcontentloaded')
        await page.locator('#screen-title [data-play="practice"]').click()
        await screen(page, 'battle')
        await until(lambda: observed.state.get('practice') and len(observed.state.get('players', [])) == 8,
                    'direct guest practice with seven bots')
        practice_player = observed.player_id
        await page.locator('#leave-button').click()
        await screen(page, 'lobby')
        await page.locator('#lobby-ranked').click()
        await screen(page, 'login')
        await page.locator('#member-back').click()
        await screen(page, 'lobby')
        await page.locator('#quick-friends').click()
        await screen(page, 'maps')
        room = await page.locator('#room-id').input_value()
        assert room.startswith('pop-')
        await page.locator('#human-slots').select_option('4')
        await page.locator('#team-preference').select_option('blue')
        await page.locator('#screen-maps .shell-back[data-screen="lobby"]').click()
        await screen(page, 'lobby')
        await page.locator('#quick-friends').click()
        await screen(page, 'maps')
        assert await page.locator('#room-id').input_value() == room, 'reopening setup regenerated the friend room'
        assert await page.locator('#human-slots').input_value() == '4'
        assert await page.locator('#team-preference').input_value() == 'blue'
        await page.locator('#join-button').click()
        await screen(page, 'login')
        await capture_layout(page, evidence, 'guest-off-online-auth-gate')
        assert observed.player_id == practice_player and observed.state.get('practice'), 'guest unexpectedly joined an online room'
        assert await page.locator('#member-form').is_visible()
        assert await page.locator('#member-submit').is_disabled(), 'unconfigured auth must explain unavailability'
        await page.locator('#member-back').click()
        await screen(page, 'lobby')
        assert not observed.errors, observed.errors
        evidence.result('production-guest-off-auth-gate', 'passed', guestPractice=True, onlineRoomJoined=False, loginFormVisible=True, unavailableServiceExplained=True)
    finally:
        await context.close()


async def duel_actor_art(page, state, victim):
    """Identify the atlas actually painted at each stationary player's tile on this client."""
    await page.bring_to_front()
    probe = Path(__file__).with_name('fixtures') / 'duel-actor-art.js'
    arena = await page.locator('#arena').element_handle()
    return await arena.evaluate_handle(probe.read_text(), {'players': state['players'], 'arena': state['arena'], 'victim': victim})


async def duel_case(browser, base, evidence):
    contexts, pages, observations = [], [], []
    room = f'shell-duel-{time.time_ns()}'
    outfits = [('bibi', 'astronaut'), ('nori', 'tabby')]
    try:
        for index in range(2):
            context = await browser.new_context(viewport={'width': 1280, 'height': 720})
            contexts.append(context)
            page = await context.new_page()
            pages.append(page)
            observed = PublicState(page)
            observations.append(observed)
            await page.goto(base, wait_until='domcontentloaded')
            await open_lobby(page)
            await page.locator('#screen-lobby [data-screen=loadout]').click()
            character, skin = outfits[index]
            await page.locator(f'[name=characterId][value="{character}"]').check()
            await page.locator(f'[name=skinId][value="{skin}"]').check()
            await page.locator('#screen-loadout .shell-scene-actions [data-screen=maps]').click()
            await screen(page, 'maps')
            await page.locator('#mode').select_option('duel')
            await page.locator('input[name=mapId][value=festival]').check()
            await page.locator('#room-id').fill(room)
            await page.locator('#item-mode').uncheck()
            await page.locator('#join-button').click()
            if index == 0:
                await screen(page, 'waiting')
                await until(lambda: observed.state.get('phase') == 'waiting', 'one-human waiting room')
                assert len(observed.state['players']) == 1
                await capture_layout(page, evidence, 'duel-one-human-waiting')
        identities, resting, probes = {}, [], []
        for index, (page, observed) in enumerate(zip(pages, observations)):
            await until(lambda: observed.state.get('phase') == 'playing', 'two-human duel playing')
            await screen(page, 'battle')
            assert_arena(observed.state, DUEL_ARENA)
            assert len(observed.state['players']) == 2 and not any(p.get('isBot') for p in observed.state['players'])
            assert (observed.me()['characterId'], observed.me()['skinId']) == outfits[index]
            assert {(p['characterId'], p['skinId']) for p in observed.state['players']} == set(outfits)
        victim, attacker = observations
        victim_cell = victim.me()['x'], victim.me()['y']
        at_victim = lambda wave: (wave['x'], wave['y']) == victim_cell
        await pages[0].bring_to_front()
        await pages[0].locator('#arena').focus()
        await pages[0].keyboard.press('Space')
        await until(lambda: victim.me().get('bombsPlaced') == 1, 'owner places real bomb')
        await until(lambda: any(at_victim(w) for w in victim.state.get('waves', [])), 'own bomb produces an actual wave')
        assert victim.me()['alive'] and victim.me()['bubbleTicks'] == 0, 'owner must not be trapped by own wave'
        await until(lambda: not any(at_victim(w) for w in victim.state.get('waves', [])), 'own wave expires')
        assert victim.me()['alive'] and victim.me()['bubbleTicks'] == 0

        start = attacker.me()['x'], attacker.me()['y']
        targets = [(victim_cell[0]+1, victim_cell[1]), (victim_cell[0], victim_cell[1]+1)]
        usable = [steps for goal in targets if (steps := route(attacker.state, start, goal, avoid=[victim_cell])) is not None]
        assert usable, 'Festival fixture needs an open route to the victim'
        path = min(usable, key=len)
        await pages[1].bring_to_front()
        await pages[1].locator('#arena').focus()
        for key, x, y in path:
            await pages[1].keyboard.press(key)
            await until(lambda: (attacker.me()['x'], attacker.me()['y']) == (x, y), f'walk attacker to {x},{y}')
        for index, (page, observed) in enumerate(zip(pages, observations)):
            probe = await duel_actor_art(page, observed.state, victim.player_id)
            probes.append(probe)
            painted = await asyncio.wait_for(probe.evaluate('p => p.rest'), timeout=8)
            assert painted['actual'] == painted['expected'], f'Wrong world artwork for observer {index}: {painted}'
            identities['/'.join(outfits[index])] = painted['actual']
            resting.append(painted)
        await capture_layout(pages[0], evidence, 'duel-battle', battle=True)
        await pages[1].bring_to_front()
        await pages[1].locator('#arena').focus()
        await pages[1].keyboard.press('Space')
        await until(lambda: attacker.me().get('bombsPlaced') == 1, 'other player places real bomb')
        await until(lambda: victim.me().get('bubbleTicks', 0) > 0, 'enemy wave catches stationary player')
        assert attacker.me()['bubbleTicks'] == 0, 'other player is immune to their own bomb'
        hits = await asyncio.wait_for(asyncio.gather(*(probe.evaluate('p => p.hit') for probe in probes)), timeout=8)
        for before, hit in zip(resting, hits):
            assert hit['actual'] == before['actual'], f'Explosion changed stationary player tiles or outfits: {hit}'
            assert hit['boardX'] == before['boardX'] and hit['viewportX'] == before['viewportX'], hit
            for cell, origin in before['positions'].items():
                assert abs(hit['positions'][cell] - origin) <= .5, f'Explosion displaced sprite at {cell}: {origin} → {hit}'
        # The victim stays in the real enemy blast and loses when the bubble expires.
        await until(lambda: observations[0].state.get('phase') == 'finished', 'duel result after real enemy elimination', timeout=9)
        for page in pages:
            await screen(page, 'results')
        await capture_layout(pages[0], evidence, 'duel-results')
        assert await pages[0].locator('#scoreboard-rows .score-row').count() == 2
        assert await pages[0].locator('#nextMatchButton').is_hidden(), 'private rooms cannot start an opponent search'
        assert await pages[0].locator('#rescue-recognition').is_hidden(), 'a duel has no teammates to rescue'
        await pages[0].locator('#replay-button').focus()
        await pages[0].keyboard.press('Enter')
        await pages[1].locator('.player-ready-state[data-ready="true"]').wait_for()
        assert '1/2' in await pages[1].locator('#result-ready-status').inner_text()
        assert await pages[0].locator('#replay-button').get_attribute('aria-pressed') == 'true'
        await pages[0].keyboard.press('Enter')
        await pages[1].locator('.player-ready-state[data-ready="true"]').wait_for(state='hidden')
        assert '0/2' in await pages[1].locator('#result-ready-status').inner_text()
        old_round = observations[0].state['round']
        await pages[0].locator('#replay-button').click()
        await pages[1].locator('#replay-button').click()
        for page, observed in zip(pages, observations):
            await until(lambda: observed.state.get('phase') == 'playing' and observed.state.get('round', 0) > old_round, 'both humans ready for rematch')
            await screen(page, 'battle')
        await capture_layout(pages[0], evidence, 'duel-rematch', battle=True)
        assert not any(item.errors for item in observations), [item.errors for item in observations]
        evidence.result('two-human-waiting-battle-result-rematch', 'passed', humanPlayers=2, bots=0, realBombElimination=True,
                        round=observations[0].state['round'], actorArtByObserver=identities)
    except Exception as error:
        for index, page in enumerate(pages):
            await evidence.capture(page, f'duel-player-{index}-FAILURE')
        evidence.result('two-human-waiting-battle-result-rematch', 'failed', error=str(error), pageErrors=[o.errors for o in observations], traceback=traceback.format_exc())
        raise
    finally:
        for context in contexts:
            await context.close()


async def eight_human_case(browser, base, evidence):
    contexts, pages, observations = [], [], []
    room = f'shell-team-{time.time_ns()}'
    scenario = 'eight-human-4v4-canal-invite-combat-rematch'
    invite = None
    cast = ['momo', 'nori', 'bibi', 'toto']

    async def walk(page, observed, goal):
        start = observed.me()['x'], observed.me()['y']
        steps = route(observed.state, start, goal)
        assert steps is not None, f'No walking route from {start} to {goal}'
        await page.bring_to_front()
        await page.locator('#arena').focus()
        for key, x, y in steps:
            await page.keyboard.press(key)
            await until(lambda: (observed.me()['x'], observed.me()['y']) == (x, y),
                        f'keyboard {key} moves player to {x},{y}')

    try:
        for index in range(8):
            viewport = {'width': 1920, 'height': 1080} if index == 0 else {'width': 1280, 'height': 720}
            context = await browser.new_context(viewport=viewport)
            contexts.append(context)
            if index == 0:
                # Observe actual Canvas draws, including images restored from HTTP cache on reload.
                await context.add_init_script("""{
                    const draw = CanvasRenderingContext2D.prototype.drawImage;
                    const seen = new WeakSet();
                    CanvasRenderingContext2D.prototype.drawImage = function(image, ...args) {
                        const result = draw.call(this, image, ...args);
                        if (this.canvas.id === 'arena') seen.add(image);
                        return result;
                    };
                    window.arenaCastDrawn = async names => {
                        const { characterImage } = await import('/character-sprites.js');
                        if (!names.every(name => seen.has(characterImage(name, {})))) return false;
                        CanvasRenderingContext2D.prototype.drawImage = draw;
                        return true;
                    };
                }""")
            page = await context.new_page()
            pages.append(page)
            observed = PublicState(page)
            observations.append(observed)
            await page.goto(invite or base, wait_until='domcontentloaded')
            if index == 0:
                await open_lobby(page)
                await page.locator('#quick-friends').click()
                await screen(page, 'maps')
                await page.locator('#mode').select_option('team')
                await page.locator('#human-slots').select_option('8')
                await page.locator('#rule-set').select_option('classic')
                await page.locator('input[name="mapId"][value="canal"]').check()
                await page.locator('#room-id').fill(room)
            else:
                await screen(page, 'maps')
                assert await page.locator('input[name="mapId"]:checked').input_value() == 'canal'
            await page.locator('.shell-nav [data-screen="loadout"]').click()
            await page.locator('#nickname').fill(f'수로탐험대{index + 1}')
            character = cast[(index // 2 + index % 2) % len(cast)]
            await page.locator(f'input[name="characterId"][value="{character}"]').check()
            await page.locator('#screen-loadout [data-screen="maps"]').click()
            await page.locator('#join-button').click()
            if index < 7:
                await screen(page, 'waiting')
                await until(lambda: len(observed.state.get('players', [])) == index + 1, f'{index + 1} humans waiting')
                if index == 0:
                    await page.locator('#invite-button').click()
                    invite = await page.locator('#invite-url').input_value()
                    assert invite.startswith(base + '/') and room in invite
        for page, observed in zip(pages, observations):
            await until(lambda: observed.state.get('phase') == 'playing', 'eight humans playing')
            await screen(page, 'battle')
            state = observed.state
            assert state['mapId'] == 'canal'
            assert_arena(state, CANAL_ARENA)
            assert len(state['players']) == 8 and not any(p.get('isBot') for p in state['players'])
            assert sum(p['team'] == 'blue' for p in state['players']) == 4
            assert sum(p['team'] == 'pink' for p in state['players']) == 4
        identities = {item.player_id for item in observations}
        assert len(identities) == 8
        page, observed = pages[0], observations[0]
        match = observed.state['matchId']
        attacker_id = observed.player_id
        assert observed.me()['team'] == 'blue'
        # Stage the attack on the far bank at the middle waterway.
        width, height = CANAL_ARENA
        x, y = width - 3, height // 2
        await walk(page, observed, (x, y))
        await page.reload(wait_until='domcontentloaded')
        await until(lambda: any(m.get('resumed') and m.get('playerId') == attacker_id
                                for m in observed.messages), 'reloaded blue attacker resumes')
        await screen(page, 'battle')
        assert observed.state['matchId'] == match and (observed.me()['x'], observed.me()['y']) == (x, y)
        assert {p['characterId'] for p in observed.state['players']} == set(cast)
        await page.wait_for_function("names => window.arenaCastDrawn(names)", arg=cast)
        await walk(page, observed, (x + 1, y + 1))
        blue_allies = [(p, o) for p, o in zip(pages, observations) if o.me()['team'] == 'blue' and o != observed]
        for (ally_page, ally), position in zip(blue_allies, [(5, 3), (7, y), (5, height - 4)]):
            await walk(ally_page, ally, position)
        pink = [(p, o) for p, o in zip(pages, observations) if o.me()['team'] == 'pink']
        for (pink_page, pink_state), position in zip(pink, [(x - 2, y), (x, y + 2), (x, y - 1), (x + 1, y)]):
            await walk(pink_page, pink_state, position)
        await page.bring_to_front()
        layout = await capture_layout(page, evidence, 'eight-human-4v4-battle', battle=True)
        canvas, buffer = layout['canvas'], layout['buffer']
        assert canvas['width'] >= 1500 and canvas['height'] >= 900, canvas
        assert buffer[0] >= canvas['width'] and buffer[1] >= canvas['height'], (buffer, canvas)
        await page.locator('#settings-open').click()
        roster = page.locator('#settings-dialog #roster .roster-player')
        assert set(await roster.evaluate_all("rows => rows.map(row => row.dataset.playerId)")) == identities
        await roster.first.scroll_into_view_if_needed()
        assert await roster.first.is_visible()
        await page.locator('#settings-close').click()
        assert len({(p['x'], p['y']) for p in observed.state['players']}) == 8
        await walk(page, observed, (x, y))
        await page.keyboard.press('Space')
        await until(lambda: observed.me().get('bombsPlaced', 0) == 1, 'human team bomb input')
        # The attacker turns off the ray. All four opponents remain in its path.
        await walk(page, observed, (x + 1, y))
        await walk(page, observed, (x + 1, y + 1))
        await until(lambda: all(o.me()['bubbleTicks'] > 0 for _, o in pink), 'actual bomb captures four opponents')
        for client_page, client in zip(pages, observations):
            await until(lambda: client.state.get('phase') == 'finished', 'four eliminations end classic round')
            await screen(client_page, 'results')
            result = client.state['result']
            assert result['winnerTeam'] == 'blue' and client.state['remaining'] > 0
            assert {p['id'] for p in result['scoreboard']} == identities
            assert all(p['alive'] == (p['team'] == 'blue') and p['connected'] for p in client.state['players'])
            assert await client_page.locator('#scoreboard-rows .score-row').count() == 8
        assert observed.me()['score'] >= 600, 'four enemy eliminations and one team win'
        await capture_layout(page, evidence, 'eight-human-4v4-results')
        for client_page in pages[:-1]:
            await client_page.locator('#replay-button').click()
        await until(lambda: len(observed.state['rematch']['readyPlayerIds']) == 7, 'wait for the eighth player')
        assert observed.state['phase'] == 'finished'
        await pages[-1].locator('#replay-button').click()
        for client_page, client in zip(pages, observations):
            await until(lambda: client.state.get('phase') == 'playing' and client.state['matchId'] != match,
                        'fresh eight-player round')
            await screen(client_page, 'battle')
            assert client.state['mapId'] == 'canal' and client.state['roomId'] == room
            assert {p['id'] for p in client.state['players']} == identities
            assert all(p['alive'] and p['connected'] and p['score'] == 0 for p in client.state['players'])
        assert not any(item.errors for item in observations), [item.errors for item in observations]
        evidence.result(scenario, 'passed', humanPlayers=8, blue=4, pink=4, bots=0, map='canal', arena=CANAL_ARENA,
                        boardCss=[round(canvas['width']), round(canvas['height'])], boardBuffer=buffer,
                        characters=cast, invitedClients=7, resumedInBattle=True, bombEliminations=4, winner='blue',
                        scoreboardRows=8, rematchPlayers=8, keyboardPlayers=8, actualMovement=True, actualBomb=True)
    except Exception as error:
        if pages:
            await evidence.capture(pages[0], 'eight-human-FAILURE')
        evidence.result(scenario, 'failed', error=str(error), pageErrors=[o.errors for o in observations], traceback=traceback.format_exc())
        raise
    finally:
        for context in contexts:
            await context.close()


async def settings_and_training_case(browser, base, evidence):
    context = await browser.new_context(viewport={'width': 1280, 'height': 720})
    page = await context.new_page()
    observed = PublicState(page)
    try:
        await page.goto(base, wait_until='domcontentloaded')
        await open_lobby(page)
        await page.locator('#settings-open').click()
        await page.locator('#render-quality').select_option('high')
        await page.locator('#text-scale').select_option('115')
        await page.locator('[data-binding="bomb"]').click()
        await page.keyboard.press('b')
        await page.locator('#motion-toggle').click()
        for selector in ['#music-toggle', '#sound-toggle']:
            assert await page.locator(selector).get_attribute('aria-pressed') == 'true', selector
            await page.locator(selector).click()
            assert await page.locator(selector).get_attribute('aria-pressed') == 'false', selector
            await page.locator(selector).click()
        for selector in ['#motion-toggle', '#music-toggle', '#sound-toggle']:
            assert await page.locator(selector).get_attribute('aria-pressed') == 'true', selector
        await evidence.capture(page, 'settings-rebind-resolution-motion-audio')
        await page.locator('#settings-close').click()
        await page.locator('#quick-practice').click()
        await until(lambda: observed.state.get('phase') == 'playing', 'practice with rebound bomb key')
        await screen(page, 'battle')
        data = await capture_layout(page, evidence, 'settings-high-quality-practice', battle=True)
        assert data['buffer'] == [size * 120 for size in TEAM_ARENA], data['buffer']
        bomb_button = page.locator('.touch-controls [data-action="place_orb"]')
        assert await bomb_button.get_attribute('aria-keyshortcuts') == 'b'
        assert await bomb_button.locator('kbd').text_content() == 'B' and await bomb_button.is_hidden()
        await page.locator('#arena').focus()
        tick = observed.state['tick']
        await page.keyboard.press('Space')
        await until(lambda: observed.state.get('tick', 0) >= tick + 2, 'old bomb key observation')
        assert observed.me()['bombsPlaced'] == 0, 'old Space binding remained active'
        await page.keyboard.press('b')
        await until(lambda: observed.me().get('bombsPlaced') == 1, 'rebound B key places actual bomb')
        await page.locator('#leave-button').click()
        await screen(page, 'lobby')
        await page.reload(wait_until='domcontentloaded')
        await screen(page, 'title')
        await page.locator('#settings-open').click()
        assert await page.locator('#render-quality').input_value() == 'high'
        assert await page.locator('#text-scale').input_value() == '115'
        assert (await page.locator('[data-binding="bomb"]').inner_text()).strip() == 'B'
        assert await page.locator('#motion-toggle').get_attribute('aria-pressed') == 'true', 'reduced motion did not persist'
        # Stored mix choices are visible on the title; the audio device waits for entry.
        for selector in ['#music-toggle', '#sound-toggle']:
            assert await page.locator(selector).get_attribute('aria-pressed') == 'true', f'{selector} did not retain the player setting'
        await evidence.capture(page, 'settings-persisted-after-reload')
        # Audio checks assert control availability and opt-in behavior, not output quality.
        await page.locator('#settings-close').click()
        await open_lobby(page)
        await page.locator('#quick-training').click()
        await until(lambda: (observed.state.get('training') or {}).get('status') == 'ready', 'classic training ready')
        await screen(page, 'battle')
        await capture_layout(page, evidence, 'classic-training-ready', battle=True)
        await page.locator('#training-ready-button').click()
        await until(lambda: (observed.state.get('training') or {}).get('status') == 'active', 'classic training active')
        await capture_layout(page, evidence, 'classic-training-active', battle=True)
        await page.locator('#leave-button').click()
        await screen(page, 'lobby')
        await page.locator('#quick-friends').click()
        await screen(page, 'maps')
        await page.locator('#harmony-training-button').click()
        await until(lambda: (observed.state.get('training') or {}).get('mode') == 'harmony' and observed.state['training'].get('status') == 'ready', 'harmony training ready')
        await screen(page, 'battle')
        await capture_layout(page, evidence, 'harmony-training-ready', battle=True)
        await page.set_viewport_size({'width': 1280, 'height': 650})
        await page.locator('#settings-open').click()
        await page.locator('#text-scale').select_option('130')
        await page.locator('#settings-close').click()
        await capture_layout(page, evidence, 'harmony-training-ready-650-large-text', battle=True)
        await page.locator('#training-ready-button').click()
        await until(lambda: (observed.state.get('training') or {}).get('status') == 'active', 'harmony training active')
        await capture_layout(page, evidence, 'harmony-training-active-650-large-text', battle=True)
        await page.locator('.shell-battle-info').focus()
        observed.inputs.clear()
        await page.keyboard.press('ArrowDown')
        tick = observed.state['tick']
        await until(lambda: observed.state.get('tick', 0) >= tick + 2, 'focused battle information keyboard check')
        assert not observed.inputs, 'reading the battle information sent a game input'
        await page.set_viewport_size({'width': 1280, 'height': 720})
        await capture_layout(page, evidence, 'harmony-training-active', battle=True)
        await page.locator('#leave-button').click()
        await screen(page, 'lobby')
        assert not observed.errors, observed.errors
        evidence.result('settings-persistence-rebind-and-two-training-modes', 'passed', qualityBuffer=data['buffer'], reboundBombInput=True, oldBindingInactive=True, reducedMotionPersisted=True, audioControlsAccessible=True, audioRemainsOptIn=True, classicTraining='ready→active', harmonyTraining='ready→active')
    except Exception as error:
        await evidence.capture(page, 'settings-training-FAILURE')
        evidence.result('settings-persistence-rebind-and-two-training-modes', 'failed', error=str(error), pageErrors=observed.errors, traceback=traceback.format_exc())
        raise
    finally:
        await context.close()


async def solo_retry_case(browser, base, evidence):
    for width, height in [(844, 390), (390, 844)]:
        viewport = {'width': width, 'height': height}
        scenario = f'eliminated-solo-practice-retry-{width}x{height}'
        page = await browser.new_page(viewport=viewport, has_touch=True, is_mobile=True)
        observed = PublicState(page)
        try:
            await page.goto(base)
            await open_lobby(page)
            await page.locator('#screen-lobby [data-screen=loadout]').tap()
            await page.locator('[name=characterId][value=bibi]').check()
            await page.locator('[name=skinId][value=mint]').check()
            await page.locator('#orb-skin').select_option('duck')
            await page.locator('#screen-loadout .shell-scene-actions [data-screen=maps]').tap()
            await page.locator('[name=mapId][value=garden]').check()
            await page.locator('#item-mode').uncheck()
            await page.locator('#practice-button').tap()
            await screen(page, 'battle')
            await until(lambda: observed.me().get('alive'), 'player joined practice')
            original = observed.state
            loadout = {'characterId': 'bibi', 'skinId': 'mint', 'orbSkinId': 'duck'}
            assert all(observed.me()[key] == value for key, value in loadout.items())
            assert original['mapId'] == 'garden' and original['itemMode'] is False
            assert (observed.me()['x'], observed.me()['y']) == (1, 1)
            retry = page.locator('#spectator-practice-retry')
            assert await retry.is_hidden()
            # Stay on the spawn tile until an opposing bot's real orb captures us.
            # A player is immune to their own orb, so a self-planted orb is not an elimination fixture.
            await until(lambda: observed.me()['bubbleTicks'] > 0, 'opposing orb capture', timeout=18)
            assert await retry.is_hidden()
            await until(lambda: not observed.me()['alive'], 'enemy elimination', timeout=12)
            assert not observed.me()['alive'] and observed.state['phase'] == 'playing'
            await retry.tap()
            await until(lambda: observed.state.get('matchId') != original['matchId'] and observed.me().get('alive'),
                        'fresh practice before the old bots finish')
            assert all(observed.state[key] == original[key] for key in ('mode', 'mapId', 'ruleSet', 'itemMode'))
            assert all(observed.me()[key] == value for key, value in loadout.items())
            assert await retry.is_hidden()
            await page.locator('.dpad [data-action=right]').tap()
            await until(lambda: (observed.me()['x'], observed.me()['y']) == (2, 1), 'new character responds to touch')
            assert not observed.errors, observed.errors
            evidence.result(scenario, 'passed', mapId=original['mapId'], itemMode=original['itemMode'],
                            loadout=loadout, capturedByOpponent=True)
        except Exception as error:
            await evidence.capture(page, scenario + '-FAILURE')
            evidence.result(scenario, 'failed', error=str(error), traceback=traceback.format_exc())
            raise
        finally:
            await page.close()


async def hud_burst_case(browser, base, evidence):
    page = await browser.new_page(viewport={'width': 844, 'height': 390}, has_touch=True, is_mobile=True)
    try:
        await page.add_init_script(path=ROOT / 'scripts/fixtures/hud-packet-burst.js')
        await page.goto(base, wait_until='domcontentloaded')
        observed = PublicState(page)
        await page.locator('#screen-title [data-play=practice]').click()
        await screen(page, 'battle')
        await until(lambda: observed.state.get('tick', 0) >= 3, 'ongoing eight-player practice')
        paint = await asyncio.wait_for(page.evaluate('measureHudBurst(6)'), timeout=10)
        menu = await asyncio.wait_for(page.evaluate('measureHudBurst(6, true)'), timeout=10)
        for run in [paint, menu]:
            assert run['eventReads'] == run['packets'], run
            assert run['rostersDuringDelivery'] == 0, run
            assert run['cellsCurrent'] and run['rostersAfterPaint'] == 1, run
        assert paint['rostersAfterAction'] == 0, paint
        assert menu['menuCellsCurrent'] and menu['rostersAfterAction'] == 1, menu
        assert not observed.errors, observed.errors
        evidence.result('eight-player-hud-packet-burst', 'passed', nextFrame=paint, menu=menu)
    finally:
        await page.close()


async def training_completion_case(browser, base, evidence):
    """Finish real lessons twice to exercise both replay and the AI handoff."""
    context = await browser.new_context(viewport={'width': 1280, 'height': 720})
    page = await context.new_page()
    observed = PublicState(page)

    async def stage(name):
        await until(lambda: (observed.state.get('training') or {}).get('stage') == name, f'training stage {name}')

    async def ready(name):
        await stage(name)
        await until(lambda: (observed.state.get('training') or {}).get('status') == 'ready', f'{name} ready')
        await page.locator('#training-ready-button').click()
        await until(lambda: (observed.state.get('training') or {}).get('status') == 'active', f'{name} active')
        await page.locator('#arena').focus()

    async def move(key, x, y):
        await page.locator('#arena').focus()
        await page.keyboard.press(key)
        await until(lambda: observed.me().get('x') == x and observed.me().get('y') == y, f'training move to {x},{y}')

    async def bomb_lesson(name):
        # Same legal input route as the original playability acceptance: lay a
        # real bomb, walk around its blast, then collect the dropped item.
        await ready(name)
        await page.keyboard.press('Space')
        await until(lambda: len(observed.state.get('orbs', [])) > 0, f'{name} real bomb')
        await move('ArrowUp', 1, 2)
        await move('ArrowUp', 1, 3)
        await move('ArrowRight', 2, 3)
        if name == 'escape':
            await stage('item')
            return
        await until(lambda: any(item.get('type') == 'wave' for item in observed.state.get('items', [])), 'real crate drops wave item')
        await until(lambda: not observed.state.get('waves'), 'real blast expires')
        await move('ArrowLeft', 1, 3)
        await move('ArrowDown', 1, 2)
        await move('ArrowDown', 1, 1)
        await move('ArrowRight', 2, 1)
        await page.keyboard.press('ArrowRight')
        await stage('rescue')

    async def finish_lessons(label):
        await bomb_lesson('escape')
        await bomb_lesson('item')
        await ready('rescue')
        await page.keyboard.press('ArrowRight')
        await stage('dart')
        await ready('dart')
        await page.keyboard.press('f')
        await until(lambda: observed.state.get('phase') == 'finished', 'all four actual lessons finished')
        assert observed.state['result']['reason'] == 'training_complete'
        assert observed.state['training']['completed'] == 4
        assert observed.me()['rescues'] >= 2 and observed.me()['itemsCollected'] >= 1
        await screen(page, 'results')
        assert await page.locator('#match-scoreboard').is_visible(), 'completed training must expose its scoreboard'
        assert await page.locator('#scoreboard-rows .score-row').count() == 8
        assert '완료' in await page.locator('#shell-result-title').inner_text(), 'completed training achievement is absent'
        assert (await page.locator('#shell-result-copy').inner_text()).strip(), 'completed training summary is empty'
        assert str(observed.me()['rescues']) in await page.locator('#rescue-recognition').inner_text()
        own_row = page.locator('#scoreboard-rows .score-row').filter(has_text='(나)')
        assert await own_row.count() == 1
        assert f'{observed.me()["score"]:,}점' in await own_row.inner_text()
        for selector in ['#replay-button', '#training-practice-button', '#training-friends-button']:
            assert await page.locator(selector).is_visible(), f'{selector} inaccessible after training completion'
        await capture_layout(page, evidence, label + '-results-achievement')
        await page.locator('#training-next-actions').scroll_into_view_if_needed()
        await capture_layout(page, evidence, label + '-results-actions')

    try:
        await page.goto(base, wait_until='domcontentloaded')
        await open_lobby(page)
        await page.locator('#quick-training').click()
        await finish_lessons('training-first-completion')
        room = observed.state['roomId']
        await page.locator('#replay-button').click()
        await until(lambda: observed.state.get('phase') == 'playing' and observed.state.get('roomId') != room, 'training replay creates fresh room')
        await screen(page, 'battle')
        assert observed.state['training']['stage'] == 'escape'
        assert observed.state['training']['completed'] == 0
        assert observed.state['training']['status'] == 'ready'
        await capture_layout(page, evidence, 'training-replay-fresh-ready', battle=True)
        await finish_lessons('training-second-completion')
        room = observed.state['roomId']
        await page.locator('#training-practice-button').click()
        await until(lambda: observed.state.get('phase') == 'playing' and observed.state.get('roomId') != room, 'completed training continues to AI practice')
        await screen(page, 'battle')
        assert observed.state['practice'] is True and observed.state['training'] is None
        assert_arena(observed.state)
        assert len(observed.state['players']) == 8
        await capture_layout(page, evidence, 'training-continue-ai-practice', battle=True)
        await page.locator('#leave-button').click()
        await screen(page, 'lobby')
        from friend_journal_smoke import check_earned_in_lobby
        await check_earned_in_lobby(page, ['mist-otter', 'sprout-snail', 'star-ray'])
        assert not observed.errors, observed.errors
        evidence.result('four-lesson-training-results-replay-and-ai-handoff', 'passed', actualCompletions=2, lessonsPerCompletion=4, scoreboardVisible=True, achievementVisible=True, replayFreshReady=True, continuationButtonsVisible=True, aiPracticeHandoff=True)
    except Exception as error:
        await evidence.capture(page, 'training-completion-FAILURE')
        evidence.result('four-lesson-training-results-replay-and-ai-handoff', 'failed', error=str(error), pageErrors=observed.errors, traceback=traceback.format_exc())
        raise
    finally:
        await context.close()


async def take_practice_hit(page, observed, *, touch=True, timeout=26):
    """Walk into a different player's actual explosion using only normal controls."""
    end = time.monotonic() + timeout
    if not touch:
        await page.locator('#arena').focus()
    while time.monotonic() < end:
        current, me = observed.state, observed.me()
        if me.get('bubbleTicks', 0) > 0:
            return
        assert current.get('phase') == 'playing' and me.get('alive'), 'practice ended before take-hit control'
        start = me['x'], me['y']
        paths = []
        for orb in current.get('orbs', []):
            if not orb.get('ownerId') or orb['ownerId'] == observed.player_id or orb['fuse'] <= 0:
                continue
            for goal in blast(current, (orb['x'], orb['y']), orb['range']):
                steps = route(current, start, goal)
                if steps is not None and len(steps) * (me.get('moveCooldownTicks') or 2) < orb['fuse']:
                    paths.append((len(steps), orb['fuse'], steps))
        if paths:
            _, fuse, steps = min(paths)
            if not steps:
                await asyncio.sleep(min(.18, fuse / 10))
                continue
        else:
            # Find another player's lane instead of waiting by our untouched spawn.
            near = []
            for other in current.get('players', []):
                if other['id'] == observed.player_id or not other['alive']:
                    continue
                for dx, dy in ((1,0),(-1,0),(0,1),(0,-1)):
                    steps = route(current, start, (other['x'] + dx, other['y'] + dy))
                    if steps:
                        near.append((len(steps), steps))
            if not near:
                await asyncio.sleep(.16)
                continue
            _, steps = min(near)
        key, x, y = steps[0]
        if touch:
            await page.locator(f'.dpad [data-action="{key.removeprefix("Arrow").lower()}"]').tap()
        else:
            await page.keyboard.press(key)
        try:
            await until(lambda: (observed.me().get('x'), observed.me().get('y')) == (x, y) or
                       observed.me().get('bubbleTicks', 0) > 0, 'navigate to an incoming bomb', timeout=.7)
        except AssertionError:
            # Live bots can block the proposed route before the next key.
            continue
    raise AssertionError('No reachable blast from another player in practice')


async def inventory_case(browser, base, evidence, item):
    mobile = item == 'needle'
    viewport = {'width': 390, 'height': 844} if mobile else {'width': 1280, 'height': 720}
    context = await browser.new_context(viewport=viewport, has_touch=mobile, is_mobile=mobile, device_scale_factor=1)
    page = await context.new_page()
    observed = PublicState(page)
    page.set_default_timeout(8000)
    inventory = page.locator('#battle-inventory')
    needle = page.locator('#needle-button')
    dart = page.locator('#dart-button')
    scenario = f'shop-to-battle-{item}'

    async def verify_counts():
        player = observed.me()
        expected = {'orb': player['maxOrbs'], 'wave': player['range'], 'dash': player['speedLevel'] + 1,
                    'pin': int(bool(player['pin'])), 'needle': player['rescueNeedles']}
        actual = await inventory.locator('[data-item]').evaluate_all('''rows => Object.fromEntries(
          rows.filter(row => !row.hidden).map(row => [row.dataset.item, row.querySelector('[data-value]').textContent.trim()]))''')
        assert actual == {key: str(value) for key, value in expected.items()}, f'inventory counters {actual}, server {expected}'
        assert await page.locator('#dart-count').inner_text() == str(player['darts'])

    async def capture_equipment(label):
        await capture_layout(page, evidence, label, battle=True)
        await page.locator('#settings-open').click()
        await inventory.scroll_into_view_if_needed()
        assert await inventory.is_visible()
        await verify_counts()
        await page.locator('#settings-close').click()

    try:
        await page.goto(base)
        await open_lobby(page)
        # Fixed Festival lanes let an opposing bot hit the unmoving player.
        # The test-only no-drop fixture removes random routing changes.
        await page.locator('#screen-lobby button[data-screen="maps"]').click()
        await screen(page, 'maps')
        await page.locator('input[name=mapId][value=festival]').check()
        await page.locator('#screen-maps button[data-screen="lobby"]').click()
        await screen(page, 'lobby')
        await page.locator('#screen-lobby button[data-screen="shop"]').click()
        await screen(page, 'shop')
        await page.get_by_role('button', name='연습 아이템', exact=False).click()
        await page.locator(f'input[name="practiceItemId"][value="{item}"]').check()
        await page.locator('#screen-shop button[data-screen="lobby"]').click()
        await screen(page, 'lobby')
        await page.locator('#settings-open').click()
        await page.locator('#text-scale').select_option('130')
        if mobile:
            await page.locator('#left-hand-toggle').click()
            await page.locator('.keyboard-settings summary').tap()
        await page.locator('[data-binding="bomb"]').click()
        await page.keyboard.press('q')
        await page.locator('#settings-close').click()
        await page.locator('#quick-practice').click()
        await screen(page, 'battle')
        await until(lambda: observed.state.get('phase') == 'playing' and observed.me(), 'equipped practice game')
        await inventory.wait_for(state='attached')
        await verify_counts()
        assert observed.me()['rescueNeedles' if mobile else 'darts'] == 1
        assert await needle.is_hidden()
        await page.wait_for_function('''() => {
          const images = [...document.querySelectorAll('#battle-inventory [data-item] img, #dart-button img, #needle-button img')];
          const ready = new Set(images.filter(image => image.complete && image.naturalWidth && image.naturalHeight)
            .map(image => new URL(image.currentSrc).pathname));
          return ['orb','wave','dash','pin','dart','needle'].every(id => ready.has('/assets/items/' + id + '.webp'));
        }''', timeout=8000)
        await capture_equipment(f'{scenario}-{viewport["width"]}x{viewport["height"]}')
        if mobile:
            assert await dart.is_disabled()
            live_caption = page.get_by_role('status').and_(page.locator('#event-announcement'))
            assert await live_caption.count() == 1, 'the live battle caption is missing from the accessibility tree'
            for width, height in [(844, 390), (667, 375)]:
                await page.set_viewport_size({'width': width, 'height': height})
                await capture_equipment(f'{scenario}-{width}x{height}')
            await until(lambda: observed.me()['bubbleTicks'] > 0, 'real opposing bot traps the needle owner', timeout=18)
            await needle.wait_for(state='visible')
            # A bubble lasts two seconds. Read the cue and hit target in one frame
            # so several Playwright round trips do not consume the escape window.
            target = await needle.evaluate("""button => {
              const r = button.getBoundingClientRect();
              const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
              return {width:r.width, height:r.height, usable:!button.disabled && button.contains(hit),
                key:button.querySelector('kbd').textContent,
                caption:document.getElementById('event-announcement').textContent,
                peek:document.getElementById('event-peek').textContent};
            }""")
            assert target['width'] >= 44 and target['height'] >= 44 and target['usable'], target
            assert target['key'] == 'Q' and '비상 바늘' in target['caption'] and target['caption'] == target['peek'], target
            await needle.tap()
            await until(lambda: observed.me()['rescueNeedles'] == 0 and observed.me()['bubbleTicks'] == 0, 'needle freed player')
            assert observed.me()['alive']
            await needle.wait_for(state='hidden')
            await page.wait_for_function("document.querySelector('#battle-inventory [data-item=needle] [data-value]')?.textContent.trim() === '0'", timeout=650)
        else:
            assert await dart.is_enabled()
            await page.locator('#arena').focus()
            await page.keyboard.press('f')
            await until(lambda: observed.me()['darts'] == 0, 'keyboard used the equipped dart')
            await page.wait_for_function("document.getElementById('dart-button').disabled")
        await verify_counts()
        await click_match_control(page, '#leave-button', touch=mobile)
        await screen(page, 'lobby')
        assert await inventory.evaluate('node => node.hidden'), 'departed player inventory still populated'
        assert await dart.is_disabled() and await needle.is_hidden()
        if mobile:
            room_id = observed.state['roomId']
            await page.locator('#settings-open').click()
            await page.locator('#captions-toggle').uncheck()
            await page.locator('#settings-close').click()
            await page.locator('#quick-practice').click()
            await screen(page, 'battle')
            await until(lambda: observed.state.get('roomId') != room_id and observed.me().get('rescueNeedles') == 1,
                        'next practice grants one new equipped needle')
            await page.locator('#arena').focus()
            own = observed.me()['bombsPlaced']
            await page.keyboard.press('q')
            await until(lambda: observed.me()['bombsPlaced'] == own + 1, 'rebound key still places an ordinary bomb')
            await until(lambda: observed.me()['bubbleTicks'] > 0, 'second practice: opposing bot traps the owner', timeout=18)
            await needle.wait_for(state='visible')
            assert await live_caption.count() == 0, 'turning off captions should also silence the live region'
            assert await page.locator('#event-peek').is_hidden()
            await page.keyboard.press('q')
            await until(lambda: observed.me()['rescueNeedles'] == 0 and observed.me()['bubbleTicks'] == 0,
                        'rebound bomb key uses the held needle')
            await needle.wait_for(state='hidden')
            await page.wait_for_function("document.querySelector('#battle-inventory [data-item=needle] [data-value]')?.textContent.trim() === '0'", timeout=650)
            await verify_counts()
        assert not observed.errors, observed.errors
        evidence.result(scenario, 'passed', initialQuantity=1, finalQuantity=0, keyRescue=mobile, viewport=viewport,
                        pageErrors=observed.errors)
    except Exception as error:
        await evidence.capture(page, f'{scenario}-FAILURE')
        evidence.result(scenario, 'failed', error=str(error), pageErrors=observed.errors, traceback=traceback.format_exc())
        raise
    finally:
        await context.close()


async def main(args):
    evidence = Evidence(Path(args.output).resolve())
    assert (ROOT / 'Server/public/shell.css').exists(), 'shell.css is not ready'
    failures = []
    async with server(False, evidence) as production:
        async with async_playwright() as playwright:
            executable = args.chromium or shutil.which('chromium') or shutil.which('chromium-browser') or playwright.chromium.executable_path
            browser = await playwright.chromium.launch(executable_path=executable, headless=True, args=['--no-sandbox'])
            try:
                if args.ready_only:
                    page = await browser.new_page(viewport={'width': 1280, 'height': 720})
                    observed = PublicState(page)
                    await page.goto(production, wait_until='domcontentloaded')
                    try:
                        await screen(page, 'title')
                        await capture_layout(page, evidence, 'browser-ready-title')
                        assert not observed.errors, observed.errors
                        await open_lobby(page)
                        await capture_layout(page, evidence, 'browser-ready-lobby')
                        evidence.result('browser-ready', 'passed', pageErrors=observed.errors)
                    except Exception as error:
                        await evidence.capture(page, 'browser-ready-FAILURE')
                        evidence.result('browser-ready', 'failed', error=str(error), pageErrors=observed.errors)
                        raise
                    return
                for width, height, mobile in VIEWPORTS if args.scenario in ['all', 'views'] else []:
                    if args.viewport and args.viewport != f'{width}x{height}':
                        continue
                    try:
                        await practice_case(browser, production, evidence, width, height, mobile)
                    except Exception as error:
                        failures.append(str(error))
                if args.scenario in ['all', 'auth']:
                    try:
                        await auth_gate_case(browser, production, evidence)
                    except Exception as error:
                        evidence.result('production-guest-off-auth-gate', 'failed', error=str(error), traceback=traceback.format_exc())
                        failures.append(str(error))
                if args.scenario in ['all', 'inventory'] and not args.viewport:
                    async with server(False, evidence, runtime_limits={
                        'NODE_OPTIONS': '--import ./test/fixtures/no-random-drops.mjs',
                    }, log_label='inventory-production-guests-off') as inventory_base:
                        for item in ['dart', 'needle']:
                            try:
                                await inventory_case(browser, inventory_base, evidence, item)
                            except Exception as error:
                                failures.append(str(error))
                if args.scenario in ['all', 'settings'] and not args.viewport:
                    try:
                        await settings_and_training_case(browser, production, evidence)
                    except Exception as error:
                        failures.append(str(error))
                if args.scenario in ['all', 'retry'] and not args.viewport:
                    try:
                        await solo_retry_case(browser, production, evidence)
                    except Exception as error:
                        failures.append(str(error))
                if args.scenario in ['all', 'hud'] and not args.viewport:
                    try:
                        await hud_burst_case(browser, production, evidence)
                    except Exception as error:
                        evidence.result('eight-player-hud-packet-burst', 'failed', error=str(error), traceback=traceback.format_exc())
                        failures.append(str(error))
                if args.scenario in ['all', 'training'] and not args.viewport:
                    try:
                        await training_completion_case(browser, production, evidence)
                    except Exception as error:
                        failures.append(str(error))
                if not args.skip_duel and args.scenario in ['all', 'duel', 'team']:
                    async with server(True, evidence) as guests:
                        if args.scenario in ['all', 'duel']:
                            try:
                                await duel_case(browser, guests, evidence)
                            except Exception as error:
                                failures.append(str(error))
                        if args.scenario in ['all', 'team'] and not args.viewport:
                            try:
                                await eight_human_case(browser, guests, evidence)
                            except Exception as error:
                                failures.append(str(error))
            finally:
                await browser.close()
    assert not failures, f'{len(failures)} scenario(s) failed; see {evidence.directory / "results.json"}'


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', default='/tmp/poppop-game-shell')
    parser.add_argument('--chromium')
    parser.add_argument('--ready-only', action='store_true')
    parser.add_argument('--scenario', choices=['all', 'views', 'settings', 'hud', 'retry', 'inventory', 'training', 'auth', 'duel', 'team'], default='all')
    parser.add_argument('--viewport', choices=[f'{w}x{h}' for w, h, _ in VIEWPORTS])
    parser.add_argument('--skip-duel', action='store_true')
    asyncio.run(main(parser.parse_args()))

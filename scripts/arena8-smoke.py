"""Eight actual Chromium clients: expanded edges, real combat/pass and rematch.

Run sequentially after other tests: python3 scripts/arena8-smoke.py
ARENA8_ARTIFACTS defaults to /tmp/poppop-arena8. ARENA8_BASE_URL may
point to an already running exact-source server (including a Docker image).
Without it this script starts a local server using the existing deterministic
RNG drop fixture. That fixture changes drops only; no gameplay state, clock,
WebSocket commands or timers are injected. External servers must use that same
fixture for this dart-pickup scenario. ARENA8_VIEWPORTS_ONLY=1 skips already
verified eight-client gameplay for focused layout reruns; ARENA8_VIEWPORTS may
restrict cases to comma-separated sizes such as 1280x720,1920x1080.
ARENA8_PARTY=1 selects ordinary three-round party practice for layout checks. CHROMIUM may override the executable.
"""
import asyncio
import json
import os
import runpy
from pathlib import Path
import shutil
import socket
import subprocess
import urllib.request
from playwright.async_api import async_playwright
from arena_smoke_helpers import arena, assert_arena, assert_map_snapshots, blast, center, click_match_control, crate_plan, route

ROOT = Path(__file__).resolve().parents[1]
SHELL = runpy.run_path(str(Path(__file__).with_name('game-shell-smoke.py')))
ARTIFACTS = Path(os.environ.get('ARENA8_ARTIFACTS', '/tmp/poppop-arena8'))


async def until(predicate, label, timeout=10):
    end = asyncio.get_running_loop().time() + timeout
    while not predicate():
        assert asyncio.get_running_loop().time() < end, f'Timed out: {label}'
        await asyncio.sleep(.02)


async def acceptance(browser, base):
    clients, errors, milestones, layouts = [], [], [], []
    full_run = os.environ.get('ARENA8_VIEWPORTS_ONLY') != '1'

    async def client(width=1440, height=1100, dpr=1, nickname=None):
        context = await browser.new_context(viewport={'width': width, 'height': height},
                                            device_scale_factor=dpr, has_touch=True)
        page = await context.new_page()
        entry = {'context': context, 'page': page, 'messages': []}
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('websocket', lambda ws: ws.on('framereceived', lambda frame: entry['messages'].append(json.loads(frame))))
        clients.append(entry)
        await page.goto(base)
        await page.click('#screen-title .shell-title-actions [data-screen=lobby]')
        if nickname:
            await page.click('#screen-lobby [data-screen=loadout]')
            await page.fill('#nickname', nickname)
            await page.click('#screen-loadout [data-screen=maps]')
        else:
            await page.click('#screen-lobby [data-screen=maps]')
        return page

    def state(i=0):
        return next((m for m in reversed(clients[i]['messages']) if m.get('type') == 'state'), {})

    def identity(i):
        return next((m['playerId'] for m in reversed(clients[i]['messages']) if m.get('type') == 'joined'), None)

    def player(i):
        return next((p for p in state(i)['players'] if p['id'] == identity(i)), {})

    def mark(label):
        milestones.append({'label': label, 'state': state()})
        (ARTIFACTS / 'milestones.json').write_text(json.dumps(milestones, indent=2))
        print('PASS: ' + label, flush=True)

    async def key(i, value):
        await clients[i]['page'].locator('#arena').focus()
        await clients[i]['page'].keyboard.press(value)

    async def move(i, step):
        await key(i, step[0])
        await until(lambda: (player(i)['x'], player(i)['y']) == tuple(step[1:]), f'key {i} {step}')

    async def walk(i, goal):
        map_width, map_height = arena(state())
        for _ in range(map_width * map_height):
            p = player(i)
            steps = route(state(), (p['x'], p['y']), goal)
            assert steps is not None, (i, goal, state())
            if not steps:
                return
            await move(i, steps[0])
        raise AssertionError('Route exceeded board area')

    try:
        if full_run:
            # Switching modes through lobby actions must update the match snapshots.
            lobby = await client()
            await lobby.locator('#mode').select_option('duel')
            await assert_map_snapshots(lobby, 'duel')
            await lobby.click('#screen-maps .shell-scene-heading .shell-back')
            await lobby.locator('#quick-friends').click()
            assert await lobby.locator('#mode').input_value() == 'team'
            await assert_map_snapshots(lobby, 'team')
            await lobby.locator('#mode').select_option('duel')
            await lobby.locator('#practice-button').click()
            await until(lambda: state().get('phase') == 'playing', 'practice from duel selection')
            assert_arena(state())
            await click_match_control(lobby, '#leave-button', touch=True)
            await lobby.click('#screen-lobby [data-screen=maps]')
            assert await lobby.locator('#mode').input_value() == 'team'
            await assert_map_snapshots(lobby, 'team')
            await clients[0]['context'].close()
            clients.clear()
            for i in range(8):
                page = await client(nickname=f'ArenaEdge{i}')
                await page.locator('#room-id').fill('arena8-acceptance')
                await page.locator('#mode').select_option('team')
                await page.locator('#rule-set').select_option('harmony')
                await page.locator('input[name="mapId"][value="garden"]').check()
                await page.locator('#join-button').click()
                await until(lambda: identity(i), f'client {i} joins')
            await until(lambda: state().get('phase') == 'playing', 'eight humans start')
            assert_arena(state())
            assert len(state()['players']) == 8 and not any(p['isBot'] for p in state()['players'])
            assert {team: sum(p['team'] == team for p in state()['players']) for team in ['blue', 'pink']} == {'blue': 4, 'pink': 4}
            width, height = arena(state())
            for x in range(width):
                assert f'{x},0' in state()['solid'] and f'{x},{height-1}' in state()['solid']
            for y in range(height):
                assert f'0,{y}' in state()['solid'] and f'{width-1},{y}' in state()['solid']
            mark(f'eight humans, 4v4 roster, {width}x{height} snapshot and all four border strips')
            # Move into both newly added interior bands through physical keys.
            await walk(0, (width-2, height-2))
            await walk(0, (1, height-2))
            await walk(0, (width-2, 1))
            await walk(0, (1, 1))
            mark(f'real actor reaches x{width-2}/y{height-2} far corner and both new edge bands')
            # Break and collect a genuine crate with the existing drop RNG fixture.
            origin, crate, escape = crate_plan(state(), (1, 1))
            await walk(0, origin)
            await key(0, 'Space')
            await until(lambda: any((o['x'], o['y']) == origin for o in state()['orbs']), 'actual crate orb')
            for step in escape:
                await move(0, step)
            await until(lambda: any((item['x'], item['y']) == crate and item['type'] == 'dart' for item in state()['items']), 'real dart drop', 4)
            await until(lambda: not state()['waves'], 'crate waves expire')
            await walk(0, crate)
            assert player(0)['darts'] >= 1
            # A four-cell ray crosses the former top boundary on the far bank.
            # Park all other actors off the ray before starting the original fuse.
            for i in [1, 3, 5, 7]:
                await walk(i, (width-3, 1))
            shooter, target = (width-2, height-6), (width-2, height-2)
            await walk(0, (shooter[0], shooter[1]-1))
            await move(0, ('ArrowUp', *shooter))
            await walk(2, target)
            assert shooter not in blast(state(), target, 3)
            rescues = player(0)['rescues']
            await key(2, 'Space')
            await until(lambda: player(2)['bubbleTicks'] > 0, 'far-edge real blast bubbles ally', 4)
            wave_cells = {(w['x'],w['y']) for w in state()['waves']}
            expected = {(target[0]-step, target[1]) for step in range(1, 4)}
            expected.update((target[0], target[1]-step) for step in range(1, 4))
            assert expected <= wave_cells, wave_cells
            mark('actual corner explosion rays reach both expanded edge bands')
            await until(lambda: not state()['waves'], 'far-edge waves expire')
            assert player(2)['bubbleTicks'] > 0
            await key(0, 'f')
            await until(lambda: player(2)['bubbleTicks'] == 0 and player(0)['rescues'] == rescues+1, 'far-edge real dart rescue')
            assert player(2)['alive'] and player(0)['darts'] == 0
            mark('real dart rescues across former top edge without extending bubble timer')
            # Carry the star into the expanded area and pass to the rightmost ally.
            await walk(0, center(state()))
            await until(lambda: state()['relay']['carrierId'] == identity(0), 'central star')
            await walk(2, (width-2, 3))
            await walk(0, (width-5, 3))
            await move(0, ('ArrowRight', width-4, 3))
            await until(lambda: state()['relay']['passCooldownTicks'] == 0, 'pass cooldown')
            await key(0, 'g')
            await until(lambda: state()['relay']['carrierId'] == identity(2), 'pass reaches rightmost ally')
            assert player(0)['passes'] >= 1
            mark(f'real physical G pass reaches x{width-2} receiver')
            await clients[0]['page'].screenshot(path=str(ARTIFACTS / 'eight-client-far-edge.png'), full_page=True)
            # Finish through ordinary team departures, then ready and refill the
            # room as the existing classic smoke does.
            old_match = state()['matchId']
            for i in [1, 3, 5, 7]:
                await click_match_control(clients[i]['page'], '#leave-button', touch=True)
            await until(lambda: state().get('phase') == 'finished', 'opponents leave')
            assert state()['result']['winnerTeam'] == 'blue'
            for i in [0, 2, 4, 6]:
                await clients[i]['page'].locator('#replay-button').click()
            await until(lambda: state().get('phase') == 'waiting', 'same-room rematch waits for refill')
            assert_arena(state())
            for i in [1, 3, 5, 7]:
                await clients[i]['page'].click('#screen-lobby [data-screen=maps]')
                await clients[i]['page'].locator('#join-button').click()
            await until(lambda: state().get('phase') == 'playing' and state()['matchId'] != old_match, 'eight-client rematch')
            assert_arena(state())
            assert len(state()['players']) == 8
            assert all(p['bombsPlaced'] == 0 and p['rescues'] == 0 for p in state()['players'])
            mark('actual same-room rematch/refill retains expanded geometry and resets counters')
            # Close the eight live clients before the five native DPR contexts.
            for entry in clients:
                await entry['context'].close()
            clients.clear()
        for width, height, dpr, map_id in [(360,640,1,'garden'), (390,844,2,'lagoon'),
                (844,390,2,'candy'), (1280,720,1,'harbor'), (1920,1080,2,'festival')]:
            requested = os.environ.get('ARENA8_VIEWPORTS')
            if requested and f'{width}x{height}' not in requested.split(','):
                continue
            page = await client(width, height, dpr)
            index = len(clients)-1
            await page.locator('#settings-open').click()
            await page.locator('#render-quality').select_option('high')
            await page.locator('#text-scale').select_option('130')
            await page.locator('#settings-close').click()
            await page.locator('#rule-set').select_option('harmony')
            if os.environ.get('ARENA8_PARTY') == '1':
                await page.locator('#seriesModeSelect').select_option('party3')
            await page.locator('input[name="mapId"][value="'+map_id+'"]').check()
            await page.locator('#practice-button').click()
            await until(lambda: state(index).get('phase') == 'playing', f'{map_id} solo bot practice')
            assert_arena(state(index))
            if os.environ.get('ARENA8_PARTY') == '1':
                assert state(index)['seriesMode'] == 'party3' and state(index)['series']
            assert sum(bool(p['isBot']) for p in state(index)['players']) == 7
            initial = {p['id']: (p['x'],p['y']) for p in state(index)['players'] if p['isBot']}
            await until(lambda: any(p['isBot'] and (p['x'],p['y']) != initial[p['id']] for p in state(index)['players']), 'bots move in expanded board')
            # The follow camera clips the world to its wrapper. Measure the
            # actual visible arena and check that the local tile stays inside.
            async def check_layout():
                await page.evaluate('()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
                data = await page.evaluate(SHELL['MEASURE'])
                SHELL['assert_board'](data)
                SHELL['assert_local_tile_in_view'](data, state(index), player(index))
                assert data['buffer'] == [size * 120 for size in arena(state(index))], data['buffer']
                markers = await page.locator('#arena').evaluate("""canvas =>
                    [+canvas.dataset.essentialMarkerCssPx, +canvas.dataset.teamMarkerCssPx]""")
                assert min(markers) >= 10, markers
                data['marker'], data['teamMarker'] = markers
                # Only equipped items and eligible actions receive buttons.
                for name in ('up', 'left', 'down', 'right', 'place_orb'):
                    assert name in data['controls'], data['controls']
                for name, rect in data['controls'].items():
                    if name not in ('settings-open', 'fullscreen-toggle', 'leave-button'):
                        assert min(rect['width'],rect['height']) >= 44, (name, rect)
                return data

            layout = await check_layout()
            me_id = identity(index)
            await page.locator('[data-action="right"]').tap()
            await until(lambda: any(p['id'] == me_id and p['x'] == 2 for p in state(index)['players']), 'real touch movement')
            await page.screenshot(path=str(ARTIFACTS / f'{map_id}-{width}x{height}-dpr{dpr}.png'))
            if os.environ.get('ARENA8_PARTY') == '1':
                await page.tap('#settings-open')
                await page.locator('#seriesGuide').scroll_into_view_if_needed()
                assert await page.locator('#seriesGuide').is_visible()
                assert (await page.locator('#seriesGuide').inner_text()).strip()
                await page.click('#settings-close')
            # The current battle shell offers a single fullscreen toggle.
            await click_match_control(page, '#fullscreen-toggle', touch=True)
            await page.wait_for_function("document.body.classList.contains('arena-focus')")
            expanded = await check_layout()
            expanded['mode'] = 'native-fullscreen' if expanded['fullscreen'] else 'focus-fallback'
            await page.screenshot(path=str(ARTIFACTS / f'{map_id}-{width}x{height}-{expanded["mode"]}.png'))
            if expanded['fullscreen']:
                await click_match_control(page, '#fullscreen-toggle', touch=True)
                await page.wait_for_function('!document.fullscreenElement')
            layouts.append({'mapId':map_id, 'arena':state(index)['arena'], 'seriesMode':state(index)['seriesMode'], 'displayModes':[expanded], **layout})
            (ARTIFACTS / 'layouts.json').write_text(json.dumps(layouts, indent=2))
            print(f'PASS: {map_id} {width}x{height} DPR{dpr}, 130% text, touch controls, markers, {expanded["mode"]}', flush=True)
            await clients[index]['context'].close()
        assert layouts, 'At least one requested viewport must match the supported cases'
        assert not errors, errors
        report = {'result':'PASS', 'scope':'full' if full_run else 'viewports-only',
                  'humanPlaytesters':0, 'clients':8 if full_run else 1, 'deterministicDropFixture':True,
                  'input':'visible UI, physical keys and touch only', 'tickMs':100, 'bubbleTicks':20,
                  'pageErrors':errors, 'layouts':layouts, 'milestones':len(milestones),
                  'nativeFullscreenCases':sum(mode['mode']=='native-fullscreen' for layout in layouts for mode in layout['displayModes']),
                  'fullscreenFallbackCases':sum(mode['mode']=='focus-fallback' for layout in layouts for mode in layout['displayModes'])}
        (ARTIFACTS / 'report.json').write_text(json.dumps(report, indent=2))
        scope = 'eight clients, far edges/blast/dart/pass/rematch and ' if full_run else ''
        print(f'PASS: {scope}{len(layouts)} maps/viewports/DPR, markers and touch: {ARTIFACTS}', flush=True)
    except Exception:
        for entry in reversed(clients):
            if not entry['page'].is_closed():
                await entry['page'].screenshot(path=str(ARTIFACTS / 'failure-viewport.png'))
                break
        (ARTIFACTS / 'failure.json').write_text(json.dumps({'pageErrors':errors, 'states':[state(i) for i in range(len(clients))]}, indent=2))
        raise
    finally:
        for entry in clients:
            await entry['context'].close()


async def main():
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    base = os.environ.get('ARENA8_BASE_URL')
    server = None
    with (ARTIFACTS / 'server.log').open('w') as log:
        try:
            if not base:
                with socket.socket() as listener:
                    listener.bind(('127.0.0.1',0))
                    port = listener.getsockname()[1]
                env = dict(os.environ, PORT=str(port), HOST='127.0.0.1', ALLOW_DEV_GUESTS='true',
                           SUPABASE_URL='', SUPABASE_ANON_KEY='', SUPABASE_SERVICE_ROLE_KEY='')
                server = subprocess.Popen(['node','--import','./test/fixtures/dart-drops.mjs','src/index.js'],
                                          cwd=ROOT/'Server', env=env, stdout=log, stderr=log)
                base = f'http://127.0.0.1:{port}'
            for _ in range(100):
                try:
                    with urllib.request.urlopen(base+'/health', timeout=1) as response:
                        if response.status == 200:
                            break
                except OSError:
                    await asyncio.sleep(.05)
            else:
                raise AssertionError('Server did not become healthy')
            async with async_playwright() as pw:
                browser = await pw.chromium.launch(executable_path=os.environ.get('CHROMIUM',shutil.which('chromium')), args=['--no-sandbox'])
                try:
                    await acceptance(browser, base)
                finally:
                    await browser.close()
        finally:
            if server:
                server.terminate()
                try:
                    server.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    server.kill()
                    server.wait()


if __name__ == '__main__':
    asyncio.run(main())

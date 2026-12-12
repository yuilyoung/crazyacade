"""Measure another player's rendered path in a two-browser Festival duel.

Run with --server-root pointing at a checkout with Server/node_modules installed.
The driver uses trusted keys. The observer delays unmodified ordered snapshots
and records the transform used to draw the driver's actual Canvas nameplate.
"""
import argparse
import asyncio
import hashlib
import importlib.util
import json
import math
from pathlib import Path
import shutil
import time

from playwright.async_api import async_playwright


def module(name, filename):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(filename))
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


lab = module('input_lab', 'input-latency-smoke.py')
shell = lab.shell
RUNNER = 'MotionRunner'
PROBE = """(() => {
 const record = window.peerMotion = {frames: [], states: [], keys: []};
 const original = CanvasRenderingContext2D.prototype.fillText;
 CanvasRenderingContext2D.prototype.fillText = function(text, ...args) {
   const result = original.call(this, text, ...args);
   if (text !== 'MotionRunner' || this.canvas.id !== 'arena' || !record.width) return result;
   const t = this.getTransform(), tile = this.canvas.width / record.width;
   record.frames.push({at: performance.now(), x: t.e / tile - .5, y: record.height - .5 - t.f / tile});
   return result;
 };
 const Native = window.WebSocket;
 window.WebSocket = new Proxy(Native, {construct(target,args) {
   const ws = new target(...args);
   ws.addEventListener('message', event => {
     const state = JSON.parse(event.data);
     if (state.type !== 'state' || state.phase !== 'playing') return;
     const player = state.players.find(player => player.name === 'MotionRunner');
     if (!player) return;
     record.width = state.arena.width;
     record.height = state.arena.height;
     record.states.push({at: performance.now(), tick: state.tick, x: player.x, y: player.y});
   });
   return ws;
 }});
 addEventListener('keydown', event => {
   if (event.code.startsWith('Arrow')) record.keys.push({code: event.code, trusted: event.isTrusted});
 });
})()"""


def festival_lap(arena):
    """Round both banks and the midline of the actual Festival duel board."""
    right, middle = arena['width'] - 2, arena['height'] // 2
    return [('ArrowRight', right, 1), ('ArrowUp', right, middle),
            ('ArrowLeft', 1, middle), ('ArrowDown', 1, 1)]


def trajectory(record):
    states = record['states']
    path = [states[0]]
    for state in states[1:]:
        if (state['x'], state['y']) != (path[-1]['x'], path[-1]['y']):
            path.append(state)
    x, y = 1, 1
    expected = [(x, y)]
    for _, end_x, end_y in festival_lap(record) * 2:
        while (x, y) != (end_x, end_y):
            x += (end_x > x) - (end_x < x)
            y += (end_y > y) - (end_y < y)
            expected.append((x, y))
    assert [(s['x'], s['y']) for s in path] == expected, 'Driver did not complete both full laps'
    frames = [f for f in record['frames'] if path[1]['at'] - 100 <= f['at'] <= path[-1]['at'] + 600]
    assert len(frames) > 90, 'Observer did not receive enough actual nameplate draw calls'
    corner_misses, distances, normalized, moving_gaps, pauses = [], [], [], [], []
    for p, q, r in zip(path, path[1:], path[2:]):
        if p['x'] == r['x'] or p['y'] == r['y']:
            continue
        # Compare against the observed server turn, allowing up to 650 ms of
        # display buffering. Approaches cross this coordinate only once per lap.
        nearby = [f for f in frames if q['at'] - 450 <= f['at'] <= q['at'] + 650]
        corner_misses.append(min(math.hypot(f['x']-q['x'], f['y']-q['y']) for f in nearby))
    assert len(corner_misses) == 7
    last_moving = None
    stationary = 0
    for a, b in zip(frames, frames[1:]):
        dt = b['at'] - a['at']
        if dt <= 1:
            continue
        distance = math.hypot(b['x']-a['x'], b['y']-a['y'])
        distances.append(distance)
        normalized.append(distance * (1000/60) / dt)
        if distance > .0025:
            if last_moving is not None:
                moving_gaps.append(b['at'] - last_moving)
                if stationary:
                    pauses.append(stationary)
            last_moving = b['at']
            stationary = 0
        elif last_moving is not None:
            stationary += dt
    return {'authoritativeSteps': len(path) - 1, 'draws': len(frames),
            'cornerMissTiles': [round(v,3) for v in corner_misses],
            'frameDisplacementTiles': lab.summary(distances),
            'frameDisplacementTilesPer60HzFrame': lab.summary(normalized),
            'movingFrameGapMs': lab.summary(moving_gaps),
            'interiorStationaryMs': lab.summary(pauses),
            'interiorStationaryOver50Ms': sum(v > 50 for v in pauses)}


async def run(args):
    shell.ROOT = args.server_root.resolve()
    delays = (0, 24, 8, 31, 2, 21, 5) if args.jitter_profile == 'mild' else lab.JITTER_STATE_DELAYS_MS
    args.output.parent.mkdir(exist_ok=True, parents=True)
    fingerprints = lab.source_fingerprints()
    async with async_playwright() as pw, shell.server(True, shell.Evidence(args.output.parent)) as base:
        browser = await pw.chromium.launch(executable_path=shutil.which('chromium'), args=['--no-sandbox'])
        tasks = set()
        try:
            pages, states = [], []
            room = 'peer-motion-' + str(time.time_ns())
            for i in range(2):
                context = await browser.new_context(viewport={'width':1280,'height':720}, device_scale_factor=1)
                page = await context.new_page()
                if i:
                    await lab.install_delay(page, lab.JITTER_OUTBOUND_MS, tasks, jitter=True, state_delays_ms=delays)
                await page.add_init_script(PROBE)
                state = shell.PublicState(page)
                pages.append(page)
                states.append(state)
                await page.goto(base)
                await shell.open_lobby(page)
                await page.locator('.shell-nav [data-screen="loadout"]').click()
                await page.locator('#nickname').fill('Watcher' if i else RUNNER)
                await page.locator('.shell-nav [data-screen="lobby"]').click()
                await page.locator('#quick-friends').click()
                await shell.screen(page, 'maps')
                await page.locator('#mode').select_option('duel')
                await page.locator('input[name=mapId][value=festival]').check()
                await page.locator('#room-id').fill(room)
                await page.locator('#item-mode').uncheck()
                await page.locator('#join-button').click()
                if not i:
                    await shell.screen(page, 'waiting')
            driver, watch = pages
            for p in pages:
                await shell.screen(p, 'battle')
            await watch.wait_for_function('window.peerMotion.frames.length > 3')
            await driver.locator('#arena').focus()
            await driver.wait_for_function('window.peerMotion.states.at(-1)?.tick % 8 === 0', polling=8)
            previous = None
            for key, x, y in festival_lap(states[0].state['arena']) * 2:
                await driver.keyboard.down(key)
                if previous:
                    await driver.keyboard.up(previous)
                await shell.until(lambda: (states[0].me().get('x'), states[0].me().get('y')) == (x,y), f'driver reached {x},{y}', 5)
                previous = key
            await driver.keyboard.up(previous)
            await watch.wait_for_function('''() => {
              const r=window.peerMotion, f=r.frames.at(-1);
              return r.states.some(s=>s.x===1 && s.y===Math.floor(r.height/2)) && f && Math.hypot(f.x-1,f.y-1)<.001;
            }''')
            await watch.wait_for_timeout(630)
            keys = await driver.evaluate('window.peerMotion.keys')
            assert len(keys) == 8 and all(key['trusted'] for key in keys)
            assert not any(state.errors for state in states)
            record = await watch.evaluate('window.peerMotion')
            result = trajectory(record)
            assert fingerprints == lab.source_fingerprints(), 'Runtime sources changed during measurement'
            # A full-tile jump, >100 ms stationary while in motion, or missed
            # quarter-tile corner is visible at the native arena tile size.
            checks = {'movingFrameGapP95AtMost50Ms': result['movingFrameGapMs']['p95'] <= 50,
                      'stationaryAtMost100Ms': (result['interiorStationaryMs']['max'] or 0) <= 100,
                      'frameDisplacementUnderOneTile': result['frameDisplacementTiles']['max'] < 1,
                      'cornersWithinQuarterTile': max(result['cornerMissTiles']) <= .25}
            output = {'metrics': result, 'trustedKeys':keys, 'inboundDelayMs':delays,
                      'browser':browser.version, 'sourceSha256':fingerprints,
                      'harnessSha256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
                      'checks': checks, 'raw':record}
            args.output.write_text(json.dumps(output) + '\n')
            print(json.dumps(result), flush=True)
            if args.assert_smooth and not all(checks.values()):
                raise AssertionError(f'Spectator motion gate failed: {checks}')
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            await browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--server-root', type=Path, default=shell.ROOT)
    parser.add_argument('--output', type=Path, default=Path('/tmp/poppop-spectator-motion/result.json'))
    parser.add_argument('--assert-smooth', action='store_true', help='Fail on missed turns, jumps, or visible midpath stalls')
    parser.add_argument('--jitter-profile', choices=['burst', 'mild'], default='burst')
    asyncio.run(run(parser.parse_args()))

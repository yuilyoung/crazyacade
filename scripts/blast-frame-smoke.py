"""Compare complete mobile clients by replaying the same real 4v4 WebSocket match.

python3 scripts/blast-frame-smoke.py --record-only
python3 scripts/blast-frame-smoke.py --runs 2
python3 scripts/blast-frame-smoke.py --only candidate --landscape --runs 1 --trace

The baseline is a clean temporary git archive. Only the probe and the local
replay socket are injected, leaving both builds' normal rendering, DOM and
input paths in control. Use an idle machine for timed runs. Requires Chromium,
Python Playwright, websockets >= 14 and installed Server dependencies. Each
process starts fresh. The first detonation is reported separately, subsequent
metrics count five snapshot ticks starting at each multi-orb detonation.
Callback durations measure JavaScript and synchronous canvas submission. rAF
intervals measure browser scheduling, not physical display presentation.
Cold and warm burst edges include the first frame after each five-tick window,
even if several packets arrive before any frame. Scheduled edges use the host's
replay clock. Received edges use the browser's socket delivery times.
"""
import argparse
import asyncio
import base64
from bisect import bisect_left
from contextlib import AsyncExitStack, asynccontextmanager
import json
import math
from pathlib import Path
import runpy
import shutil
import subprocess
import tarfile
import tempfile
import time

from playwright.async_api import async_playwright
from websockets.asyncio.client import connect
from websockets.asyncio.server import serve

from arena_smoke_helpers import DIRECTIONS, blast, route

ROOT = Path(__file__).resolve().parents[1]
shell = runpy.run_path(str(ROOT / 'scripts/game-shell-smoke.py'))
CYCLE = 46
WARMUP = CYCLE
CAPTURE_TICKS = 4 * CYCLE
TAGS = ('multiBlast', 'quiet')
ORB_SKINS = ('star', 'duck', 'saturn', 'camera', 'lantern', 'nautilus', 'moon-jelly', 'bubble')


@asynccontextmanager
async def game(directory, logs):
    helpers = runpy.run_path(str(directory / 'scripts/game-shell-smoke.py'))
    async with helpers['server'](True, shell['Evidence'](logs)) as base:
        yield base


def export_baseline(directory, ref):
    bundle = directory / 'baseline.tar'
    subprocess.run(['git', 'archive', '--format=tar', '-o', str(bundle), ref, 'Server', 'scripts/game-shell-smoke.py'], cwd=ROOT, check=True)
    with tarfile.open(bundle) as archive:
        archive.extractall(directory, filter='data')
    (directory / 'Server/node_modules').symlink_to(ROOT / 'Server/node_modules', target_is_directory=True)


def make_paths(state):
    """Find a pair of reachable adjacent safe cells for each player's thumb movement."""
    danger = set()
    for p in state['players']:
        danger.update(blast(state, (p['x'], p['y']), p['range']))
    w, h = state['arena']['width'], state['arena']['height']
    blocked = set(state['solid'] + state['soft'])
    safe = {(x, y) for x in range(1, w-1) for y in range(1, h-1)
            if (x,y) not in danger and f'{x},{y}' not in blocked}
    starts = {(p['x'], p['y']) for p in state['players']}
    walks = {}
    for p in state['players']:
        home = p['x'], p['y']
        options = []
        for a in sorted(safe):
            path = route(state, home, a, avoid=starts - {home})
            if path is None or len(path) > 6:
                continue
            for _, dx, dy in DIRECTIONS:
                b = a[0]+dx, a[1]+dy
                if b in safe:
                    options.append((len(path), a, b))
        assert options, ('no escape corridor', home)
        _, a, b = min(options)
        walks[p['id']] = (home, a, b)
    return walks


async def capture(base):
    tape, inputs, ids = [], [], []
    async with AsyncExitStack() as stack:
        clients = []
        for i in range(8):
            ws = await stack.enter_async_context(connect(base.replace('http:', 'ws:'), max_queue=None))
            await ws.send(json.dumps({'type':'join', 'mode':'team', 'roomId':'frame-capture', 'mapId':'garden',
                                      'name':f'Player {i+1}', 'characterId':['momo','bibi','nori','toto'][i % 4],
                                      'orbSkinId': ORB_SKINS[i]}))
            while True:
                reply = json.loads(await asyncio.wait_for(ws.recv(), 4))
                if reply['type'] == 'joined':
                    break
                assert reply['type'] != 'error', reply
            ids.append(reply['playerId'])
            clients.append(ws)
            if i == 0:
                joined = reply
        start = None
        async for raw in clients[0]:
            state = json.loads(raw)
            if state.get('type') != 'state' or state['phase'] != 'playing':
                continue
            if start is None:
                start = time.monotonic()
                tape.append([0, joined])
                walks = make_paths(state)
            at = round((time.monotonic() - start) * 1000, 2)
            tape.append([at, state])
            tick = state['tick']
            if tick >= CAPTURE_TICKS:
                break
            offset = tick % CYCLE
            for p in state['players']:
                home, a, b = walks[p['id']]
                here = p['x'], p['y']
                dest = home if offset >= 29 else b if here == a else a
                if offset == 1:
                    action = 'place_orb'
                    assert here == home, ('not at bomb site', tick, p['id'], here, home)
                elif offset < 2 or tick % 2 or here == dest:
                    continue
                else:
                    path = route(state, here, dest)
                    if not path:
                        continue
                    action = path[0][0].removeprefix('Arrow').lower()
                index = ids.index(p['id'])
                await clients[index].send(json.dumps({'type':'input','action':action}))
                if index == 0:
                    inputs.append([at, action])
    assert len(tape) >= CAPTURE_TICKS and all(p['alive'] for p in tape[-1][1]['players'])
    return {'packets': tape, 'inputs': inputs}


def classify(tape):
    meta, previous, latest = [], None, -100
    bursts, burst_skins, movers = [], [], set()
    for _, state in tape['packets']:
        if state['type'] != 'state':
            meta.append(None)
            continue
        tick = state['tick']
        waves = {(w['x'],w['y']) for w in state['waves']}
        if previous:
            current = {(o['x'],o['y']) for o in state['orbs']}
            prior_orbs = {(o['x'],o['y']):o['orbSkinId'] for o in previous['orbs']}
            detonations = (prior_orbs.keys() - current) & waves
            count = len(detonations)
            # Multiple arms can cover the same tile; count distinct bomb origins.
            if count >= 2:
                latest = tick
                bursts.append([tick, count, len(waves)])
                burst_skins.append([tick, sorted(prior_orbs[cell] for cell in detonations)])
                origins = {(w['x'],w['y']):w.get('orbSkinId','bubble') for w in state['waves'] if w.get('origin')}
                assert all(origins.get(cell) == prior_orbs[cell] for cell in detonations), (
                    'Record with the current game server to exercise the attributed wave art.', tick)
            if 0 <= tick-latest < 5:
                positions = {p['id']:(p['x'],p['y']) for p in previous['players']}
                movers.update(p['id'] for p in state['players'] if positions[p['id']] != (p['x'],p['y']))
        category = 'other'
        if tick - latest < 5:
            category = 'multiBlast'
        elif not waves and tick - latest >= 7:
            category = 'quiet'
        meta.append([tick, category])
        previous = state
    assert len([b for b in bursts if b[0] >= WARMUP]) >= 3 and len(movers) == 8, (bursts, movers)
    assert all('star' in skins and len(set(skins)) > 1 for tick, skins in burst_skins if tick >= WARMUP), (
        'Record a new tape containing simultaneous star and other themed bombs.', burst_skins)
    return meta, {'playersMovingInBlastWindows': len(movers), 'burstsTickOrbsWaveCells': bursts,
                  'burstOrbSkinsByTick': burst_skins}


PROBE = """({url, metadata}) => {
  const p=window.blastProbe={frames:[],receipts:[],next:0,current:null,sentInputs:0};
  const native=WebSocket;
  window.WebSocket=new Proxy(native,{construct(target,args) {
    const ws=new target(url);
    const send=ws.send.bind(ws);
    ws.send=raw=>{
      if (raw.includes('"type":"input"')) p.sentInputs++;
      return send(raw);
    };
    ws.addEventListener('message',()=> {
      const entry=metadata[p.next++];
      if (entry) {
        p.current=entry;
        p.receipts.push([entry[0],performance.now()]);
      }
    });
    return ws;
  }});
  const schedule=requestAnimationFrame.bind(window);
  window.requestAnimationFrame=callback=>callback.name!=='draw' ? schedule(callback) : schedule(timestamp=>{
    const start=performance.now();
    const result=callback(timestamp);
    if (p.current) p.frames.push([timestamp,start,performance.now()-start,...p.current]);
    return result;
  });
}"""


async def replay(browser, base, tape, metadata, throttle, viewport, trace_path=None, quality='auto'):
    packets = [(at/1000, json.dumps(value, separators=(',',':'))) for at,value in tape['packets']]
    page = await browser.new_page(viewport=viewport, has_touch=True, is_mobile=True, device_scale_factor=2)
    page_errors = []
    page.on('pageerror', lambda error: page_errors.append(str(error)))
    begun, finished = asyncio.Event(), asyncio.Event()
    start = None
    replay_epoch_ms = None
    sender_ticks = []

    async def wait_at(seconds):
        await asyncio.sleep(max(0, start + seconds - time.monotonic()))

    async def playback(ws):
        nonlocal start, replay_epoch_ms
        await ws.recv()
        start = time.monotonic()
        replay_epoch_ms = time.time_ns() / 1e6
        begun.set()
        for (offset, raw), entry in zip(packets,metadata):
            await wait_at(offset)
            if entry:
                sender_ticks.append([entry[0], (time.monotonic() - start)*1000])
            await ws.send(raw)
        finished.set()
        await ws.wait_closed()

    async def movement():
        await begun.wait()
        for ms, action in tape['inputs']:
            await wait_at(ms/1000)
            key = 'Space' if action == 'place_orb' else 'Arrow'+action.capitalize()
            await page.keyboard.press(key)
    try:
        tracing_started = False
        cdp = await page.context.new_cdp_session(page)
        await cdp.send('Emulation.setCPUThrottlingRate', {'rate':throttle})
        async with serve(playback, '127.0.0.1', 0, compression=None) as replay_socket:
            port = replay_socket.sockets[0].getsockname()[1]
            config = json.dumps({'url':f'ws://127.0.0.1:{port}', 'metadata': metadata})
            await page.add_init_script(f'({PROBE})({config})')
            try:
                await page.goto(base, wait_until='domcontentloaded')
                await shell['open_lobby'](page)
                await page.locator('#settings-open').tap()
                quality_control = page.locator('#render-quality')
                if await quality_control.input_value() != quality:
                    await quality_control.select_option(quality)
                for button, pressed in [('#sound-toggle','true'), ('#music-toggle','false')]:
                    control = page.locator(button)
                    if await control.get_attribute('aria-pressed') != pressed:
                        await control.tap()
                    assert await control.get_attribute('aria-pressed') == pressed
                await page.locator('#settings-close').tap()
                await page.evaluate("""() => {
                    blastProbe.bufferHistory = [];
                    const arena = document.querySelector('#arena');
                    const record = () => {
                        const prior = blastProbe.bufferHistory.at(-1);
                        if (prior?.[2] === arena.width && prior[3] === arena.height) return;
                        blastProbe.bufferHistory.push([performance.now(), blastProbe.current?.[0] ?? null,
                            arena.width, arena.height]);
                    };
                    new MutationObserver(record).observe(arena, {attributes:true, attributeFilter:['width','height']});
                    record();
                }""")
                if trace_path:
                    trace_complete = asyncio.get_running_loop().create_future()
                    cdp.on('Tracing.tracingComplete', lambda event: trace_complete.set_result(event))
                    await cdp.send('Tracing.start', {
                        'categories': 'toplevel,devtools.timeline,disabled-by-default-devtools.timeline,blink,'
                                      'blink.user_timing,cc,viz,gpu,v8,disabled-by-default-v8.cpu_profiler',
                        'transferMode':'ReturnAsStream', 'streamCompression':'gzip',
                    })
                    tracing_started = True
                    await page.evaluate("blastProbe.anchor = performance.mark('blast-clock-anchor').startTime")
                await page.locator('#quick-practice').tap()
                await asyncio.wait_for(asyncio.gather(movement(), finished.wait()), packets[-1][0] + 10)
                await page.wait_for_function('n=>window.blastProbe.next===n', arg=len(metadata))
                sample = await page.evaluate("""() => {
                    const viewport = arena.closest('.arena-wrap');
                    const board = arena.getBoundingClientRect(), visible = viewport.getBoundingClientRect();
                    return {...blastProbe, buffer:[arena.width,arena.height], boardCss:[board.width,board.height],
                        viewportCss:[visible.width,visible.height], camera:viewport.dataset.camera,
                        graphicsStyle:document.body.dataset.graphicsStyle, effects:document.body.dataset.effects,
                        timeOrigin:performance.timeOrigin};
                }""")
                sample['replayStart'] = replay_epoch_ms - sample['timeOrigin']
                sample['senderTicks'] = sender_ticks
                assert not page_errors, page_errors
                assert sample['camera'] == 'follow', 'touch follow camera did not start'
                assert (sample['graphicsStyle'], sample['effects']) == ('3d','full'), '3D models with full effects are required'
                assert sample['sentInputs'] >= len(tape['inputs']), 'local movement did not reach the input transport'
            finally:
                if tracing_started:
                    await cdp.send('Tracing.end')
                    handle = (await asyncio.wait_for(trace_complete, 20))['stream']
                    with trace_path.open('wb') as destination:
                        while True:
                            chunk = await cdp.send('IO.read', {'handle':handle})
                            data = chunk['data']
                            destination.write(base64.b64decode(data) if chunk.get('base64Encoded') else data.encode())
                            if chunk['eof']:
                                break
                    await cdp.send('IO.close', {'handle':handle})
                await page.close()
        return sample
    finally:
        if not page.is_closed():
            await page.close()


def metric(values):
    ordered = sorted(values)
    # A stalled client may receive an entire five-tick window before it
    # presents a frame. Keep this observable instead of dropping the run.
    if not ordered:
        return {'n':0, 'p50Ms':None, 'p95Ms':None, 'p99Ms':None, 'maxMs':None,
                'over33ms':0, 'over50ms':0, 'over100ms':0}
    return {'n': len(ordered), **{f'p{p}Ms':round(ordered[math.ceil(len(ordered)*p/100)-1], 2) for p in (50,95,99)},
            'maxMs':round(ordered[-1],2), 'over33ms':sum(v > 33 for v in values),
            'over50ms':sum(v > 50 for v in values), 'over100ms':sum(v > 100 for v in values)}


def summarize(samples, metadata, first_tick=WARMUP, last_tick=CAPTURE_TICKS):
    categories = {tag:{'drawCallback':[], 'rafGap':[], 'callbackStartGap':[],
                       'receiptGap':[], 'receiptToFirstDraw':[]} for tag in TAGS}
    superseded = {tag:0 for tag in TAGS}
    for sample in samples:
        frames = sample['frames']
        assert len(frames) > 1, 'No sequence of live arena draw callbacks'
        starts = [frame[1] for frame in frames]
        arrivals = dict(sample['receipts'])
        for tick, tag in (entry for entry in metadata if entry and first_tick <= entry[0] <= last_tick):
            if tag not in TAGS:
                continue
            time_at = arrivals[tick]
            if tick-1 in arrivals:
                categories[tag]['receiptGap'].append(time_at-arrivals[tick-1])
            following = bisect_left(starts, time_at)
            if following < len(frames):
                categories[tag]['receiptToFirstDraw'].append(starts[following]-time_at)
                superseded[tag] += int(frames[following][3] > tick)
        for i, (timestamp, start, duration, tick, tag) in enumerate(frames):
            if first_tick <= tick <= last_tick and tag in TAGS:
                bucket = categories[tag]
                bucket['drawCallback'].append(duration)
                if i:
                    bucket['rafGap'].append(timestamp-frames[i-1][0])
                    bucket['callbackStartGap'].append(start-frames[i-1][1])
    return {tag:{**{key:metric(values) for key,values in metrics.items()},
                 'snapshotsSupersededBeforeDraw':superseded[tag]} for tag,metrics in categories.items()}


def burst_onsets(samples, workload):
    onsets = []
    for run_number, sample in enumerate(samples, 1):
        frames = sample['frames']
        starts = [row[1] for row in frames]
        arrivals = dict(sample['receipts'])
        for tick, _, _ in workload['burstsTickOrbsWaveCells']:
            i = bisect_left(starts, arrivals[tick])
            assert 0 < i < len(frames)-1
            onsets.append({'run':run_number, 'tick':tick, 'firstFrameTick':frames[i][3],
                           'receiptToCallbackMs':round(starts[i]-arrivals[tick],2),
                           'previousToFirstCallbackMs':round(starts[i]-starts[i-1],2),
                           'firstToNextCallbackMs':round(starts[i+1]-starts[i],2),
                           'firstDrawCallbackMs':round(frames[i][2],2)})
    return onsets


def burst_frame_edges(samples, tape, workload, cold):
    """Include both frame edges even when queued messages supersede an entire burst."""
    packet_ms = {state['tick']:at for at,state in tape['packets'] if state['type']=='state'}
    groups = {kind: {'rafGap':[], 'callbackStartGap':[]} for kind in ('scheduled', 'received')}
    delivery_lag = []
    sender_lag, browser_lag = [], []
    for sample in samples:
        frames = sample['frames']
        starts = [frame[1] for frame in frames]
        receipts = dict(sample['receipts'])
        sent_at = dict(sample.get('senderTicks', []))
        for tick, _, _ in workload['burstsTickOrbsWaveCells']:
            if (tick < WARMUP) != cold:
                continue
            scheduled = sample['replayStart'] + packet_ms[tick]
            delivery_lag.append(receipts[tick] - scheduled)
            if tick in sent_at:
                sender_lag.append(sent_at[tick] - packet_ms[tick])
                browser_lag.append(receipts[tick] - sample['replayStart'] - sent_at[tick])
            for key, lo, hi in [('scheduled', scheduled, sample['replayStart'] + packet_ms[tick+5]),
                                ('received', receipts[tick], receipts[tick+5])]:
                first = max(1, bisect_left(starts, lo))
                last = min(len(frames)-1, bisect_left(starts, hi))
                for i in range(first, last+1):
                    groups[key]['rafGap'].append(frames[i][0]-frames[i-1][0])
                    groups[key]['callbackStartGap'].append(starts[i]-starts[i-1])
    return {'onsetDeliveryLag':metric(delivery_lag), 'senderScheduleLag':metric(sender_lag),
            'sendToBrowserDispatch':metric(browser_lag),
            **{key:{name:metric(rows) if rows else None for name,rows in group.items()}
               for key,group in groups.items()}}


async def main(args):
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    tape_path = output/'match-tape.json'
    viewport = {'width':844, 'height':390} if args.landscape else {'width':390, 'height':844}
    if args.landscape:
        output = output/'landscape'
        output.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='blast-frame-baseline-') as temporary:
        baseline = Path(temporary)
        export_baseline(baseline, args.baseline_ref)
        if not tape_path.exists():
            # Older clients ignore wave skin metadata. Both clients receive the
            # same live packets, including the new client's per-tile wave art.
            async with game(ROOT, output/'record-server') as base:
                tape = await asyncio.wait_for(capture(base), 50)
            tape_path.write_text(json.dumps(tape, separators=(',',':')))
        tape = json.loads(tape_path.read_text())
        metadata, workload = classify(tape)
        print(json.dumps(workload), flush=True)
        if args.record_only:
            return
        builds = {'baseline': baseline, 'candidate': ROOT}
        if args.only:
            builds = {args.only:builds[args.only]}
        samples = {key:[] for key in builds}
        async with async_playwright() as pw:
            for round_index in range(args.runs):
                labels = list(builds) if round_index % 2 == 0 else list(reversed(builds))
                for label in labels:
                    async with game(builds[label], output/f'{label}-server') as base:
                        browser = await pw.chromium.launch(executable_path=shutil.which('chromium'), args=['--no-sandbox'])
                        version = browser.version
                        try:
                            trace_path = output / f'{label}-{round_index+1}-trace.json.gz' if args.trace else None
                            sample = await replay(browser, base, tape, metadata, args.cpu, viewport, trace_path, args.quality)
                        finally:
                            await browser.close()
                    samples[label].append(sample)
                    print(label, round_index+1, len(sample['frames']), 'frames', flush=True)
        prefix = args.only + '-' if args.only else ''
        (output/(prefix+'frame-samples.json')).write_text(json.dumps(samples, separators=(',',':')))
        report = {'baselineRef':args.baseline_ref, 'chromium':version, 'viewport':list(viewport.values()), 'dpr':2,
                  'graphicsStyle':'3d', 'effects':'full', 'renderQuality':args.quality,
                  'cpuSlowdown':args.cpu, 'effectsAudio':True, 'music':False, 'warmupTicks':WARMUP, 'runsPerBuild':args.runs, **workload,
                  'buffer':{label:rows[0]['buffer'] for label,rows in samples.items()},
                  'metrics':{label:summarize(rows,metadata) for label,rows in samples.items()},
                  'burstFrameEdges':{label:{'cold':burst_frame_edges(rows,tape,workload,True),
                                             'warm':burst_frame_edges(rows,tape,workload,False)} for label,rows in samples.items()},
                  'burstOnsets':{label:burst_onsets(rows,workload) for label,rows in samples.items()},
                  'firstBurst':{label:summarize(rows,metadata,0,WARMUP-1)['multiBlast'] for label,rows in samples.items()}}
        (output/(prefix+'report.json')).write_text(json.dumps(report, indent=2))
        print(json.dumps(report['metrics']), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--baseline-ref', default='63b3006')
    parser.add_argument('--output', type=Path, default=Path('/tmp/blast-frames-themed'))
    parser.add_argument('--record-only', action='store_true')
    parser.add_argument('--runs', type=int, default=2)
    parser.add_argument('--trace', action='store_true', help='Save a compressed Chrome performance trace for each run.')
    parser.add_argument('--landscape', action='store_true', help='Replay the same tape on an 844 × 390 landscape viewport.')
    parser.add_argument('--only', choices=['baseline','candidate'], help='Measure a single build using the saved match tape.')
    parser.add_argument('--cpu', type=float, default=4)
    parser.add_argument('--quality', choices=['auto','low','high'], default='auto', help='Set the ordinary render-quality control before playing.')
    asyncio.run(main(parser.parse_args()))

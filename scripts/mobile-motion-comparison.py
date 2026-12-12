"""Compare a held touch control and visible AI in one real mobile practice match.

Run python3 scripts/mobile-motion-comparison.py --output /tmp/mobile-motion
Use --server-root to serve an extracted revision with Server/node_modules installed.
The renderer probe reads world coordinates at the end of real draws. It neither
changes player state nor reads layout during sampling. The AI has no browser
input event; measure its response from the receipt of a confirmed move.
"""
import argparse
import asyncio
from bisect import bisect_right
import hashlib
import importlib.util
import json
import math
from pathlib import Path
import shutil

from playwright.async_api import async_playwright

spec = importlib.util.spec_from_file_location('latency', Path(__file__).with_name('input-latency-smoke.py'))
latency = importlib.util.module_from_spec(spec)
spec.loader.exec_module(latency)
shell = latency.shell

PROBE = """(() => {
  const t = window.motionSample = {states:[], frames:[], presses:[]};
  addEventListener('pointerdown', e => {
    if(e.pointerType === 'touch' && e.target.closest('.dpad'))
      t.presses.push({at:performance.now(), trusted:e.isTrusted, direction:t.direction});
  }, true);
  addEventListener('pointerup', e => {
    const press=t.presses.at(-1);
    if(e.pointerType === 'touch' && press && !press.up) press.up=performance.now();
  }, true);
  const send = WebSocket.prototype.send;
  WebSocket.prototype.send = function(data) {
    const press=t.presses.at(-1);
    if(press && !press.action) {
      const m=JSON.parse(data);
      if(m.type==='input' && !m.phase && ['left','right'].includes(m.action))
        Object.assign(press,{action:m.action,sent:performance.now()});
    }
    return send.call(this,data);
  };
})()"""

STATE = """if (view.snapshot?.phase === 'playing') {
  const s=view.snapshot,p=window.motionSample;
  p.me=view.playerId;
  if (!p.match) p.match={practice:s.practice, mode:s.mode, map:s.mapId,
      bots:s.players.filter(v=>v.isBot).length, movement:view.settings.movementMode};
  const own=view.me;
  const blocker=dx=>{
    if(!own) return null;
    const x=own.x+dx, y=own.y, cell=x+','+y;
    if(s.solid.includes(cell)) return 'wall';
    if(s.soft.includes(cell)) return 'crate';
    if(s.orbs.some(o=>o.x===x && o.y===y)) return 'orb';
    return null;
  };
  p.states.push({at:now,tick:s.tick,waves:s.waves.length, blocked:{left:blocker(-1),right:blocker(1)},
    players:s.players.map(v=>[v.id,v.x,v.y,v.alive,v.bubbleTicks,v.isBot,v.moveCooldownTicks])});
}"""
FRAME = """if (state?.phase === 'playing') {
  const actors=[];
  for (const [id,p] of motionFrame.players) {
    if(p.player.alive && (!bounds || (p.x+.5>=bounds.left && p.x+.5<bounds.right &&
        p.y+.5>=bounds.bottom && p.y+.5<bounds.top))) actors.push([id,p.x,p.y]);
  }
  window.motionSample.frames.push({at:performance.now(),tick:state.tick,actors});
}"""

async def case(browser, base, out, profile, delay):
    page = await browser.new_page(viewport={'width':390,'height':844}, is_mobile=True, has_touch=True,
                                  device_scale_factor=2)
    tasks = set()
    try:
        await page.add_init_script(PROBE)
        async def instrument(route):
            response = await route.fetch()
            source = await response.text()
            for text, insert in [('function observe(view,now) {', STATE), ('return motionFrame;', FRAME)]:
                assert source.count(text) == 1, 'renderer probe no longer matches ' + text
                source = source.replace(text, text+'\n'+insert if text.startswith('function') else insert+'\n'+text)
            await route.fulfill(response=response, body=source)
        await page.route('**/arena-renderer.js', instrument)
        if delay:
            await latency.install_delay(page, delay, tasks, jitter=True)
        await page.goto(base)
        await shell.open_lobby(page)
        await page.locator('#quick-friends').click()
        await page.locator('input[name=mapId][value=garden]').check()
        await page.locator('#item-mode').uncheck()
        await page.locator('#practice-button').click()
        await shell.screen(page, 'battle')
        assert await page.locator('body').get_attribute('data-graphics-style') == '3d'
        await page.wait_for_function('motionSample.frames.length > 2 && motionSample.states.at(-1)?.tick >= 2')
        cdp = await page.context.new_cdp_session(page)
        # The bottom row of Garden gives a runner enough room before any orb
        # can detonate. Restart each trial instead of reversing into AI bombs.
        pad = await page.locator('.dpad').bounding_box()
        point = {'x':pad['x']+pad['width']*.85, 'y':pad['y']+pad['height']/2, 'id':1}
        await page.evaluate("motionSample.direction='right'")
        await cdp.send('Input.dispatchTouchEvent', {'type':'touchStart','touchPoints':[point]})
        try:
            await asyncio.sleep(1.45)
        finally:
            await cdp.send('Input.dispatchTouchEvent', {'type':'touchEnd','touchPoints':[]})
        await asyncio.sleep(.4)
        raw = await page.evaluate('motionSample')
        (out/(profile+'-trace.json')).write_text(json.dumps(raw,separators=(',',':')))
        assert raw['match'] == {'practice':True,'mode':'team','map':'garden','bots':7,'movement':'continuous'}, raw['match']
        return raw
    finally:
        await page.context.close()
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


def distribution(values):
    """Use nearest-rank percentiles, including the count behind the estimate."""
    return latency.summary(values)


def analyze_trace(trace, measurements, ai_starts):
    states, frames, me = trace['states'], trace['frames'], trace['me']
    snapshots = [{p[0]:p for p in s['players']} for s in states]
    poses = [{p[0]:p[1:] for p in f['actors']} for f in frames]
    received = [s['at'] for s in states]
    drawn = [f['at'] for f in frames]
    touched = []
    for press in trace['presses']:
        at, end, direction = press['at'], press['up'], press['direction']
        assert press.get('action') == direction, 'Touch sent an unexpected direction'
        sign = 1 if direction == 'right' else -1
        start_state = bisect_right(received, at)-1
        last_frame = bisect_right(drawn, at)-1
        assert press['trusted'] and start_state >= 0 and last_frame >= 0
        start = snapshots[start_state][me][1]
        baseline = poses[last_frame][me][0]
        first_draw = next((t for t,p in zip(drawn,poses) if at <= t <= end and me in p and
                           (p[me][0]-baseline)*sign >= .025), None)
        first_state = next((t for t,p in zip(received,snapshots) if at <= t <= end and
                            (p[me][1]-start)*sign >= 1), None)
        blockers = {s.get('blocked',{}).get(direction) for s in states if at <= s['at'] <= end} - {None}
        captured = any(not p[me][3] or p[me][4] for t,p in zip(received,snapshots) if at <= t <= end)
        # Use two stride lengths to get past launch. Exclude the last 65 ms
        # before release and all holds with a capture or obstructed path.
        if not captured and not blockers:
            for i in range(max(1,bisect_right(drawn,at+400)),bisect_right(drawn,end-65)):
                dt = drawn[i]-drawn[i-1]
                if dt <= 2 or me not in poses[i-1] or me not in poses[i]:
                    continue
                dx = (poses[i][me][0]-poses[i-1][me][0])*sign
                cooldown = snapshots[bisect_right(received,drawn[i])-1][me][6]
                measurements['own']['holdRatios'].append(dx*100*cooldown/dt)
        confirmation_to_display = first_draw-first_state if first_draw is not None and first_state is not None else None
        touched.append({'direction':direction,'sentInput':bool(press.get('action')),
                        'displayMs':round(first_draw-at,2) if first_draw else None,
                        'receivedMoveMs':round(first_state-at,2) if first_state else None,
                        'displayMinusReceivedMs':None if confirmation_to_display is None else round(confirmation_to_display,2),
                        'captured':captured,'adjacentBlockers':sorted(blockers)})

    def measure_run(actor, run):
        if len(run) < 2:
            return
        group = measurements['own' if actor == me else 'ai']
        dx,dy = run[0][2]
        # Include only runs proven by consecutive same-direction moves. AI
        # chooses on three-tick intervals; unrelated waiting and walls are excluded.
        start, end = received[run[0][0]], received[run[-1][0]]
        if actor == me:
            sign = 'right' if dx == 1 else 'left' if dx == -1 else None
            hold = next((p for p in trace['presses'] if p['direction']==sign and p['at']<=start<=p['up']),None)
            if not hold:
                return
            end = min(end,hold['up'])
        still = 0.
        counted = False
        advancing = False
        for i in range(max(1,bisect_right(drawn,start)), bisect_right(drawn,end)):
            a,b = poses[i-1].get(actor),poses[i].get(actor)
            dt = drawn[i]-drawn[i-1]
            if a is None or b is None or not 0 < dt <= 50:
                if still:
                    group['stops'].append(still)
                still = 0.
                advancing = False
                continue
            step = (b[0]-a[0])*dx+(b[1]-a[1])*dy
            # An AI may still be finishing a previous displayed turn when the
            # next move arrives. Only call it a rewind after movement in this
            # direction has actually become visible.
            if not advancing:
                if step <= .005:
                    continue
                advancing = True
            state = snapshots[bisect_right(received,drawn[i])-1][actor]
            counted = True
            group['frames'] += 1
            group['observedMs'] += dt
            group['frameSteps'].append(math.hypot(b[0]-a[0],b[1]-a[1]))
            group['errors'].append(math.hypot(b[0]-state[1],b[1]-state[2]))
            group['signedErrors'].append((b[0]-state[1])*dx+(b[1]-state[2])*dy)
            group['forwardSpeed'].append(step*1000/dt)
            if step < -.005:
                group['rewinds'] += 1
                group['maxRewind'] = max(group['maxRewind'],-step)
            if abs(step) < .0001:
                still += dt
            elif still:
                group['stops'].append(still)
                still = 0.
        if still:
            group['stops'].append(still)
        if counted:
            group['runs'] += 1
            group['steps'] += len(run)
            group['actors'].add(actor)

    for actor in snapshots[-1]:
        run = []
        last_move = 0
        for i in range(1,len(states)):
            old, new = snapshots[i-1][actor], snapshots[i][actor]
            dx,dy = new[1]-old[1],new[2]-old[2]
            if not (new[3] and old[3]) or old[4] or new[4]:
                measure_run(actor,run)
                run = []
                last_move = i
                continue
            if not (dx or dy):
                continue
            gap = states[i]['tick']-states[last_move]['tick']
            # AI's first response is measured only from a visible settled cell.
            if actor != me and (last_move == 0 or gap > 3) and abs(dx)+abs(dy)==1:
                start = received[i]
                k = bisect_right(drawn,start)-1
                before = poses[k].get(actor) if k>=0 else None
                if before and math.dist(before,old[1:3]) <= .025:
                    for j in range(k+1,len(frames)):
                        p = poses[j].get(actor)
                        if not p or drawn[j]-start>350:
                            break
                        if (p[0]-before[0])*dx+(p[1]-before[1])*dy >= .025:
                            ai_starts.append(drawn[j]-start)
                            break
            last_move = i
            if run and (run[-1][2] != (dx,dy) or gap > (3 if new[5] else new[6])):
                measure_run(actor,run)
                run = []
            if abs(dx)+abs(dy)==1:
                run.append((i,states[i]['tick'],(dx,dy)))
        measure_run(actor,run)

    return touched, [b-a for a,b in zip(drawn,drawn[1:])], sum(bool(s['waves']) for s in states)


def analyze(traces):
    measurements = {group:{'frames':0,'observedMs':0.,'runs':0,'steps':0,'rewinds':0,'maxRewind':0.,
                    'stops':[],'frameSteps':[],'errors':[],'signedErrors':[],'forwardSpeed':[],'actors':set()}
                    for group in ['own','ai']}
    measurements['own']['holdRatios'] = []
    ai_starts, touches, gaps = [], [], []
    waves = 0
    for trace in traces:
        events, intervals, count = analyze_trace(trace, measurements, ai_starts)
        touches.extend(events)
        gaps.extend(intervals)
        waves += count
    summary = {}
    for label,v in measurements.items():
        summary[label] = {'actors':len(v['actors']),'runs':v['runs'],'confirmedStepsInRuns':v['steps'],
            'visibleFramePairs':v['frames'],'reverseFrames':v['rewinds'],'maxReverseTiles':round(v['maxRewind'],3),
            'maxStillMs':round(max(v['stops'],default=0),2),'stillMs':round(sum(v['stops']),2),
            'stillPercentOfObservedRun':round(100*sum(v['stops'])/v['observedMs'],2) if v['observedMs'] else None,
            'frameStepTiles':distribution(v['frameSteps']),'tilesPerSecond':distribution(v['forwardSpeed']),
            'signedLeadOverLatestReceivedCellTiles':distribution(v['signedErrors']),
            'distanceFromLatestReceivedCellTiles':distribution(v['errors'])}
    ratios = measurements['own']['holdRatios']
    slow = sum(r < .5 for r in ratios)
    return {'trustedTouches':touches,
            'steadyHold':{'frames':len(ratios),'belowHalfSpeed':slow,
                          'belowHalfSpeedPct':round(100*slow/len(ratios),2) if ratios else None},
            'ownFromTouchToVisibleMs':distribution(e['displayMs'] for e in touches if e['displayMs'] is not None),
            'ownFromTouchToReceivedMoveMs':distribution(e['receivedMoveMs'] for e in touches if e['receivedMoveMs'] is not None),
            'aiFromReceivedMoveToVisibleMs':distribution(ai_starts),
            'confirmedStraightRuns':summary,'battleFrameGapMs':distribution(gaps),
            'frameGapsOver50Ms':sum(gap > 50 for gap in gaps),'waveSnapshots':waves}


async def main(args):
    out = args.output.resolve()
    out.mkdir(parents=True, exist_ok=True)
    if args.server_root:
        shell.ROOT = args.server_root.resolve()
    report = {'serverRoot':str(shell.ROOT),'viewport':[390,844],'deviceScaleFactor':2,'map':'garden',
              'input':'trusted Chrome touch held right for 1.45 seconds in each fresh AI practice match',
              'method':{'humanFirstResponse':'from trusted pointerdown; negative displayMinusReceivedMs is local prediction',
                        'aiFirstResponse':'from received move out of a visible settled cell, not a human reaction time',
                        'runs':'two or more consecutive confirmed cardinal moves; AI decision cadence is three ticks',
                        'frameMetrics':'visible centers in world tiles, with gaps over 50 ms reported separately',
                        'hardware':'touch, viewport and DPR are emulated; speed and GPU are those of the host'},
              'jitter':{'outboundMs':latency.JITTER_OUTBOUND_MS,'stateDelaysMs':latency.JITTER_STATE_DELAYS_MS},
              'profiles':{}}
    sources = ('app.js', 'local-movement.js', 'motion-timeline.js', 'input-controller.js', 'arena-renderer.js')
    report['sourceSha256'] = {name:hashlib.sha256((shell.ROOT/'Server/public'/name).read_bytes()).hexdigest()
                              for name in sources}
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=shutil.which('chromium'), args=['--no-sandbox'])
        report['chromium'] = browser.version
        try:
            for name,delay in [('loopback',0),('mobile-jitter',latency.JITTER_OUTBOUND_MS)]:
                traces = []
                for trial in range(1,args.trials+1):
                    # A closed page leaves a resumable eight-player room running.
                    # A fresh server avoids measuring a growing set of old bot matches.
                    async with shell.server(True,shell.Evidence(out)) as base:
                        traces.append(await case(browser, base, out, f'{name}-{trial}', delay))
                result = analyze(traces)
                report['profiles'][name] = result
                (out/'comparison.json').write_text(json.dumps(report,indent=2))
                runs = result['confirmedStraightRuns']
                print(name, result['trustedTouches'], 'straight runs',runs['own']['runs'],runs['ai']['runs'],flush=True)
                assert len(result['trustedTouches'])==args.trials and all(p['receivedMoveMs'] is not None
                    and p['displayMs'] is not None for p in result['trustedTouches']), 'Missing visible or confirmed movement'
                assert runs['own']['runs'] and runs['ai']['runs'], 'Need visible confirmed runs for both groups'
        finally:
            await browser.close()
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=Path('/tmp/mobile-motion-comparison'))
    parser.add_argument('--server-root', type=Path)
    parser.add_argument('--trials', type=int, choices=range(1,11), default=3)
    asyncio.run(main(parser.parse_args()))

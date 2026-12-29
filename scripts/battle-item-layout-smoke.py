"""Verify the live stage's optional dart, pass and rescue buttons at different window sizes.

Run with python3 scripts/battle-item-layout-smoke.py. Requires Playwright, Chromium
and the local server dependencies. Each check toggles only control visibility in
one synchronous layout sample. No simulated gameplay events are sent to the server.
"""
import asyncio
from pathlib import Path
import runpy
import shutil
import tempfile

from playwright.async_api import async_playwright

SHELL = runpy.run_path(str(Path(__file__).with_name('game-shell-smoke.py')))
DESKTOP = [(1920, 1080), (1366, 768), (1024, 800), (800, 600), (640, 480),
           (568, 320), (600, 900), (390, 844)]
TOUCH = [(390, 844), (320, 568), (844, 390)]
SAMPLE = """touch => {
  const lookup = id => document.getElementById(id);
  const rect = el => {
    const {x,y,width,height} = el.getBoundingClientRect();
    return {x,y,width,height};
  };
  const ids = ['dart-button','pass-button','needle-button'];
  if (touch) ids.push('held-needle');
  const previous = ids.map(id => lookup(id).hidden);
  const results = [];
  try {
    for (let mask=0; mask<(1 << ids.length); mask++) {
      if ((mask & 12) === 12) continue; // A needle is either held or usable, not both.
      ids.forEach((id,index) => { lookup(id).hidden = !(mask & (1 << index)); });
      const buttons = ids.filter(id => !lookup(id).hidden).map(id => {
        const button = lookup(id), box = rect(button);
        const hit = document.elementFromPoint(box.x+box.width/2, box.y+box.height/2);
        return {id, box, hit:id === 'held-needle' || button.contains(hit)};
      });
      results.push({mask, buttons, field:rect(document.querySelector('.arena-wrap')),
        world:rect(lookup('arena')), hud:rect(lookup('battle-hud')),
        pad:rect(document.querySelector('.dpad')),
        primary:rect(lookup('needle-button').hidden ? document.querySelector('.pop-button') : lookup('needle-button'))});
    }
  } finally {
    ids.forEach((id,index) => { lookup(id).hidden = previous[index]; });
  }
  return results;
}"""
PICKUP_LAYOUT = """async () => {
  const host = document.querySelector('#battle-pickups');
  const card = host.querySelector('[data-pickup-card]');
  const kit = document.querySelector('#field-kit');
  const { createBattlePickups } = await import('/battle-pickups.js');
  const hud = createBattlePickups(host, { schedule: () => 1, cancel: () => {} });
  const results = [];
  for (const [type, value] of [['dash', 1], ['orb', 5]]) {
    for (const count of [0, 1]) {
      hud.observe({ matchId: 'layout-fixture', phase: 'playing', round: 1, tick: count,
        players: [{ id: 'local', itemsCollected: count,
          recentPickups: count ? [{ type, value, seq: 1, tick: 1, increased: false }] : [] }] }, 'local');
    }
    results.push({ type, hidden: card.hidden, text: card.innerText,
      notice: card.getBoundingClientRect().toJSON(), equipment: kit.getBoundingClientRect().toJSON() });
    hud.reset();
  }
  return results;
}"""


def overlaps(a, b):
    return (min(a['x'] + a['width'], b['x'] + b['width']) > max(a['x'], b['x']) and
            min(a['y'] + a['height'], b['y'] + b['height']) > max(a['y'], b['y']))


async def check(browser, base, touch, left_handed=False):
    sizes = TOUCH if touch else DESKTOP
    context = await browser.new_context(viewport={'width': sizes[0][0], 'height': sizes[0][1]},
                                        has_touch=touch, is_mobile=touch, reduced_motion='reduce')
    try:
        page = await context.new_page()
        observed = SHELL['PublicState'](page)
        await page.goto(base)
        await page.locator('#screen-title [data-play="practice"]').click()
        await SHELL['until'](lambda: observed.state.get('phase') == 'playing', 'practice started')
        await SHELL['screen'](page, 'battle')
        if left_handed:
            await page.evaluate("document.body.dataset.leftHanded = 'true'")
        for width, height in sizes:
            await page.set_viewport_size({'width': width, 'height': height})
            await page.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
            samples = await page.evaluate(SAMPLE, touch)
            for sample in samples:
                label = ('touch-left' if left_handed else 'touch' if touch else 'mouse', (width,height), sample['mask'])
                stable = ['field','world','hud'] + (['pad','primary'] if touch else [])
                for key in stable:
                    assert sample[key] == samples[0][key], (label, key, sample[key], samples[0][key])
                boxes = [sample['field'], sample['hud']]
                for button in sample['buttons']:
                    box = button['box']
                    assert button['hit'], (label, 'covered control', button)
                    assert min(box['width'],box['height']) >= 44, (label, 'small control', button)
                    assert box['x'] >= 0 and box['y'] >= 0, (label, button)
                    assert box['x']+box['width'] <= width+.1 and box['y']+box['height'] <= height+.1, (label, button)
                    assert all(not overlaps(box, other) for other in boxes), (label, 'overlap', button, boxes)
                    boxes.append(box)
            if touch and width <= height:
                for receipt in await page.evaluate(PICKUP_LAYOUT):
                    label = (width, height, receipt['type'])
                    assert not receipt['hidden'] and '유지' in receipt['text'], (label, 'missing pickup notice')
                    assert receipt['equipment']['height'] > 0, (label, 'missing field equipment')
                    assert not overlaps(receipt['notice'], receipt['equipment']), (label, 'pickup covers equipment', receipt)
            mode = 'touch-left' if left_handed else 'touch' if touch else 'mouse'
            print(f'{width}×{height} {mode}: stable field and reachable controls', flush=True)
        assert not observed.errors, observed.errors
    finally:
        await context.close()


async def main():
    with tempfile.TemporaryDirectory() as logs:
        async with SHELL['server'](True,SHELL['Evidence'](Path(logs))) as base, async_playwright() as pw:
            browser = await pw.chromium.launch(executable_path=shutil.which('chromium'), args=['--no-sandbox'])
            try:
                for touch, left_handed in [(False, False), (True, False), (True, True)]:
                    await check(browser, base, touch, left_handed)
            finally:
                await browser.close()


if __name__ == '__main__':
    asyncio.run(main())

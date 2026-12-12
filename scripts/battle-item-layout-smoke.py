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
TOUCH = [(390, 844), (844, 390)]
SAMPLE = """() => {
  const lookup = id => document.getElementById(id);
  const rect = el => {
    const {x,y,width,height} = el.getBoundingClientRect();
    return {x,y,width,height};
  };
  const ids = ['dart-button','pass-button','needle-button'];
  const previous = ids.map(id => lookup(id).hidden);
  const results = [];
  try {
    for (let mask=0; mask<8; mask++) {
      ids.forEach((id,index) => { lookup(id).hidden = !(mask & (1 << index)); });
      const buttons = ids.filter(id => !lookup(id).hidden).map(id => {
        const button = lookup(id), box = rect(button);
        const hit = document.elementFromPoint(box.x+box.width/2, box.y+box.height/2);
        return {id, box, hit:button.contains(hit)};
      });
      results.push({mask, buttons, field:rect(document.querySelector('.arena-wrap')),
        world:rect(lookup('arena')), hud:rect(lookup('battle-hud'))});
    }
  } finally {
    ids.forEach((id,index) => { lookup(id).hidden = previous[index]; });
  }
  return results;
}"""


def overlaps(a, b):
    return (min(a['x'] + a['width'], b['x'] + b['width']) > max(a['x'], b['x']) and
            min(a['y'] + a['height'], b['y'] + b['height']) > max(a['y'], b['y']))


async def check(browser, base, touch):
    sizes = TOUCH if touch else DESKTOP
    context = await browser.new_context(viewport={'width': sizes[0][0], 'height': sizes[0][1]},
                                        has_touch=touch, is_mobile=touch)
    try:
        page = await context.new_page()
        observed = SHELL['PublicState'](page)
        await page.goto(base)
        await page.locator('#screen-title [data-play="practice"]').click()
        await SHELL['until'](lambda: observed.state.get('phase') == 'playing', 'practice started')
        await SHELL['screen'](page, 'battle')
        for width, height in sizes:
            await page.set_viewport_size({'width': width, 'height': height})
            await page.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
            samples = await page.evaluate(SAMPLE)
            for sample in samples:
                label = ('touch' if touch else 'mouse', (width,height), sample['mask'])
                for key in ['field','world','hud']:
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
            print(f'{width}×{height} {"touch" if touch else "mouse"}: stable field and reachable controls', flush=True)
        assert not observed.errors, observed.errors
    finally:
        await context.close()


async def main():
    with tempfile.TemporaryDirectory() as logs:
        async with SHELL['server'](True,SHELL['Evidence'](Path(logs))) as base, async_playwright() as pw:
            browser = await pw.chromium.launch(executable_path=shutil.which('chromium'), args=['--no-sandbox'])
            try:
                for touch in [False, True]:
                    await check(browser, base, touch)
            finally:
                await browser.close()


if __name__ == '__main__':
    asyncio.run(main())

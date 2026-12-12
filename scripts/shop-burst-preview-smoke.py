"""Run the actual shop's one-shot burst previews on desktop and touch Chromium."""
import argparse
import asyncio
from pathlib import Path
import runpy
import shutil
import tempfile

from playwright.async_api import async_playwright, expect

SHELL = runpy.run_path(str(Path(__file__).with_name('game-shell-smoke.py')))
PROBE = """() => {
  window.loads = [];
  window.stamps = [];
  const source = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  Object.defineProperty(HTMLImageElement.prototype, 'src', {...source, set(url) {
    if (url.includes('/assets/effects/')) loads.push(url.split('/').pop());
    source.set.call(this, url);
  }});
  const draw = CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage = function(image, ...args) {
    if (this.canvas.id === 'shop-preview' && image.src?.includes('/assets/effects/'))
      stamps.push(image.src.split('/').pop());
    return draw.call(this, image, ...args);
  };
}"""


async def check(browser, base, mobile, evidence):
    width, height = (390, 844) if mobile else (1366, 768)
    context = await browser.new_context(viewport={'width': width, 'height': height},
                                        has_touch=mobile, is_mobile=mobile)
    try:
        page = await context.new_page()
        await page.add_init_script('(' + PROBE + ')()')
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        await page.goto(base)
        await page.locator('.shell-title-actions [data-screen=lobby]').click()
        await page.locator('#screen-lobby [data-screen=shop]').click()
        button, canvas = page.locator('#shop-burst'), page.locator('#shop-preview')
        press = button.tap if mobile else button.click
        await expect(button).to_be_hidden()
        await page.evaluate('loads.length = 0')
        await page.locator('[data-shop-category=orb]').click()
        await page.locator('[data-shop-orb=star]').click()
        assert not await page.evaluate('loads.length'), 'Browsing loaded explosion art'

        async def play(art):
            await canvas.evaluate('c => { window.placed = c.toDataURL(); stamps.length = 0; }')
            await press()
            await page.wait_for_function('art => stamps.includes(art)', arg=art)
            assert await page.evaluate('placed !== document.querySelector("#shop-preview").toDataURL()')
            assert await page.evaluate('Array.from(new Set(stamps))') == [art]

        async def restored():
            await expect(button).not_to_have_attribute('aria-disabled', 'true', timeout=5000)
            assert await canvas.evaluate('c => c.toDataURL() === placed'), 'Installed preview changed'

        themed = 'orb-bursts.webp'
        await play(themed)
        await page.wait_for_function('stamps.length >= 40')
        assert await canvas.evaluate("""c => {
          const ctx = c.getContext('2d');
          const ink = (x, y) => ctx.getImageData(x-40, y-40, 80, 80).data
            .some((value, index) => index % 4 === 3 && value > 40);
          return [[77,320], [563,320], [320,77], [320,563]].every(([x,y]) => ink(x,y))
              && [[77,77], [563,77], [77,563], [563,563]].every(([x,y]) => !ink(x,y));
        }"""), 'Preview did not reach two tiles in each cardinal direction'
        if evidence:
            await page.screenshot(path=evidence / f'star-{width}x{height}.png')
        await restored()
        await expect(page.locator('[data-shop-orb=star]')).to_have_attribute('aria-pressed', 'true')
        await expect(page.locator('#orb-skin')).to_have_value('bubble')

        await page.emulate_media(reduced_motion='reduce')
        for orb in ['duck', 'bubble']:
            await page.locator(f'[data-shop-orb="{orb}"]').click()
            await play(themed if orb == 'duck' else 'tide-burst.webp')
            count = await page.evaluate('stamps.length')
            await page.wait_for_timeout(185)
            assert await page.evaluate('stamps.length') == count, 'Reduced-motion preview animated'
            await restored()
        assert await page.evaluate('loads') == [themed, 'tide-burst.webp'], 'Atlas was fetched twice'

        if not mobile:
            await page.emulate_media(reduced_motion='no-preference')
            await page.locator('[data-shop-orb=moon-jelly]').click()
            for mode in ['calm', 'minimal', 'high-contrast']:
                await page.locator('#settings-open').click()
                await page.locator('#effect-level').select_option('full' if mode == 'high-contrast' else mode)
                if mode == 'high-contrast':
                    await page.locator('#contrast-toggle').click()
                await page.locator('#settings-close').click()
                await play(themed)
                count = await page.evaluate('stamps.length')
                await page.wait_for_timeout(185)
                assert await page.evaluate('stamps.length') == count, f'{mode} preview animated'
                if mode == 'high-contrast':
                    assert await canvas.evaluate("""c => {
                      const {data} = c.getContext('2d').getImageData(0, 0, c.width, c.height);
                      for (let i = 0; i < data.length; i += 4)
                        if (data[i] === 0 && data[i+1] === 67 && data[i+2] === 107) return true;
                      return false;
                    }"""), 'Missing high-contrast hatch'
                await restored()

        await page.locator('[data-shop-orb=lantern]').click()
        await play(themed)
        await page.locator('[data-shop-orb=camera]').click()
        await canvas.evaluate('c => { window.camera = c.toDataURL(); }')
        await expect(button).not_to_have_attribute('aria-disabled', 'true')
        await page.wait_for_timeout(1250)
        assert await canvas.evaluate('c => c.toDataURL() === camera'), 'Old preview overwrote new product'
        await play(themed)
        await page.locator('[data-shop-category=skin]').click()
        await expect(button).to_be_hidden()
        assert not errors, errors
        print(f'{width}×{height} {"touch" if mobile else "desktop"} passed', flush=True)
    finally:
        await context.close()


async def main(evidence):
    if evidence:
        evidence.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as logs:
        async with SHELL['server'](True, SHELL['Evidence'](Path(logs))) as base, async_playwright() as pw:
            browser = await pw.chromium.launch(executable_path=shutil.which('chromium'), args=['--no-sandbox'])
            try:
                for mobile in [False, True]:
                    await check(browser, base, mobile, evidence)
            finally:
                await browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--evidence', type=Path)
    asyncio.run(main(parser.parse_args().evidence))

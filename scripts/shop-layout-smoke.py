"""Exercise the shop shelf, fitting and equipment in desktop and touch Chromium."""
import argparse
import asyncio
from pathlib import Path
import runpy
import shutil
import tempfile

from playwright.async_api import async_playwright, expect

SHELL = runpy.run_path(str(Path(__file__).with_name('game-shell-smoke.py')))


async def check(browser, base, width, height, evidence):
    touch = width < 1000
    context = await browser.new_context(viewport={'width': width, 'height': height},
                                        has_touch=touch, is_mobile=touch)
    try:
        page = await context.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        await page.goto(base)
        await page.locator('.shell-title-actions [data-screen=lobby]').first.click()
        await page.locator('#screen-lobby [data-screen=shop]').first.click()
        content = page.locator('#screen-shop .shell-scene-content')
        pressed = page.locator('[data-shop-shelf=skin] [aria-pressed=true]')
        equip = page.locator('#shop-equip')
        await expect(pressed).to_have_attribute('data-shop-skin', 'classic')
        await expect(equip).to_be_disabled()

        async def visible_together():
            regions = await content.evaluate("""scene => {
              const window = scene.getBoundingClientRect();
              const visible = element => {
                const r = element.getBoundingClientRect();
                return r.width > 0 && r.height > 0 && r.left >= window.left - 1 && r.right <= window.right + 1 &&
                  r.top >= window.top - 1 && r.bottom <= window.bottom + 1;
              };
              return Object.fromEntries(['.shop-categories','.shop-stage','#shop-name','#shop-equip','#shop-turn','#shop-walk']
                .map(selector => [selector,visible(scene.querySelector(selector))]));
            }""")
            assert all(regions.values()), (width, height, regions)
            assert await content.evaluate('e => e.scrollWidth <= e.clientWidth + 1')
            thumbs = page.locator('[data-shop-shelf=skin] .shop-thumbnail')
            assert await thumbs.evaluate_all('nodes => nodes.every(n => n.getBoundingClientRect().height >= 40)'), \
                'The constrained shelf shrank its pictures to make room for labels'

        await visible_together()
        await page.locator('[data-shop-skin=cat]').focus()
        await page.keyboard.press('ArrowRight')
        await expect(pressed).to_have_attribute('data-shop-skin', 'tabby')
        await expect(pressed).to_be_focused()
        await expect(page.locator('[data-shop-skin=classic]')).to_have_attribute('data-equipped', 'true')
        if width < height:
            next_button = page.get_by_role('button', name='다음 상품', exact=True)
            await next_button.tap()
            await expect(pressed).to_have_attribute('data-shop-skin', 'tuxedo')
            await page.get_by_role('button', name='이전 상품', exact=True).tap()
            await expect(pressed).to_have_attribute('data-shop-skin', 'tabby')
            for _ in range(7):
                await next_button.tap()
            await expect(pressed).to_have_attribute('data-shop-skin', 'raincoat')
            assert await content.evaluate('e => e.scrollTop <= 1'), 'Browsing scrolled the fitting room away'
            assert await pressed.evaluate("""choice => {
              const row = choice.parentElement.getBoundingClientRect(), rect = choice.getBoundingClientRect();
              return rect.left >= row.left-1 && rect.right <= row.right+1;
            }""")
            await page.locator('[data-shop-skin=tabby]').tap()
        await visible_together()
        await page.wait_for_function("document.documentElement.dataset.characterPortraits === 'ready'")
        if evidence:
            await page.screenshot(path=evidence / f'shop-skin-{width}x{height}.png')
        await page.locator('#shop-turn').click()
        await expect(page.locator('#shop-preview')).to_have_attribute('aria-label', '모모의 치즈태비 착용 모습 · 오른쪽')
        await page.locator('#shop-walk').click()
        await expect(page.locator('#shop-walk')).to_have_attribute('aria-pressed', 'true')
        await page.locator('#shop-walk').click()
        await equip.click()
        await expect(pressed).to_have_attribute('data-equipped', 'true')
        await expect(equip).to_be_disabled()

        await page.locator('[data-shop-category=orb]').click()
        duck = page.locator('[data-shop-orb=duck]')
        await duck.click()
        await page.locator('#shop-burst').click()
        await expect(page.locator('.shop-caption')).to_contain_text('폭발 범위')
        if evidence:
            await page.wait_for_timeout(300)
            await page.screenshot(path=evidence / f'shop-orb-{width}x{height}.png')
        await expect(page.locator('#orb-skin')).to_have_value('bubble')
        await equip.click()
        await expect(page.locator('#orb-skin')).to_have_value('duck')
        await page.locator('.shop-practice-shortcut').click()
        await expect(page.locator('#shop-practice-items fieldset')).to_be_focused()
        await page.locator('[name=practiceItemId][value=pin]').check()
        assert not errors, errors
        print(f'{width}×{height}: shelf, model, fitting, equip and practice items passed', flush=True)
    finally:
        await context.close()


async def main(evidence):
    if evidence:
        evidence.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as logs:
        async with SHELL['server'](True, SHELL['Evidence'](Path(logs))) as base, async_playwright() as pw:
            browser = await pw.chromium.launch(executable_path=shutil.which('chromium'), args=['--no-sandbox'])
            try:
                for width, height in [(390,844),(844,390),(1366,768),(320,568),(568,320)]:
                    await check(browser, base, width, height, evidence)
            finally:
                await browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--evidence', type=Path)
    asyncio.run(main(parser.parse_args().evidence))

"""Exercise the ranked search, its rules and cancellation against a local game server."""
import asyncio
from pathlib import Path
import runpy
import shutil

from playwright.async_api import async_playwright

shell = runpy.run_path(str(Path(__file__).with_name('game-shell-smoke.py')))
OUT = Path('/tmp/poppop-matching')


async def capture(page, evidence, label):
    layout = await evidence.capture(page, label)
    shell['assert_document'](layout)
    card = layout['content']
    assert card['scrollWidth'] <= card['clientWidth'] + 1, (label, card)
    assert card['scrollHeight'] <= card['clientHeight'] + 1, (label, card)
    actions = page.locator('#matchmakingPanel :is(button,summary):visible')
    assert await actions.count() == 3
    assert await actions.evaluate_all('''elements => elements.every(element => {
      const rect = element.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return rect.top >= 0 && rect.bottom <= innerHeight && element.contains(hit);
    })'''), label


async def exercise(browser, base, evidence, mobile, font_scale=100):
    sizes = [(320, 568), (568, 320), (390, 844), (844, 390)] if mobile else [(1366, 768)]
    context = await browser.new_context(is_mobile=mobile, has_touch=mobile)
    try:
        page = await context.new_page()
        observed = shell['PublicState'](page)
        if font_scale == 130:
            # Returning player with the game's persisted large-text setting.
            await page.add_init_script('localStorage.setItem("popPop:playPreferences", JSON.stringify({fontScale:130}))')
        await page.set_viewport_size({'width': sizes[0][0], 'height': sizes[0][1]})
        await page.goto(base)
        await shell['open_lobby'](page)
        await page.locator('#lobby-ranked').click()
        await page.locator('#matchmakingPanel[data-status="searching"]').wait_for()
        await shell['until'](lambda: any(m.get('status') == 'searching' for m in observed.messages), 'server search ticket')
        rules = page.locator('.matching-rules summary')
        for width, height in sizes:
            await page.set_viewport_size({'width': width, 'height': height})
            label = f'{width}x{height}-{font_scale}'
            await capture(page, evidence, label)
            await rules.focus()
            await page.keyboard.press('Enter')
            assert await page.locator('#queuePolicyText').is_visible()
            await capture(page, evidence, label + '-rules')
            await page.keyboard.press('Enter')
        await page.locator('#queueCancelButton').focus()
        await page.keyboard.press('Enter')
        await shell['screen'](page, 'lobby')
        assert not observed.errors, observed.errors
    finally:
        await context.close()


async def main():
    evidence = shell['Evidence'](OUT)
    async with shell['server'](True, evidence) as base, async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=shutil.which('chromium'))
        try:
            await exercise(browser, base, evidence, mobile=False)
            await exercise(browser, base, evidence, mobile=True)
            await exercise(browser, base, evidence, mobile=True, font_scale=130)
        finally:
            await browser.close()
        print(f'Ranked queue layout and keyboard checks passed. Screenshots: {OUT}', flush=True)


if __name__ == '__main__':
    asyncio.run(main())

"""Verify mobile style persistence, a real model rotation and the lazy fitting-room download.

Run against the local Node game: python3 scripts/wardrobe-smoke.py http://127.0.0.1:3000
"""
import argparse
import asyncio
import shutil
from pathlib import Path

from playwright.async_api import async_playwright, expect


async def verify(base_url, screenshot):
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(
            executable_path=shutil.which('chromium') or playwright.chromium.executable_path,
            args=['--no-sandbox', '--enable-unsafe-swiftshader'])
        try:
            context = await browser.new_context(
                viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
            page = await context.new_page()
            errors, models = [], []
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.on('response', lambda response: models.append(response.url)
                    if response.url.endswith(('.glb', '/vendor/model-viewer.js')) else None)
            await page.goto(base_url)
            await page.locator('.shell-title-actions [data-screen=lobby]').tap()
            await page.locator('#screen-lobby [data-screen=loadout]').tap()
            await page.locator('[name=graphicsStyle][value="2d"]').check()
            await page.locator('[name=characterId][value=bibi]').check()
            card = page.locator('.cast-portrait[data-character=bibi]')
            original = await card.evaluate('canvas => canvas.toDataURL()')
            await page.locator('[name=skinId][value=astronaut]').check()
            assert await card.evaluate('canvas => canvas.toDataURL()') != original

            await page.locator('#screen-loadout [data-screen=shop]').tap()
            await page.locator('[data-shop-skin=astronaut]').tap()
            await expect(page.locator('#shop-model')).to_be_hidden()
            assert not models, models
            await page.locator('[data-style="3d"]').tap()
            await page.locator('#shop-model').tap()
            viewer = page.locator('#model-fitting model-viewer')
            await page.wait_for_function("() => document.querySelector('model-viewer')?.loaded", timeout=60000)
            assert models[-1].endswith('/models/astronaut/bibi.glb'), models

            orbit = await viewer.evaluate('model => model.getCameraOrbit().theta')
            bounds = await viewer.bounding_box()
            point = {'x': bounds['x'] + bounds['width'] / 2, 'y': bounds['y'] + bounds['height'] / 2}
            touch = await context.new_cdp_session(page)
            await touch.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [point]})
            for delta in range(10, 81, 10):
                await touch.send('Input.dispatchTouchEvent', {
                    'type': 'touchMove', 'touchPoints': [{**point, 'x': point['x'] + delta}]})
            await touch.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
            await page.wait_for_function(
                "theta => Math.abs(document.querySelector('model-viewer').getCameraOrbit().theta - theta) > 0.2",
                arg=orbit)
            if screenshot:
                await page.screenshot(path=screenshot)
            await page.keyboard.press('Escape')
            await expect(page.locator('#model-fitting')).to_have_count(0)
            await expect(page.locator('#settings-dialog')).to_be_hidden()
            await page.locator('[data-style="2d"]').tap()
            await page.reload()
            await page.locator('.shell-title-actions [data-screen=lobby]').tap()
            await page.locator('#screen-lobby [data-screen=loadout]').tap()
            await expect(page.locator('[name=graphicsStyle][value="2d"]')).to_be_checked()
            await expect(page.locator('[name=skinId][value=astronaut]')).to_be_checked()
            await expect(page.locator('[name=characterId][value=bibi]')).to_be_checked()
            assert not errors, errors
            print('Verified 2D and 3D fitting, touch rotation, dialog dismissal and saved appearance.')
        finally:
            await browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('base_url')
    parser.add_argument('--screenshot', type=Path)
    args = parser.parse_args()
    asyncio.run(verify(args.base_url, args.screenshot))

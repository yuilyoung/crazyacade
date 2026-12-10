"""Verify mobile style persistence, a real model rotation and the lazy fitting-room download.

Run against the local Node game: python3 scripts/wardrobe-smoke.py http://127.0.0.1:3000
"""
import argparse
import asyncio
import shutil
from pathlib import Path

from playwright.async_api import async_playwright, expect


async def cast_portraits(page, style):
    if style == '3d':
        await expect(page.locator('html')).to_have_attribute('data-character-portraits', 'ready')
    return await page.locator('#characters .cast-portrait').evaluate_all("""cards =>
        Object.fromEntries(cards.map(card => [card.dataset.character, card.toDataURL()]))""")


async def verify_outfits(page, style):
    await page.locator(f'[name=graphicsStyle][value="{style}"]').check()
    def character(name):
        return page.locator(f'[name=characterId][value="{name}"]')

    def skin(name):
        return page.locator(f'[name=skinId][value="{name}"]')

    for name in ['nori', 'bibi']:
        await character(name).check()
        await skin('classic').check()
    originals = await cast_portraits(page, style)
    await skin('astronaut').check()
    bibi_equipped = await cast_portraits(page, style)
    assert {name for name in originals if originals[name] != bibi_equipped[name]} == {'bibi'}, \
        f'{style}: equipping Bibi must change only her cast card'

    await character('nori').check()
    await expect(skin('classic')).to_be_checked()
    await page.locator('#screen-loadout [data-screen=shop]').tap()
    classic = page.locator('[data-shop-skin=classic]')
    tabby = page.locator('[data-shop-skin=tabby]')
    await expect(page.locator('#shop-target')).to_have_text('노리')
    await expect(classic).to_have_attribute('aria-pressed', 'true')
    await expect(classic).to_have_attribute('data-equipped', 'true')
    await tabby.tap()
    await expect(classic).to_have_attribute('data-equipped', 'true')
    await expect(skin('classic')).to_be_checked()
    assert await cast_portraits(page, style) == bibi_equipped, 'A fitting preview changed the cast'
    await page.locator('[data-shop-category=orb]').tap()
    await page.locator('[data-shop-category=skin]').tap()
    await expect(classic).to_have_attribute('aria-pressed', 'true')
    await tabby.tap()
    await page.locator('#shop-equip').tap()
    await expect(skin('tabby')).to_be_checked()
    await expect(tabby).to_have_attribute('data-equipped', 'true')
    await page.locator('.shell-brand[data-screen=lobby]').tap()
    await page.locator('#screen-lobby [data-screen=loadout]').tap()
    both_equipped = await cast_portraits(page, style)
    assert {name for name in bibi_equipped if bibi_equipped[name] != both_equipped[name]} == {'nori'}, \
        f'{style}: equipping Nori in the shop must preserve the other three cast cards'
    await character('bibi').check()
    await expect(skin('astronaut')).to_be_checked()
    assert await cast_portraits(page, style) == both_equipped, 'Switching characters changed their outfits'
    return both_equipped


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
            equipped = {}
            for style in ['3d', '2d']:
                equipped[style] = await verify_outfits(page, style)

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
            assert await cast_portraits(page, '2d') == equipped['2d'], 'Reload lost a 2D costume'
            await page.locator('[name=graphicsStyle][value="3d"]').check()
            assert await cast_portraits(page, '3d') == equipped['3d'], 'Reload lost a 3D costume'
            await page.locator('[name=characterId][value=nori]').check()
            await expect(page.locator('[name=skinId][value=tabby]')).to_be_checked()
            assert not errors, errors
            print('Verified independent 2D and 3D cast portraits, shop equipment, touch rotation and saved character outfits.')
        finally:
            await browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('base_url')
    parser.add_argument('--screenshot', type=Path)
    args = parser.parse_args()
    asyncio.run(verify(args.base_url, args.screenshot))

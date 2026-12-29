"""Hold a physical touch in a local game while the viewport changes height in stages."""
import argparse
import asyncio
from pathlib import Path
import shutil

from playwright.async_api import async_playwright

from importlib import util

ROOT = Path(__file__).resolve().parents[1]


async def scenario(shell, browser, base, mode, evidence):
    context = await browser.new_context(is_mobile=True, has_touch=True,
                                        viewport={'width': 390, 'height': 844}, device_scale_factor=1)
    page = await context.new_page()
    try:
        page.set_default_timeout(6000)
        watch = shell.PublicState(page)
        await page.goto(base, wait_until='domcontentloaded')
        await page.tap('#screen-title [data-play=practice]')
        await shell.until(lambda: watch.state.get('phase') == 'playing', 'practice')
        await shell.screen(page, 'battle')
        assert sum(bool(p.get('isBot')) for p in watch.state['players']) == 7
        if mode == 'stick':
            await page.tap('#settings-open')
            await page.locator('input[name=touch-control][value=stick]').check()
            await page.tap('#settings-close')
        assert await page.locator('body').get_attribute('data-touch-control') == mode
        pad = page.locator('.touch-controls .dpad')
        await page.locator('#arena').focus()
        await page.wait_for_timeout(140)
        session = await context.new_cdp_session(page)

        async def touch(kind, box=None):
            points = [] if box is None else [{
                'x': box['x'] + box['width'] * .91,
                'y': box['y'] + box['height'] / 2, 'id': 1
            }]
            await session.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': points})

        initial = await pad.bounding_box()
        await touch('touchStart', initial)
        await shell.until(lambda: ('right', 'press') in watch.inputs
                          and watch.me().get('moveAck', 0) > 0, 'touch acknowledged')
        offsets, directions = [], []
        for height in (814, 784, 754):
            await page.set_viewport_size({'width': 390, 'height': height})
            await page.wait_for_timeout(95)
            moved = await pad.bounding_box()
            offsets.append(round(moved['y'] - initial['y']))
            directions.append(await pad.get_attribute('data-direction'))
        await page.wait_for_timeout(480)
        last_before_reentry = watch.inputs[-1]
        await touch('touchMove', moved)
        await page.wait_for_function("document.querySelector('.touch-controls .dpad').dataset.direction === 'right'")
        await touch('touchEnd')
        await page.wait_for_function("!document.querySelector('.touch-controls .dpad').dataset.direction")
        expected = ['right' if abs(offset) < initial['width'] / 2 else '' for offset in offsets]
        assert expected[0] == 'right' and not expected[-1], offsets
        assert directions == expected and last_before_reentry == ('right', 'release'), (directions, watch.inputs)
        assert not watch.errors, watch.errors
        evidence.result('mobile-reflow-' + mode, 'passed', viewportOffsets=offsets,
                        heldDirections=directions, releaseSent=True, reentered=True, clearOnLift=True)
    finally:
        await context.close()


async def main(args):
    if not __debug__:
        raise RuntimeError('Run with Python assertions enabled')
    spec = util.spec_from_file_location('mobile_reflow_shell', args.root / 'scripts/game-shell-smoke.py')
    shell = util.module_from_spec(spec)
    spec.loader.exec_module(shell)
    evidence = shell.Evidence(args.output)
    async with shell.server(False, evidence) as base, async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=shutil.which('chromium'), args=[
            '--disable-background-networking', '--no-proxy-server',
            '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'
        ])
        try:
            for mode in ('arrows', 'stick'):
                await scenario(shell, browser, base, mode, evidence)
        finally:
            await browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=ROOT)
    parser.add_argument('--output', type=Path, required=True)
    asyncio.run(main(parser.parse_args()))

"""Run the local assistant browser flow against the actual preview server."""
import asyncio
import argparse
import os
from pathlib import Path
import re
import runpy
import shutil

from playwright.async_api import async_playwright

shell = runpy.run_path(str(Path(__file__).with_name('game-shell-smoke.py')))

async def experience(browser, base, mobile, landscape=False, output=None):
    viewport = ({'width':844,'height':390} if landscape else {'width': 390, 'height': 844}) if mobile else {'width': 1280, 'height': 720}
    context = await browser.new_context(viewport=viewport, is_mobile=mobile, has_touch=mobile)
    page = await context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    async def click(selector):
        await (page.locator(selector).tap() if mobile else page.locator(selector).click())
    async def request(command, token, **headers):
        method = 'GET' if command == 'state' else 'POST'
        return await context.request.fetch(f'{base}/api/local-assistant/{command}', method=method,
                                          headers={'Authorization': 'Bearer ' + token, **headers})
    try:
        await page.goto(base, wait_until='domcontentloaded')
        await shell['open_lobby'](page)
        await click('#quick-ai-partner')
        await click('#ai-partner-start')
        await shell['screen'](page,'waiting')
        assert await page.locator('#assistant-prep-start').is_disabled()
        assert await page.locator('.waiting-seat.roster-player').count() == 4
        assert '3 / 4' in await page.locator('#waiting-ready-count').inner_text()
        await click('#assistant-prep-ready')
        await page.wait_for_function("!document.getElementById('assistant-prep-start').disabled")
        if output:
            await page.screenshot(path=str(output/f'prepared-{viewport["width"]}.png'))
        await click('#local-assistant-prep-launch')
        code = page.locator('#local-assistant-code')
        await code.wait_for(state='visible')
        code = re.search(r'[A-Za-z0-9_-]{43}$', await code.input_value())
        assert code, 'code not revealed'
        await click('#local-assistant-close')
        await page.wait_for_function("document.getElementById('assistant-prep-start').disabled")
        claim = await request('claim',code.group())
        assert claim.status == 201
        token = (await claim.json())['token']
        await page.locator('#local-assistant-prep-launch').filter(has_text='비서 연결됨 · 설정').wait_for(state='visible')
        await page.locator('#local-assistant-code').wait_for(state='hidden')
        state = await request('state',token)
        view = await state.json()
        assert view['phase'] == 'waiting' and view['tick'] == 0
        assert len(view['players']) == 4
        choice = await request('action',token, **{'X-Arena-Tick': '0', 'X-Arena-Action':'wait'})
        assert choice.status == 409
        await click('#assistant-prep-start')
        await shell['screen'](page,'battle')
        state = await request('state',token)
        view = await state.json()
        assert view['phase'] == 'playing'
        choice = await request('action',token, **{'X-Arena-Tick': str(view['tick']), 'X-Arena-Action':'wait'})
        assert choice.status == 202, await choice.json()
        await click('#local-assistant-launch')
        await click('#local-assistant-revoke')
        await page.locator('#local-assistant-launch').filter(has_text='비서 초대 (로컬)').wait_for(state='visible')
        assert (await request('state',token)).status == 401
        # Dialog's accessibility order still provides an exit and leaves the game focused.
        await click('#local-assistant-launch')
        await page.locator('#local-assistant-code').wait_for(state='visible')
        if not mobile:
            await page.keyboard.press('Escape')
        else:
            await click('#local-assistant-close')
        await page.locator('#local-assistant-dialog').wait_for(state='hidden')
        assert not errors, errors
        print(f'{viewport}: real match, owner invite, state, action, manual revoke passed')
    finally:
        await context.close()

async def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--chromium', default=shutil.which('chromium'))
    parser.add_argument('--output', default='/tmp/pop-assistant-browser')
    args = parser.parse_args()
    os.environ['ENABLE_LOCAL_AI_BRIDGE'] = 'true'
    async with shell['server'](True,shell['Evidence'](Path(args.output).resolve())) as base, async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=args.chromium, args=['--no-sandbox'])
        try:
            for mobile, landscape in [(False,False),(True,False),(True,True)]:
                await experience(browser,base,mobile,landscape,Path(args.output).resolve())
        finally:
            await browser.close()

if __name__ == '__main__':
    asyncio.run(main())

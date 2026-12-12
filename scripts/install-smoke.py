"""Check home-screen installation affordances on a real server with Chromium.

The manifest is checked by Chromium itself. Platform-specific UI and prompt outcomes
use emulated browser events and devices and do not install an OS application.
"""
import asyncio
import json
from pathlib import Path
import runpy
import shutil
import tempfile

from playwright.async_api import async_playwright, expect
from arena_smoke_helpers import click_match_control

shell = runpy.run_path(str(Path(__file__).with_name('game-shell-smoke.py')))
OUT = Path('/tmp/poppop-install')
BUTTON = '#home-install'
HELP = '#home-install-help'
# Headless Chromium can issue its own install event asynchronously. Keep tests
# for a particular OS/outcome deterministic, separately from the manifest check.
CONTROL_PROMPTS = """addEventListener('beforeinstallprompt', e => {
  if (e.isTrusted) { e.preventDefault(); e.stopImmediatePropagation(); }
}, { capture: true });"""


async def offer(page, outcome):
    cancelled_default = await page.evaluate('''outcome => {
      const event = new Event('beforeinstallprompt', {cancelable:true});
      const choice = {outcome, platform:'web'};
      window.testPromptCalls = 0;
      event.prompt = async () => {
        window.testPromptCalls++;
        if (outcome === 'error') throw new Error('Test prompt unavailable');
        // Chrome versions expose the decision through prompt() or userChoice.
        return outcome === 'accepted' ? undefined : choice;
      };
      event.userChoice = Promise.resolve(choice);
      window.dispatchEvent(event);
      return event.defaultPrevented;
    }''', outcome)
    assert cancelled_default, 'install handler did not retain the native prompt'


async def layout(page, label):
    button = page.locator(BUTTON)
    await expect(button).to_be_visible()
    box = await button.evaluate('''button => {
      const r = button.getBoundingClientRect();
      const x = r.x + r.width/2, y = r.y + r.height/2;
      const others = [...document.querySelectorAll('button, input, a[href]')].filter(element => {
        if (element === button || element.contains(button) || button.contains(element)) return false;
        const b = element.getBoundingClientRect();
        if (!b.width || !b.height || getComputedStyle(element).visibility !== 'visible') return false;
        const w = Math.min(r.right,b.right) - Math.max(r.left,b.left);
        const h = Math.min(r.bottom,b.bottom) - Math.max(r.top,b.top);
        return w > 2 && h > 2;
      }).map(e => e.id || e.textContent.trim());
      const clipped = [...document.querySelectorAll('.shell-header button')].filter(e => {
        const b = e.getBoundingClientRect();
        return b.width > 0 && (b.right > innerWidth + 1 || b.left < -1);
      }).map(e => e.id || e.textContent.trim());
      return {left:r.left, top:r.top, right:r.right, bottom:r.bottom, width:innerWidth, height:innerHeight,
        hit:button.contains(document.elementFromPoint(x,y)), overlaps:others, clipped};
    }''')
    await page.screenshot(path=OUT / f'{label}.png')
    assert box['hit'] and not box['overlaps'] and not box['clipped'], (label, box)
    assert box['left'] >= 0 and box['top'] >= 0 and box['right'] <= box['width'] + 1 and box['bottom'] <= box['height'] + 1, (label, box)
    return box


async def manifest(pw, base):
    # A regular, isolated Chromium profile avoids Incognito installability restrictions.
    with tempfile.TemporaryDirectory(prefix='poppop-install-profile-') as profile:
        context = await pw.chromium.launch_persistent_context(profile, executable_path=shutil.which('chromium'))
        try:
            page = await context.new_page()
            await page.goto(base)
            session = await context.new_cdp_session(page)
            response = await session.send('Page.getAppManifest')
            assert response.get('data') and not response['errors'], (response['url'], response['errors'])
            manifest_data = json.loads(response['data'])
            assert manifest_data['id'] == '/' and manifest_data['start_url'] == '/'
            assert manifest_data['display'] == 'standalone'
            assert {'192x192', '512x512'} <= {i['sizes'] for i in manifest_data['icons']}
            assert any('maskable' in i.get('purpose', '').split() for i in manifest_data['icons'])
            criteria = await session.send('Page.getInstallabilityErrors')
            (OUT / 'chromium-installability.json').write_text(json.dumps(criteria, indent=2))
            assert not criteria['installabilityErrors'], criteria
        finally:
            await context.close()


async def install_flow(browser, pw, base, device, size, evidence):
    options = dict(pw.devices[device]) if device else {}
    options.update(viewport={'width': size[0], 'height': size[1]}, device_scale_factor=1)
    context = await browser.new_context(**options)
    try:
        await context.add_init_script(CONTROL_PROMPTS)
        page = await context.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        await page.goto(base)
        await shell['screen'](page, 'title')
        button, help_dialog = page.locator(BUTTON), page.locator(HELP)
        is_ios = device == 'iPhone 13'
        if device:
            await expect(button).to_contain_text('홈 화면 추가' if is_ios else '앱 설치')
        if not device:
            await expect(button).to_be_hidden()
            await offer(page, 'accepted')
        label = f'{device or "desktop"}-{size[0]}x{size[1]}'
        evidence[label] = {'title': await layout(page, label + '-title')}
        if is_ios:
            for key_close in [True, False]:
                await button.click()
                await expect(help_dialog).to_be_visible()
                await expect(help_dialog).to_contain_text('공유')
                await expect(help_dialog).to_contain_text('홈 화면에 추가')
                if key_close:
                    await page.screenshot(path=OUT / f'{label}-guide.png')
                    await page.keyboard.press('Escape')
                else:
                    await help_dialog.locator('[data-install-close]').click()
                await expect(help_dialog).to_be_hidden()
                await expect(button).to_be_focused()
        await shell['open_lobby'](page)
        evidence[label]['lobby'] = await layout(page, label + '-lobby')
        await page.locator('#quick-practice').click()
        await shell['screen'](page, 'battle')
        await expect(button).to_be_hidden()
        await click_match_control(page, '#leave-button', touch=bool(device))
        await shell['screen'](page, 'lobby')
        await expect(button).to_be_visible()
        if not is_ios:
            if device:
                await offer(page, 'dismissed')
                await button.click()
                await page.wait_for_function('testPromptCalls === 1')
                await button.click()
                await expect(help_dialog).to_be_visible()
                await help_dialog.locator('[data-install-close]').click()
                await offer(page, 'error')
                await button.click()
                await page.wait_for_function('testPromptCalls === 1')
                if not await help_dialog.is_visible():
                    await button.click()
                await expect(help_dialog).to_be_visible()
                await help_dialog.locator('[data-install-close]').click()
                await offer(page, 'accepted')
            await button.click()
            await page.wait_for_function('testPromptCalls === 1')
            await expect(button).to_be_hidden()
        if device and not is_ios:
            await page.evaluate("dispatchEvent(new Event('appinstalled'))")
            await page.reload()
            await shell['screen'](page, 'title')
            await expect(button).to_be_hidden()
            # A later browser offer can follow an uninstall.
            await offer(page, 'dismissed')
            await expect(button).to_be_visible()
            await button.click()
            await page.wait_for_function('testPromptCalls === 1')
        assert not errors, errors
    finally:
        await context.close()


async def offline_launch(browser, pw, base):
    context = await browser.new_context(**pw.devices['Pixel 7'])
    try:
        page = await context.new_page()
        await page.goto(base)
        await shell['screen'](page, 'title')
        await page.wait_for_function("navigator.serviceWorker.getRegistration().then(r => !!r?.active)", timeout=6000)
        await context.set_offline(True)
        await page.reload()
        await expect(page.locator('h1')).to_contain_text('인터넷')
        await context.set_offline(False)
        await page.get_by_role('link', name='다시 연결').click()
        await shell['screen'](page, 'title')
        # Only app launch navigation gets an offline response, never game data.
        via_worker = await page.evaluate("fetch('/api/config').then(r => r.ok && r.headers.get('Content-Type'))")
        assert via_worker and 'application/json' in via_worker
        assert not await page.evaluate('caches.keys()')
    finally:
        await context.close()


async def installed_context(browser, pw, base, device, script, *, hidden):
    context = await browser.new_context(**pw.devices[device])
    try:
        await context.add_init_script(CONTROL_PROMPTS + script)
        page = await context.new_page()
        await page.goto(base)
        await shell['screen'](page, 'title')
        for screen in ('title', 'lobby'):
            if screen == 'lobby':
                await shell['open_lobby'](page)
            if hidden:
                await expect(page.locator(BUTTON)).to_be_hidden()
            else:
                await expect(page.locator(BUTTON)).to_be_visible()
    finally:
        await context.close()


async def main():
    evidence = {}
    async with shell['server'](True, shell['Evidence'](OUT)) as base, async_playwright() as pw:
        await manifest(pw, base)
        browser = await pw.chromium.launch(executable_path=shutil.which('chromium'))
        try:
            await offline_launch(browser, pw, base)
            for device, size in [(None, (1366, 768)), ('iPhone 13', (390, 844)),
                                 ('Pixel 7', (844, 390)), ('Pixel 7', (320, 568)), ('Pixel 7', (568, 320))]:
                await install_flow(browser, pw, base, device, size, evidence)
            await installed_context(browser, pw, base, 'iPhone 13',
                                    "Object.defineProperty(navigator,'standalone',{get:()=>true});", hidden=True)
            # Model a launched Android standalone window and the OS app query.
            await installed_context(browser, pw, base, 'Pixel 7', r"""
              const media = window.matchMedia.bind(window);
              window.matchMedia = query => {
                const result = media(query);
                if (/display-mode:\s*standalone/.test(query))
                  Object.defineProperty(result, 'matches', {value: true});
                return result;
              };""", hidden=True)
            for manifest_name, hidden in [('manifest.webmanifest', True), ('other-app.webmanifest', False)]:
                related = """Object.defineProperty(navigator, 'getInstalledRelatedApps', {value:async () =>
                  [{platform:'webapp', url: new URL('/%s', location.href).href}]});""" % manifest_name
                await installed_context(browser, pw, base, 'Pixel 7', related, hidden=hidden)
        finally:
            (OUT / 'layouts.json').write_text(json.dumps(evidence, ensure_ascii=False, indent=2))
            await browser.close()
    print('Chromium manifest, install controls, manual guidance and emulated prompt outcomes passed.', flush=True)


if __name__ == '__main__':
    asyncio.run(main())

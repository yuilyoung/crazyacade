"""Serve the actual staged UI on loopback and verify the verified-member path to a duel."""
import argparse
import asyncio
from contextlib import contextmanager
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import runpy
import shutil
import subprocess
import tempfile
from threading import Thread
from urllib.parse import parse_qs, urlsplit

from playwright.async_api import async_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
member = runpy.run_path(str(ROOT / 'scripts/member-account-smoke.py'))
shell = runpy.run_path(str(ROOT / 'scripts/game-shell-smoke.py'))
mobile = dict(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True,
              reduced_motion='reduce', service_workers='block')


@contextmanager
def listen(handler):
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            yield f'http://127.0.0.1:{server.server_port}'
        finally:
            server.shutdown()


async def exercise(browser, fixture, ui, api, callback, socket_origin, out):
    key = 'popPopMember:' + fixture.provider_url
    errors, api_calls, sockets = [], [], []
    allowed = (ui + '/', api + '/', callback + '/', fixture.provider_url + '/')

    async def page(context):
        p = await context.new_page()
        p.set_default_timeout(10000)
        p.on('pageerror', lambda error: errors.append(str(error)))
        p.on('websocket', lambda ws: sockets.append(ws.url))
        p.on('response', lambda response: api_calls.append((response.request.method, response.url, response.status))
             if urlsplit(response.url).path.startswith('/api/') else None)
        await p.route('**/*', lambda route: route.continue_() if route.request.url.startswith(allowed) else route.abort())
        return p

    async with await browser.new_context(**mobile) as owner, await browser.new_context(**mobile) as recipient:
        host = await page(owner)
        await host.goto(ui)
        await host.tap('#title-account')
        await member['signup'](host, member['EMAIL'])
        opened = await page(owner)
        await member['open_confirmation'](opened, fixture.mailbox[member['EMAIL']], key)
        assert opened.url.startswith(callback + '/')
        await opened.close()
        await member['login'](host, member['EMAIL'], member['PASSWORD'])
        await expect(host.locator('#screen-profile')).to_be_visible()
        await expect(host.locator('#profile-nickname')).to_have_value('SignupName')
        await expect(host.locator('#member-payment-note')).to_contain_text('결제 내역이 없습니다')
        await host.fill('#profile-nickname', '새닉네임')
        async with host.expect_response(lambda r: r.request.method == 'PATCH' and r.url == api + '/api/account/profile') as patch:
            await host.tap('#profile-form button[type="submit"]')
        assert (await patch.value).status == 200, fixture.violations
        await expect(host.locator('#member-profile-message')).to_have_text('닉네임을 저장했습니다.')
        await host.reload()
        await expect(host.locator('#shell-member-name')).to_have_text('새닉네임')
        await host.tap('#title-account')
        await expect(host.locator('#profile-nickname')).to_have_value('새닉네임')
        assert ('GET', api + '/api/account', 200) in api_calls
        print('PASS bundled signup, public confirmation, explicit app login, account GET + PATCH, profile reload', flush=True)

        room = 'packaged-duel'
        host_frames = member['observe_game'](host)
        await host.goto(ui + '/?room=' + room + '&mode=duel&map=harbor&items=0')
        await host.tap('#join-button')
        await expect(host.locator('#screen-waiting')).to_be_visible()
        invite = await host.input_value('#invite-url')
        assert invite.startswith(api + '/?room=' + room)
        assert sockets[-1] == socket_origin + '/'
        await host.reload()
        await expect(host.locator('#screen-waiting')).to_be_visible()
        joins = [x for x in host_frames['received'] if x['type'] == 'joined']
        assert joins[-1].get('resumed') and joins[0]['playerId'] == joins[-1]['playerId']
        assert sockets[-1] == socket_origin + '/'
        invited = await page(recipient)
        await invited.goto(ui + '/?' + urlsplit(invite).query + '&unrelated=discard')
        await invited.tap('#join-button')
        await expect(invited.locator('#screen-login')).to_be_visible()
        await member['signup'](invited, member['FRIEND_EMAIL'])
        link = fixture.mailbox[member['FRIEND_EMAIL']]
        target = parse_qs(urlsplit(link).query)['redirect_to'][0]
        assert target.startswith(callback + '/?') and not urlsplit(target).fragment
        assert parse_qs(urlsplit(target).query) == dict(room=[room], mode=['duel'], map=['harbor'],
                                                       items=['0'], rules=['classic'], play=['friend'])
        friend = await page(recipient)
        friend_frames = member['observe_game'](friend)
        await member['open_confirmation'](friend, link, key)
        await expect(friend.locator('#shell-login-destination')).to_contain_text(room)
        await friend.reload()
        await expect(friend.locator('#shell-login-destination')).to_contain_text(room)
        assert not urlsplit(friend.url).fragment
        await member['login'](friend, member['FRIEND_EMAIL'], member['FRIEND_PASSWORD'])
        for user in (host, friend):
            await expect(user.locator('#arena')).to_have_attribute('data-phase', 'playing')
        a, b = member['state'](host_frames), member['state'](friend_frames)
        assert a['matchId'] == b['matchId'] and a['roomId'] == b['roomId'] == room
        assert a['mode'] == 'duel' and a['mapId'] == 'harbor' and not a['itemMode']
        assert len(a['players']) == 2 and not any(p['isBot'] for p in a['players'])
        for frames, identity in ((host_frames, member['USER_ID']), (friend_frames, member['FRIEND_ID'])):
            sent = [m for m in frames['sent'] if m['type'] == 'join']
            assert len(sent) == 1 and fixture.access[sent[0]['accessToken']] == identity
        await host.tap('[data-action=place_orb]')
        await member['wait_until'](lambda: all(member['player_state'](frames, joins[0]['playerId'])['bombsPlaced'] == 1
                                                for frames in (host_frames, friend_frames)), 'shared orb')
        await host.screenshot(path=out / 'packaged-member-duel.png')
        assert not errors and not fixture.violations, (errors, fixture.violations)
        print('PASS separate share and email destinations, fresh-tab login after reload, same-seat resume, two members and one shared orb')


async def run(out):
    out.mkdir(parents=True, exist_ok=True)
    fixture = member['SupabaseFixture']()
    with tempfile.TemporaryDirectory(prefix='poppop-staged-') as tmp:
        assets = Path(tmp) / 'ui'

        class Assets(SimpleHTTPRequestHandler):
            protocol_version = 'HTTP/1.1'

            def __init__(self, *args):
                super().__init__(*args, directory=assets)

            def log_message(self, *args):
                pass

        with listen(fixture.handler()) as provider, listen(Assets) as ui:
            settings = dict(SUPABASE_URL=provider, SUPABASE_ANON_KEY=member['PUBLIC_KEY'],
                            SUPABASE_SERVICE_ROLE_KEY=member['SERVICE_KEY'], PACKAGED_UI_ORIGIN=ui,
                            RUNTIME_DRAIN_MS='100')
            async with shell['server'](False, shell['Evidence'](out), runtime_limits=settings) as api:
                callback = api.replace('127.0.0.1', 'localhost')
                socket_origin = callback.replace('http:', 'ws:')
                fixture.site_url, fixture.provider_url = callback, provider
                subprocess.run(['node', 'scripts/build-packaged-ui.mjs', '--local-test', '--out', str(assets),
                                '--api', api, '--socket', socket_origin, '--public', api, '--email-return', callback],
                               cwd=ROOT, check=True)
                assert (assets / 'vendor/model-viewer.js').stat().st_size > 0
                assert (assets / 'vendor/model-viewer-LICENSE.txt').is_file()
                async with async_playwright() as pw:
                    browser = await pw.chromium.launch(executable_path=shutil.which('chromium'), args=[
                        '--disable-background-networking', '--host-resolver-rules=MAP localhost 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
                    try:
                        await exercise(browser, fixture, ui, api, callback, socket_origin, out)
                    finally:
                        await browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=Path('/tmp/poppop-packaged-member'))
    asyncio.run(run(parser.parse_args().output))

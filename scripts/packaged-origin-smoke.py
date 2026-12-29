"""Mobile browser acceptance for bundled assets and a separate game service.

Run python scripts/packaged-origin-smoke.py with Server dependencies, Playwright
and Chromium installed. No proxy, API stubs, credentials or non-loopback services.
Use --distinct-public to catch accidentally using the API origin in invitations.
"""
import argparse
from contextlib import contextmanager
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
from threading import Thread
import time
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import Error, sync_playwright

HOST = '127.0.0.1'
API = 'http://127.0.0.1:43103'
WS = 'ws://127.0.0.1:43103'
UI = 'http://127.0.0.1:43104'
WEBVIEW_UA = ('Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/UP1A; wv) AppleWebKit/537.36 '
              '(KHTML, like Gecko) Version/4.0 Chrome/125.0.0.0 Mobile Safari/537.36')


@contextmanager
def static_ui(root, public, *, api=API, ws=WS, email_return=None):
    """Serve the package's public assets with just its build-time settings replaced."""
    asset_root = Path(root).resolve() / 'Server/public'
    config = dict(apiOrigin=api, socketOrigin=ws, publicOrigin=public)
    if email_return is not None:
        config['emailReturnOrigin'] = email_return
    module = f'export const PACKAGED_DEPLOYMENT = Object.freeze({json.dumps(config)});'.encode()

    class Assets(SimpleHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'

        def __init__(self, *args):
            super().__init__(*args, directory=asset_root)

        def log_message(self, *args):
            pass

        def do_GET(self):
            try:
                if urlsplit(self.path).path == '/deployment.js':
                    self.send_response(200)
                    self.send_header('Content-Type', 'text/javascript')
                    self.send_header('Content-Length', str(len(module)))
                    self.end_headers()
                    self.wfile.write(module)
                elif self.headers.get('Upgrade') or self.path.startswith('/api/'):
                    self.send_error(404)
                else:
                    super().do_GET()
            except (BrokenPipeError, ConnectionResetError):
                pass

    with ThreadingHTTPServer((HOST, 43104), Assets) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            yield UI
        finally:
            server.shutdown()


@contextmanager
def services(root, public):
    env = dict(PATH=os.environ['PATH'], PORT='43103', HOST=HOST, ALLOW_DEV_GUESTS='true',
               PACKAGED_UI_ORIGIN=UI)
    with static_ui(root, public):
        server = subprocess.Popen(['node', 'src/index.js'], cwd=root / 'Server',
                                  env=env, stdout=subprocess.DEVNULL)
        try:
            for _ in range(100):
                assert server.poll() is None, 'Node service exited before startup'
                try:
                    with socket.create_connection((HOST, 43103), timeout=.1):
                        break
                except OSError:
                    time.sleep(.05)
            else:
                raise AssertionError('Node service did not start')
            yield
        finally:
            server.terminate()
            try:
                server.wait(timeout=4)
            except subprocess.TimeoutExpired:
                server.kill()
                server.wait()


class Player:
    def __init__(self, browser, url):
        self.state = {}
        self.joins = []
        self.sockets = []
        self.responses = {}
        self.ranking_requests = []
        self.errors = []
        address = urlsplit(url)
        self.origin = f'{address.scheme}://{address.netloc}'
        self.service = API if self.origin == UI else self.origin
        page = self.page = browser.new_page(viewport={'width': 390, 'height': 844},
                                           is_mobile=True, has_touch=True, service_workers='block',
                                           user_agent=WEBVIEW_UA if self.origin == UI else None)
        page.set_default_timeout(10000)
        # Guest web recipients have no route to the other device's local UI.
        allowed = (self.origin + '/', self.service + '/')
        page.route('**/*', lambda route: route.continue_() if route.request.url.startswith(allowed) else route.abort())
        page.on('pageerror', lambda exc: self.errors.append(str(exc)))
        page.on('response', self.response)
        page.on('request', lambda req: self.ranking_requests.append(req.url)
                if urlsplit(req.url).path == '/api/leaderboard' else None)
        page.on('websocket', self.opened)
        # Capture native UI handoffs without sharing externally or reading the system clipboard.
        page.add_init_script("""
            Object.defineProperty(navigator, 'share', {value: async data => {window.sharedURL = data.url}});
            Object.defineProperty(navigator, 'clipboard', {value: {writeText: async s => {window.copiedText = s}}});
        """)
        page.goto(url, wait_until='domcontentloaded')
        page.wait_for_function("""() => /개발 게스트|불러오지 못/.test(document.getElementById('auth-note')?.textContent)""")

    def response(self, response):
        path = urlsplit(response.url).path
        if path in ('/api/config', '/api/leaderboard'):
            self.responses[path] = (response.url, response.status)

    def opened(self, ws):
        self.sockets.append(ws.url)
        ws.on('framereceived', self.received)

    def received(self, frame):
        data = json.loads(frame)
        if data['type'] == 'joined':
            self.joins.append((data['playerId'], data.get('resumed', False)))
        elif data['type'] == 'state':
            self.state = data

    def until(self, condition, failure):
        end = time.monotonic() + 6
        while not condition():
            assert time.monotonic() < end, failure
            self.page.wait_for_timeout(25)

    def battle(self, bots):
        self.page.wait_for_function("""() => document.querySelector('#game-shell').dataset.screen === 'battle'
            || document.querySelector('#status').classList.contains('error')""")
        screen = self.page.locator('#game-shell').get_attribute('data-screen')
        if screen != 'battle':
            status = self.page.locator('#status').text_content()
            raise AssertionError(f'{self.responses} ws={self.sockets} screen={screen} {status}')
        assert self.state['phase'] == 'playing' and len(self.state['players']) == 8
        assert sum(p['isBot'] for p in self.state['players']) == bots
        assert self.state['practice'] == (bots == 7)
        expected = self.service.replace('http:', 'ws:') + '/'
        assert self.sockets and all(url == expected for url in self.sockets), self.sockets
        assert not self.errors, self.errors

    def check_api(self):
        expected = {'/api/config': (self.service + '/api/config', 200)}
        assert self.responses == expected, self.responses
        assert '개발 게스트' in self.page.locator('#auth-note').text_content()

    def player(self, pid):
        return next(p for p in self.state['players'] if p['id'] == pid)


def practice(browser, origin, public):
    guest = Player(browser, origin)
    label = guest.page.locator('#screen-title [data-play=practice]').inner_text()
    assert '무료' in label and 'AI' in label, label
    guest.page.tap('#screen-title [data-play=practice]')
    guest.battle(7)
    guest.check_api()
    pid = guest.joins[0][0]
    match = guest.state['matchId']
    guest.page.reload(wait_until='domcontentloaded')
    guest.battle(7)
    assert len(guest.sockets) >= 2 and guest.joins[-1] == (pid, True), 'player did not resume'
    assert guest.state['matchId'] == match and match, 'match changed after reload'
    guest.page.tap('[data-action=place_orb]')
    guest.until(lambda: guest.player(pid)['bombsPlaced'] == 1, 'no orb after resume')
    assert not guest.ranking_requests, guest.ranking_requests
    return f'config=200 rankingRequests=0 ws={guest.sockets[-1]} bots=7 reload=same-player+match orb=1'


def ranking(browser, origin, public):
    guest = Player(browser, origin)
    guest.page.tap('#screen-title .shell-title-actions [data-screen=lobby]')
    assert not guest.ranking_requests, guest.ranking_requests
    path = guest.service + '/api/leaderboard'
    with guest.page.expect_response(path) as opened:
        guest.page.tap('#screen-lobby [data-screen=ranking]')
    assert opened.value.status == 200
    guest.page.wait_for_function("() => document.getElementById('leaderboard-note').textContent.includes('임시 랭킹')")
    with guest.page.expect_response(path) as refreshed:
        guest.page.tap('#refresh-leaderboard')
    assert refreshed.value.status == 200 and guest.ranking_requests == [path, path]
    return 'no eager request, first open=200 manual refresh=200'


def course(browser, origin, public):
    guest = Player(browser, origin)
    guest.page.tap('#screen-title .shell-title-actions [data-screen=lobby]')
    guest.page.tap('#daily-waterway-share')
    url = guest.page.evaluate('window.sharedURL')
    assert url and url.startswith(public + '/?waterway='), f'course={url} expected={public}'
    return 'shared origin=' + public


def friends(browser, origin, public):
    host = Player(browser, origin)
    host.page.tap('#screen-title [data-play=friends]')
    assert host.page.is_enabled('#join-button'), 'friend join disabled ' + str(host.responses)
    host.page.tap('#join-button')
    host.page.wait_for_selector('#game-shell[data-screen=waiting]')
    initial = host.page.input_value('#invite-url')
    host.page.tap('#invite-button')
    host.page.tap('#waiting-share')
    copied, shared = host.page.evaluate('[window.copiedText, window.sharedURL]')
    assert initial == copied == shared, 'displayed, copied and shared invitation differ'
    url = urlsplit(copied)
    actual = f'{url.scheme}://{url.netloc}'
    assert actual == public, f'invite={actual} expected={public}'
    query = parse_qs(url.query)
    state = host.state
    assert query == dict(room=[state['roomId']], mode=['team'], humans=['2'],
                         map=[state['mapId']], rules=[state['ruleSet']],
                         items=['1' if state['itemMode'] else '0']), 'room settings changed in invite'
    friend = Player(browser, copied)
    friend.page.tap('#join-button')
    for client in (host, friend):
        client.battle(6)
        client.check_api()
    assert host.state['matchId'] == friend.state['matchId'] and host.state['matchId']
    for actor, peer in ((host, friend), (friend, host)):
        pid = actor.joins[-1][0]
        x = actor.player(pid)['x']
        direction = 'right' if x == 1 else 'left'
        actor.page.tap(f'[data-action={direction}]')
        peer.until(lambda: peer.player(pid)['x'] != x, 'peer did not see movement')
        actor.page.tap('[data-action=place_orb]')
        peer.until(lambda: peer.player(pid)['bombsPlaced'] == 1, 'peer did not see orb')
    return f'copy+share={actual} players=2 bots=6 movement+orb=both-directions'


def no_reinstall(browser, origin, public):
    guest = Player(browser, origin)
    for screen in ('title', 'lobby'):
        if screen == 'lobby':
            guest.page.tap('#screen-title .shell-title-actions [data-screen=lobby]')
            guest.page.wait_for_selector('#game-shell[data-screen=lobby]')
        if guest.page.is_visible('#home-install'):
            guest.page.tap('#home-install')
            guide = guest.page.locator('#home-install-help ol')
            reason = guide.inner_text() if guide.is_visible() else 'app install button displayed'
            raise AssertionError(f'{screen}: {reason}')
    return 'no install prompt on title or lobby'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument('--distinct-public', action='store_true')
    args = parser.parse_args()
    public = 'http://localhost:43103' if args.distinct_public else API
    failed = 0
    with services(args.root.resolve(), public), sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which('chromium'), args=[
            '--disable-background-networking',
            '--host-resolver-rules=MAP localhost 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
        try:
            for label, origin, target in [('web', public, public), ('packaged', UI, public)]:
                cases = [practice, ranking, course, friends]
                if origin == UI:
                    cases.append(no_reinstall)
                for case in cases:
                    try:
                        detail = case(browser, origin, target)
                        print('PASS', label, case.__name__, detail, flush=True)
                    except (AssertionError, Error) as error:
                        print('FAIL', label, case.__name__, error, flush=True)
                        failed += 1
                    finally:
                        for ctx in browser.contexts:
                            ctx.close()
        finally:
            browser.close()
    return int(bool(failed))


if __name__ == '__main__':
    raise SystemExit(main())

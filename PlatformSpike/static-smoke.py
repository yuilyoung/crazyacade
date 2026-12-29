"""Run the actual static artifact and unchanged Node service on separate loopback origins."""
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import os
import runpy
import shutil
import socket
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread
import time
from urllib.request import urlopen

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
smoke = runpy.run_path(str(ROOT / 'scripts/packaged-origin-smoke.py'))
HOST, API, WS, UI = (smoke[k] for k in ('HOST', 'API', 'WS', 'UI'))


class Assets(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def do_GET(self):
        try:
            super().do_GET()
        except (BrokenPipeError, ConnectionResetError):
            pass


@contextmanager
def services(assets):
    with ThreadingHTTPServer((HOST, 43104), partial(Assets, directory=assets)) as static:
        Thread(target=static.serve_forever, daemon=True).start()
        game = subprocess.Popen(
            ['node', 'src/index.js'], cwd=ROOT / 'Server',
            env=dict(PATH=os.environ['PATH'], PORT='43103', HOST=HOST,
                     ALLOW_DEV_GUESTS='true', PACKAGED_UI_ORIGIN=UI, RUNTIME_DRAIN_MS='250'),
            stdout=subprocess.DEVNULL
        )
        try:
            for _ in range(75):
                if game.poll() is not None:
                    raise RuntimeError('Game server stopped during startup')
                try:
                    with socket.create_connection((HOST, 43103), timeout=0.1):
                        break
                except OSError:
                    time.sleep(0.1)
            else:
                raise RuntimeError('Game server did not start')
            yield
        finally:
            static.shutdown()
            game.terminate()
            try:
                if game.wait(timeout=5) != 0:
                    raise RuntimeError('Game server did not shut down normally')
            except subprocess.TimeoutExpired:
                game.kill()
                game.wait(timeout=5)
                raise


def build(destination, *, browser):
    command = ['node', 'scripts/build-packaged-ui.mjs', '--out', str(destination),
               '--api', API, '--socket', WS, '--public', UI, '--local-test']
    subprocess.run(command + (['--browser-web'] if browser else []), cwd=ROOT, check=True)


def check_install(browser, visible):
    context = browser.new_context(
        viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True,
        service_workers='block',
        user_agent='Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Mobile Safari/537.36'
    )
    try:
        page = context.new_page()
        page.route('**/*', lambda route: route.continue_()
                   if route.request.url.startswith((API + '/', UI + '/')) else route.abort())
        page.goto(UI)
        page.wait_for_selector('#screen-title [data-play=practice]')
        if page.locator('#home-install').is_visible() != visible:
            raise AssertionError(f'Install guide expected visible={visible}')
        if visible:
            page.locator('#home-install').tap()
            page.wait_for_selector('#home-install-help[open]')
    finally:
        context.close()


def main():
    if not __debug__:
        raise RuntimeError('Run with Python assertions enabled')
    with TemporaryDirectory() as temporary, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which('chromium'), args=[
            '--disable-background-networking',
            '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
        try:
            for name, web in [('native-default', False), ('browser-web', True)]:
                assets = Path(temporary) / name
                build(assets, browser=web)
                with services(assets):
                    with urlopen(UI + '/vendor/model-viewer.js', timeout=5) as response:
                        assert response.status == 200 and len(response.read()) > 100
                    check_install(browser, web)
                    print(f'PASS {name} vendor viewer bundled, mobile install guide visible={web}', flush=True)
                    if web:
                        for scenario in ('practice', 'friends'):
                            print(f"PASS static browser-web {scenario} {smoke[scenario](browser, UI, UI)}", flush=True)
                            for context in browser.contexts:
                                context.close()
        finally:
            browser.close()


if __name__ == '__main__':
    main()

"""Use the mobile free-practice entry point to reenact an out-of-order state delivery."""
import argparse
import asyncio
from importlib import util
import json
from pathlib import Path
import shutil

from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]


def game_shell(root):
    spec = util.spec_from_file_location("ordered_ack_shell", root / "scripts/game-shell-smoke.py")
    module = util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class Traffic:
    def __init__(self):
        self.client = None
        self.early = None
        self.current = None
        self.player_id = None
        self.pause = False
        self.inputs = []

    async def route(self, client):
        self.client = client
        remote = client.connect_to_server()

        def inbound(raw):
            msg = json.loads(raw)
            if msg.get('type') == 'joined':
                self.player_id = msg['playerId']
            if msg.get('type') == 'state' and msg.get('phase') == 'playing':
                if self.early is None:
                    self.early = (raw, msg)
                self.current = msg
            if not self.pause:
                client.send(raw)

        def outbound(raw):
            msg = json.loads(raw)
            if msg.get('type') == 'input' and 'moveSeq' in msg:
                self.inputs.append((msg['moveSeq'], msg['action'], msg.get('phase', 'press')))
            remote.send(raw)

        remote.on_message(inbound)
        client.on_message(outbound)

    def me(self):
        return next((p for p in (self.current or {}).get('players', []) if p['id'] == self.player_id), {})


async def main(args):
    if not __debug__:
        raise RuntimeError('Run with Python assertions enabled')
    shell = game_shell(args.root.resolve())
    evidence = shell.Evidence(args.output)
    async with shell.server(True, evidence) as base, async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=shutil.which('chromium'), args=[
            '--disable-background-networking',
            '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
        try:
            page = await browser.new_page(viewport={'width': 390, 'height': 844}, has_touch=True,
                                          is_mobile=True, service_workers='block')
            traffic = Traffic()
            await page.route_web_socket('ws://127.0.0.1:*/', traffic.route)
            await page.goto(base)
            await page.tap('#screen-title [data-play=practice]')
            await shell.screen(page, 'battle')
            await page.tap('[data-action=right]')
            await shell.until(lambda: traffic.me().get('moveAck', 0) >= 1, 'accepted touch movement')
            early_raw, early = traffic.early
            await shell.until(lambda: traffic.current['tick'] >= early['tick'] + 24, 'later authoritative tick')
            timer = page.locator('#timer')
            # Hold the current view and inject an unmodified earlier wire snapshot.
            traffic.pause = True
            visible = await timer.inner_text()
            seconds = (early['remaining'] + 9) // 10
            rolled_back = f'{seconds // 60:02d}:{seconds % 60:02d}'
            assert visible != rolled_back, (visible, rolled_back)
            traffic.client.send(early_raw)
            await page.wait_for_timeout(260)
            assert await timer.inner_text() == visible, 'stale packet advanced the timer backward'
            traffic.pause = False
            before_reverse = traffic.me()['x']
            await page.tap('[data-action=left]')
            presses = [(seq, action) for seq, action, phase in traffic.inputs if phase == 'press']
            assert [action for _, action in presses] == ['right', 'left'], presses
            assert presses[0][0] == 1 < presses[1][0], presses
            await shell.until(lambda: traffic.me().get('moveAck', 0) >= presses[1][0]
                              and traffic.me()['x'] < before_reverse, 'reverse accepted after stale state')
            evidence.result('mobile-practice-stale-ack', 'passed', stale_tick=early['tick'],
                            later_tick=traffic.current['tick'], preserved_timer=visible,
                            following_reverse_ack=traffic.me()['moveAck'])
        finally:
            await browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=ROOT)
    parser.add_argument('--output', type=Path, required=True)
    asyncio.run(main(parser.parse_args()))

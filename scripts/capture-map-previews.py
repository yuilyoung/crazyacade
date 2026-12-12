"""Capture team and duel starting boards from a fresh local game server.

Run python3 scripts/capture-map-previews.py with the Server dependencies,
Python Playwright, websockets and Chromium installed. Use --output to compare
a new capture with the checked-in WebPs without replacing them.
"""
import argparse
import asyncio
import base64
from contextlib import AsyncExitStack
import json
from pathlib import Path
import runpy
import shutil
import tempfile

from playwright.async_api import async_playwright
from websockets.asyncio.client import connect

ROOT = Path(__file__).resolve().parents[1]
SHELL = runpy.run_path(str(Path(__file__).with_name('game-shell-smoke.py')))
CHARACTERS = ('momo', 'bibi', 'nori', 'toto')


async def starting_board(url, map_id, mode):
    """Join an actual classic match and retain its first authoritative frame."""
    players = 8 if mode == 'team' else 2
    async with AsyncExitStack() as stack, asyncio.timeout(10):
        for index in range(players):
            peer = await stack.enter_async_context(connect(url.replace('http://', 'ws://')))
            await peer.send(json.dumps({
                'type': 'join', 'roomId': f'preview-{mode}-{map_id}', 'mode': mode,
                'mapId': map_id, 'ruleSet': 'classic', 'characterId': CHARACTERS[index % len(CHARACTERS)]
            }))
            async for message in peer:
                reply = json.loads(message)
                if reply['type'] == 'error':
                    raise RuntimeError(f"{map_id}/{mode}: {reply['code']}")
                if reply['type'] == 'joined':
                    break
        async for message in peer:
            state = json.loads(message)
            if state['type'] == 'state' and state['phase'] == 'playing':
                assert state['tick'] == 0 and state['mapId'] == map_id and state['mode'] == mode
                assert len(state['players']) == players
                return state
        raise RuntimeError(f'{map_id}/{mode}: connection closed before first frame')


CAPTURE = """async state => {
  const {createArenaRenderer} = await import('/arena-renderer.js');
  const {drawAvatar} = await import('/visuals.js');
  const {characterImage, onCharacterSheetReady} = await import('/character-sprites.js');
  const tile = 32, nativeTile = 60, scale = tile / nativeTile;
  const canvas = document.createElement('canvas');
  canvas.width = state.arena.width * tile;
  canvas.height = state.arena.height * tile;
  const display = {
    cssWidth: canvas.width,
    renderTransform(ctx) {
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.imageSmoothingQuality = 'high';
    }
  };
  const assets = [];
  const renderer = createArenaRenderer({canvas, display, imageFactory() {
    const image = new Image();
    assets.push(image);
    return image;
  }});
  try {
    await Promise.all(assets.filter(image => image.src).map(image => image.decode()));
    for (const player of state.players) {
      const {characterId, skinId} = player;
      if (!characterImage(characterId, {}, skinId)) {
        await new Promise(resolve => onCharacterSheetReady(characterId, resolve, skinId));
      }
    }
    // Paint the board and gates through the game, then use its normal avatar
    // painter at the server's spawn coordinates without combat labels or rings.
    renderer.draw(0, {
      snapshot: {...state, players: []}, playerId: null, reducedMotion: true,
      settings: {graphicsStyle: '3d', effects: 'full', highContrast: false}
    });
    const ctx = canvas.getContext('2d');
    display.renderTransform(ctx);
    for (const player of state.players) {
      ctx.save();
      ctx.translate((player.x + .5) * nativeTile, (state.arena.height - player.y - .5) * nativeTile);
      drawAvatar(ctx, player, {graphicsStyle: '3d', reducedMotion: true, pose: {facing: player.facing}});
      ctx.restore();
    }
    const image = canvas.toDataURL('image/webp', .91);
    if (!image.startsWith('data:image/webp;base64,')) throw Error('Chromium WebP encoder unavailable');
    return image.split(',')[1];
  } finally {
    renderer.dispose();
  }
}"""


async def capture(output):
    previews = {}
    with tempfile.TemporaryDirectory() as logs:
        async with SHELL['server'](True, SHELL['Evidence'](Path(logs))) as url, async_playwright() as playwright:
            browser = await playwright.chromium.launch(executable_path=shutil.which('chromium'))
            try:
                page = await browser.new_page()
                await page.goto(f'{url}/about.html')
                maps = await page.evaluate("async () => (await import('/map-catalog.js')).MAP_IDS")
                for map_id in maps:
                    for mode in ('team', 'duel'):
                        state = await starting_board(url, map_id, mode)
                        filename = map_id + ('-duel' if mode == 'duel' else '') + '.webp'
                        async with asyncio.timeout(12):
                            previews[filename] = base64.b64decode(await page.evaluate(CAPTURE, state), validate=True)
            finally:
                await browser.close()
    output.mkdir(parents=True, exist_ok=True)
    for filename, data in previews.items():
        (output / filename).write_bytes(data)
        print(f'{filename}  {len(data):,} bytes')


if __name__ == '__main__':
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('--output', type=Path, default=ROOT / 'Server/public/assets/map-previews')
    asyncio.run(capture(args.parse_args().output))

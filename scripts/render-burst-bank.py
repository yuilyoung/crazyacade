"""Render mono bright/soft single and chain cues, one on-demand WAV per orb skin."""
import argparse
import asyncio
import base64
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from threading import Thread
import wave

from playwright.async_api import async_playwright

PUBLIC = Path(__file__).resolve().parents[1] / 'Server/public'
RENDER = """async ({ rate, skin }) => {
  const { scheduleEffect } = await import('/audio.js');
  const ctx = new OfflineAudioContext(1, rate * 2.4, rate);
  let slot = 0;
  for (const profile of ['bright', 'soft']) {
    for (const kind of ['wave', 'chain']) {
      scheduleEffect(ctx, ctx.destination, kind, 0.6 * slot++, profile, skin);
    }
  }
  const samples = (await ctx.startRendering()).getChannelData(0);
  const pcm = new DataView(new ArrayBuffer(2 * samples.length));
  let bytes = '';
  for (let i = 0; i < samples.length; i++) {
    pcm.setInt16(2 * i, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true);
    bytes += String.fromCharCode(pcm.getUint8(2 * i), pcm.getUint8(2 * i + 1));
  }
  return btoa(bytes);
}"""


async def render(requested):
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=str(PUBLIC))) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            async with async_playwright() as web:
                browser = await web.chromium.launch(executable_path=which('chromium'), args=['--no-sandbox'])
                page = await browser.new_page()
                await page.goto(f'http://127.0.0.1:{server.server_port}/audio.js')
                catalog = await page.evaluate("async () => (await import('/cosmetics.js')).ORB_SKINS.map(skin => skin.id)")
                if any(skin not in catalog for skin in requested):
                    raise ValueError('Unknown orb skin')
                for skin in requested or catalog:
                    rate = 32000 if skin == 'bubble' else 24000
                    pcm = base64.b64decode(await page.evaluate(RENDER, {'rate': rate, 'skin': skin}))
                    name = 'water-bursts.wav' if skin == 'bubble' else f'burst-{skin}.wav'
                    with wave.open(str(PUBLIC / 'assets/audio' / name), 'wb') as output:
                        output.setparams((1, 2, rate, 0, 'NONE', 'not compressed'))
                        output.writeframes(pcm)
                await browser.close()
        finally:
            server.shutdown()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('skins', nargs='*', help='orb skin IDs; defaults to the complete catalog')
    asyncio.run(render(parser.parse_args().skins))

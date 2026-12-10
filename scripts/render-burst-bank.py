"""Render the original splash designs in audio.js to one mono PCM playback buffer."""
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
RATE = 32000
RENDER = """async rate => {
  const { scheduleEffect } = await import('/audio.js');
  const ctx = new OfflineAudioContext(1, rate * 2.4, rate);
  let slot = 0;
  for (const profile of ['bright', 'soft']) {
    for (const kind of ['wave', 'chain']) {
      scheduleEffect(ctx, ctx.destination, kind, 0.6 * slot++, profile);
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


async def render():
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=str(PUBLIC))) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            async with async_playwright() as web:
                browser = await web.chromium.launch(executable_path=which('chromium'), args=['--no-sandbox'])
                page = await browser.new_page()
                await page.goto(f'http://127.0.0.1:{server.server_port}/audio.js')
                pcm = base64.b64decode(await page.evaluate(RENDER, RATE))
                await browser.close()
        finally:
            server.shutdown()
    with wave.open(str(PUBLIC / 'assets/audio/water-bursts.wav'), 'wb') as output:
        output.setparams((1, 2, RATE, 0, 'NONE', 'not compressed'))
        output.writeframes(pcm)


if __name__ == '__main__':
    asyncio.run(render())

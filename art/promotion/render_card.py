"""Bake the share card, favicon and shop still from source art with Playwright Chromium."""
import base64
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil
from threading import Thread

from playwright.sync_api import sync_playwright

public = Path(__file__).resolve().parents[2] / 'Server/public'
out = public / 'assets/promotion'


class AssetHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def save_canvas(page, path, source):
    url = page.evaluate(source)
    path.write_bytes(base64.b64decode(url.split(',', 1)[1]))


def render(base):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which('chromium'), args=['--no-sandbox'])
        page = browser.new_page(viewport={'width': 1200, 'height': 630}, device_scale_factor=1)
        # This static same-origin page can import the renderer without starting a game.
        page.goto(base + '/about.html')
        save_canvas(page, out / 'momo-icon.png', """async () => {
          const source = new Image();
          source.src = '/assets/characters/portraits.webp';
          await source.decode();
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 96;
          const context = canvas.getContext('2d');
          const cell = source.naturalHeight;
          context.drawImage(source, 0, 0, cell, cell, -10, -8, 116, 116);
          return canvas.toDataURL('image/png');
        }""")
        save_canvas(page, out / 'moon-jelly.webp', """async () => {
          const { drawOrb } = await import('/visuals.js');
          const { ORB_SKINS } = await import('/cosmetics.js');
          if (!ORB_SKINS.some(orb => orb.id === 'moon-jelly')) throw Error('Missing product');
          const canvas = document.createElement('canvas');
          canvas.width = 320; canvas.height = 256;
          const ctx = canvas.getContext('2d');
          ctx.translate(160, 139); ctx.scale(4.3, 4.3);
          drawOrb(ctx, { orbSkinId:'moon-jelly' }, { reducedMotion:true });
          return canvas.toDataURL('image/webp', .94);
        }""")
        page.set_content("""<!doctype html><html lang="ko"><meta charset="utf-8"><style>
          *{box-sizing:border-box}body{margin:0;position:relative;width:1200px;height:630px;overflow:hidden;
            background:radial-gradient(ellipse 320px 286px at 78% 42%,#ffe2a3 98%,transparent 99%),
            radial-gradient(ellipse 446px 372px at 79% 44%,#bef1dc 98%,transparent 99%),#9fe5d7;
            color:#163e47;font-family:"Noto Sans CJK KR",sans-serif}
          main{position:relative;z-index:1;padding:114px 0 0 65px}
          h1{font:1000 103px/.88 system-ui,sans-serif;letter-spacing:-.075em;margin:0 0 31px}
          h1 span{color:#126a61}h2{font-size:51px;line-height:1.05;letter-spacing:-.08em;margin:0}
          p{display:inline-block;margin:22px 0 0;border-top:3px solid #39786f;padding-top:15px;font-size:26px;font-weight:750;letter-spacing:-.035em}
          img{width:700px;height:auto;position:absolute;right:-2px;bottom:30px;filter:drop-shadow(0 14px 10px #23545936)}
          </style><main><h1>POP POP<br><span>ARENA</span></h1><h2>물폭탄 팀 배틀</h2><p>오늘의 물길 · 최대 4 대 4</p></main>
          <img src="/assets/promotion/waterway.webp" alt=""></html>""")
        page.locator('img').evaluate("image => image.decode()")
        page.evaluate('document.fonts.ready')
        page.screenshot(path=str(public / 'assets/social-preview.png'))
        browser.close()


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(AssetHandler, directory=public)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            render(f'http://127.0.0.1:{server.server_port}')
        finally:
            server.shutdown()

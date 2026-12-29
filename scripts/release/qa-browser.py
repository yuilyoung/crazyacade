"""Run the repository's mobile browser acceptance against a networkless container."""
from pathlib import Path
import runpy
import shutil
import socket
from socketserver import StreamRequestHandler, ThreadingTCPServer
import subprocess
import sys
from threading import Thread

from playwright.sync_api import sync_playwright

if not __debug__:
    raise RuntimeError('Release checks require Python assertions')

# Each local browser TCP stream is forwarded byte-for-byte over Docker's stdio.
# The only destination inside the container is its own HTTP/WebSocket loopback.
relay = """
const peer = require('node:net').connect(8080, '127.0.0.1');
peer.on('error', () => peer.destroy());
peer.on('close', () => process.stdin.destroy());
process.stdin.pipe(peer).pipe(process.stdout);
"""


class Forward(StreamRequestHandler):
    def handle(self):
        if self.request.recv(1, socket.MSG_PEEK):
            subprocess.run(['docker', '--host=unix:///var/run/docker.sock', 'exec', '-i',
                            sys.argv[1], 'node', '-e', relay],
                           stdin=self.request, stdout=self.request, timeout=120, check=True)


tests = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'packaged-origin-smoke.py'))
with ThreadingTCPServer(('127.0.0.1', 0), Forward) as bridge, sync_playwright() as pw:
    bridge.daemon_threads = True
    Thread(target=bridge.serve_forever, daemon=True).start()
    # Keep this origin distinct from the packaged fixture's fixed 127.0.0.1:43104.
    origin = 'http://localhost:' + str(bridge.server_address[1])
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'), args=[
        '--disable-background-networking', '--no-proxy-server',
        '--host-resolver-rules=MAP localhost 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'])
    try:
        for name in ('practice', 'friends'):
            print('Chromium', browser.version, name, tests[name](browser, origin, origin), flush=True)
            for context in browser.contexts:
                context.close()
    finally:
        browser.close()
        bridge.shutdown()

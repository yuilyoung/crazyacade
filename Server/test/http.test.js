import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { mkdtemp, writeFile, mkdir, rename, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequestHandler } from '../src/http.js';

async function setup(t, env = {}, prepareAssets) {
  const directory = await mkdtemp(path.join(tmpdir(), 'arena-http-'));
  const publicRoot = path.join(directory, 'public');
  await mkdir(publicRoot);
  await prepareAssets?.(publicRoot);
  await writeFile(path.join(publicRoot, 'index.html'), '<!doctype html><h1>Pop Pop Arena</h1>');
  await writeFile(path.join(publicRoot, 'app.js'), 'console.log("arena");');
  await writeFile(path.join(publicRoot, 'style.css'), 'body { color: blue; }');
  await writeFile(path.join(publicRoot, '.env'), 'SECRET');
  await writeFile(path.join(directory, 'private.txt'), 'PRIVATE');
  await symlink(path.join(directory, 'private.txt'), path.join(publicRoot, 'escape.txt'));
  const server = createServer(createRequestHandler({ publicRoot, env }));
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(directory, { recursive: true, force: true }); });
  function get(requestPath, method = 'GET', headers = {}) {
    return new Promise((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port: server.address().port, path: requestPath, method, headers }, res => {
        let body = ''; res.setEncoding('utf8'); res.on('data', chunk => { body += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
      });
      req.on('error', reject); req.end();
    });
  }
  return get;
}

test('serves the browser entrypoint and assets with correct content types', async t => {
  const get = await setup(t);
  const page = await get('/');
  assert.equal(page.status, 200); assert.match(page.headers['content-type'], /text\/html/); assert.match(page.body, /Pop Pop Arena/);
  const script = await get('/app.js?v=1');
  assert.equal(script.status, 200); assert.match(script.headers['content-type'], /javascript/);
  assert.match((await get('/style.css')).headers['content-type'], /text\/css/);
  assert.equal((await get('/app.js', 'HEAD')).body, '');
  assert.equal((await get('/missing.js')).status, 404);
  assert.equal((await get('/', 'POST')).status, 405);
});

test('home installation serves the standalone manifest and its native-size PNG icons', async t => {
  const server = createServer(createRequestHandler({ env: {} }));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const response = await fetch(new URL('/manifest.webmanifest', base));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^application\/manifest\+json\b/);
  const manifest = await response.json();
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.id, '/');
  assert.equal(manifest.display, 'standalone');

  for (const [size, purpose] of [[192, 'any'], [512, 'any'], [512, 'maskable'], [180, 'apple']]) {
    const icon = purpose === 'apple' ? {src:'/assets/app-icons/apple-touch-icon.png'} :
      manifest.icons.find(entry => entry.sizes === `${size}x${size}` && entry.purpose === purpose);
    assert.ok(icon, `Missing ${size}px ${purpose} icon`);
    const image = await fetch(new URL(icon.src, base));
    assert.equal(image.status, 200);
    assert.equal(image.headers.get('content-type'), 'image/png');
    const png = Buffer.from(await image.arrayBuffer());
    assert.equal(png.toString('ascii', 12, 16), 'IHDR');
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
});

test('public configuration includes only public settings and development guest status', async t => {
  const get = await setup(t, { ALLOW_DEV_GUESTS: 'true', SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'public-key', SUPABASE_SERVICE_ROLE_KEY: 'never-public' });
  const config = await get('/api/config');
  assert.deepEqual(JSON.parse(config.body), { allowDevGuests: true, supabaseUrl: 'https://example.supabase.co', supabaseAnonKey: 'public-key' });
  assert.equal(config.body.includes('never-public'), false);
  assert.equal(config.headers['cache-control'], 'no-store');
  const health = await get('/health');
  assert.equal(health.status, 200); assert.deepEqual(JSON.parse(health.body), { status: 'ok' });
});

test('guest access is disabled unless explicitly enabled', async t => {
  const get = await setup(t);
  assert.deepEqual(JSON.parse((await get('/api/config')).body), { allowDevGuests: false, supabaseUrl: '', supabaseAnonKey: '' });
});

test('rejoining players revalidate public artwork and receive updated art at the same URL', async t => {
  let art;
  const get = await setup(t, {}, async root => {
    await mkdir(path.join(root, 'assets'));
    art = path.join(root, 'assets', 'avatar.webp');
    await writeFile(art, 'first');
  });
  const url = '/assets/avatar.webp';
  const first = await get(url);
  assert.equal(first.status, 200);
  assert.equal(first.body, 'first');
  assert.equal(first.headers['cache-control'], 'public, no-cache');
  assert.ok(first.headers.etag);
  const headers = { 'If-None-Match': `"unknown", ${first.headers.etag}` };
  for (const method of ['GET', 'HEAD']) {
    const match = await get(url, method, headers);
    assert.equal(match.status, 304);
    assert.equal(match.headers.etag, first.headers.etag);
    assert.equal(match.body, '');
  }
  await writeFile(art + '.next', 'newer');
  await rename(art + '.next', art);
  const next = await get(url, 'GET', headers);
  assert.equal(next.status, 200);
  assert.equal(next.body, 'newer');
  assert.notEqual(next.headers.etag, first.headers.etag);
  const head = await get(url, 'HEAD');
  assert.equal(head.headers['content-length'], '5');
  assert.equal(head.body, '');
  for (const route of ['/api/config', '/', '/assets/missing.webp']) {
    assert.equal((await get(route, 'GET', headers)).headers['cache-control'], 'no-store');
  }
});

test('traversal, hidden paths and escaping symlinks never expose files outside public assets', async t => {
  const get = await setup(t);
  for (const path of ['/../private.txt', '/%2e%2e/private.txt', '/%2e%2e%2fprivate.txt', '/.env', '/escape.txt', '/src/supabase.js', '/%00', '/%ZZ']) {
    const response = await get(path);
    assert.ok(response.status >= 400 && response.status < 500, path);
    assert.doesNotMatch(response.body, /PRIVATE|SECRET/);
  }
});


test('one port hosts public configuration and WebSocket, and oversized input does not crash it', async t => {
  const proc = spawn(process.execPath, ['src/index.js'], {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    env: { ...process.env, PORT: '0', HOST: '127.0.0.1', ALLOW_DEV_GUESTS: 'true', SUPABASE_URL: '', SUPABASE_ANON_KEY: '', SUPABASE_SERVICE_ROLE_KEY: '' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  t.after(() => proc.kill());
  const [output] = await once(proc.stdout, 'data');
  const port = /127\.0\.0\.1:(\d+)/.exec(output.toString())?.[1];
  assert.ok(port, 'server reports bound port after listening');
  const config = await fetch(`http://127.0.0.1:${port}/api/config`).then(r => r.json());
  assert.equal(config.allowDevGuests, true);
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  t.after(() => ws.terminate()); await once(ws, 'open');
  const closed = once(ws, 'close');
  ws.send('a'.repeat(17 * 1024));
  const [code] = await closed;
  assert.equal(code, 1009);
  const health = await fetch(`http://127.0.0.1:${port}/health`).then(r => r.json());
  assert.equal(health.status, 'ok');
  assert.equal(proc.exitCode, null);
});

test('the fitting room serves cacheable local binary glTF and its bundled viewer', async t => {
  const get = await setup(t, {}, async root => {
    await mkdir(path.join(root, 'assets'));
    await writeFile(path.join(root, 'assets', 'avatar.glb'), 'glTF');
  });
  const model = await get('/assets/avatar.glb');
  assert.equal(model.headers['content-type'], 'model/gltf-binary');
  assert.equal(model.body, 'glTF');
  assert.equal((await get('/assets/avatar.glb', 'GET', {'If-None-Match':model.headers.etag})).status, 304);
  const viewer = await get('/vendor/model-viewer.js', 'HEAD');
  assert.equal(viewer.status, 200);
  assert.match(viewer.headers['content-type'], /javascript/);
  assert.equal((await get('/vendor/package.json')).status, 404);
});

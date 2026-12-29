import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createRequestHandler } from '../src/http.js';
import { packagedUiPolicy } from '../src/packaged-ui.js';

const ui = 'https://appassets.androidplatform.net';
const config = {
  apiOrigin: 'https://api.example.test', socketOrigin: 'wss://play.example.test',
  publicOrigin: 'https://invite.example.test', emailReturnOrigin: 'https://login.example.test'
};

test('WebSocket policy preserves web and non-browser clients with one exact app origin', () => {
  const { allowSocket } = packagedUiPolicy({ PACKAGED_UI_ORIGIN: ui });
  const from = origin => allowSocket({ origin, req: { headers: { host: 'play.example.test' } } });
  assert.equal(from('https://play.example.test'), true);
  assert.equal(from(undefined), true);
  assert.equal(from(ui), true);
  assert.equal(from('null'), false);
  assert.equal(from('https://other.example.test'), false);
});

async function serve(t, env) {
  const server = createServer(createRequestHandler({ env }));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  return (path, { origin = ui, method = 'GET', headers } = {}) =>
    fetch(base + path, { method, headers: { Origin: origin, ...headers } });
}

test('only the configured app origin can read the specified APIs across origins', async t => {
  const get = await serve(t, { PACKAGED_UI_ORIGIN: ui });
  for (const path of ['/api/config', '/api/leaderboard', '/api/account', '/api/account/loadout']) {
    const response = await get(path);
    assert.equal(response.headers.get('access-control-allow-origin'), ui, path);
    assert.equal(response.headers.get('vary'), 'Origin');
    assert.equal(response.headers.has('access-control-allow-credentials'), false);
    if (path.startsWith('/api/account')) assert.equal(response.status, 401);
    for (const origin of ['null', 'https://different.example.test']) {
      assert.equal((await get(path, { origin })).headers.has('access-control-allow-origin'), false);
    }
  }
  for (const path of ['/health/runtime', '/api/local-assistant', '/index.html']) {
    assert.equal((await get(path)).headers.has('access-control-allow-origin'), false);
  }
  const normal = await serve(t, {});
  assert.equal((await normal('/api/config')).headers.has('access-control-allow-origin'), false);
});

test('packaged member API preflight supports just the expected path, method and headers', async t => {
  const get = await serve(t, { PACKAGED_UI_ORIGIN: ui });
  const preflight = (path, method, headers = 'authorization, content-type') => get(path, {
    method: 'OPTIONS', headers: {
      'Access-Control-Request-Method': method, 'Access-Control-Request-Headers': headers
    }
  });
  for (const [path, method] of [['/api/account', 'GET'], ['/api/account/profile', 'PATCH'], ['/api/account/loadout', 'PUT']]) {
    const result = await preflight(path, method);
    assert.equal(result.status, 204);
    assert.equal(result.headers.get('access-control-allow-origin'), ui);
    assert.equal(result.headers.get('access-control-allow-methods'), method);
    assert.match(result.headers.get('access-control-allow-headers'), /authorization/i);
  }
  assert.notEqual((await preflight('/api/account/profile', 'PUT')).status, 204);
  assert.notEqual((await preflight('/api/account', 'GET', 'x-unexpected')).status, 204);
  assert.notEqual((await preflight('/health', 'GET')).status, 204);
});

test('the default web deployment keeps root-relative APIs, links and the current host', async () => {
  const { gameEndpoints } = await import('../public/game-endpoints.js');
  const { PACKAGED_DEPLOYMENT } = await import('../public/deployment.js');
  assert.equal(PACKAGED_DEPLOYMENT, null);
  const href = 'https://arena.example.test/game/?room=demo&apiOrigin=https://ignored.example.test';
  const web = gameEndpoints(href, null);
  assert.equal(web.apiUrl('/api/config'), '/api/config');
  assert.equal(web.socketOrigin, 'wss://arena.example.test');
  assert.equal(web.publicHref, href);
  assert.equal(web.emailHref, href);
  assert.equal(gameEndpoints('http://127.0.0.1:43103/', null).socketOrigin, 'ws://127.0.0.1:43103');
});

test('app game, public links and email returns are independent static settings', async () => {
  const { gameEndpoints } = await import('../public/game-endpoints.js');
  const page = ui + '/assets/index.html?room=b&apiOrigin=https://ignored.example.test#ignored';
  const app = gameEndpoints(page, config);
  assert.equal(app.apiUrl('/api/config'), config.apiOrigin + '/api/config');
  assert.equal(app.apiUrl('/api/account/profile'), config.apiOrigin + '/api/account/profile');
  assert.equal(app.socketOrigin, config.socketOrigin);
  assert.equal(app.publicHref, config.publicOrigin + '/');
  assert.equal(app.emailHref, config.emailReturnOrigin + '/');
  assert.equal(gameEndpoints(page, { ...config, emailReturnOrigin: undefined }).emailHref, app.publicHref);
  for (const bad of [{ apiOrigin: '*' }, { apiOrigin: 'http://remote.example.test' }, { socketOrigin: 'https://api.example.test' },
    { socketOrigin: 'ws://api.example.test' }, { publicOrigin: 'https://example.test/?a=1' },
    { publicOrigin: 'https://name@example.test' }, { emailReturnOrigin: 'https://example.test/path' }, { apiOrigin: undefined }]) {
    assert.throws(() => gameEndpoints(page, { ...config, ...bad }));
  }
  assert.throws(() => createRequestHandler({ env: { PACKAGED_UI_ORIGIN: '*' } }));
});

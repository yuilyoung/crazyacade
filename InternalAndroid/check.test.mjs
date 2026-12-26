import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';

test('only the bundled app can host the debug UI', async () => {
  const config = JSON.parse(await readFile(new URL('capacitor.config.json', import.meta.url)));
  assert.equal(config.appId, 'test.poppop.arena.internal');
  assert.deepEqual(config.server, { hostname: 'localhost', androidScheme: 'https', cleartext: false });
  assert.equal(config.android.allowMixedContent, false);
  assert.equal(config.plugins.CapacitorHttp.enabled, false);
  assert.equal(config.plugins.CapacitorCookies.enabled, false);
  const pkg = JSON.parse(await readFile(new URL('package.json', import.meta.url)));
  assert.deepEqual(Object.keys(pkg.dependencies).sort(), ['@capacitor/android', '@capacitor/core']);
});
test('rejects an unrelated file instead of packaging it as a CA', () => {
  const run = spawnSync(process.execPath, ['stage.mjs', 'package.json'], { encoding: 'utf8' });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /Expected only the local test server public CA/);
});
test('fresh private service checks authenticated TLS, CORS and guest-free WSS recovery', () => {
  const run = spawnSync(process.execPath, ['apk-loopback.mjs', '--check-only'], { encoding: 'utf8', timeout: 25000 });
  assert.equal(run.status, 0, run.stderr);
  const data = JSON.parse(run.stdout);
  assert.equal(data.devGuests, false);
  assert.equal(data.verified, true);
  assert.equal(data.httpsConfig, 200);
  assert.equal(data.cors, 'https://localhost');
  assert.equal(data.bots, 7);
  assert.equal(data.sameMatch && data.sameSeat, true);
});

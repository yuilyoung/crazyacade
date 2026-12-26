// Linux / OpenSSL 3 / Node 22+. Run from InternalAndroid, with Server/node_modules.
// Debug only. Copy caPem into src/debug/res/raw/apk_debug_ca.pem for this run.
// The CA and leaf are fresh on every start. Neither private key is written to disk.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { get } from 'node:https';
import { createRequire } from 'node:module';
import { connect } from 'node:net';
import { join } from 'node:path';
import { createServer } from 'node:tls';

const host = '127.0.0.1', port = 44103, origin = 'https://localhost';
const serverDir = join(import.meta.dirname, '..', 'Server');
const WebSocket = createRequire(join(serverDir, 'package.json'))('ws');
const flags = process.argv.slice(2);
assert(flags.every(f => ['--check-only', '--test-guests'].includes(f)), 'Unsupported option');
const guests = flags.includes('--test-guests');
let base;

function issue(subject, extensions, caFile, issuer) {
  // cat turns Node's stdin socket into an anonymous pipe that OpenSSL can open
  // as /dev/stdin. Only the issuer's public certificate has a filesystem path.
  const result = spawnSync('/bin/sh', ['-c', 'cat | openssl "$@"', '--', 'req',
    '-x509', '-config', '/dev/null', '-noenc', '-days', '1', '-subj', '/CN=' + subject,
    '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-keyout', '-', '-out', '-',
    ...(issuer ? ['-CA', caFile, '-CAkey', '/dev/stdin'] : []),
    ...extensions.flatMap(value => ['-addext', value])],
    { input: issuer, env: { PATH: process.env.PATH }, timeout: 10000 });
  const offset = result.stdout?.indexOf('-----BEGIN CERTIFICATE-----');
  if (result.status !== 0 || !(offset > 0)) throw Error('Local certificate generation requires OpenSSL 3');
  return { key: result.stdout.subarray(0, offset), cert: result.stdout.toString('ascii', offset) };
}

function config(ca) {
  return new Promise((resolve, reject) => {
    const req = get('https://' + base + '/api/config', {
      ca, rejectUnauthorized: true, agent: false, headers: { Origin: origin }
    }, res => {
      const protocol = res.socket.getProtocol(), verified = res.socket.authorized;
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve({ protocol, verified, data, status: res.statusCode,
        cors: res.headers['access-control-allow-origin'] }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(5000, () => req.destroy(Error('HTTPS config timed out')));
  });
}

function play(ca, payload) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket('wss://' + base + '/', { ca, origin, rejectUnauthorized: true,
      handshakeTimeout: 5000 });
    const timer = setTimeout(() => reject(Error('No playing state')), 6000);
    let joined;
    socket.on('open', () => socket.send(JSON.stringify(payload)));
    socket.on('error', reject);
    socket.on('close', () => { clearTimeout(timer); reject(Error('Closed before play')); });
    socket.on('message', bytes => {
      const message = JSON.parse(bytes);
      if (message.type === 'error') reject(Error(message.code));
      if (message.type === 'joined') joined = message;
      if (message.type === 'state' && message.phase === 'playing' && joined) {
        clearTimeout(timer);
        resolve({ socket, joined, state: message });
      }
    });
  });
}

async function verify(ca) {
  const result = await config(ca);
  assert.equal(result.status, 200);
  assert.equal(result.verified, true);
  assert.equal(result.cors, origin);
  assert.equal(JSON.parse(result.data).allowDevGuests, guests);
  const first = await play(ca, { type: 'join', practice: true, reconnect: true, mode: 'team',
    name: 'Guest', mapId: 'garden', itemMode: true, ruleSet: 'classic', seriesMode: 'single',
    characterId: 'momo', skinId: 'classic', orbSkinId: 'bubble' });
  assert.equal(first.state.players.filter(p => p.isBot).length, 7);
  const {roomId, playerId, resumeToken} = first.joined;
  first.socket.close();
  await once(first.socket, 'close');
  const next = await play(ca, { type: 'resume', roomId, playerId, resumeToken, accessToken: null });
  assert.equal(next.joined.resumed, true);
  assert.equal(next.joined.playerId, playerId);
  assert.equal(next.state.matchId, first.state.matchId);
  next.socket.send(JSON.stringify({ type: 'leave' }));
  await once(next.socket, 'close', { signal: AbortSignal.timeout(5000) });
  return { verified: true, protocol: result.protocol, httpsConfig: result.status, cors: result.cors,
    devGuests: guests, wss: 'playing', bots: 7, sameSeat: true, sameMatch: true };
}

const run = await mkdtemp(join(import.meta.dirname, 'apk-run-'));
const caPem = join(run, 'apk_debug_ca.pem');
const connections = new Set();
let tls, game;
try {
  const ca = issue('PopPop ephemeral debug CA', ['basicConstraints=critical,CA:TRUE,pathlen:0',
    'keyUsage=critical,keyCertSign,cRLSign']);
  await writeFile(caPem, ca.cert, { flag: 'wx' });
  const leaf = issue(host, ['basicConstraints=critical,CA:FALSE', 'subjectAltName=IP:' + host,
    'keyUsage=critical,digitalSignature', 'extendedKeyUsage=serverAuth'], caPem, ca.key);
  ca.key.fill(0);

  game = spawn(process.execPath, ['src/index.js'], { cwd: serverDir, stdio: ['ignore', 'pipe', 'inherit'],
    env: { PATH: process.env.PATH, HOST: host, PORT: '0', PACKAGED_UI_ORIGIN: origin,
      RESULT_OUTBOX_DIR: join(run, 'outbox'), ALLOW_DEV_GUESTS: String(guests), RUNTIME_DRAIN_MS: '100' } });
  const [line] = await once(game.stdout, 'data', { signal: AbortSignal.timeout(8000) });
  const backendPort = Number(line.toString().match(/listening on 127\.0\.0\.1:(\d+)/)?.[1]);
  assert(backendPort, 'Loopback game service was not ready');
  game.stdout.resume();
  tls = createServer({ ...leaf, minVersion: 'TLSv1.2' }, client => {
    const backend = connect(backendPort, host);
    client.on('error', () => backend.destroy());
    backend.on('error', () => client.destroy());
    client.on('close', () => backend.destroy());
    backend.on('close', () => client.destroy());
    client.pipe(backend).pipe(client);
  });
  leaf.key.fill(0);
  tls.on('connection', socket => {
    connections.add(socket);
    socket.on('close', () => connections.delete(socket));
  });
  tls.listen(flags.includes('--check-only') ? 0 : port, host);
  await once(tls, 'listening');
  base = host + ':' + tls.address().port;
  const checks = await verify(ca.cert);
  const serve = !flags.includes('--check-only');
  console.log(JSON.stringify({ ...checks, serving: serve, https: 'https://' + base,
    socket: 'wss://' + base, ...(serve && {caPem}) }));
  if (serve) await Promise.race([once(process, 'SIGINT'), once(process, 'SIGTERM'),
    once(game, 'exit').then(() => { throw Error('Local service stopped'); })]);
} finally {
  tls?.close();
  for (const socket of connections) socket.destroy();
  if (game?.exitCode === null && !game.signalCode) {
    game.kill('SIGTERM');
    await once(game, 'exit');
  }
  await rm(run, { recursive: true, force: true });
}

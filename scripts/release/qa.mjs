// Streamed to the container's Node over stdin. Uses only the real local game service.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';

const mode = process.argv[2];
assert(['practice', 'friends'].includes(mode), 'unknown QA service');
const dev = mode === 'friends';
const origin = 'http://127.0.0.1:8080';
async function read(path) {
  const res = await fetch(origin + path, { redirect: 'error', signal: AbortSignal.timeout(3000) });
  assert.equal(res.status, 200, path);
  return res;
}
async function json(path) { return (await read(path)).json(); }
for (let attempt = 0; ; attempt++) {
  try {
    assert.equal((await json('/health/ready')).status, 'ready');
    break;
  } catch (error) {
    if (attempt === 49) throw error;
    await delay(200);
  }
}
assert.equal((await json('/health')).status, 'ok');
const storage = await json('/health/storage');
assert.equal(storage.status, dev ? 'disabled' : 'ok');
assert.equal(storage.failed, 0);
assert.equal((await json('/api/config')).allowDevGuests, dev);
assert.match(await (await read('/')).text(), /src="\/app\.js"/);
assert.match(await (await read('/app.js')).text(), /createGameShell/);
console.log(mode, 'health=ok ready=ready storage=' + storage.status, 'developmentGuests=' + dev);

async function playing(payload) {
  const socket = new WebSocket('ws://127.0.0.1:8080/', { origin, handshakeTimeout: 5000 });
  return new Promise((resolve, reject) => {
    let joined;
    const timeout = setTimeout(() => socket.terminate(), 7000);
    socket.on('error', reject);
    socket.on('close', () => { clearTimeout(timeout); reject(Error('Closed before match')); });
    socket.on('open', () => socket.send(JSON.stringify(payload)));
    socket.on('message', bytes => {
      const msg = JSON.parse(bytes);
      if (msg.type === 'error') reject(Error(msg.code));
      if (msg.type === 'joined') joined = msg;
      if (msg.type === 'state' && msg.phase === 'playing' && joined) {
        clearTimeout(timeout);
        resolve({ socket, joined, state: msg });
      }
    });
  });
}

if (!dev) {
  const first = await playing({ type: 'join', practice: true, reconnect: true, mode: 'team',
    name: 'Guest', mapId: 'garden', characterId: 'momo', skinId: 'classic', orbSkinId: 'bubble' });
  const { playerId, roomId, resumeToken } = first.joined;
  assert(first.state.practice && first.state.matchId && resumeToken);
  assert.equal(first.state.players.length, 8);
  assert.equal(first.state.players.filter(p => p.isBot).length, 7);
  first.socket.close();
  await once(first.socket, 'close', { signal: AbortSignal.timeout(5000) });
  const resumed = await playing({ type: 'resume', playerId, roomId, resumeToken });
  assert.equal(resumed.joined.resumed, true);
  assert.equal(resumed.joined.playerId, playerId);
  assert.equal(resumed.state.matchId, first.state.matchId);
  resumed.socket.send(JSON.stringify({ type: 'leave' }));
  await once(resumed.socket, 'close', { signal: AbortSignal.timeout(5000) });
  console.log('Free practice without credentials: 7 bots, same player and match after reconnect');
}

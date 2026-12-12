import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import WebSocket, { WebSocketServer } from 'ws';
import { createRuntime } from '../src/runtime.js';

async function connect(t, options) {
  const runtime = createRuntime(options);
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(server, 'listening');
  const connected = once(server, 'connection');
  const client = new WebSocket(`ws://127.0.0.1:${server.address().port}`);
  const opened = once(client, 'open');
  const [peer, request] = await connected;
  await opened;
  runtime.admitSocket(peer);
  t.after(async () => {
    client.terminate();
    runtime.close();
    await new Promise(resolve => server.close(resolve));
  });
  return { runtime, client, peer, transport: request.socket };
}

test('a single buffered snapshot bounds stale ticks below the soft limit and preserves final delivery order',
  { timeout: 5000 }, async t => {
    const { runtime, client, peer, transport } = await connect(t);
    const tick = { replaceable: true };
    const messages = [];
    client.on('message', data => messages.push(data.toString()));
    const firstRead = once(client, 'message');
    assert.equal(runtime.send(peer, 'fast', tick), true);
    assert.equal(peer.bufferedAmount, 0);

    // A writable localhost socket normally flushes immediately. Cork the actual transport
    // to hold a small write, then let the earlier fast write's callback run.
    transport.cork();
    assert.equal(runtime.send(peer, 'held', tick), true);
    await firstRead;
    const firstBytes = peer.bufferedAmount;
    assert.ok(firstBytes > 0 && firstBytes < 65536);
    for (let index = 0; index < 30; index++) runtime.send(peer, 'x'.repeat(1024), tick);
    t.diagnostic(`30 × 1 KiB superseded snapshots: ${firstBytes} → ${peer.bufferedAmount} buffered bytes`);
    assert.equal(peer.bufferedAmount, firstBytes);
    assert.equal(runtime.snapshot().stateSkipped, 30);
    assert.equal(runtime.send(peer, 'control'), true);
    assert.equal(runtime.send(peer, 'finished'), true);
    // A reliable marker also proves no skipped state was replayed after the finish.
    const drained = new Promise(resolve => client.on('message', data => {
      if (data.toString() === 'done') resolve();
    }));
    transport.uncork();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(runtime.send(peer, 'done'), true);
    await drained;
    const nextRead = once(client, 'message');
    assert.equal(runtime.send(peer, 'next current state', tick), true);
    await nextRead;
    assert.deepEqual(messages, ['fast', 'held', 'control', 'finished', 'done', 'next current state']);
  });

test('one blocked write smaller than the soft limit still has a bounded lifetime',
  { timeout: 5000 }, async t => {
    let now = 0;
    const { runtime, client, peer, transport } = await connect(t, { clock: () => now });
    transport.cork();
    assert.equal(runtime.send(peer, 'held', { replaceable: true }), true);
    now = 2999;
    assert.equal(runtime.send(peer, 'stale', { replaceable: true }), false);
    assert.equal(peer.readyState, peer.OPEN);
    const closed = once(client, 'close');
    now = 3000;
    assert.equal(runtime.send(peer, 'late', { replaceable: true }), false);
    assert.equal(runtime.snapshot().slowSockets, 1);
    transport.uncork();
    assert.equal((await closed)[0], 1013);
  });

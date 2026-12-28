import { DurableObject } from 'cloudflare:workers';
import { battleState, checkpoint, connect, disconnect, fixtureRoom, receive, reconcileSeats, restore, seats, step } from './room.mjs';

const key = 'fixture-game';

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (env.LOCAL_FIXTURE !== 'enabled' || !['127.0.0.1', 'localhost'].includes(url.hostname)) {
      return new Response('Local replay fixture only', { status: 404 });
    }
    return env.ARENA_REPLAY.getByName('isolated-eight-seat-fixture').fetch(request);
  }
};

export class ArenaReplayRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const saved = await ctx.storage.get(key);
      if (!saved) return;
      const live = ctx.getWebSockets()
        .filter(socket => socket.readyState === globalThis.WebSocket.OPEN)
        .map(socket => socket.deserializeAttachment());
      const room = restore(saved);
      if (reconcileSeats(room, live)) await ctx.storage.put(key, checkpoint(room));
    });
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === 'POST' && url.pathname === '/fixture') {
      return this.ctx.blockConcurrencyWhile(async () => {
        if (await this.ctx.storage.get(key)) return new Response('Fixture already started', { status: 409 });
        const room = fixtureRoom();
        await this.ctx.storage.put(key, checkpoint(room));
        return Response.json(battleState(room));
      });
    }
    return this.ctx.blockConcurrencyWhile(async () => {
      const saved = await this.ctx.storage.get(key);
      if (!saved) return new Response('Initialize fixture first', { status: 409 });
      const room = restore(saved);
      if (request.method === 'GET' && url.pathname === '/socket' &&
          request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
        const seat = url.searchParams.get('seat');
        if (!seats.includes(seat)) return new Response('Unknown fixture seat', { status: 400 });
        const connection = connect(room, seat);
        await this.ctx.storage.put(key, checkpoint(room));
        const { 0: client, 1: server } = new globalThis.WebSocketPair();
        this.ctx.acceptWebSocket(server);
        server.serializeAttachment(connection);
        server.send(JSON.stringify({ type: 'ready', ...connection, matchId: room.matchId }));
        return new Response(null, { status: 101, webSocket: client });
      }
      if (request.method === 'POST' && url.pathname === '/tick') {
        step(room);
        await this.ctx.storage.put(key, checkpoint(room));
        return Response.json(battleState(room));
      }
      if (request.method === 'GET' && url.pathname === '/state') return Response.json(battleState(room));
      return new Response('Unknown fixture route', { status: 404 });
    });
  }

  async webSocketMessage(socket, raw) {
    let message;
    if (typeof raw !== 'string' || raw.length > 256) {
      socket.send(JSON.stringify({ accepted: false, reason: 'invalid-fixture-input' }));
      return;
    }
    try { message = JSON.parse(raw); }
    catch { socket.send(JSON.stringify({ accepted: false, reason: 'invalid-fixture-input' })); return; }
    await this.ctx.blockConcurrencyWhile(async () => {
      const room = restore(await this.ctx.storage.get(key));
      const result = receive(room, socket.deserializeAttachment(), message);
      if (result.accepted) await this.ctx.storage.put(key, checkpoint(room));
      socket.send(JSON.stringify(result));
    });
  }

  async webSocketClose(socket) {
    await this.ctx.blockConcurrencyWhile(async () => {
      const saved = await this.ctx.storage.get(key);
      if (!saved) return;
      const room = restore(saved);
      if (disconnect(room, socket.deserializeAttachment())) await this.ctx.storage.put(key, checkpoint(room));
    });
  }
}

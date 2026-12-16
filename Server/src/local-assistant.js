import { createHash, randomBytes } from 'node:crypto';
import { clearInput, queueInput } from './match-engine.js';
import { movementDelta, resolveGridStep } from './movement-rules.js';

const JSON_TYPE = 'application/json; charset=utf-8';
const PREFIX = '/api/local-assistant/';
const INVITE_MS = 90000;
const MAX_CONTROL_MS = 130000;
const MAX_STALE_TICKS = 50, MAX_ITEM_STALE_TICKS = 24;
const MANUAL_WINDOW_TICKS = 8;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const actions = new Set(['up', 'down', 'left', 'right', 'place_orb', 'use_dart', 'wait']);
const hash = value => createHash('sha256').update(value).digest('hex');
const mint = () => randomBytes(32).toString('base64url');
const boardCells = cells => Array.from(cells, cell => cell.split(',').map(Number));

export function createLocalAssistantBridge({ enabled, now = Date.now }) {
  const invites = new Map(), controllers = new Map();
  // Keep bridge details out of match snapshots and out of saved room data.
  const roomSessions = new WeakMap();

  const preparing = room => room.assistantReadyRoom && room.phase === 'waiting';

  function partnerFor(owner) {
    const room = owner?.room;
    const partner = room?.players.get(room.aiPartner?.playerId);
    if (!enabled || owner?.isBot || !owner?.socket || owner.socket.readyState !== owner.socket.OPEN ||
        !room?.practice || room.mode !== 'team' || room.ruleSet !== 'classic' || room.training || room.ranked ||
        (!preparing(room) && (room.phase !== 'playing' || !room.matchId)) || room.players.get(owner.id) !== owner || !owner.team ||
        !partner?.isBot || partner.team !== owner.team) return null;
    return partner;
  }

  function cancel(room) {
    const session = room && roomSessions.get(room);
    if (!session) return;
    if (session.invite) invites.delete(session.invite);
    if (session.token) {
      controllers.delete(session.token);
      clearInput(session.partner);
      delete session.partner.assistantInputUntil;
      delete session.partner.assistantControlsInput;
    }
    roomSessions.delete(room);
  }

  function current(session) {
    return Boolean(session && now() < session.expiresAt && session.owner.socket === session.socket &&
      session.room.matchId === session.matchId && partnerFor(session.owner) === session.partner);
  }

  function prune(room) {
    const session = roomSessions.get(room);
    if (session && !current(session)) { cancel(room); return null; }
    return session ?? null;
  }

  function invite(owner) {
    const partner = partnerFor(owner);
    if (!partner) return { status: 'unavailable' };
    const room = owner.room;
    if (prune(room)?.token) return { status: 'connected' };
    cancel(room);
    const code = mint(), expiresAt = now() + INVITE_MS;
    const session = { room, matchId: room.matchId, owner, socket: owner.socket, partner,
      invite: hash(code), token: null, expiresAt, lastActionTick: -Infinity, lastReadAt: -Infinity, lastViewTick: -1 };
    if (preparing(room)) room.assistantInviteRequired = true;
    invites.set(session.invite, session);
    roomSessions.set(room, session);
    return { status: 'issued', code, expiresAt };
  }

  function status(room) {
    if (!enabled || !room.aiPartner) return undefined;
    const session = prune(room);
    return session?.token ? (room.tick < (session.partner.assistantInputUntil ?? 0) ? 'manual' : 'connected')
      : session ? 'pending' : preparing(room) && room.assistantInviteRequired ? 'expired' : 'bot';
  }

  function readiness(room) {
    if (!preparing(room)) return undefined;
    const ownerReady = Boolean(room.assistantOwnerReady);
    return { ownerReady, canStart: ownerReady && (!room.assistantInviteRequired || status(room) === 'connected') };
  }

  function begin(room, matchId) {
    const session = prune(room);
    if (!session?.token) return;
    session.matchId = matchId;
    session.expiresAt = now() + MAX_CONTROL_MS;
    session.lastViewTick = -1;
    session.lastReadAt = -Infinity;
  }

  function fallback(room) {
    cancel(room);
    if (preparing(room)) room.assistantInviteRequired = false;
  }

  function observe({ room, owner, partner }) {
    const players = [partner, owner, ...Array.from(room.players.values()).filter(p => p !== partner && p !== owner)];
    return {
      phase: room.phase, tick: room.tick, remainingTicks: Math.max(0, 1200 - room.tick),
      arena: { width: room.arena.width, height: room.arena.height },
      players: players.map((p, index) => ({
        role: index === 0 ? 'assistant' : index === 1 ? 'ally' : 'enemy',
        x: p.x, y: p.y, alive: p.alive, bubbleTicks: p.bubbleTicks, facing: p.facing,
        ...(index === 0 && { darts: p.darts, range: p.range, canPlaceOrb: p.activeOrbs < p.maxOrbs })
      })),
      solid: boardCells(room.solid), crates: boardCells(room.soft),
      items: Array.from(room.items.values(), ({x,y,type}) => ({x,y,type})),
      orbs: Array.from(room.orbs.values(), ({x,y,fuse,range,ownerId}) => ({
        x,y,fuse,range,owner: ownerId === partner.id ? 'assistant' : ownerId === owner.id ? 'ally' : 'enemy'
      })),
      waves: room.waves.map(({x,y,ttl}) => ({x,y,ttl}))
    };
  }

  function isLocal(req) {
    const host = `127.0.0.1:${req.socket.localPort}`;
    return enabled && req.socket.remoteAddress === '127.0.0.1' && req.headers.host === host &&
      (req.headers.origin === undefined || req.headers.origin === 'http://' + host) &&
      !['cross-site', 'same-site'].includes(req.headers['sec-fetch-site']);
  }

  function handle(req, res, pathname, respond) {
    if (!pathname.startsWith(PREFIX)) return false;
    const reply = (code, value) => respond(code, JSON.stringify(value), JSON_TYPE);
    const command = pathname.slice(PREFIX.length);
    if (!enabled || !['claim','state','action','release'].includes(command)) { reply(404, { error: 'not_found' }); return true; }
    if (!isLocal(req)) {
      reply(403, { error: 'local_only' }); return true;
    }
    const method = command === 'state' ? 'GET' : 'POST';
    if (req.method !== method) {
      res.setHeader('Allow', method); reply(405, { error: 'invalid_method' }); return true;
    }
    if (req.url !== pathname || (req.headers['content-length'] !== undefined && req.headers['content-length'] !== '0') || req.headers['transfer-encoding'] !== undefined) {
      reply(400, { error: 'unexpected_parameters' }); return true;
    }
    const bearer = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : '';
    const candidate = TOKEN.test(bearer) ? hash(bearer) : null;
    const session = candidate ? (command === 'claim' ? invites : controllers).get(candidate) : null;
    if (!current(session)) {
      if (session) cancel(session.room);
      reply(401, { error: 'invite_or_session_unavailable' }); return true;
    }
    if (command === 'claim') {
      invites.delete(session.invite);
      session.invite = null;
      const token = mint();
      session.token = hash(token);
      session.expiresAt = preparing(session.room) ? Infinity : now() + MAX_CONTROL_MS;
      clearInput(session.partner);
      session.partner.assistantControlsInput = true;
      controllers.set(session.token, session);
      reply(201, { token }); return true;
    }
    if (command === 'release') {
      cancel(session.room);
      reply(200, { released: true }); return true;
    }
    const { room, partner } = session;
    if (command === 'state') {
      const time = now();
      if (time < session.lastReadAt + 70) { reply(429, { error: 'wait_before_polling' }); return true; }
      session.lastReadAt = time;
      session.lastViewTick = room.tick;
      reply(200, observe(session)); return true;
    }

    if (room.phase !== 'playing') { reply(409, { error: 'match_not_started' }); return true; }
    const action = req.headers['x-arena-action'];
    const rawTick = req.headers['x-arena-tick'] ?? '';
    if (!actions.has(action) || !/^\d{1,4}$/.test(rawTick)) {
      reply(400, { error: 'invalid_action' }); return true;
    }
    const observedTick = Number(rawTick);
    const usesItem = action === 'place_orb' || action === 'use_dart';
    if (observedTick !== session.lastViewTick || room.tick - observedTick > (usesItem ? MAX_ITEM_STALE_TICKS : MAX_STALE_TICKS) ||
        observedTick <= session.lastActionTick || room.tick < session.lastActionTick + 2) {
      reply(409, { error: 'read_current_state_before_action' }); return true;
    }
    if (!partner.alive || partner.bubbleTicks > 0) { reply(409, { error: 'assistant_cannot_move' }); return true; }
    const delta = movementDelta(action);
    if (delta && resolveGridStep(room, partner.x, partner.y, delta).blocked) {
      reply(409, { error: 'destination_blocked' }); return true;
    }
    if ((action === 'place_orb' && (partner.activeOrbs >= partner.maxOrbs || room.orbs.has(`${partner.x},${partner.y}`))) ||
        (action === 'use_dart' && !partner.darts)) {
      reply(409, { error: 'item_unavailable' }); return true;
    }
    clearInput(partner);
    if (action !== 'wait') queueInput(partner, action);
    partner.assistantInputUntil = room.tick + MANUAL_WINDOW_TICKS;
    session.lastActionTick = room.tick;
    reply(202, { accepted: true, tick: room.tick });
    return true;
  }

  return { invite, cancel, status, handle, isLocal, readiness, begin, fallback };
}

import { insideArena } from './arena-geometry.js';
import { isOlderMovementSnapshot, moveAck, sameMovementMatch } from './movement-reconciliation.js';
import { DEFAULT_BINDINGS, keyLabel } from './controls.js';
import { ownPartyContributions } from './party-contributions.js';
import { BATTLE_ITEMS, canUseRescueNeedle, isPracticeItemMatch } from './practice-items.js';
const actions = new Set(['up','down','left','right','place_orb','use_dart','pass_star']);
function freezeTree(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freezeTree(child);
    Object.freeze(value);
  }
  return value;
}
const immutable = value => freezeTree(structuredClone(value));
const DIRECTION_DELTAS = Object.freeze({ up:[0,1], down:[0,-1], left:[-1,0], right:[1,0] });
const passEligible = player => player?.alive && player.bubbleTicks === 0 && player.connected !== false;
const count = value => Number.isFinite(value) ? Math.max(0, value) : 0;
function projectInventory(snapshot, me, canDart, canUseNeedle) {
  if (!me) return Object.freeze([]);
  const knownStat = value => Number.isInteger(value) && value >= 0 ? value : null;
  const speedLevel = knownStat(me.speedLevel) ?? (typeof me.dash === 'boolean' ? Number(me.dash) : null);
  const values = {
    orb: knownStat(me.maxOrbs), wave: knownStat(me.range), dash: speedLevel === null ? null : speedLevel + 1,
    pin: Number(me.pin === true), dart: knownStat(me.darts) ?? 0, needle: knownStat(me.rescueNeedles) ?? 0
  };
  const available = { use_dart: canDart, use_needle: canUseNeedle };
  const inventory = [];
  for (const { id, label, unit, icon, action = null } of BATTLE_ITEMS) {
    if (id === 'needle' && !isPracticeItemMatch(snapshot)) continue;
    if (snapshot.itemMode === false && (id === 'pin' || id === 'dart')) continue;
    inventory.push(Object.freeze({ id, label, icon, value: values[id], unit, action, canUse: available[action] ?? false }));
  }
  return Object.freeze(inventory);
}
/** Party points and mission progress are only projections of the server's actual counters. */
export function projectSeries(series,{playerId=null,playerTeam=null,phase=null,ruleSet='classic',itemMode=true,settings={}}={}) {
  if (!series) return null;
  const mission = series.mission || {}, missionNames = { rescues: '팀 구출', items: '팀 아이템', passes: '팀 패스' };
  const targets={rescues:2,items:5,passes:3};
  const missionKnown=mission.target===targets[mission.kind] && ['blue','pink'].every(team=>Number.isInteger(mission.progress?.[team]) && mission.progress[team]>=0 && mission.progress[team]<=mission.target);
  const missionLabel=(kind,target)=>`${missionNames[kind]} ${target}${kind==='items'?'개':'회'}`;
  const bindings={...DEFAULT_BINDINGS,...settings.bindings};
  const rescueHint = itemMode === false
    ? '버블 아군 바로 옆으로 이동해 구출하세요.'
    : `버블 아군 바로 옆으로 이동하거나 ${keyLabel(bindings.dart)} 다트로 구출하세요.`;
  const help={rescues:`${rescueHint} 팀의 실제 구출을 함께 세어요.`,items:'물폭탄으로 상자를 깨고 나온 아이템 위로 이동하세요. 팀이 주운 아이템을 함께 세어요.',passes:`별을 가진 채 아군을 바라보고 ${keyLabel(bindings.pass)} 패스를 누르세요. 아군에게 도착한 패스만 세어요.`};
  const kinds=['rescues',itemMode?'items':'rescues',['relay','harmony'].includes(ruleSet)?'passes':'rescues'];
  const outcome = series.complete ? series.outcome : null;
  const missionHelp=missionKnown ? help[mission.kind] : '서버에서 현재 협동 목표를 확인하고 있어요.';
  const nextStep=phase==='finished' ? series.complete ? '파티 전체 내 기여와 라운드 기록을 확인하고, 준비 버튼으로 새 3라운드 파티를 시작하세요.' : '이번 라운드 기록을 확인하고, 준비 버튼으로 다음 라운드를 이어가세요.' : missionKnown && mission.progress[playerTeam]===mission.target ? ruleSet==='classic' ? '이제 승리를 향해 아군을 지키며 끝까지 살아남으세요.' : '이제 라운드 승리를 향해 별을 우리 기지로 전달하세요.' : missionHelp;
  return immutable({ ...series, roundLabel: `${count(series.round)} / ${count(series.total)}라운드`,
    personal:ownPartyContributions(series,playerId),missionKnown,
    missionHelp,nextStep,
    roundPlan:kinds.map((kind,index)=>({round:index+1,mapId:series.mapCycle?.[index],missionLabel:missionLabel(kind,targets[kind])})),
    scoreText: `B ${count(series.points?.blue)} : ${count(series.points?.pink)} P`,
    missionLabel: missionKnown ? missionLabel(mission.kind,mission.target) : '협동 목표 확인 중',
    missionText: missionKnown ? `B ${mission.progress.blue}/${mission.target} · P ${mission.progress.pink}/${mission.target}` : '',
    outcomeText: outcome?.draw ? '파티 무승부!' : outcome?.winnerTeam ? `${outcome.winnerTeam === 'blue' ? '블루' : '핑크'} 팀 파티 승리!` : '' });
}
/** Informational ray projection of the public snapshot. Server input still carries only pass_star. */
export function projectPass(snapshot, me) {
  if (snapshot?.phase !== 'playing' || !['relay','harmony'].includes(snapshot.ruleSet) || snapshot.relay?.carrierId !== me?.id || !passEligible(me)) return null;
  const [dx,dy] = DIRECTION_DELTAS[me.facing] || DIRECTION_DELTAS.up;
  const solid=new Set(snapshot.solid || []),soft=new Set(snapshot.soft || []),orbs=new Set((snapshot.orbs || []).map(orb=>`${orb.x},${orb.y}`));
  const cells=[]; let target=null,obstacle=null,status='empty';
  for(let distance=1;distance<=7;distance++) {
    const x=me.x+dx*distance,y=me.y+dy*distance,cell=`${x},${y}`;
    const kind=!insideArena(snapshot,x,y) || solid.has(cell) ? 'wall' : soft.has(cell) ? 'crate' : orbs.has(cell) ? 'orb' : null;
    if(kind) { obstacle={x,y,kind}; status='blocked'; break; }
    cells.push({x,y});
    const recipient=(snapshot.players || []).find(player=>player.id!==me.id && passEligible(player) && player.x===x && player.y===y);
    if(recipient) { target={id:recipient.id,team:recipient.team,x,y}; status=recipient.team===me.team?'ally':'enemy'; break; }
  }
  return immutable({status:snapshot.relay.passCooldownTicks>0?'cooldown':status,outcome:status,from:{x:me.x,y:me.y},cells,target,obstacle});
}
function passHint(guide,settings) {
  if(!guide) return '';
  const descriptions={ally:'아군에게 패스 가능',enemy:'상대가 가로채요',empty:'앞에 수신자 없음',cooldown:'잠시 후 패스',blocked:guide.obstacle?.kind==='orb'?'물폭탄에 막혀요':guide.obstacle?.kind==='crate'?'상자에 막혀요':'벽에 막혀요'};
  return `${keyLabel(settings.bindings?.pass || DEFAULT_BINDINGS.pass)} 예상 패스 → ${descriptions[guide.status]}`;
}
/** Training descriptions derive from server progress; labels follow the player's actual bindings. */
export function projectTraining(training, settings = {}, relay = null, outcome = {}) {
  if (!training) return null;
  const bindings = { ...DEFAULT_BINDINGS, ...settings.bindings };
  const mode = training.mode === 'harmony' ? 'harmony' : 'classic';
  const label = mode === 'harmony' ? '하모니 패스 훈련' : '구조 훈련';
  const controls = {
    escape: `${keyLabel(bindings.bomb)} 물폭탄 → 안전칸`, item: `${keyLabel(bindings.bomb)} 물폭탄 → 아이템 습득`,
    rescue: '이동 → 아군 옆에서 구출', dart: `${keyLabel(bindings.dart)} 다트 → 아군 구출`,
    pass: `${keyLabel(bindings.pass)} 패스 → 표시된 아군`, intercept: `${keyLabel(bindings.pass)} 패스 → 상대 가로채기 확인`,
    charge_rescue: `이동 또는 ${keyLabel(bindings.dart)} 다트 → 구출 충전`, delivery: '우리 B 기지로 이동 → 충전 점수 전달',
    complete: `${label} 완료 · 실전으로 이어가세요.`
  };
  const failures = {
    self_bubble: '물 감옥에 갇혔어요. 파동을 피한 뒤 다시 시도하세요.', player_eliminated: '탈락했어요. 안전한 길을 살펴 다시 시작하세요.',
    star_dropped: '별을 떨어뜨렸어요. 별을 보유한 상태로 목표 행동을 해 보세요.',
    target_eliminated: training.stage === 'pass' || training.stage === 'intercept'
      ? '패스 대상이 탈락했어요. 물폭탄 대신 별을 패스해 보세요.'
      : '구출 시간이 지나 아군이 탈락했어요. 더 빨리 구출해 보세요.'
  };
  const failure = failures[training.failureReason] || '';
  const shortInstruction = controls[training.stage] || training.instruction || '';
  const value = mode === 'harmony' && training.status !== 'complete' ? 1 + Math.min(3, Number(relay?.charges?.total) || 0) : null;
  let achievement = null;
  if (mode === 'harmony' && training.status === 'complete') {
    const own=outcome.result?.scoreboard?.find(player=>player.id===outcome.me?.id) || outcome.me || {};
    const count=value=>Number.isFinite(value)?Math.max(0,value):0;
    const deliveredPoints=count(outcome.result?.relayScores?.[outcome.me?.team] ?? relay?.scores?.[outcome.me?.team]);
    const passes=count(own.passes),rescues=count(own.rescues),deliveries=count(own.deliveries);
    achievement=Object.freeze({deliveredPoints,passes,rescues,deliveries,text:`${training.completed || 0} / ${training.total || 4}단계 완료 · ${deliveredPoints}점 전달 · 패스 ${passes}회 · 구출 ${rescues}회 · 전달 ${deliveries}회`});
  }
  return Object.freeze({ mode, label, shortInstruction, failure, achievement,
    readingHint:training.status==='ready' ? '설명을 읽는 동안 3분 연습 시간은 멈춰요. 준비 대기는 최대 10분이에요.' : '',
    endHint:outcome.result?.reason==='training_idle_timeout' ? '준비 대기 시간이 지나 훈련을 마쳤어요. 다시 시작해 연습을 이어갈 수 있어요.' : '',
    instruction: [failure, training.instruction, shortInstruction].filter(Boolean).join(' '),
    progress: `${training.completed || 0} / ${training.total || 4}단계 완료`,
    complete: training.status === 'complete', continueRuleSet: mode === 'harmony' ? 'harmony' : null,
    deliveryValue:value,
    targetLabel: ({ pass:'패스', intercept:'상대', charge_rescue:'구출', delivery:'기지', escape:'안전칸' })[training.stage] || '목표'
  });
}
/** Pure display/command projection. It never creates browser or transport resources. */
export function projectArena(snapshot, { playerId = null, connection = 'disconnected', settings = {}, modalOpen = false, queueBusy = false, pendingReady = null } = {}) {
  const me = snapshot?.players?.find(player => player.id === playerId) || null;
  const canInput = connection === 'connected' && !modalOpen && snapshot?.phase === 'playing' && (!snapshot.training || snapshot.training.status === 'active') && Boolean(me?.alive) && !(me.bubbleTicks > 0) && me.connected !== false;
  const canDart = canInput && snapshot.itemMode !== false && me.darts > 0;
  const canUseNeedle = connection === 'connected' && !modalOpen && canUseRescueNeedle(snapshot, me);
  const relay = snapshot?.relay;
  const passGuide=settings.passGuide === false ? null : projectPass(snapshot,me);
  const series = projectSeries(snapshot?.series,{playerId,playerTeam:me?.team,phase:snapshot?.phase,ruleSet:snapshot?.ruleSet,itemMode:snapshot?.itemMode!==false,settings}), ready = snapshot?.rematch?.readyPlayerIds || [];
  const humans = (snapshot?.players || []).filter(player => !player.isBot), required = snapshot?.matchmaking?.requiredPlayers || snapshot?.rematch?.total || humans.length;
  const ownReady = pendingReady ?? ready.includes(playerId), disconnected = humans.filter(player => player.connected === false).length;
  const completeRoster = !snapshot?.matchmaking || humans.length === required && !disconnected;
  const canRematch = connection === 'connected' && !modalOpen && !queueBusy && snapshot?.phase === 'finished' && Boolean(me) && (ownReady || completeRoster);
  const countLabel = `준비 ${ready.length}/${required}명`;
  let message = `${countLabel} · 모두 준비하면 같은 방에서 다시 시작해요.`;
  if (ownReady) message = `${countLabel} · 나는 준비 완료. 다른 참가자를 기다리고 있어요.`;
  if (pendingReady !== null && pendingReady !== ready.includes(playerId)) {
    message = `${countLabel} · ${pendingReady ? '내 준비' : '준비 취소'}를 서버에서 확인 중이에요.`;
  }
  if (!completeRoster) message = `참가자가 이탈했어요. 원래 ${required}명이 모두 연결되어야 재대결할 수 있어요.`;
  if (disconnected) message = `${countLabel} · ${disconnected}명 연결 복귀 대기`;
  const rematch = Object.freeze({ ownReady, readyCount: ready.length, total: required, completeRoster,
    actionLabel: ownReady ? '준비 취소' : series ? series.complete ? '새 3라운드 파티 준비' : '다음 라운드 준비' : snapshot?.practice ? 'AI 연습 다시 하기' : '같은 방 재대결 준비',
    message });
  return Object.freeze({ snapshot, playerId, connection, settings, modalOpen, queueBusy, me,
    series, rematch,
    passGuide, passHint:passHint(passGuide,settings),
    canInput, canDart, canUseNeedle, inventory: projectInventory(snapshot, me, canDart, canUseNeedle),
    canPass: canInput && relay?.carrierId === playerId && !(relay.passCooldownTicks > 0),
    canRematch,
    canRetryPractice: connection === 'connected' && !modalOpen && !queueBusy &&
      snapshot?.practice === true && snapshot.phase === 'playing' && snapshot.ruleSet === 'classic' &&
      !snapshot.training && !snapshot.dailyCourse && snapshot.seriesMode !== 'party3' && !snapshot.series &&
      me?.alive === false && me.connected !== false,
    canTrainingReady: connection === 'connected' && !modalOpen && snapshot?.phase === 'playing' && snapshot.training?.status === 'ready',
    training: projectTraining(snapshot?.training, settings, relay, {me,result:snapshot?.result}),
    isRelay: ['relay','harmony'].includes(snapshot?.ruleSet),
    relay: relay ? Object.freeze({ ...relay, deliveryValue: snapshot.ruleSet === 'harmony' ? 1 + Math.min(3, Number(relay.charges?.total) || 0) : 1 }) : null
  });
}
export function createArenaViewModel({ transport = { send: () => false } } = {}) {
  let snapshot = null, context = immutable({ playerId:null, connection:'disconnected', settings:{}, modalOpen:false });
  let view = projectArena(snapshot, context);
  let moveSeq = null, snapshotOwner = null;
  const listeners = new Set();
  function publish() { view = projectArena(snapshot, context); for (const listener of [...listeners]) listener(view); }
  function send(message) { return transport.send(message) !== false; }
  function canReceive(value) {
    return snapshotOwner!==context.playerId || !isOlderMovementSnapshot(snapshot,value,context.playerId);
  }
  function sendDirection(action, phase) {
    const message = {type:'input',action,...(phase ? {phase} : {})};
    const ack = moveAck(snapshot,view.me);
    // Older servers don't declare the feature. On reconnect the first
    // authoritative state supplies the previous connection's watermark.
    if (ack === null) {
      moveSeq = null;
      return send(message);
    }
    const next = Math.max(ack, moveSeq ?? 0) + 1;
    if (!Number.isSafeInteger(next) || !send({...message,matchId:snapshot.matchId,moveSeq:next})) return false;
    moveSeq = next;
    return true;
  }
  return Object.freeze({
    get snapshot() { return snapshot; }, get view() { return view; },
    get moveSeq() { return moveSeq; },
    canReceive,
    canRepeatTouch(direction, reversing = false) {
      if (!view.canInput || !Object.hasOwn(DIRECTION_DELTAS, direction)) return false;
      const { me } = view;
      // Only the first pulse after a reversal can overlap a superseded direction
      // as well as its own first step. A stalled link never accumulates repeats.
      const pending = moveSeq == null ? 0 : moveSeq - me.moveAck;
      if (pending > 1) return reversing && pending === 2;
      // With just the held step in flight, wait if that step would reach
      // the edge. Its receipt can reopen the path if the step was refused.
      // Explicit presses still set facing even when already at the edge.
      const [dx, dy] = DIRECTION_DELTAS[direction];
      const distance = pending === 1 ? 2 : 1;
      return insideArena(snapshot, me.x + distance * dx, me.y + distance * dy);
    },
    receive(value, { takeOwnership = false } = {}) {
      if (!canReceive(value)) return false;
      const sameMatch = sameMovementMatch(snapshot,value);
      if (!sameMatch) moveSeq = null;
      const changed = !sameMatch || value?.phase !== 'finished';
      const confirmed = context.pendingReady === (value?.rematch?.readyPlayerIds || []).includes(context.playerId);
      if (context.pendingReady != null && (changed || confirmed)) context = immutable({ ...context, pendingReady: null });
      // Socket JSON is parsed exclusively for this receiver. Other callers
      // retain ownership of their object and always get a detached snapshot.
      snapshot = takeOwnership ? freezeTree(value) : immutable(value);
      snapshotOwner = context.playerId;
      publish();
      return true;
    },
    configure(patch) {
      const next = { ...context, ...patch };
      // Detaching a participant revokes their vote on the server. A new
      // connection cannot acknowledge an outstanding vote from the old one.
      if (next.connection !== context.connection || next.playerId !== context.playerId) next.pendingReady = null;
      if (next.playerId !== context.playerId) moveSeq = null;
      context = immutable(next);
      publish();
    },
    subscribe(listener) { listeners.add(listener); listener(view); return () => listeners.delete(listener); },
    input(action, phase) {
      if (Object.hasOwn(DIRECTION_DELTAS, action)) {
        if (!view.canInput || (phase !== undefined && phase !== 'repeat' && phase !== 'release')) return false;
        return sendDirection(action,phase);
      }
      if (phase !== undefined) return false;
      if (action === 'use_needle') return view.canUseNeedle && send({type:'input',action});
      if (!actions.has(action) || !view.canInput || action === 'pass_star' && !view.canPass || action === 'use_dart' && !view.canDart) return false;
      return send({type:'input',action});
    },
    trainingReady() { return view.canTrainingReady && send({type:'training_ready'}); },
    rematch(ready = !view.rematch.ownReady) {
      if (!view.canRematch || typeof ready !== 'boolean' || ready && !view.rematch.completeRoster) return false;
      const accepted = send({type:'rematch',ready,...(snapshot.matchId ? {matchId:snapshot.matchId} : {})});
      if (accepted) { context=immutable({...context,pendingReady:ready}); publish(); }
      return accepted;
    },
    reset() { snapshot=null; snapshotOwner=null; moveSeq=null; context=immutable({...context,playerId:null,connection:'disconnected',pendingReady:null,queueBusy:false}); publish(); },
    dispose() { listeners.clear(); }
  });
}

"""Local-only Pop Pop Arena practice controller, one invited match per run.

Reads a short-lived match bearer from stdin; never prints or persists it.
No direct edits to game state; all inputs use the authoritative match API.
"""
from collections import deque
from http.client import HTTPConnection
import argparse
import json
import math
import re
import sys
import time

GRID={'up':(0,1),'down':(0,-1),'right':(1,0),'left':(-1,0)}
MOVE_TICKS=2
CADENCE=.215
TOKEN=re.compile(r'[A-Za-z0-9_-]{43}',re.ASCII)
pos=lambda p:(p['x'],p['y'])
dist=lambda a,b:abs(a[0]-b[0])+abs(a[1]-b[1])

def forecast(state, extra=None):
    solid=set(map(tuple,state['solid']))
    soft=set(map(tuple,state['crates']))
    width,height=state['arena']['width'],state['arena']['height']
    orbs=state['orbs']+([extra] if extra else [])
    pending={pos(o):o for o in orbs}
    damage={}
    extra_trace=set()
    def explode(orb,fuse):
        cell=pos(orb)
        if pending.pop(cell,None) is None:return
        def mark(c):
            if orb is extra:extra_trace.add(c)
            if orb['owner']!='assistant':
                damage.setdefault(c,[]).append((fuse,fuse+3))
        mark(cell)
        dx0,dy0=cell
        for dx,dy in GRID.values():
            for step in range(1,min(7,orb['range'])+1):
                target=(dx0+step*dx,dy0+step*dy)
                if not (0<=target[0]<width and 0<=target[1]<height) or target in solid:break
                if target in soft:
                    soft.remove(target);mark(target);break
                if target in pending:explode(pending[target],fuse)
                mark(target)
    for o in sorted(orbs,key=lambda o:o['fuse']):
        explode(o,o['fuse'])
    # Existing projected waves do not report owner. Treat them as unsafe.
    for w in state['waves']:
        if w['ttl']>0:damage.setdefault(pos(w),[]).append((0,w['ttl']))
    return damage,extra_trace

def safe(damage,cell,start,horizon=2):
    return not any(a<=start+horizon and b>=start for a,b in damage.get(cell,()))

def plan(state,last=None):
    if state['phase']!='playing':return None
    me=next(p for p in state['players'] if p['role']=='assistant')
    if not me['alive'] or me['bubbleTicks']>0:return None
    start=pos(me)
    ally=next((p for p in state['players'] if p['role']=='ally' and p['alive']),None)
    rivals=[p for p in state['players'] if p['role']=='enemy' and p['alive']]
    solid={tuple(c) for c in state['solid']}
    soft={tuple(c) for c in state['crates']}
    blocked=solid|soft|{pos(o) for o in state['orbs']}
    width,height=state['arena']['width'],state['arena']['height']
    damage,_=forecast(state)
    flee=not safe(damage,start,0,8)
    rescue=bool(ally and ally['bubbleTicks']>0)
    items={pos(i) for i in state['items']}
    def walkable(c):
        return 0<=c[0]<width and 0<=c[1]<height and c not in blocked
    def around(c):
        for key,delta in GRID.items():
            n=(c[0]+delta[0],c[1]+delta[1])
            if walkable(n):yield key,n
    def arrival(c,first,t):
        if not safe(damage,c,t,2):return False
        # If the cell needs evacuation, retain a continuation.
        if safe(damage,c,t,5):return True
        return any(n!=start and safe(damage,n,t+MOVE_TICKS,3) for _,n in around(c))
    def dist_to_rivals(c):
        return min((dist(c,pos(p)) for p in rivals),default=3)
    def search_goal(c,depth):
        if rescue:
            # Water prison only lasts a few ticks; do not take detours for a lost rescue.
            return 700-11*depth if dist(c,pos(ally))<=1 and depth*MOVE_TICKS<ally['bubbleTicks'] else 140-11*dist(c,pos(ally))-2*depth
        if flee:
            earliest=min((a for a,b in damage.get(c,()) if b>=depth*MOVE_TICKS),default=20)
            return min(earliest,18)*6-6*depth+min(dist_to_rivals(c),5)
        follow=dist(c,pos(ally)) if ally else 0
        rival=dist_to_rivals(c)
        return (30 if c in items else 0) - 5*abs(rival-3) - (4*max(follow-2,0) if ally else 0) - 2.5*depth
    options=[]
    for first,node in around(start):
        if not arrival(node,first,2):continue
        q=deque([(node,1)]);seen={start,node};top=-math.inf
        while q:
            c,depth=q.popleft()
            top=max(top,search_goal(c,depth))
            if depth>=8:continue
            for _,n in around(c):
                if n in seen or not arrival(n,first,(depth+1)*MOVE_TICKS):continue
                seen.add(n);q.append((n,depth+1))
        tie=-3 if node==last else 0
        options.append((top+tie,first,node))
    if options and (flee or rescue):
        return max(options,key=lambda o:o[0])[1]
    if me['canPlaceOrb'] and start not in blocked and safe(damage,start,0,8) and options:
        extra=dict(x=start[0],y=start[1],fuse=20,range=me['range'],owner='assistant')
        next_damage,blast=forecast(state,extra)
        targets=({pos(p) for p in rivals}|soft)&blast
        ally_risk=bool(ally and pos(ally) in blast)
        escape=any(c not in blast and safe(next_damage,c,4,8) for _,n in around(start) for _,c in around(n))
        if targets and not ally_risk and escape:
            return 'place_orb'
    return max(options,key=lambda o:o[0])[1] if options else None

class MatchLink:
    def __init__(self,port,secret):
        if not 1024<=port<=65535 or not TOKEN.fullmatch(secret):raise ValueError('Bad match endpoint or credential')
        self.conn=HTTPConnection('127.0.0.1',port,timeout=2.5)
        self.secret=secret
    def call(self,route,**headers):
        self.conn.request('GET' if route=='state' else 'POST','/api/local-assistant/'+route,
                          headers={'Authorization':'Bearer '+self.secret,**headers})
        r=self.conn.getresponse()
        return r.status,json.loads(r.read())
    def close(self):self.conn.close()

def run(port,secret,*,claim=False,max_seconds=140):
    link=MatchLink(port,secret)
    try:
        if claim:
            status,result=link.call('claim')
            if status!=201:
                print(json.dumps({'connection':'not_granted','status':status}),flush=True);return 1
            link.secret=result['token']
        print(json.dumps({'connection':'ready','mode':'dot_tactics'}),flush=True)
        started=False
        waiting_limit=time.monotonic()+90
        end=waiting_limit
        prev=None
        previous_cell=None
        last_tick=-999
        accepted=moves=steps=0
        first_move=None
        started_at=None
        reason='time_limit'
        while time.monotonic()<end:
            before=time.monotonic()
            status,s=link.call('state')
            if status in (401,403,404):reason='match_or_access_ended';break
            if status==429:
                time.sleep(.24);continue
            if status!=200:reason='state_unavailable';break
            if s['phase']=='waiting':
                time.sleep(.30);continue
            if s['phase']!='playing':reason='round_over';break
            if not started:
                started=True;started_at=time.monotonic();end=started_at+max_seconds
                print(json.dumps({'match':'playing','mode':'dot_tactics'}),flush=True)
            me=next(p for p in s['players'] if p['role']=='assistant')
            here=pos(me)
            if not me['alive']:reason='eliminated';break
            if prev is not None and prev!=here:
                steps+=1
                if first_move is None:first_move=s['tick']
                previous_cell=prev
            prev=here
            if s['tick']>=last_tick+2:
                action=plan(s,previous_cell)
                if action:
                    status,result=link.call('action',**{'X-Arena-Tick':str(s['tick']),'X-Arena-Action':action})
                    if status==202:
                        accepted+=1;moves+=int(action in GRID);last_tick=result['tick']
                    elif status in (401,403,404):reason='match_or_access_ended';break
            time.sleep(max(0,CADENCE-(time.monotonic()-before)))
        print(json.dumps({'acceptedActions':accepted,'moveCommands':moves,'observedSteps':steps,
                          'firstMovementTick':first_move,'elapsedPlaying':round(time.monotonic()-started_at,2) if started else 0,
                          'stop':reason}),flush=True)
        return 0
    finally:
        # If privilege already expired/was revoked this is a no-op. No account or OS changes.
        try:link.call('release')
        except (OSError,ValueError):pass
        link.close()

if __name__=='__main__':
    box=argparse.ArgumentParser()
    box.add_argument('--port',type=int,default=18985)
    box.add_argument('--claim',action='store_true',help='stdin provides the one-use invitation rather than a claimed bearer')
    box.add_argument('--seconds',type=int,default=130)
    args=box.parse_args()
    if not 1<=args.seconds<=130:box.error('duration out of range')
    try:sys.exit(run(args.port,sys.stdin.readline().strip(),claim=args.claim,max_seconds=args.seconds))
    except (OSError,ValueError) as e:
        print(json.dumps({'connection':'closed','reason':type(e).__name__}),flush=True)
        sys.exit(2)

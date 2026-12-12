# 실시간 대전 프로토콜

## 연결 및 인증

브라우저와 Unity WebGL 클라이언트는 같은 WebSocket 서버에 연결한다. 운영 환경에서는 `wss://`를 사용한다. 브라우저 회원 로그인 또는 Unity 익명 로그인의 JWT를 `join.accessToken`으로 보내면 서버가 `/auth/v1/user`에서 검증한다. `ALLOW_DEV_GUESTS=true`는 로컬 개발용이며 공개 서버에서는 `false`로 둔다.

서비스 역할 키는 서버 환경변수에만 설정한다. 브라우저와 Unity에는 공개 anon 키만 제공한다. 서버는 인증된 참가자의 프로필과 랭크 대상 클래식 경기 결과를 저장한다. 하모니·릴레이·훈련·연습·친구+AI·3라운드 파티는 저장하지 않는다. 회원 DB를 설치하거나 갱신할 때는 정식 마이그레이션을 포함한 [통합 설치 SQL](../../Supabase/setup.sql)을 적용한다.

브라우저 회원 세션은 이메일 가입·로그인 후 갱신하며, 경기 복귀 정보는 같은 탭의 세션 저장소에 보관한다. 인증된 사용자의 프로필 저장이 실패하면 `profile_unavailable` 오류로 입장을 거부한다.

## 클라이언트 → 서버

```json
{ "type": "join", "roomId": "team-123", "mode": "team", "itemMode": true, "name": "Momo", "accessToken": "<Supabase JWT>", "characterId": "momo", "skinId": "classic", "mapId": "garden", "reconnect": true }
{ "type": "input", "action": "up" }
{ "type": "input", "action": "place_orb" }
{ "type": "input", "action": "use_dart" }
{ "type": "input", "action": "use_needle" }
{ "type": "input", "action": "pass_star" }
```

- `quickDuel: true`로 빠른 1대1에 입장할 때는 `roomId`를 생략한다. 서버가 맵·아이템 설정이 같은 대기방을 선정하거나 새 방을 만든다. `joined`와 `state`가 배정된 `roomId`와 `quickDuel: true`를 돌려준다. 재접속에는 이 방 ID와 기존 복귀 토큰을 사용한다.
- `mode`: `team`은 4대4, 생략하거나 `duel`이면 1대1이다.
- `characterId`: `momo`, `nori`, `bibi`, `toto`. `skinId`: `classic`, `sunset`, `mint`, `astronaut`, `bee`, `raincoat`, `tabby`, `tuxedo`, `cat`. `orbSkinId`: `bubble`, `star`, `duck`, `lantern`, `nautilus`, `saturn`, `camera`. 생략 시 `momo`, `classic`, `bubble`. 외형만 다르고 시작 능력치는 같다. 검증한 오브 외형은 설치 시 오브에 복사하고 복귀·재대결에서도 보존한다.
- `practiceItemId`: `orb`, `wave`, `dash`, `pin`, `dart`, `needle` 중 하나. 장착 해제 시 필드를 생략한다. 아이템을 켠 단독 AI 연습에서만 받으며 단계별 훈련·일반 입장·잘못된 ID는 `invalid_selection`, 등급 대기열의 추가 필드는 `invalid_queue`다. 서버는 라운드 시작 시 사람에게만 적용한다. 재접속 시에는 남은 수량을 보존한다.
- `mapId`: `garden`, `lagoon`, `candy`, `harbor`, `festival`, `canal`. 첫 참가자가 정하며 기본값은 `garden`. 기존 방과 다른 값을 명시하면 `map_mismatch`, 알 수 없는 선택이면 `invalid_selection`이다. 브라우저와 서버는 `public/map-catalog.js`의 같은 배치를 사용한다.
- `itemMode`: boolean. 새 방의 기본값은 `true`. 기존 방에서는 생략 시 그 방의 설정을 따르고, 명시한 값이 다르면 `item_mode_mismatch`다. 문자열 등은 `invalid_join`이다.
- `ruleSet`: `classic|relay|harmony`. 새 방의 기본값은 `classic`, 기존 방에서 생략하면 그 방의 규칙을 따른다. `relay`와 `harmony`는 team 전용 비랭크다. 기존 방과 다르면 `rule_set_mismatch`, 알 수 없는 값은 `invalid_rule_set`, duel의 협동 규칙은 `invalid_rule_mode`다.
- `practice`: 생략/`false`는 일반 대전, `true`는 사람 1명+AI 7명의 비랭크 팀 연습이다. boolean 이외 값은 `invalid_join`이다. 아래 격리 규칙을 따른다.
- `humanSlots`: team의 사람 정원 `2|4|6|8`. 생략하면 기존 방 설정 또는 새 방8명, duel은2명이다. 잘못된 값은 `invalid_human_slots`, 기존 방과 다르면 `human_slots_mismatch`. 예약된 사람도 정원에 포함한다. 2/4/6명 방은 AI로 나머지를 채우는 비랭크4대4이며 인증을 그대로 요구한다.
- `teamPreference`: 친구+AI 방에서만 `auto|blue|pink`를 선택한다. 팀4명 상한을 넘으면 `team_full`, 잘못된 선택이나 일반8인방의 팀 지정은 `invalid_team_preference`. 개인 팀 선호는 초대 링크에 넣지 않는다.
- `training`: boolean. `true`는 `practice:true`에서만 허용하며 일반방 요청은 `invalid_training`이다. 아래 단계별 훈련 계약을 따른다.
- `trainingMode`: `classic|harmony`. `practice:true`와 `training:true`를 모두 지정한 개인 훈련에서만 허용한다. 생략 시 기본 훈련 `classic`이며 다른 값이나 일반방·일반 연습방의 지정은 인증 전에 `invalid_training_mode`로 거부한다.
- `reconnect`: boolean. `true`이면 아래 연결 복구 프로토콜을 사용한다. 생략/`false`인 Unity·구형 클라이언트는 기존 연결 종료 시 즉시 이탈 동작을 유지한다.
- `use_needle`은 연습 아이템으로 받은 비상 바늘을 사용한다. 서버는 소유자가 살아 있고 물방울에 갇혀 있을 때 한 개를 소모해 탈출시킨다. 남은 수량은 `state.players[].rescueNeedles`다.
- `input.action`: `up`, `down`, `left`, `right`, `place_orb`, `use_dart`, `use_needle`, `pass_star`. 이동·설치·다트·패스 요청을 분리해 같은 틱에 처리한다. 서버가 입력 빈도와 충돌·피해·패스 대상을 판정한다. 클라이언트가 보내는 점수·충전·수신자 지정은 권한이 없다.
- 이동 키를 처음 누르면 `{"type":"input","action":"right"}`를 보낸다. 서버는 다음 이동 가능 틱까지 이 한 걸음을 보존한다. 연속 이동에서 같은 키를 누르고 있으면 `"phase":"repeat"`를 덧붙이고, 손을 떼면 `"phase":"release"`로 해당 방향의 대기 중인 반복만 취소한다. 다른 방향을 계속 누르고 있으면 브라우저가 그 방향의 반복을 즉시 보낸다. 한 칸 이동 모드와 기존 클라이언트는 `phase`를 생략한다.
- 소켓 하나는 한 번만 입장할 수 있다. 같은 방의 중복 사용자, 정원 초과, 이미 시작한 방의 입장을 거부한다.

### 이동 입력 순번과 서버 판정

진행 중인 경기에서 내 `state.players[]` 항목에 `moveAck`가 있으면 브라우저는 방향 입력에 현재 `matchId`와 순번을 붙인다. 첫 번호는 1이며 누름·반복·해제마다 증가한다. 아이템 사용과 물폭탄 설치에는 붙이지 않는다. 기존 무번호 클라이언트와 이전 서버도 동작한다.

```json
{"type":"input","matchId":"m","moveSeq":1,"action":"right"}
{"type":"input","matchId":"m","moveSeq":2,"action":"right","phase":"repeat"}
{"type":"input","matchId":"m","moveSeq":3,"action":"right","phase":"release"}
```

서버는 현재 경기의 양의 안전 정수 순번만 받아들인다. 중복·역순·다른 경기의 명령은 무시한다. 첫 걸음과 반복은 각각 한 자리만 쓰며 같은 방향의 반복을 합친다. 위 세 명령이 한 틱 안에 도착하면 해제는 반복만 취소한다. 첫 걸음이 이동 대기 중이면 `moveAck`는 0이고, 이동하거나 벽에 막혀 처리가 끝나면 3이다.

`moveAck`는 그 번호까지 처리가 끝났음을 뜻한다. 실제 이동 성공 여부는 반드시 함께 받은 좌표로 확인한다. 미처리 입력이 있으면 브라우저는 새 좌표 기준으로 남은 이동을 다시 예측한다. 그 과정에서 서버로 입력을 재전송하지 않는다. 다른 방향 입력의 판정이 밀려 교차점을 모르면 해당 지점이 정해질 때까지 후속 이동을 보류한다. 같은 경기 재접속은 서버 번호를 이어받고 새 경기는 0에서 시작한다.

경기장 외곽에서 직각으로 꺾을 때는 이전 방향 전환까지 판정됐고 남은 반복 입력이 모두 맵 바깥을 향하면 교차점을 알 수 있다. 이때는 외곽 칸에 도착한 뒤 반복 입력의 확인을 더 기다리지 않고 새 방향을 예측한다. 도중에 사라질 수 있는 상자·수문·물폭탄에는 이 규칙을 적용하지 않는다. 입력 순번과 서버 판정은 그대로 유지한다.

## 서버 → 클라이언트

```json
{ "type": "joined", "playerId": "uuid", "roomId": "team-123" }
{ "type": "state", "roomId": "team-123", "mode": "team", "arena": { "width": 15, "height": 13 }, "mapId": "garden", "itemMode": true, "phase": "waiting", "tick": 0, "remaining": 1200, "players": [{ "id": "uuid", "name": "Momo", "team": "blue", "characterId": "momo", "skinId": "classic", "x": 1, "y": 1, "alive": true, "bubbleTicks": 0, "maxOrbs": 1, "range": 3, "dash": false, "pin": false, "speedLevel": 0, "moveCooldownTicks": 2, "darts": 0, "facing": "up", "score": 0 }], "soft": [], "items": [], "orbs": [], "waves": [], "dartEffects": [], "result": null }
{ "type": "error", "code": "unauthorized" }
```

서버는 초당 10틱으로 동작한다. `phase`는 `waiting`, `playing`, `finished`다. `remaining`은 남은 틱 수다. `soft`는 `"x,y"` 배열, `items`는 `{x,y,type}` 배열이다. `playerId`는 해당 입장의 ID다. `dartEffects`는 `{x,y,dx,dy,length,ttl}` 배열이며 발사 위치·방향·실제 사거리·남은 표시 틱을 제공한다. 좌표의 위쪽은 y 증가 방향이다.

`state.solid`는 현재 충돌 벽의 `"x,y"` 배열이다. Harbor의 `mapFeatures`는 `{type:'tidegates',cycleTicks:200,warningTicks:20,phase,nextChangeTick,gates}`이며 gate는 `{id,cells,closed,closing,pending}`다. 100틱마다 교대하고20틱 전 예고한다. 사람·봇·물감옥·오브가 있는 칸은 빈 상태까지 닫힘을 미룬다. 닫힐 때 아이템을 제거하며 이동·봇 경로·폭발·다트·패스가 같은 solid를 사용한다. 다른 맵은 `mapFeatures:null`이다.

`state.arena`는 서버가 선택한 `{width,height}`다. team 모드는 `canal`에서 21×13, 다른 맵에서 15×13이다. duel과 단계별 훈련은 13×11이다. 서버는 재경기와 파티의 다음 라운드를 시작할 때 해당 맵에 맞게 크기와 출발점을 다시 정한다. 구형 스냅샷에서 arena가 없거나 지원하지 않는 조합이면 13×11로 해석한다. 브라우저와 서버는 `public/arena-geometry.js`를 공유한다.

큰 맵의 팀 출발점은 blue x1/pink x13, 각 팀 y1·4·8·11이다. 릴레이/하모니 중앙은(7,6), 기지는(1,6)/(13,6), Harbor 수문 A는(5,6)/(9,6), B는(7,4)/(7,8)이다. 작은 맵 좌표는 기존 값을 유지한다. Unity 소스도 arena와 solid를 받아 온라인 지형을 맞추며 실제 Unity 빌드 검증은 별도다.

### 패스와 하모니 추가 계약

`ruleSet:'harmony'`는 team 전용 비랭크이며 relay와 동일한 인증·정원·복귀 계약을 따른다. 제한120초·탈락 후5초 복귀, 목표7점이다. 릴레이는 기존 목표3점과 전달1점을 유지한다. 별을 가진 플레이어가 `pass_star`를 보내면 현재 facing 방향 최대7칸의 첫 생존·연결·비버블 플레이어에게 전달한다. 벽·상자·오브에 막히고 유효 수신자가 없으면 소유권을 유지한다. 성공 패스 후10틱 대기한다.

`state.relay.charges`는 `{passes,rescue,total}`이며 서로 다른 아군 수신자 최대2회와 현재 보유 팀의 실제 구출1회를 누적한다. 하모니 전달 가치는 `1+total`(최대4), 상대 가로채기·드롭·전달 후 초기화된다. 클라이언트가 직접 증가시킬 수 없다. `relay.passCooldownTicks`는 다음 패스까지 남은 틱, `relay.passEffects`는 `{fromId,toId,team,interception,x,y,dx,dy,length,ttl}`의 짧은 표현 정보다. 일반 릴레이는 패스로 득점 보너스를 얻지 않는다.

`players[]`와 결과 scoreboard에는 `passes`, `interceptions`, `deliveries`, `rescues`를 제공한다. 하모니 결과의 `reason`은 `harmony_goal|harmony_time|forfeit`, 릴레이는 `relay_goal|relay_time|forfeit`이며 둘 다 `relayScores`를 사용한다. `ruleSet`으로 UI 명칭과 목표를 구분한다. 하모니·릴레이·훈련·연습·친구+AI는 공통 `ranked-policy`가 데모 랭킹과 결과 Outbox/직접 저장 경계에서 모두 제외한다.

인증·프로필 어댑터는 주입 가능한 fetch와 기본5초 제한을 사용한다. 유효하지 않은 토큰과 인증 서비스 장애를 구분하고, 원격 응답 본문·URL·키를 오류에 넣지 않는다. 이 인터페이스는 테스트 가능한 어댑터 계약이며 별도 프로세스 IPC는 아니다.

일반 8인 클래식 팀전은 `blue`와 `pink`에 번갈아 배정하고 8명이 연결되면 시작한다. 친구+AI 방은 설정한 사람 정원이 모두 연결되면 봇으로 나머지를 채운다. 한 팀의 생존자가 없어지거나 120초가 지나면 생존자 수로 승패를 정하며 동률은 무승부다. 복귀를 요청하지 않은 참가자와 명시적으로 나가거나 복귀 유예가 만료된 참가자는 경기에서 제외하지만 처음 참가자 명단은 결과 집계에 남긴다. 유예 중 캐릭터는 그대로 남아 피격·탈락 판정을 받는다.

결과는 `draw: true`, 팀전의 `winnerTeam`, 또는 1대1의 `winnerId`를 포함한다. `result.scoreboard`는 `{id,name,team,score,rescues,deliveries,passes,interceptions}`의 점수 내림차순 배열이다. 1대1에는 `team`이 없다. 결과 카드로 내보낼 때는 브라우저가 자신의 최종 행과 검증된 외형만 별도 허용 목록으로 투영하며 이름·계정 ID·토큰·다른 사람 정보는 제외한다.

### 결과 저장 상태

`state.resultSaving`은 대기·진행 중에는 `null`이며 완료 경기에서는 다음 객체를 제공한다. 클라이언트는 `resultSaving.matchId`가 현재 `state.matchId`와 일치할 때만 사용한다.

```json
{ "matchId": "<completed match UUID>", "status": "retrying", "attempts": 1 }
```

| status | 의미 |
| --- | --- |
| `saving` | 운영 클래식 결과를 큐에 접수하거나 전송 중 |
| `retrying` | 일시 저장 오류 뒤 서버가 재전송을 기다리거나 시도함 |
| `saved` | Supabase `record_match`의 성공 응답을 확인함 |
| `failed` | 자동 재시도하지 않는 오류 또는 큐 접수 실패. 저장 성공을 뜻하지 않음 |
| `demo` | 개발 서버 메모리의 임시 랭킹에만 반영됨 |
| `unranked` | 연습·기본/하모니 훈련·친구+AI·릴레이·하모니 경기로 계정 전적과 랭킹에 저장하지 않음 |

서버는 저장 상태가 바뀌면 종료된 방에도 새 `state`를 방송한다. 같은 참가자의 복귀에서도 현재 상태를 받는다. 완료 결과의 비동기 콜백은 경기 ID와 finished 상태를 확인하며 이전 라운드의 성공/실패를 새 라운드에 적용하지 않는다. 재대결 준비 시 저장 표시를 초기화하지만 이전 결과 전송은 독립적으로 계속한다.

브라우저는 점수판에 저장 상태를 표시하고 `saved` 또는 `demo`를 받은 경기마다 한 번 랭킹을 새로 읽는다. 종료 phase나 랭킹 조회 성공만으로 현재 경기 저장을 추정하지 않는다. 필드가 없거나 상태가 알려지지 않았거나 경기 ID가 다르면 저장 여부를 확인하지 못했다고 표시한다. `attempts`는 진단용 숫자이며 플레이어에게 기술적인 재시도 횟수를 안내하지 않는다. 클라이언트가 결과를 쓰거나 임의로 재전송하는 메시지는 없다.

운영 서버는 정규화된 완료 결과를 파일에 기록한 뒤 같은 `matchId`/payload로 전송한다. 기존 RPC의 트랜잭션과 중복 집계 방지가 응답 유실 뒤 재시도에도 적용된다. 파일에는 원본 room/player·소켓·JWT·복귀 토큰·키·헤더·오류 응답 본문을 포함하지 않는다. `RESULT_OUTBOX_DIR`의 영속 디스크를 유지한 재시작은 미전송 완료 결과만 복구하며 진행 중 경기는 복원하지 않는다.

## 아이템과 구조

아이템전에서만 파괴 블록의 드롭과 습득·사용이 가능하다. `orb`는 동시 설치 수를 최대 5까지, `wave`는 4방향 파동 길이를 최대 7까지 늘린다. `dash`는 한 칸 이동 간격을 2틱에서 1틱으로 줄인다. `pin`은 다음 피격 한 번을 막는다. `dart`는 최대 3발을 보유한다.

`use_dart`는 마지막 이동 방향으로 최대 7칸 발사한다. 벽과 파괴 블록에 막히며 첫 물폭탄을 점화하거나, 버블 아군을 구출하거나, 버블 적을 탈락시킨다. 탄약이 없거나 버블·탈락 상태이면 발사할 수 없다.

팀원은 버블 아군의 같은 칸이나 상하좌우 인접 칸으로 이동해 구조할 수 있다. 구출 후 5틱 동안 재피격을 막는다. 파동이 남아 있는 칸으로 이동하면 피격 판정을 받는다. 점수는 아이템 10, 블록 파괴 5, 구출 50, 적 탈락 100, 승리 200이다.

## 랭킹 HTTP API

`GET /api/leaderboard`는 `{source,entries}`를 반환한다. `source`는 개발 모드의 `demo` 또는 정식 모드의 `supabase`다. 각 항목은 `{rank,name,rating,tier,wins,losses,draws,score}`이며 상위 50명만 제공한다. 사용자 ID와 인증정보는 포함하지 않는다. 정식 모드에서 저장소에 접근할 수 없으면 503 오류를 반환한다.

신규 레이팅은1,000이며 기존 계정 값은 유지한다. Bronze <1,100 / Silver ≥1,100 / Gold ≥1,250 / Diamond ≥1,450 구간도 유지한다. 경기 점수와 레이팅은 별개이며, 레이팅은 결과 적용 직전의 최신 저장 값을 사용하는 K32 팀 Elo로 갱신한다.

- 양팀 평균을 `meanBlue`, `meanPink`라 할 때 `gap = clamp(meanPink - meanBlue, -800, 800)`, blue 기대 승률은 `1 / (1 + 10 ** (gap / 400))`이다. 평균을 정수로 먼저 반올림하지 않는다.
- 실제 결과는 승1/무0.5/패0이다. `32 * (실제 결과 - 기대 승률)`을 가장 가까운 정수로 반올림하되 정확히 절반이면0에서 멀어지는 쪽으로 처리한다. blue 변화량을 한 번 계산하고 pink에는 정확히 반대 값을 적용하며 같은 팀은 같은 변화량을 받는다. 1대1은 두 참가자를 각 한 팀으로 취급한다.
- 양팀 평균이 같으면 승리+16/패배−16/무승부0이다. 예를 들어 평균1,000 팀이1,400 팀에 이기면+29, 반대의 승리라면+3이다. 동점이어도 상대 강도에 따라 약한 팀은 오르고 강한 팀은 내릴 수 있다.
- 최종 개인 레이팅은0~2,147,483,647로 제한한다. 인원이 같은 양팀에서 상·하한이 적용되지 않을 때 변화량 합은0이다. 범위 제한이나 과거 호환 형식의 양팀 인원 차이가 있으면 전체 합은0이 아닐 수 있다.
- 빈 명단이나 상대 참가자가 없는 한쪽 명단의 과거 호환 결과는 상대 레이팅을 가정하지 않고 변화량0으로 처리한다. 존재하는 참가자의 승무패·경기 점수 기록은 집계한다. 참가자 중복·팀 내 결과 불일치·상반되지 않는 양팀 결과·실제 참가자 프로필 부재는 거부한다.

운영 `record_match`는 참가자 프로필을 UUID 순서로 `FOR UPDATE` 잠근 뒤 양팀 평균을 읽고 같은 트랜잭션에서 갱신한다. 프로필 잠금은 경기/참가자 외래 키 삽입보다 먼저 잡아 겹치는 명단의 잠금 순서가 엇갈리지 않도록 한다. 고유 `matchId`와 트랜잭션으로 같은 결과의 재전송은 한 번만 반영한다. 결과 Outbox/RPC에는 클라이언트 레이팅을 포함하지 않는다. 저장 지연·재시도로 결과 적용 순서가 바뀌면 이후 평균과 변화량도 바뀔 수 있으며 경기 시작 시점 레이팅을 저장한 계산은 아니다.

개발 랭킹도 모든 참가자의 변경 전 메모리 값을 먼저 복사한 뒤 같은 Elo와 상·하한을 적용한다. 랭크 대상 클래식만 반영하며 재시작 시 초기화된다. 훈련·연습·친구+AI·릴레이·하모니·3라운드 파티는 개발 랭킹에서도 제외한다. 이 계산 계약이 인간 실력이나 실제 대전 밸런스를 검증했다는 뜻은 아니다.

## 저장 큐 상태 HTTP API

`GET /health`의 기존 생존 응답은 유지한다. `GET /health/storage`는 `status`, `pending`, `retrying`, `failed`, `invalid`, `active`, `capacity`만 제공한다. 상태는 `ok`, `degraded`, `disabled`이며 degraded는 HTTP503, 나머지는 HTTP200이다. 개발 모드의 disabled는 큐를 사용하지 않는다는 뜻이다. 경로·계정·경기 ID·토큰·HTTP 오류 본문은 공개하지 않는다.

큐의 기본 경로는 실행 디렉터리의 `data/results`이고 `RESULT_OUTBOX_DIR`로 지정할 수 있다. Docker는 `/app/data/results`를 사용한다. 같은 경로를 한 서버 프로세스가 소유한다. 최대1000개·JSON 레코드 전체당32KiB, 동시 전송2건, HTTP5초 제한이다. 네트워크/시간초과/408/429/5xx는1/2/5/10/30초 이후30초 상한으로 재시도한다. 기타4xx·누락 설정은 failed 파일로 남겨 반복을 멈추고, 설정 수정 후 서버를 재시작하면 다시 시도한다. 손상/지원하지 않는 파일은 보존하고 invalid로 집계한다. 큐 초기화 실패는 서버 시작 실패로 드러나며, 접수 단계의 디스크 오류·용량 초과는 해당 결과의 failed로 드러난다.

## 검증 범위

서버 HTTP/WebSocket 검사, 실제 Chromium 8세션 대전과 다트 습득·구출, 격리된 PostgreSQL 마이그레이션·권한·중복 집계 검사를 제공한다. 연결 복구는 [벤치마크03](../Design/Benchmark-03-Reconnect.md), 완료 결과 저장 복구는 [벤치마크04](../Design/Benchmark-04-Result-Storage.md), 외형·하모니·화면·공유와 추가 훈련의 최종 실행 상태는 [벤치마크06](../Design/Benchmark-06-Experience.md)에 기록한다. 실제 Supabase 프로젝트 연결·공개 HTTPS/WSS 운영·Unity 빌드는 미검증이다. Unity에는 연결 복구·새 아이템전 선택·다트·패스·하모니·새 외형/맵·훈련·랭킹·저장 상태 UI와 DTO의 후속 확장이 필요하다. 등급 매칭과 파티전 계약은 아래 증분을 따른다. 서버 재시작 후 진행 경기/다중 인스턴스 복구는 아직 없다.

## 비랭크 연습과 학습 피드백

```json
{ "type": "join", "practice": true, "name": "Popper", "characterId": "momo", "skinId": "classic", "mapId": "garden", "itemMode": true }
```

연습전은 인증 토큰 없이 시작할 수 있지만 서버가 고유한 방 ID와 `team` 모드를 강제한다. 클라이언트의 `roomId`를 공유방으로 사용하지 않는다. 다른 소켓의 기존 연습방 `join`은 거부한다. 소유자의 유효한 `resume`은 허용한다. 프로필/인증 서비스 호출과 경기/랭킹 저장을 하지 않으며, 정상 사람 간 대전의 인증 경계는 유지한다. 프로세스당 최대 8개 연습방을 허용하고 초과 시 `practice_unavailable`이다. 복귀 유예 중인 연습방도 정원에 포함한다. 소유자가 명시적으로 나가거나 유예가 만료되면 봇까지 정리하며, 복귀를 요청하지 않은 소유자는 연결 종료 시 즉시 정리한다. 경기 종료 후 120초에는 남은 연결과 복귀 권한을 정리한다.

`state.practice`는 연습 여부, `players[].isBot`은 AI 여부다. AI는 일반 입력 처리·이동 쿨다운·아이템·피격·구출 규칙을 사용한다. 의사결정은 3틱마다 갱신한다. 초보용 경로 탐색이며 인간 숙련자의 전략을 모사하거나 재미가 검증된 AI라는 뜻은 아니다.

플레이어의 `bombsPlaced`, `itemsCollected`, `rescues`는 실제 수락된 설치·획득·구출 누적 횟수다. `result.scoreboard[].rescues`도 전송한다. 브라우저 안내는 같은 경기에서 실제 이동/설치/획득을 확인하며, 기본전에서는 아이템 단계를 선택 과제로 표시한다. 구조 알림은 같은 팀의 버블 상태와 남은 틱으로 계산한다. 재연습은 새 방이며 안내도 초기화한다.

## 릴레이·하모니 규칙과 같은 방 재대결

`join.ruleSet`은 `classic`(새 방 기본값), `relay`, `harmony`다. 기존 방에서 생략하면 방 규칙을 상속하고, 명시한 값이 다르면 `rule_set_mismatch`다. 유효하지 않은 값은 `invalid_rule_set`, 1대1의 relay/harmony는 `invalid_rule_mode`다. 연습전은 team을 강제한다. 일반 relay/harmony와 친구+AI는 사람 대전의 인증·프로필 검증을 그대로 요구한다.

추가 state 필드:

- `ruleSet`, `ranked`: classic이면서 연습·친구+AI가 아닐 때만 ranked=true. 개발 모드는 여전히 임시 랭킹이다.
- `humanSlots`, `withBots`: 사람 정원과 공유 친구+AI 방 여부. 개인 연습·훈련은 `practice:true`로 구분하며 `withBots:false`다. 공유 친구+AI 방은 최대16개이며 마지막 사람의 명시적 이탈/유예 만료 시 봇과 방을 정리한다. 정원 모두 연결되면 AI를 채우고 시작한다. 재대결 투표는 사람만 하며 봇은 새 라운드에 재구성하고 사람이 부족하면 충원을 기다린다.
- `matchId`: 실제 경기를 시작할 때 새 UUID. 대기는 null. `round`: 첫 라운드0, 재대결 준비 때+1.
- `rematch`: `{readyPlayerIds,total}`. total은 방에 남은 사람 수이며 복귀 유예 중인 사람도 포함한다. 봇은 재대결 투표에 참여하지 않는다.
- `relay`: classic은 null. relay/harmony는 `{scores:{blue,pink},goal,star:{x,y}|null,carrierId,respawnTicks,bases:{blue:{x:1,y:5},pink:{x:11,y:5}},charges:{passes,rescue,total},passCooldownTicks,passEffects:[]}`. `goal`은 relay에서3, harmony에서7이다. 충전·패스 표현 필드는 위 추가 계약을 따른다.
- 플레이어 `deliveries`, `passes`, `interceptions`, `rescues`, `respawnTicks`; 결과 점수판에도 기여 카운터를 포함한다.

relay는 중앙(6,5)의 별을 우리 기지로 전달하면 팀1점/개인150점, harmony는 위 충전 계약에 따라 팀1~4점/개인150점을 얻는다. 별은50틱 후 중앙 재등장한다. 피격되어 버블이 되거나 탈락/연결 종료하면 별을 떨어뜨리며 같은 틱 재획득을 막는다. 연결이 끊긴 사람은 유예 중에도 별을 다시 줍거나 전달하지 않는다. 탈락 후50틱에 시작 위치가 안전하면 복귀하며10틱 보호한다. 성장은 유지한다. 각 목표 점수(relay3/harmony7)에 도달하거나1200틱 종료 시 점수 우위로 승리하며 동점은 무승부다. 한 팀의 참가자가 모두 명시적 이탈/유예 만료로 제거되면 기권승이다. 결과 reason은 relay의 `relay_goal|relay_time|forfeit`, harmony의 `harmony_goal|harmony_time|forfeit`이며 `relayScores`를 포함한다. 두 규칙 모두 결과/레이팅을 저장하지 않는다.

일반방의 finished 상태에서 `{ "type":"rematch" }`를 보내면 준비한다. 중복 요청은1회로 처리한다. 남은 모든 참가자가 연결되고 준비하면 맵·전투·점수·기여 카운터·입력·아이템·릴레이/하모니의 충전과 패스 대기를 초기화하고 round를 올린다. 복귀 유예 중인 사람이 있으면 기다린다. 연결 복구 시 그 사람의 준비 투표는 초기화한다. ID·팀·외형·방 설정은 유지한다. 정원이 모두 연결되면 바로 새 matchId로 시작하고 부족하면 waiting에서 새 참가자를 받는다. 명시적 이탈/유예 만료 시 준비 인원을 다시 판단한다. 대기/진행 중 요청은 무시한다. 연습전은 이 프로토콜을 사용하지 않고 새 개인 방으로 다시 시작한다.

초대 URL은 기본 `room`, `mode`, `map`, `items=1|0`, `rules`를 내보내고, 친구+AI 팀방에만 `humans=2|4|6`을 추가한다. 토큰·이름·키·개인 팀 선택은 포함하지 않는다. 링크는 설정만 채우며 자동 입장하지 않는다. 실제 같은 방 규칙의 최종 판단은 서버가 수행한다.

## 단계별 개인 훈련

```json
{ "type": "join", "practice": true, "training": true, "trainingMode": "classic", "characterId": "momo", "skinId": "classic", "orbSkinId": "bubble" }
{ "type": "join", "practice": true, "training": true, "trainingMode": "harmony", "characterId": "bibi", "skinId": "raincoat", "orbSkinId": "duck" }
```

`practice:true, training:true`는 비랭크 개인방이며 `trainingMode` 생략 시 기존 기본 훈련이다. 기본 훈련은 garden/team/items/classic, 하모니 훈련은 festival/team/items/harmony를 강제한다. 선택 외형은 유지한다. 사람1명과 정지 연습 대상7명을 사용하며 일반 AI 의사결정·팀 전멸·일반 릴레이 목표 종료를 적용하지 않는다. 연습방의 최대8개·복귀 유예·종료 후 정리 정책을 공유한다. 인증·프로필 호출을 하지 않고 정상 전투·패스·구출·기지 전달 로직으로 판정하며 활동·재시도1800틱(3분) 제한을 둔다. 설명 ready는 활동 예산에서 제외하고 별도10분 읽기 idle 제한을 둔다.

`state.training`은 일반 경기에서 null이며 훈련에서는 `{mode,stage,step,total:4,title,instruction,target:{x,y}|null,attempts,completed,status}`이고 harmony에만 `failureReason`을 추가한다. `mode`는 `classic|harmony`, `status`는 `ready|active|retrying|complete`, `completed`는 완료 단계 수다.

| mode | stage 순서 | 실제 완료 판정 |
| --- | --- | --- |
| `classic` | `escape → item → rescue → dart → complete` | 물폭탄 폭발에서 살아남아 안전칸 도달 → 지정 상자 파동 아이템 습득 → 버블 아군 접근 구출 → 실제 다트 구출 |
| `harmony` | `pass → intercept → charge_rescue → delivery → complete` | 아군에게 성공 패스 → 적에게 패스해 적의 가로채기와 충전 초기화 확인 → 우리 팀 별 보유 중 실제 아군 구출로 충전 → 앞 단계의 구출 충전을 유지한 별을 우리 기지로 전달해2점 획득 |

각 단계는 위치·지형·전투 입력·별 소유권을 준비된 상황으로 재설정하지만 학습 기여 카운터를 유지한다. 하모니 충전은 앞 단계의 실제 행동으로 얻은 값만 이어받고 실패 재시도 시 그 단계 진입값으로 되돌린다. 실패하면1초 뒤 같은 단계의 `ready`로 돌아간다. 하모니 `failureReason`은 `null|self_bubble|player_eliminated|star_dropped|target_eliminated`이며 실패·재준비 동안 유지하고 다음 `training_ready` 때 지운다. 브라우저는 이 값을 설명으로 표시한다. 기본 훈련은 종전 피격·구출 기회 제한을 유지한다. 완료는 `result.reason=training_complete`, 시간 종료는 `training_timeout`이다. 두 훈련 모두 전적·결과 큐·개발 랭킹에 저장하지 않는다. 다시 훈련은 해당 모드의 새 개인방에서 시작한다.

단계 시작 전 `ready`에서는 전투 입력·이동·피격·구출·별 진행 타이머가 정지한다. 자신의 연결에서 `{ "type":"training_ready" }`를 보내면 한 번만 `active`로 바뀐다. 이미 `active`인 단계에서 중복 요청은 자원·위치·타이머를 재설정하지 않으며 일반방에서는 무시한다. 전체1800틱 활동 예산은 설명 ready에서 멈춘다. retrying은 예산에 포함한다. room.tick은 계속 진행하여 기존 이동·재시도 스케줄을 유지한다. 일반 input으로 단계 완료를 대신 요청할 수는 없다.

브라우저 로비의 **하모니 패스 훈련**이 위 harmony join을 보낸다. 완료 후 **하모니 AI 연습**은 `training` 없이 `practice:true,ruleSet:'harmony'`로 새 연습을 시작하고, **친구와 하모니 준비**는 `mode:'team',ruleSet:'harmony',humanSlots:2`의 로비 설정과 초대 동선으로 이어진다. 이때 훈련 전에 선택한 맵·외형을 복원하며 개인 훈련방을 공유방으로 전환하지 않는다. 기본 훈련의 기존 진입과 연습/친구 이어가기 동선은 유지한다.

## 브라우저 연결 복구

이번 추가 계약은 `join.reconnect: true`를 요청한 참가자에게 적용한다. 상태·결과·설정을 클라이언트에서 업로드해 복원하지 않고 서버에 남아 있는 동일 참가자 객체에 새 소켓을 연결한다.

```json
{ "type": "joined", "playerId": "uuid", "roomId": "team-123", "resumeToken": "<private opaque token>", "reconnectGraceMs": 30000 }
{ "type": "resume", "roomId": "team-123", "playerId": "uuid", "resumeToken": "<private opaque token>", "accessToken": "<current Supabase JWT>" }
{ "type": "joined", "playerId": "uuid", "roomId": "team-123", "resumeToken": "<private opaque token>", "reconnectGraceMs": 30000, "resumed": true }
{ "type": "leave" }
{ "type": "ping" }
{ "type": "pong" }
```

`joined`와 `pong`은 서버 응답이고 나머지는 클라이언트 요청이다. 정상 `resume` 뒤 서버는 즉시 최신 `state`를 보낸다. 클라이언트는 그 상태를 받기 전까지 전투 입력을 보내지 않는다.

### 권한과 소켓 교체

- `resumeToken`은 서버가 생성한 32바이트 무작위 값이다. 해당 참가자에게만 보내며 공개 `state`, 초대 URL, 로그, 랭킹 데이터에 포함하지 않는다. 참가자 수명 동안 유지하므로 복귀 응답이 유실되어도 같은 값으로 재시도할 수 있다. 명시적 이탈/유예 만료/방 정리 때 무효화된다.
- 최초 입장이 인증된 사용자는 매 복귀 시 JWT를 다시 검증하고 동일 `userId`를 요구한다. JWT가 없거나 다른 계정이면 `unauthorized`다. 인증 서비스 장애는 `authentication_unavailable`이다. 인증 실패를 개발 게스트/연습 권한으로 대체하지 않는다. 개발 게스트와 연습 소유자는 그 참가자의 비공개 복귀 토큰으로 증명한다.
- 사라진 방/참가자, 잘못된 토큰과 유예 만료는 `resume_unavailable`이다. 복귀는 새 프로필·참가자·경기 ID·결과를 만들지 않는다.
- 유효한 복귀는 이전 소켓이 열려 있어도 교체하며 이전 소켓을 코드 `4001`로 종료한다. 이전 연결의 입력과 지연된 종료 콜백은 새 연결에 영향을 주지 않는다. 이전 브라우저는 자동 재시도를 중단하고 다른 연결에서 복귀했다는 안내를 표시한다.

### 자리와 경기 수명

서버가 연결 종료를 확인하면 30초 유예를 시작한다. 실패한 복귀 요청은 유예를 연장하지 않는다. 슬롯·팀·외형·아이템·점수·경기 ID를 유지하고 대기 입력을 비운다. 경기는 멈추지 않으며 기존 캐릭터는 공격받고 물감옥·탈락 판정도 계속된다. 복귀는 생존 상태를 되돌리거나 추가 무적을 제공하지 않는다. 종료된 경기로 복귀하면 동일 결과를 보여 주고 중복 기록하지 않는다.

`state.players[]`에 `connected`와 `reconnectRemainingMs`가 추가된다. 연결된 사람과 AI는 connected=true, 복귀 유예 중 사람은 false다. 남은 유예는 밀리초 단위이며 연결된 참가자는 0이다. 전원이 연결되지 않은 대기방은 시작하지 않고, 종료방도 복귀 대기 참가자가 있는 동안 새 라운드를 시작하지 않는다. 만료 후 기존 이탈·기권·방 정리 규칙을 적용한다. 1대1에서도 유예 동안 즉시 연결 종료 패배를 주지 않지만 자연스러운 전투 종료는 가능하다.

`leave`는 즉시 권한·자리를 반납한다. 브라우저의 나가기와 새 연습 시작은 이 요청을 사용한다. 새로고침/`pagehide`는 `leave` 없이 소켓만 닫고 탭별 복귀 정보를 보존한다. 서버에 연결할 수 없는 상태에서 나가면 클라이언트의 복귀 정보를 지우고 서버 자리는 유예 만료 때 정리된다.

### 감지와 브라우저 재시도

경기 중 브라우저 콘솔에서 `document.querySelector('#arena').networkTiming()`을 호출하면 현재 연결의 측정값을 읽을 수 있다. 별도 HUD나 외부 전송은 없다.

| 측정값 | 의미 |
| --- | --- |
| `rttMs` | 마지막 애플리케이션 ping 왕복 시간. 앱 이벤트 처리 시간도 포함한다. |
| `jitterMs` | 최근 최대 32개 수신 구간에서 실제 간격과 서버 틱 차이 × 100ms의 차를 절댓값으로 평균한 값 |
| `lastGapMs`, `maxGapMs`, `sampleCount` | 최신·최대 수신 간격과 표본 수 |
| `skippedTicks` | 같은 구간에서 건너뛴 상태 틱 수. 서버가 생략한 중간 상태도 포함될 수 있다. |
| `pendingMoves` | 마지막 송신 순번과 처리 확인 번호의 차이. 해제와 반복을 포함한다. |

표본이 없는 시간 값은 `null`이다. 재접속이나 탭 가시성 변경 시 측정 기록을 지운다. 서버의 `/health/runtime`에서 같은 시간대의 `tickDurationMs`(실행 시간), `tickLagMs`(시작 지연), `stateSkipped`(누적 전송 생략 횟수)도 함께 확인한다.

서버 WebSocket ping/pong은 종료 이벤트가 오지 않는 연결도 감지한다. 브라우저는 애플리케이션 `ping`을 5초마다 보내고 12초 동안 응답이 없으면 복귀를 시도한다. 최초 0.5초부터 1/2/4초 간격으로 재시도하되 최대 간격은 4초, 로컬 시도 기간은 30초다. 서버의 만료 응답이 우선하며 이 기간은 서버의 예약 시간을 새로 늘리지 않는다.

브라우저는 현재 origin의 `sessionStorage`에 복귀 정보를 보관한다. 같은 탭 새로고침은 설정을 불러온 뒤 복귀를 시도한다. 저장이 금지되어도 같은 페이지의 일시 단절 복구는 메모리 정보로 시도한다. 복귀 중 기존 경기 화면과 명단을 유지하고 남은 시간·나가기를 제공하며 입력을 차단한다. 만료·권한 실패·소켓 교체로 종료되면 저장된 복귀 정보를 지운다.

이 기능은 같은 서버 프로세스가 살아 있는 동안만 동작한다. 서버 재시작, 다중 인스턴스 라우팅, 실제 모바일 망의 모든 장애 복구 또는 Unity 재접속을 지원한다는 뜻이 아니다.

## 등급 매칭·준비 취소 증분

```json
{"type":"queue_join","requestId":"search-1","accessToken":"<JWT>","name":"Popper","characterId":"momo","skinId":"classic","orbSkinId":"bubble"}
{"type":"queue_cancel","requestId":"search-1"}
{"type":"next_match","requestId":"search-2","matchId":"<current finished match>"}
{"type":"rematch","matchId":"<current finished match>","ready":false}
```

`requestId`는1~64자의 영문/숫자/`_`/`-`다. `queue_join`은 위 필드만 받는다. 레이팅·등급·팀·방·맵·인원·practice를 보낼 수 없다. 개발 모드에서도 클라이언트 점수를 받지 않으며 인증 토큰 생략과 null은 구분한다. 운영은 실제 JWT 사용자와 서버가 조회한 레이팅을 사용하고 서비스 설정/프로필 실패를 임의1000점으로 대체하지 않는다.

비공개 `queue_state`는 `requestId`, `status:authenticating|searching|cancelled|expired`, `source:demo|supabase`, `elapsedMs`, `searchRadius`, `requiredPlayers:8`을 보낸다. 조회 후에는 본인의 `rating`,`tier`를 포함한다. 다른 사용자의 ID·레이팅·닉네임·대기방 코드를 큐 상태로 노출하지 않는다. 에러 응답에도 해당 requestId를 붙이며 클라이언트는 현재 작업만 수락한다.

검색폭은±100부터15초마다50,최대±400,대기는180초까지다. 선정8명 전체 레이팅 범위가 모든 사람의 현재 검색폭 안에 있어야 한다. 가능한 가장 오래 기다린 그룹을 우선하고35개 고유4/4분할 중 레이팅 합 차이를 최소화한다. 동률은 안정된 순서로 결정한다. 봇 충원은 없다. 매칭은 `classic/team/itemMode:true`를 강제하고 서버가5개 맵을 순환 선택한다.

같은 연결에서 대기 중에 다시 `queue_join`을 보내면 `already_joining`을 받는다. 180초가 된 뒤 다시 요청하면 서버는 이전 `requestId`에 `expired`를 한 번 보내고 새 요청의 인증과 검색을 시작한다. 대기열이 가득 찼을 때는 만료된 자리와 닫히는 연결의 자리를 먼저 회수한다. 같은 계정이 다시 연결하면 이전 대기 연결이 닫히는 중이어도 새 검색을 시작할 수 있다. 이전 대기 연결이 살아 있으면 같은 계정의 두 번째 검색을 거절한다.

배정 응답은 기존 `joined`에 해당 `requestId`를 포함한다. `state.matchmaking`은 일반방에서null, 매칭방에서 `{source,requiredPlayers:8}`이다. 원시 `join`으로 매칭방에 들어갈 수 없다. 배정 후에는 `queue_cancel`이 방 나가기를 대신하지 않는다. 복귀는 기존 token+동일 계정 계약이며 `joined.resumed:true`에는 이전 큐 requestId를 붙이지 않는다.

`rematch.ready` 생략은 기존처럼true이며 false는 준비 취소다. 동일 준비 상태는 반복 방송하지 않는다. matchId가 있는 요청은 현재 종료 경기와 일치해야 한다. 매칭방은 원래8명 전원의 연결·준비를 요구하며, 일반 친구방의 기존 충원 규칙은 유지한다. 준비 중 `next_match`는 자신의 준비를 먼저 해제하고 저장 레이팅을 다시 읽는다. 실패하면 기존 결과방에 남는다. 성공 시 같은 동기 처리에서 큐에 넣고 결과방을 떠난다. DB 결과가 아직 미전송이면 마지막 저장 레이팅으로 검색한다.

다음 상대 취소는 서버 승인 전/후를 구분해야 한다. `searching`이 오기 전에 취소 버튼을 눌러도 서버가 이미 이전 방에서 제거했을 수 있다. 클라이언트는 취소 확인을 기다리며 늦은 현재 작업의 상태를 처리하고, 떠난 결과방을 남아 있는 방처럼 표시하지 않는다. 서버가 출발 전에 같은 요청을 거절하면 그 오류로 취소 대기를 끝내고 기존 결과방에서 다시 검색할 수 있다. 일반 입장·인증·큐·배정·30초 복귀 유예 전반에서 서버 사용자 claim이 중복 계정 참가를 막는다.

## 3라운드 파티 증분

`join.seriesMode`는 `single|party3`, 생략은single이다. party3는 team의 친구방·개인 AI 연습에서만 허용하며 훈련·등급 큐·1대1과 결합하지 않는다. 모든 파티는ranked=false다. 초대 링크에 `series=party3`를 추가하며 실제 입장은 버튼으로 수행한다.

`state.seriesMode`와 `state.series`를 추가한다. single의series는null이며 party3는 `{id,round,total:3,mapCycle,points:{blue,pink},mission:{kind,target,progress:{blue,pink}},history,complete,outcome}`다. history 각 항목은 `{round,matchId,mapId,points,mission,outcome}`이며 outcome은 `{winnerTeam}` 또는 `{draw:true}`다. 별도 series.round는1부터3까지이고 기존 rematch round와 구분한다.

첫 선택 맵 뒤 harbor/festival/garden에서 중복을 제외해3개의 mapCycle을 만든다. 목표는1판rescues2,2판items5(아이템OFF이면rescues2),3판relay/harmony의passes3(그 외rescues2)다. 경기 roster의 실제 행동만 집계하고 목표 보너스는 팀당1점까지다. 승리2/무승부1점과 합쳐 매판 한 번만 누적하고3판 후 종합 승패를 결정한다.

다음 판은 기존 rematch 준비 합의로 진행하며 맵·아이템·개인 카운터를 초기화하고 파티 점수/기록은 유지한다. 마지막 결과에서 다시 전원 준비하면 새series ID와0점으로 시작한다. 개인 AI 파티도 같은 소켓/방의 준비 메시지로 이어간다. 기존 single 연습은 새 개인 방으로 시작한다. 현재 라운드 점수판과 파티 전체 개인 기록을 구분한다. history[].contributions에는 각 판 roster의 공개 playerId/name/team/score/bombsPlaced/itemsCollected/rescues/passes/interceptions/deliveries를 복사하고, series.contributions는 완료된 판만 합산한다. 같은 finish는 중복 가산하지 않으며 새 파티는 비운다. 마지막 파티 개인 PNG는 본인의 전체 합계만 사용하고 다른 사람의 기록/식별자를 넣지 않는다.

## 런타임·종료 증분

`/health/ready`는 `{status:ready|draining|unavailable}`이고 ready만200이다. `/health/runtime`은 연결·방·큐·인증 실행/대기·허용/거절·느린 소켓·틱·RSS의 허용된 숫자 필드와draining만 제공한다. 기본 상한은 연결256/방64/큐128/인증4+대기32다. 메시지는 초당 30개, 순간 최대 60개다.

진행 중인 경기에서 이전 상태 쓰기가 송신 버퍼에 남아 있거나 대기량이 64KiB 이상이면 그 연결의 중간 상태 전송을 생략한다. 버퍼가 비면 다음 틱의 전체 상태를 보낸다. 이미 송신한 데이터의 순서는 바꾸지 않는다. 제어 메시지와 경기 종료는 생략 대상에서 제외한다. 대기량이 256KiB에 도달하거나 적체가 3초간 지속되면 연결을 종료한다. 지속 입력 초과는 1008, 과부하·느린 수신은 1013 종료 대상이다.

SIGTERM은 신규 입장/큐/next_match/rematch를거절하고 readiness503을 반환한다. 기존 경기 입력과 유효한 기존 소켓 복귀는 유지하며 최대130초 뒤 미완료 게임은 결과를 만들지 않고 연결을 정리한다. 접수한 결과 파일 저장은 이후에도 완료를 기다린다. OS 파일 잠금·종료 보장의 자세한 범위는 [동시성 검토](Concurrency-Review-2026-11-06.md)를 따른다.

### 훈련 시간·파티 피드백 증분

`state.remaining`은 기존처럼 틱 수이며 훈련에서는 남은 활동 예산이다. `state.remainingSeconds`는 이를초로 올림한 값이다. ready의 `training.readingIdleRemainingSeconds`는 별도10분 읽기 만료까지 남은초, 그 외는null이다. 복귀·상태 조회·일반 입력·중복 시작은 이 시계를 초기화하지 않는다. 기한을 지난 `training_ready`로 훈련을 되살리지 않는다. 만료 결과는 `training_idle_timeout`, 실제 활동 예산 만료는 `training_timeout`이며 모두 비랭크다. 종료 후 기존120초 개인 결과방 보존/정리 정책을 유지한다.

브라우저 목표 달성 사건은 공개 progress가 target을 넘어가는 실제 관찰을 series/round/team별 한 번 표시한다. 최초 수신·복귀에 이미 달성된 목표를 새 보너스처럼 재방송하지 않는다. 검색 정책 표시는 서버 elapsedMs와 searchRadius에 근거하며 음수 대기시간이나 실제 서버 응답 없는 자동 재검색을 만들지 않는다.

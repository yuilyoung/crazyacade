# 구조 지도 · Pop Pop Arena

[프로젝트 지도](PROJECT_MAP.md) · [진행판](PROJECT_PROGRESS.md) · [기능 지도](PROJECT_FEATURE_MAP.md)

로컬 `128883fa`의 전투 입력 경로를 그렸다. 기준은 [프로젝트 지도](PROJECT_MAP.md)에 기록했다. 열린 PR 후보의 변경은 [기능 지도](PROJECT_FEATURE_MAP.md)에서 따로 본다.

```mermaid
flowchart LR
  User["플레이어"] --> Input["UI · 키보드·터치 컨트롤러"]
  Input --> VM["클라이언트 ViewModel"]
  VM --> WS["통신 · WebSocket"]
  WS --> Queue["서버 · 입력 큐"]
  Queue --> Rules["게임 규칙 · 격자 이동·전투·점수"]
  Rules --> Snap["데이터 · 좌표와 moveAck"]
  Snap --> WS
  WS --> VM
  VM --> Canvas["UI · Canvas와 캐릭터 에셋"]
  Items["UI · 아이템 버튼 표시"] --> CSS["CSS · 보드·조작 배치"]
  Rules --> Rank["데이터 · 경기 결과·랭킹"]
```

| 경계 | 주요 모듈·함수 | 책임 |
| --- | --- | --- |
| UI | [app.js](../Server/public/app.js), [input-controller.js](../Server/public/input-controller.js)의 `createInputController`·`bindTouchControls`, [battle-controls.css](../Server/public/battle-controls.css) | 입력과 레이아웃. CSS의 위치 변경은 서버 이동 판정과 별개다. |
| 화면 표현 | [arena-viewmodel.js](../Server/public/arena-viewmodel.js)의 `createArenaViewModel`·`projectArena`, [arena-renderer.js](../Server/public/arena-renderer.js)의 `createArenaRenderer`, [character-sprites.js](../Server/public/character-sprites.js) | 화면용 상태 및 로컬 예측, Canvas 렌더링, 스프라이트. |
| 통신 | [socket-transport.js](../Server/public/socket-transport.js)의 `createSocketTransport`, [index.js](../Server/src/index.js), [프로토콜](Architecture/Realtime-Protocol.md) | 입력 및 상태 메시지 송수신. `moveAck`는 서버가 처리한 입력 번호이며 이동 성공은 좌표로 판단한다. |
| 비즈니스 규칙 | [match-engine.js](../Server/src/match-engine.js)의 `queueInput`·`stepMatch`, [movement-rules.js](../Server/src/movement-rules.js)의 `resolveGridStep`, [combat.js](../Server/src/combat.js), [match-scoring.js](../Server/src/match-scoring.js)의 `awardScore`·`finishScores` | 서버가 이동·전투·점수를 판정한다. |
| 데이터 | [player-snapshot.js](../Server/src/player-snapshot.js)의 `playerSnapshot`, [rankings.js](../Server/src/rankings.js)의 `finalizeMatch`·`getLeaderboard` | 권위 좌표와 처리 번호를 전송하고 경기 결과 및 랭킹을 다룬다. |

## 경기가 끝난 뒤

- [등급전 조건](../Server/src/ranked-policy.js)을 만족하는 결과는 [서버 대기열](../Server/src/result-outbox.js)을 거쳐 [서버 저장 함수](../Server/src/supabase.js)의 `record_match` 호출로 이어진다. [DB 통합 설치](../Supabase/setup.sql)와 [회원 대전 검증](../Supabase/tests/member-duel.sql)을 함께 확인한다.
- [브라우저 인증](../Server/public/account-client.js)은 인증 제공자에 직접 요청한다. 회원 정보와 결제 이력 조회는 [계정 API](../Server/src/account-http.js)와 [계정 서비스](../Server/src/account-service.js)를 거친다. 이력 조회만으로 유료 상품을 지급하지 않는다.
- [정적 웹 빌더](../scripts/build-packaged-ui.mjs)가 API·소켓·초대·메일 복귀 주소를 정한다. [서버 출처 설정](../Server/src/packaged-ui.js)과 함께 점검한다. [방별 서버 실험](../PlatformSpike/room.mjs)은 로컬 검증 범위다.

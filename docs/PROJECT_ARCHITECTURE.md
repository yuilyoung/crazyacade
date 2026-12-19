# 구조 지도 · Pop Pop Arena

[프로젝트 지도](PROJECT_MAP.md) · [진행판](PROJECT_PROGRESS.md) · [기능 지도](PROJECT_FEATURE_MAP.md)

조회 기준: [main `1b7de9d`](https://github.com/yuilyoung/crazyacade/commit/1b7de9d6e82122d25bb71d3a9502a61f189ae668) · 2026-12-19 KST. 현재 구현만 그린다. 열린 PR 후보의 변경은 [기능 지도](PROJECT_FEATURE_MAP.md)에서 따로 본다.

```mermaid
flowchart LR
  User["플레이어"] --> Input["UI: 키보드·터치 컨트롤러"]
  Input --> VM["클라이언트 ViewModel"]
  VM --> WS["통신: WebSocket"]
  WS --> Queue["서버: 입력 큐"]
  Queue --> Rules["게임 규칙: 격자 이동·전투·점수"]
  Rules --> Snap["데이터: 좌표와 moveAck"]
  Snap --> WS
  WS --> VM
  VM --> Canvas["UI: Canvas와 캐릭터 에셋"]
  Items["UI: 아이템 버튼 표시"] --> CSS["CSS: 보드·조작 배치"]
  Rules --> Rank["데이터: 경기 결과·랭킹"]
```

| 경계 | 주요 모듈·함수 | 책임 |
| --- | --- | --- |
| UI | [app.js](../Server/public/app.js), [input-controller.js](../Server/public/input-controller.js)의 `createInputController`·`bindTouchControls`, [battle-controls.css](../Server/public/battle-controls.css) | 입력과 레이아웃. CSS의 위치 변경은 서버 이동 판정과 별개다. |
| 화면 표현 | [arena-viewmodel.js](../Server/public/arena-viewmodel.js)의 `createArenaViewModel`·`projectArena`, [arena-renderer.js](../Server/public/arena-renderer.js)의 `createArenaRenderer`, [character-sprites.js](../Server/public/character-sprites.js) | 화면용 상태 및 로컬 예측, Canvas 렌더링, 스프라이트. |
| 통신 | [socket-transport.js](../Server/public/socket-transport.js)의 `createSocketTransport`, [index.js](../Server/src/index.js), [프로토콜](Architecture/Realtime-Protocol.md) | 입력 및 상태 메시지 송수신. `moveAck`는 서버가 처리한 입력 번호이며 이동 성공은 좌표로 판단한다. |
| 비즈니스 규칙 | [match-engine.js](../Server/src/match-engine.js)의 `queueInput`·`stepMatch`, [movement-rules.js](../Server/src/movement-rules.js)의 `resolveGridStep`, [combat.js](../Server/src/combat.js), [match-scoring.js](../Server/src/match-scoring.js)의 `awardScore`·`finishScores` | 서버가 이동·전투·점수를 판정한다. |
| 데이터 | [player-snapshot.js](../Server/src/player-snapshot.js)의 `playerSnapshot`, [rankings.js](../Server/src/rankings.js)의 `finalizeMatch`·`getLeaderboard` | 권위 좌표와 처리 번호를 전송하고 경기 결과 및 랭킹을 다룬다. |

이 경로는 클래스로 가정하지 않고 확인된 모듈과 팩토리 함수로 표시했다. 코드 링크는 이 문서가 있는 브랜치 기준이며, 스냅샷의 기준은 상단 커밋이다.

# Pop Pop Arena 프로젝트 지도

코드 기준: [main `1b7de9d`](https://github.com/yuilyoung/crazyacade/commit/1b7de9d6e82122d25bb71d3a9502a61f189ae668) · 2026-12-19 KST. 플레이어 화면과 서버 판정을 구분한다. 열린 PR의 수정은 아래 구현 흐름에 포함하지 않았다.

## 시스템과 모듈

```mermaid
flowchart LR
  Player["키보드·터치"] --> Input["입력 컨트롤러"]
  Input --> VM["ViewModel: 입력 순번·로컬 예측"]
  VM --> WS["WebSocket: 경기 입력"]
  WS --> Engine["서버 경기 엔진·이동·피격·점수"]
  Engine --> Snap["좌표·moveAck 스냅샷"]
  Snap --> VM
  VM --> Draw["Canvas: 경기판과 캐릭터"]
  Items["아이템 버튼 표시"] --> CSS["CSS: 경기판·조작 배치"]
  Engine --> Result["경기 결과·랭킹 저장 경로"]
```

| 경계 | 코드와 책임 |
| --- | --- |
| UI·에셋 | [app.js](../Server/public/app.js), [입력 컨트롤러](../Server/public/input-controller.js), [렌더러](../Server/public/arena-renderer.js), [캐릭터 스프라이트](../Server/public/character-sprites.js). 레이아웃과 렌더링은 서버 판정이 아니다. |
| 통신 | [ViewModel](../Server/public/arena-viewmodel.js), [소켓](../Server/public/socket-transport.js), [서버 진입점](../Server/src/index.js). 프로토콜의 `moveAck`는 처리 번호이지 이동 성공이 아니다. |
| 게임 규칙 | [경기 엔진](../Server/src/match-engine.js), [격자 이동](../Server/src/movement-rules.js), [전투·점수](../Server/src/combat.js). 함수와 모듈 중심 구조다. |
| 데이터 | [플레이어 스냅샷](../Server/src/player-snapshot.js), [랭킹](../Server/src/rankings.js). 서버가 좌표와 경기 결과를 결정한다. |

## 문서와 진행

- **제품 범위:** [POC 범위·인수 기준](Design/POC-Acceptance.md). 별도 승인 PRD는 이 지도에 연결하지 않았다.
- **스펙·아키텍처:** [모바일 조작 설계](Design/Mobile-Battle-Review.md), [실시간 프로토콜](Architecture/Realtime-Protocol.md).
- **PLAN·검증:** 별도 전체 PLAN은 미연결. [품질 게이트](Operations/Quality-Gates.md)는 검증 기준을 정의한다.
- **추적:** [이슈](https://github.com/yuilyoung/crazyacade/issues) · [PR](https://github.com/yuilyoung/crazyacade/pulls). 표는 작성 시점의 확인 상태다.

| 기능 또는 버그 | 코드 / 검증 근거 | 남은 확인 |
| --- | --- | --- |
| 아이템 버튼 두 개가 떠도 경기판이 밀리지 않음 | [#33 병합](https://github.com/yuilyoung/crazyacade/pull/33) · [CSS](../Server/public/battle-controls.css) · [geometry smoke](../scripts/battle-item-layout-smoke.py) · [main CI](https://github.com/yuilyoung/crazyacade/actions/runs/49939108946) | Chromium 포트레이트·랜드스케이프·왼손 모드 검증. 실제 폰 미검증. |
| 패드 위치가 조금씩 바뀔 때 눌린 방향 해제 | [#25 열린 후보](https://github.com/yuilyoung/crazyacade/pull/25) · 입력 컨트롤러 | 현재 main과 합친 정확한 CI 검증 미확인. |
| 이전 스냅샷 뒤에 이미 처리된 입력을 재적용하지 않음 | [#29 열린 후보](https://github.com/yuilyoung/crazyacade/pull/29) · 스냅샷·ViewModel | 인위적 지연 재현이 실제 WebSocket 재정렬을 입증하지는 않는다. |

**다음 확인:** CSS 배치, 컨트롤러 해제, 서버 스냅샷 처리를 독립 검증한다. 새 실기기 근거가 나오기 전 브라우저 통과를 기기 통과로 올리지 않는다.

지도를 갱신할 때 `$project-map`으로 기준 커밋과 근거를 다시 확인한다.

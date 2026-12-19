# 기능 지도 · Pop Pop Arena

[프로젝트 지도](PROJECT_MAP.md) · [진행판](PROJECT_PROGRESS.md) · [구조 지도](PROJECT_ARCHITECTURE.md)

지도 기준: [main `1b7de9d`](https://github.com/yuilyoung/crazyacade/commit/1b7de9d6e82122d25bb71d3a9502a61f189ae668) · 2026-12-19 KST. 첫 상세 범위는 **모바일 전투 조작**이다.

## 제품 범위 → 스펙 → 계획

| 문서 종류 | 기존 자료 |
| --- | --- |
| PRD | 별도 승인 PRD 미연결. [POC 범위·인수 기준](Design/POC-Acceptance.md)은 참고 자료이며 PRD로 간주하지 않는다. |
| 스펙 | [모바일 조작 설계](Design/Mobile-Battle-Review.md) · [실시간 프로토콜](Architecture/Realtime-Protocol.md) |
| PLAN | 별도 전체 구현 PLAN 미연결. 현재 다음 결정은 [진행판](PROJECT_PROGRESS.md), 통과 기준은 [품질 게이트](Operations/Quality-Gates.md). |
| 구조 | [UI·통신·규칙·데이터 모듈](PROJECT_ARCHITECTURE.md) |

## 사용자 동작 → 모듈 → 이슈/PR → 검증

| 사용자 동작과 구조 | 이슈/PR 및 검증 근거 |
| --- | --- |
| 경기 중 아이템 버튼이 떠도 보드와 조작 위치가 유지된다. [CSS와 레이아웃](../Server/public/battle-controls.css) | [#33 병합](https://github.com/yuilyoung/crazyacade/pull/33). [기하 스모크](../scripts/battle-item-layout-smoke.py) · [브라우저 게이트](../scripts/quality-browser-smoke.py) · [main CI](https://github.com/yuilyoung/crazyacade/actions/runs/49939108946). Chromium 검증, 실제 폰 미검증. |
| 방향을 누른 채 패드 위치가 여러 번 바뀌어도 입력 해제가 된다. [입력 컨트롤러](../Server/public/input-controller.js) | [#25 열린 후보](https://github.com/yuilyoung/crazyacade/pull/25). 현재 기준과 통합한 CI 미확인. 레이아웃 보정 #33과 별개다. |
| 이미 처리한 방향 입력이 다시 적용되지 않아 이동이 되돌아가지 않는다. [ViewModel](../Server/public/arena-viewmodel.js) · [서버 스냅샷](../Server/src/player-snapshot.js) | [#29 열린 후보](https://github.com/yuilyoung/crazyacade/pull/29). 인위적인 지연·오래된 상태 주입은 실제 WebSocket 재정렬의 증거가 아니다. |

정확한 이슈 링크는 확인된 경우에만 추가한다. PR 또는 CI 통과가 곧 운영 배포나 실기기 통과라는 뜻은 아니다.

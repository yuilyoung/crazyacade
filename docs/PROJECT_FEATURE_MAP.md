# 기능 지도 · Pop Pop Arena

[프로젝트 지도](PROJECT_MAP.md) · [진행판](PROJECT_PROGRESS.md) · [구조 지도](PROJECT_ARCHITECTURE.md)

로컬 `128883fa`의 모바일 조작과 공개 전 확인 사항을 연결한다. 아래 PR 번호와 상태는 2026년 12월 28일 KST 조회 기준이다.

## 제품 범위 → 스펙 → 계획

| 문서 종류 | 기존 자료 |
| --- | --- |
| PRD | 별도 승인 PRD 미연결. [POC 범위·인수 기준](Design/POC-Acceptance.md)은 참고 자료이며 PRD로 간주하지 않는다. |
| 스펙 | [모바일 조작 설계](Design/Mobile-Battle-Review.md) · [실시간 프로토콜](Architecture/Realtime-Protocol.md) |
| PLAN | [출시 목표](Operations/Release-Candidate/GOAL.md) · [후보 검증 계획](Operations/Release-Candidate/PLAN.md) · [품질 검사](Operations/Quality-Gates.md) · [승인 절차](Operations/Release-Gate.md) |
| 구조 | [UI·통신·규칙·데이터 모듈](PROJECT_ARCHITECTURE.md) |

## 사용자 동작별 검증

| 사용자 동작과 구조 | 이슈/PR 및 검증 근거 |
| --- | --- |
| 경기 중 아이템 버튼이 떠도 보드와 조작 위치가 유지된다. [CSS와 레이아웃](../Server/public/battle-controls.css) | [#33 병합](https://github.com/yuilyoung/crazyacade/pull/33). [기하 스모크](../scripts/battle-item-layout-smoke.py) · [브라우저 게이트](../scripts/quality-browser-smoke.py) · [main CI](https://github.com/yuilyoung/crazyacade/actions/runs/49939108946). Chromium 검증, 실제 폰 미검증. |
| 방향을 누른 채 패드 위치가 여러 번 바뀌어도 입력 해제가 된다. [입력 컨트롤러](../Server/public/input-controller.js) | [#25 열린 후보](https://github.com/yuilyoung/crazyacade/pull/25). [#24 회전](https://github.com/yuilyoung/crazyacade/pull/24)과 [#35 방향키 가장자리 초안](https://github.com/yuilyoung/crazyacade/pull/35)도 같은 입력 경로에 영향을 준다. [입력 검사](../Server/test/input-controller.test.js)로 함께 확인한다. |
| 이미 처리한 방향 입력이 다시 적용되지 않아 이동이 되돌아가지 않는다. [ViewModel](../Server/public/arena-viewmodel.js) · [서버 스냅샷](../Server/src/player-snapshot.js) | [#29 열린 후보](https://github.com/yuilyoung/crazyacade/pull/29). 인위적인 지연·오래된 상태 주입은 실제 WebSocket 재정렬의 증거가 아니다. |
| 무료 첫 경기와 친구 초대 | [정적 웹 진입 시험](../PlatformSpike/static-smoke.py) · [회원 확인과 친구 대전](../scripts/packaged-member-smoke.py). 공개 주소와 실기기에서 재확인한다. |
| 스킨과 결제 이력 | [스킨 선택](../Server/public/skin-shop.js) · [이력 조회](../Server/src/account-service.js). [#36 초안](https://github.com/yuilyoung/crazyacade/pull/36)의 모의 조회는 결제·지급을 입증하지 않는다. |

브라우저 검사, 실기기 확인, 원격 CI, 운영 배포는 각기 별도로 기록한다.

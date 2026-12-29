# 진행판 · Pop Pop Arena

[프로젝트 지도](PROJECT_MAP.md) · [구조 지도](PROJECT_ARCHITECTURE.md) · [기능 지도](PROJECT_FEATURE_MAP.md)

**현재 상태 확인** [열린 이슈](https://github.com/yuilyoung/crazyacade/issues?q=is%3Aissue+is%3Aopen) · [열린 PR](https://github.com/yuilyoung/crazyacade/pulls?q=is%3Apr+is%3Aopen) · [GitHub Actions](https://github.com/yuilyoung/crazyacade/actions). 아래는 2026년 12월 28일 KST에 검토한 주요 PR이다. 전체 목록과 지금의 상태는 위 링크에서 확인한다.

| 우선순위 | 작업 / 현재 상태 | 다음 결정과 통과 근거 |
| --- | --- | --- |
| P0 | [공개 승인과 운영 잠금](Operations/Release-Gate.md) | 동일 커밋의 검사 결과와 검증 이미지, 운영 자동 배포 설정을 확인한다. 공개에는 독립 승인이 필요하다. |
| P1 | [#24 회전](https://github.com/yuilyoung/crazyacade/pull/24) · [#35 터치 초안](https://github.com/yuilyoung/crazyacade/pull/35) | 화면 회전, 방향키 가장자리, 손가락 해제를 #25와 함께 실기기에서 확인한다. |
| P1 | [#25 패드 이동 후 방향이 남음](https://github.com/yuilyoung/crazyacade/pull/25) · 열린 후보 | 현재 main과 정확히 합친 변경에서 여러 번에 나눠 움직이는 패드 회귀 검사와 필수 CI 결과를 확인하고 병합 판단. 과거 CI 결과로 대체하지 않는다. |
| P1 | [#29 이동 ACK 및 오래된 상태](https://github.com/yuilyoung/crazyacade/pull/29) · 열린 후보 | 오래된 상태를 주입하는 재현과 방 대기 스냅샷을 별도 확인하고, 기준 커밋·CI·미검증 범위를 붙인 뒤 반영 여부를 결정. |
| P1 | [#33 아이템 버튼 등장 시 보드 고정](https://github.com/yuilyoung/crazyacade/pull/33) · [병합 커밋](https://github.com/yuilyoung/crazyacade/commit/1b7de9d6e82122d25bb71d3a9502a61f189ae668) / [main CI 통과](https://github.com/yuilyoung/crazyacade/actions/runs/49939108946) | 브라우저 근거는 확보. 실제 휴대폰에서 양손 모드와 아이템 조합을 검증하기 전에는 기기 통과로 표시하지 않는다. |
| P1 | [#36 원스토어 초안](https://github.com/yuilyoung/crazyacade/pull/36) | 무료 경기와 판매 승인을 분리한다. [판매 승인 조건](Operations/Release-Candidate/GOAL.md)에 따라 실기기 구매, 단일 지급, 취소와 복원을 별도로 검증한다. |

상태를 갱신할 때 **열림 / 병합 / 배포 / 브라우저 검증 / 실기기 검증**을 서로 대체하지 않는다. 기능과 근거의 연결은 [기능 지도](PROJECT_FEATURE_MAP.md)에 둔다.

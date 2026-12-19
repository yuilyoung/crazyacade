# 진행판 · Pop Pop Arena

[프로젝트 지도](PROJECT_MAP.md) · [구조 지도](PROJECT_ARCHITECTURE.md) · [기능 지도](PROJECT_FEATURE_MAP.md)

**실시간 보기:** [열린 이슈](https://github.com/yuilyoung/crazyacade/issues?q=is%3Aissue+is%3Aopen) · [열린 PR](https://github.com/yuilyoung/crazyacade/pulls?q=is%3Apr+is%3Aopen) · [GitHub Actions](https://github.com/yuilyoung/crazyacade/actions). 아래 우선순위는 이 링크들의 복제본이 아니라 2026-12-19 KST 판단 스냅샷이다.

| 우선순위 | 작업 / 현재 상태 | 다음 결정과 통과 근거 |
| --- | --- | --- |
| 1 | [#25 패드 이동 후 방향이 남음](https://github.com/yuilyoung/crazyacade/pull/25) · 열린 후보 | 현재 main과 정확히 합친 변경에서 여러 번에 나눠 움직이는 패드 회귀 검사와 필수 CI 결과를 확인하고 병합 판단. 과거 CI 결과로 대체하지 않는다. |
| 2 | [#29 이동 ACK 및 오래된 상태](https://github.com/yuilyoung/crazyacade/pull/29) · 열린 후보 | 오래된 상태를 주입하는 재현과 방 대기 스냅샷을 별도 확인하고, 기준 커밋·CI·미검증 범위를 붙인 뒤 반영 여부를 결정. |
| 3 | [#33 아이템 버튼 등장 시 보드 고정](https://github.com/yuilyoung/crazyacade/pull/33) · [병합 커밋](https://github.com/yuilyoung/crazyacade/commit/1b7de9d6e82122d25bb71d3a9502a61f189ae668) / [main CI 통과](https://github.com/yuilyoung/crazyacade/actions/runs/49939108946) | 브라우저 근거는 확보. 실제 휴대폰에서 양손 모드와 아이템 조합을 검증하기 전에는 기기 통과로 표시하지 않는다. |

상태를 갱신할 때 **열림 / 병합 / 배포 / 브라우저 검증 / 실기기 검증**을 서로 대체하지 않는다. 기능과 근거의 연결은 [기능 지도](PROJECT_FEATURE_MAP.md)에 둔다.

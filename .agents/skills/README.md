# Pop Pop Arena · Codex 개발 스킬

이 저장소용으로 [awesome-gamedev-agent-skills](https://github.com/gamedev-skills/awesome-gamedev-agent-skills/tree/b673603e9cbb12c02bf8efe8f21881bbfeeae2e5)의 라우터와 스킬 6개만 골랐습니다. 현재 플레이 대상은 `Server/public/`의 Canvas 2D 클라이언트와 Node.js WebSocket 서버입니다. 화면의 2D/3D는 표현 방식입니다. Unity 프로젝트나 Three.js로 전환할 필요가 없습니다.

| 작업 | 우선 사용할 스킬 | 확인할 내용 |
| --- | --- | --- |
| 조작과 재현 | `$input-systems`, `$web-game-playtest` | 기본 방향키와 선택형 조이스틱에서 직각 전환·반전·물폭탄 동시 입력·손 떼기. 이미 시작한 한 걸음과 추가 입력을 구분합니다. |
| 폭발 순간의 밀림 | `$camera-systems`, `$performance-optimization` | 같은 8인 전투를 두 표현 방식으로 재생해 서버 좌표, 보간 위치, 카메라 기준점과 프레임 간격을 비교합니다. |
| 피드백과 사운드 | `$game-feel`, `$audio-design` | 이동·설치·폭발·구출의 시각 및 소리 신호를 구분합니다. 판정, 위험 칸, 움직임 줄이기, 음소거 설정을 유지합니다. |

예시: “`$router`로 이 브라우저 게임의 폭발 순간 밀림을 조사할 스킬을 골라 줘. 같은 입력으로 2D와 3D를 비교하고, 원인을 확인하기 전에 화면 흔들림을 추가하지 마.”

기존 `scripts/input-latency-smoke.py`, `scripts/blast-frame-smoke.py`, `scripts/audio-smoke.py`와 해당 테스트를 우선합니다. 브라우저 터치 에뮬레이션은 실기기 검증과 다릅니다. 동봉된 웹 실행기는 별도 Node.js 22+와 Playwright 환경용이며 멀티터치에는 기존 테스트를 사용합니다. `frame_stats.gd`는 Godot 예제입니다. 게임 런타임 의존성은 추가하지 않습니다.

## 원본과 라이선스

- 고정 버전: `b673603e9cbb12c02bf8efe8f21881bbfeeae2e5`. `router/`, `skills/web-engines/web-game-playtest/`, 위 표의 `skills/disciplines/<이름>/` 폴더를 이름별로 이 위치에 그대로 복사했습니다. 라우터의 전체 목록 중 이 표에 없는 스킬은 포함하지 않았습니다.
- 이 문서를 제외한 이 폴더의 파일은 원본과 동일합니다. [Apache-2.0](LICENSE) · [출처 및 저작권](NOTICE). 이 표기는 게임 자체의 라이선스를 변경하지 않습니다.

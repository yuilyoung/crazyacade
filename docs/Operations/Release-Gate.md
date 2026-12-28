# 팝팝 아레나 릴리스 승인 절차

**현재 배포와 게시 모두 잠겨 있다.** 이 변경은 검토용이다. GitHub의 환경·브랜치 보호와 Render 설정은 파일만 바꿔서는 확인할 수 없다. 서버 운영자에게 변경 승인을 받은 뒤 아래 순서를 지킨다.

## 병합 전 중단 조건

1. 기존 서비스 `poppop-arena`의 Render 대시보드에서 Auto-Deploy를 Off로 저장하고 다시 열어 확인한다. 대기 중인 배포, 배포 훅, Blueprint 동기화, PR 미리보기와 유료 리소스 생성 여부도 확인한다. 운영 서비스의 직접 배포 권한을 제한한다. 로컬 `render.yaml`에 쓴 값만 믿고 병합하지 않는다.
2. 기존 예약 자동화의 직접 게시, 수동 컨테이너 게시 및 과거 워크플로 재실행 경로를 중지하고 필요한 권한을 회수한다. 새 후보에서 예약 작업은 검증까지만, 수동 작업은 초안 PR까지만 허용한다. 운영 자격 증명은 저장소나 PR에 전달하지 않는다.
3. GitHub에서 main 직접 푸시·강제 푸시·삭제·관리자 우회를 막고 승인된 최신 PR만 병합한다. 워크플로와 검증 스크립트, Dockerfile, 배포 설정 변경은 독립 코드 소유자 검토를 필수로 둔다. 신뢰하는 GitHub Actions 앱의 `gate`와 선행 필수 검사를 등록하고 최신 main 병합 기준을 강제한다. PR 자체에서 바뀔 수 있는 테스트만으로 승인 권한을 부여하지 않는다.
4. 기존 서비스에 영향과 비용이 없음을 확인한 후 별도 브랜치의 초안 PR에서 전부 통과하고 실패 경로가 차단되는지 확인한다. GitHub가 PR에 할당한 병합 SHA와 브랜치 SHA는 다를 수 있다. 병합 뒤 별도로 main 푸시의 전체 실행을 확인한다.

## 실행별 증거

- 모든 브랜치 푸시와 PR에서 `static`, `verify`, `image`, `android`가 병렬 실행된다. Node 24, Python 3.12, Linux x86_64를 사용한다. 서버는 JavaScript이므로 ESLint와 실제 테스트를 실행한다. Python은 컴파일과 Ruff, 셸은 bash 구문을 검사한다. 전용 TypeScript 검사나 의존성 취약점 검사로 간주하지 않는다.
- 서버·Unity 웹 브리지·DB·브라우저·부하를 포함한 기존 13개 검사, 격리된 인증과 패키지 복귀 검사를 모두 요구한다. GitHub `verify`는 고정된 Playwright로 Chromium, Firefox, WebKit을 실행별 위치에 설치하고 각각 먼저 실행한다. 실게임 검사와 사전 실행의 Playwright 버전·브라우저 출처·실행 버전이 일치할 때만 승인 증거를 기록한다. 실패 증거에는 누락, 브라우저 실행 실패, 플레이 시나리오 실패를 구분한 상태만 포함한다. 원시 로그인 정보·브라우저 기록·토큰·임시 개인키는 업로드하지 않는다.
- `android`는 JDK 21, SDK 36, 빌드 도구 35·36을 사용한다. 결제 없는 내부 디버그 APK와 검사 결과만 저장한다. 임시 서버는 빌드 후 종료한다. 사용자 설치용·스토어 서명용이 아니다. 실제 WebView 렌더링, 가입·초대·복귀, 뒤로가기, 회전·인셋과 터치 검증은 별도 실단말 출시 조건이다.
- `image`는 SHA 태그와 OCI revision 라벨로 한 번 빌드한 이미지를 저장한다. `staging`은 같은 실행의 산출물 ID만 받고 GitHub 압축 파일 다이제스트, 내부 명세와 이미지 아카이브 SHA-256을 검사한다. 로드한 이미지 ID와 라벨을 대조한다. Compose는 이 ID로만 실행하며 빌드·당겨오기와 외부 네트워크를 금지한다.
- 개발 게스트를 끈 연습 서버에서 상태와 저장소, 7봇 경기와 재접속을 검사한다. 별도 게스트 서버에서 Chromium 두 세션으로 친구 초대, 2인과 6봇의 이동·물폭탄을 확인한다. 같은 이미지를 새 컨테이너로 교체해 다시 검사한다. 이전 버전으로의 롤백이나 실회원 대전, 외부 WSS 가용성은 별도로 검증한다.
- `gate`는 5개 필수 작업의 성공·출처·산출물 ID·파일 해시·동일 실행 시도와 스테이징 이미지 일치를 대조한다. 누락·취소·스킵·혼합 재시도는 거부한다. 재시도는 전체 작업으로 한다. 현재 main과 정확히 일치하는 main 푸시만 검토 후보이다. PR이나 일반 브랜치 결과를 승격하지 않는다.
- 이름은 `<job>-<sha>-<run_id>-<run_attempt>`이고 보존 기간은 14일이다. 각 `manifest.json`에 출처와 필수 단계, 파일 해시가 있다. `handoff`에 5개 작업의 증거를 결합한다. GitHub Actions 실행 요약의 최종 산출물 ID, ZIP SHA-256, 명세 SHA-256을 함께 보관한다. 실행 로그의 실제 결과와 일치할 때에만 검토를 요청한다. 만료된 산출물을 재사용하지 않는다.

## 승인과 승격

1. GitHub의 [환경 보호 규칙](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)을 확인한다. `production`을 관리자가 먼저 등록하고, 일용님이 확인한 GitHub 계정만 Required reviewers로 지정한다. 여러 검토자 중 한 명의 승인으로 통과할 수 있으므로 다른 사람을 함께 지정하지 않는다. Prevent self-review를 켜고 관리자 우회를 막는다. 배포 브랜치는 main 하나로 제한하고 태그를 허용하지 않는다. 일용님이 실행을 시작한 경우 스스로 승인하지 않는다. 지원 여부와 실제 규칙을 API와 설정 화면에서 확인할 수 없다면 계속 차단한다.
2. 현재 Git 연동 Render는 소스에서 다시 빌드한다. 기존 계정과 레지스트리에 대한 별도 승인 및 접근·공개 범위·비용을 검토한 뒤, 이미지 기반 승격이 가능한 경우에만 후속 PR을 설계한다. 동일한 검증 아카이브를 전용 게시 작업에서 읽고 검증한 후에만 비공개 레지스트리에 저장한다. 태그와 Docker 이미지 ID, 파일 SHA-256, OCI 레지스트리 매니페스트 다이제스트는 서로 구분한다. 재다운로드한 이미지의 구성 ID를 확인하고 다이제스트로 고정한다. 새 빌드를 동일 산출물로 취급하지 않는다. 현 단일 서비스에서는 Kubernetes를 추가하지 않는다.
3. 후속 PR에서는 보호된 별도 작업이 승인 후에도 GitHub의 실제 검토자 ID, 실행자, 저장소, 워크플로 출처, main 최신 SHA, 전체 성공 결과와 실행 시도, 모든 산출물 해시, 이미지 다이제스트, 서비스 ID를 다시 확인해야 한다. PR 코드를 승인 작업에서 실행하지 않는다. 운영 권한은 해당 보호 환경에서만 제공한다. 승인은 정확한 한 후보에 한정한다. 수동 실행 버튼, 저장소 변수, CI 성공은 승인이 아니다.
4. 현재 워크플로에는 `false` 조건과 실패 전용 단계 두 잠금이 있다. 실제 승인과 다이제스트 승격을 검증하기 전에는 이 잠금을 풀지 않는다. 지원이 부족하면 후보 명세를 전달하고 운영자에게 일용님의 별도 명시적 승인을 기록하도록 요청한다. 승인 증거 또는 동일 이미지 승격 수단이 없으면 실행하지 않는다.

## 상태 확인과 복구

배포 전 마지막 정상 배포 ID·이미지 다이제스트·SHA·저장소 호환성과 백업을 기록하고 기존 경기를 정리한다. 운영자 승인 후에만 고정된 대상에 반영한다. [서비스](https://poppop-arena.onrender.com)의 `/health`, `/health/ready`, `/health/storage` 및 응답의 리비전, 실제 초대·WSS 재접속, 저장 실패와 오류율을 확인한다. 공개 체험의 저장 제한은 랭킹 출시 요건과 구분한다. 실패 시 추가 배포를 막고 별도 승인된 복구 절차로 이전 검증 이미지와 설정을 복원한 뒤 같은 확인을 반복한다. DB 스키마를 자동으로 되돌리지 않는다.

## 로컬 점검

격리된 깨끗한 사본에서 실행한다. 필요 도구는 CI 파일의 고정 버전을 사용한다. 결과 파일과 캐시는 추적 대상 밖에 둔다.

```bash
set -euo pipefail
export DOCKER_HOST=unix:///var/run/docker.sock
out=$(mktemp -d)
sha=$(git rev-parse HEAD)
(cd Server && npm ci --ignore-scripts --no-audit --no-fund)
python3 -m pip install PyYAML==6.0.3 -r ci-tools/playwright.txt
export PLAYWRIGHT_BROWSERS_PATH="$out/playwright"
export ARENA_REQUIRE_PLAYWRIGHT_BROWSERS=1
python3 -m playwright install --with-deps chromium firefox webkit
python3 scripts/quality-browser-smoke.py --preflight --output "$out/browser-preflight"
bash ci-tools/static.sh
python3 -m unittest discover -v -s scripts/release
bash scripts/test-supabase-auth.sh
python3 scripts/packaged-origin-smoke.py --distinct-public
python3 scripts/packaged-member-smoke.py
python3 scripts/check-quality-gates.py --all --output "$out/quality"
bash ci-tools/android.sh "$out/android"
docker build --label "org.opencontainers.image.revision=$sha" --tag "poppop-ci:$sha" .
docker save "poppop-ci:$sha" | gzip -n > "$out/server.tar.gz"
sha256sum "$out/server.tar.gz"
docker load --input "$out/server.tar.gz"
id=$(docker image inspect "poppop-ci:$sha" --format '{{.Id}}')
bash scripts/release/stage.sh "$id" "$out/staging"
```

로컬 명령은 기능 재현용이다. 실제 GitHub 실행 및 승인 출처를 대신할 수 없다.

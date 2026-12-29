# GitHub 자동화와 릴리스 승인

**병합 전** 실제 Render 서비스에서 **Auto-Deploy**를 직접 **Off**로 저장하고 설정을 다시 열어 확인한다. 로컬 [`render.yaml`](../../render.yaml)의 `autoDeployTrigger: "off"`가 기존 서비스에 적용됐는지는 미확인이다. 확인 전에는 병합을 보류한다. [Render 설정](Render-Deployment.md)과 [릴리스 승인 절차](Release-Gate.md)를 따른다.

## CI

[`ci.yml`](../../.github/workflows/ci.yml)은 PR과 모든 브랜치 푸시에서만 실행한다. 수동 실행 메뉴는 없다. CI에는 AI 키가 필요 없다.

| 작업 | 확인 범위 |
| --- | --- |
| `verify` | 서버·PostgreSQL·브라우저 품질 검사 |
| `static` | JavaScript·Python·셸 정적 검사 |
| `android` | 내부 테스트용 Android 디버그 빌드 검사 |
| `image` | Docker 이미지 빌드. 레지스트리에는 게시하지 않는다. |
| `staging` | 같은 이미지로 격리 환경에서 연습·친구 대전·재접속·컨테이너 재생성 확인 |
| `gate` | 해당 실행의 검사 결과와 검증 자료를 종합해 판정 |
| `production` | 운영 배포 잠금. CI 통과 후에도 승인 전 배포 금지 |

[릴리스 승인 절차](Release-Gate.md)에 따라 대상 SHA와 실행 결과를 대조한다. 누락된 검사나 다른 커밋의 결과로 승인하지 않는다. 기존 별도 컨테이너 게시 워크플로는 제거했다.

## AI 역할

[`ai-roles.yml`](../../.github/workflows/ai-roles.yml)의 **AI role task**는 `main`에서 `ENABLE_AI_AGENTS=true`일 때만 제안을 요청한다. AI 추론에는 별도 인증과 사용료가 필요하다.

| 실행 | 결과 |
| --- | --- |
| 매일 한국 시간 09시 예약 | 제안과 변경안 검증까지만 수행한다. PR 생성·`main` 반영·배포는 하지 않는다. |
| 수동 `develop` 또는 `fix` | 변경안이 검증을 통과하면 `draft-pr`이 검토용 초안 PR을 만든다. |
| 수동 `review` | 선택한 `main` 커밋의 검토 보고서 `report.md`를 `ai-proposal`에 남긴다. |

GitHub 예약 실행은 지연될 수 있다. 한 실행당 한 번의 Responses API 요청을 하며 입력 소스는 최대 120,000자, 출력은 최대 12,000토큰이다. 모델은 저장소 변수 `OPENAI_MODEL`로 지정하고 생략하면 `gpt-5-mini`를 사용한다. 소스가 입력 제한을 넘으면 일부 파일은 제외되며 보고서 품질에 영향을 줄 수 있다. 사용 가능한 모델과 비용 한도는 API 프로젝트에서 별도로 관리한다.

## AI 작업 활성화

1. 저장소의 Actions 허용 여부를 확인한다. AI를 켜면 수동 작업과 예약 검증에 모두 적용된다.
2. Settings → Secrets and variables → Actions에 **secret** `OPENAI_API_KEY`를 등록한다. 채팅이나 저장소 파일에 값을 넣지 않는다.
3. 같은 화면의 **variable** `ENABLE_AI_AGENTS`를 `true`로 설정한다. 기본적으로 AI 실행은 비활성화된다.
4. Actions → **AI role task** → Run workflow에서 `main`과 역할을 고르고 재현 절차나 구체적인 작업을 입력한다.
5. 개발/Fix의 draft PR 생성을 사용하려면 저장소/조직에서 GitHub Actions의 PR 생성 권한이 허용되어 있어야 한다.

`GITHUB_TOKEN`으로 만든 PR은 별도 CI가 자동 실행되지 않을 수 있다. 검토자는 PR의 최신 변경과 검증 자료를 확인한다. 해당 PR의 CI가 누락되면 병합을 보류하고, 검토한 변경을 작업 브랜치에 직접 푸시해 PR을 갱신한 뒤 새 실행을 확인한다.

## 실행 경계

- 제안 job만 OpenAI API secret을 받는다. API는 `https://api.openai.com/v1/responses`를 사용한다. [공식 Responses API 문서](https://platform.openai.com/docs/api-reference/responses/create).
- 변경안은 최대 20개 소스/테스트/설계문서 파일로 제한한다. `.github`, 자격증명, 의존성 선언, 배포 및 데이터베이스 마이그레이션은 변경하지 못한다.
- 검증 job은 API secret과 저장소 쓰기 권한이 없고 체크아웃 인증정보를 저장하지 않는다.
- 수동 실행의 `draft-pr`만 저장소 쓰기 권한을 받는다. 원래 제안을 새 체크아웃에 다시 적용하고 제안된 코드를 실행하지 않는다. 기존 테스트 변경은 차단하며 새 회귀 테스트만 추가할 수 있다.
- 테스트 통과가 구현의 완전성을 보장하지 않는다. 사람은 PR의 변경 내용과 검증 artifact를 확인한다.

<a id="매일-자동-수정배포-활성화"></a>

## 예약 검증과 증거

예약 작업은 UTC 날짜에 따라 안정화, 게임 고도화, 방어적 보안을 하루씩 순환한다. 안정화 차례에는 서버 수명 주기·매칭 대기열·결과 저장의 구현과 테스트를, 보안 차례에는 회원 본인 확인·응답 데이터 범위의 구현과 테스트를 우선 제공한다. 게임 고도화 차례에는 기존 다섯 주제를 순환하며 게임 고도화 문서의 미완료 항목을 확인한다. 각 실행은 근거가 있는 변경 한 건까지 제안하며, 근거가 부족하면 빈 제안으로 종료한다.

예약 변경에는 새 `Server/test/*.test.js` 또는 `Assets/Tests/*.test.cjs` 파일이 필요하다. 기준 커밋에서 새 테스트의 단언이 실패하고 수정안에서는 같은 테스트와 상위 그룹이 모두 통과해야 한다. 실패한 테스트를 이름과 선언 위치로 구별할 수 없으면 검증을 중단한다.

수동·예약 변경안 모두 `python3 scripts/check-quality-gates.py --all`로 전체 검사 후 검증 전후 패치가 같은지 확인한다. 제안 자료 `ai-proposal`은 7일, 검증 보고서와 로그 `ai-validation-browser-evidence`는 14일 보관한다.

## 로컬 컨테이너 실행

```bash
docker build -t pop-pop-arena .
docker run --rm -p 8080:8080 --env-file /secure/location/server.env pop-pop-arena
```

컨테이너는 비루트 사용자로 실행하고 기본 개발 게스트 모드는 꺼져 있다. 환경 파일에는 서버에만 필요한 Supabase 설정을 둔다. 마이그레이션을 먼저 적용한다. 한 프로세스가 룸 상태를 메모리에 보관하므로 여러 복제본으로 수평 확장하려면 룸 라우팅/상태 공유 설계가 추가로 필요하다.

## 로컬 검증

```bash
python3 -m unittest discover -s .github/scripts -p 'test_*.py'
cd Server && npm test
```

클라우드 프록시 인증서가 필요한 빌드 환경은 `--secret id=proxy_ca,src="$CODEX_PROXY_CERT"`를 추가한다. 이 인증서는 빌드 시에만 마운트하고 이미지에 저장하지 않는다.

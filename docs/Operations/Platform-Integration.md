# 팝팝 아레나 호스팅과 데이터 연동

2026년 12월 28일 KST 기준. 현재 Node 서버가 방, 매칭, 100ms 경기 판정, WebSocket 세션, 복구, 결과 저장을 담당한다. Canvas 2D 화면은 별도로 올릴 수 있다. 실서비스 연결과 도메인 전환은 별도 작업이다.

## 먼저 검증할 구성

```text
정적 웹 또는 Android → 기존 Node API와 WSS → Supabase 인증과 영속 데이터
                     ← 경기 상태와 이동 ACK
```

| 구성 | 적용 범위와 조건 |
|---|---|
| Render + Supabase | 현재 서버 구조와 운영 데이터를 유지한다. 기존 단일 프로세스 안에서 같은 좌석을 복구할 수 있다. 프로세스 교체 뒤에는 복구를 보장하지 않는다. |
| Vercel 정적 웹 + Render + Supabase | 정적 번들을 전달할 수 있다. 개인 비상업 데모에만 Hobby를 검토한다. 수익화 서비스는 상용 요금제 조건과 비용부터 확인한다. 연결할 Vercel 프로젝트, 팀 및 Git 브랜치가 확인되어야 한다. [Vercel 요금](https://vercel.com/pricing) · [Hobby 조건](https://vercel.com/docs/plans/hobby) |
| Vercel WebSocket Functions | WebSocket은 [정식 지원](https://vercel.com/docs/functions/websockets)된다. 연결 하나는 같은 함수 인스턴스에 머물며 함수 시간이 끝나면 끊긴다. 현재 Fluid 컴퓨트에서 Hobby 300초, Pro 기본 300초·일반 최대 800초다. 일부 런타임은 1,800초 베타를 제공한다. 3라운드의 경기 시간만 최대 360초다. 로비, 매칭, 재접속까지 단일 함수에 두지 않는다. 두 Node 인스턴스에 같은 방 이름으로 친구를 나눠 접속시킨 로컬 시험에서는 둘 다 1명 대기 상태였다. [함수 실행 시간](https://vercel.com/docs/functions/configuring-functions/duration) |
| Cloudflare Pages 또는 Workers Static Assets + 기존 백엔드 | 정적 분리 이후 비교할 무료 후보. 현재 원본 정적 파일의 수·크기는 Pages Free 한도 안이다. Workers Static Assets를 스크립트 실행 없이 전달하는 요청은 무료다. Workers Free의 동적 경로에는 일 10만 요청과 호출당 10ms CPU 제한이 있다. [Pages 한도](https://developers.cloudflare.com/pages/platform/limits/) · [정적 자산](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) · [Workers 요금](https://developers.cloudflare.com/workers/platform/pricing/) |
| Cloudflare Workers + 방별 Durable Object | 경기의 단일 권위자를 방별 DO로 두는 장기 후보. SQLite DO는 Free에서 사용할 수 있다. 활성 10Hz 방에서 `setInterval`을 유지하면 hibernation을 방해한다. 알람은 객체마다 한 개이며 적어도 한 번 실행되는 모델이므로 정밀 100ms 스케줄과 동일하지 않다. 스냅샷·입력 저널·재접속 세대·결과 outbox 설계가 먼저다. [수명 주기](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/) · [알람](https://developers.cloudflare.com/durable-objects/api/alarms/) · [DO 요금](https://developers.cloudflare.com/durable-objects/platform/pricing/) |
| Cloudflare Containers | Linux 파일 잠금과 Node Docker 동작을 유지할 수 있는 후보. Workers Paid 최소 월 $5에 컴퓨팅·메모리·디스크 초과 사용량을 합산한다. 무료 전환 요구에 맞지 않는다. 현재 outbox의 Linux `flock`을 일반 Worker로 가져가지 않는다. [Containers 요금](https://developers.cloudflare.com/containers/pricing/) |

DO에서 한 객체가 24시간 활성 상태라면 128MB 기준 약 11,059 GB-s/일이다. 2개면 약 22,118 GB-s/일로 무료 13,000 GB-s/일을 초과한다. 매 100ms 틱에 한 행씩 기록하면 방 하나에도 일 864,000행이므로 Free의 일 100,000행 기록 한도를 넘길 수 있다. 소켓 연결 수와 실제 활성 시간, 저장 빈도를 분리해 추정한다. 로컬 실험의 매 틱 저장을 운영 기본값으로 사용하지 않는다.

## 정적 배포 입력

로컬 검증은 `PlatformSpike/static-smoke.py`를 실행한다. 외부 정적 배포 설정에는 해당 환경의 **고정 QA 공개 주소**, Node **HTTPS API**, Node **WSS**, 확인 메일 복귀 주소만 넣는다. UI 공개 주소와 메일 복귀 주소를 같은 허용 출처로 시작한다. 다음 예시 도메인은 모두 자리표시자다.

```bash
(cd Server && npm ci --ignore-scripts)
node scripts/build-packaged-ui.mjs --browser-web \
  --out ./arena-web-build \
  --api https://arena-api.example.invalid \
  --socket wss://arena-api.example.invalid \
  --public https://arena-qa.example.invalid \
  --email-return https://arena-qa.example.invalid
```

- Node의 `PACKAGED_UI_ORIGIN=https://arena-qa.example.invalid`가 프론트의 실제 origin과 정확히 맞아야 한다. 임의 PR 미리보기나 원래 UI와 다른 초대 호스트를 공유하면 API CORS, 소켓 핸드셰이크, 입장이 실패한다. 이전 후보는 허용 UI 하나를 지원한다.
- 배포 설정 파일에는 자격 증명을 담지 않는다. 설치 안내는 `--browser-web`를 지정한 웹 빌드에 유지한다. Android용 기본 빌드는 기존 동작을 유지한다. `@google/model-viewer`는 빌드에서 함께 패키징한다.
- HTTPS 응답의 API/WSS 경로, 설정 요청, 이메일 확인, 초대 링크의 호스트, 게스트 연습, 두 회원의 같은 경기와 계정 복귀를 실제 기기에서 다시 확인한다. CDN이 브라우저 설정 파일의 오래된 버전을 제공하는지 확인한다.

## Supabase 환경

운영 프로젝트를 그대로 유지한다. Free는 활성 프로젝트 최대 2개이며 운영 환경 외 비운영 프로젝트의 사용 가능 여부는 계정에서 확인해야 한다. Preview Branching은 Free 포함 기능이 아니므로 자동 PR 브랜치 생성은 비용 확인 전 비활성 상태를 유지한다. 프로젝트가 승인되면 먼저 운영과 분리된 프로젝트에 샘플 계정과 저장소를 준비한다. [Supabase 요금](https://supabase.com/pricing) · [GitHub 연동](https://supabase.com/docs/guides/deployment/branching/github-integration)

- [검증된 통합 SQL](../../Supabase/setup.sql)을 격리 환경에서 사용한다. 현재 프로젝트의 `Supabase/` 경로와 SQL 순서는 Git 연동이 기본으로 읽는 `supabase/migrations/` 구조와 다르다. 이전 운영 프로젝트에는 실제 버전 목록의 사전 대조, 백업 확인과 되돌리기 계획이 필요하다.
- 서버 환경에서 **`SUPABASE_URL`**, **`SUPABASE_ANON_KEY`**, **`SUPABASE_SERVICE_ROLE_KEY`**의 환경 범위를 분리한다. 브라우저는 공개 설정과 로그인용 공개 키만 받는다. 서버는 식별 검증 뒤 회원 ID로 전적·프로필을 한정하고 서버 역할만 `record_match`에 기록한다. 실제 운영 비밀을 공개 빌드나 테스트 산출물에 넣지 않는다. [키와 데이터 권한](https://supabase.com/docs/guides/database/secure-data) · [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)
- CI는 Compose로 Auth, Mailpit, REST, PostgreSQL을 격리한다. 운영 계정을 복제하지 않는다. 검증 순서는 확인 메일, 잘못된 사용자 차단, 1대1·4대4 결과 저장, 참여자 자신의 전적 조회, 비공개 결제 내역 권한, 중복 경기 결과 방지다. 운영 메일 발신, 실제 결제와 스토어 처리는 별도 검증이다.

## 로컬 DO 검증

```bash
(cd PlatformSpike && npm ci --ignore-scripts --no-audit --no-fund)
python3 PlatformSpike/run-local.py --out /tmp/poppop-new-replay
python3 PlatformSpike/static-smoke.py
bash scripts/test-supabase-auth.sh
```

Wrangler는 `--local`과 루프백 전용으로 실행된다. 매 실행 새 로컬 저장 경로를 선택한다. 실험은 사람 좌석 모의 클라이언트 8개에 실제 WebSocket을 열고 동일한 Node 엔진을 적용한다. 입력 버퍼와 이동 ACK를 SQLite에 저장한 뒤 재로딩한다. 수동 100ms 틱과 아이템 드롭을 끈 클래식 팀전을 범위로 삼았다. 새 연결의 세대가 저장된 뒤 이전 소켓의 입력과 종료 메시지는 현재 좌석에 영향을 주지 않는다. 런타임을 완전히 종료하고 같은 데이터를 다시 열어 경기 ID, 좌석, ACK를 확인한다. 이 로컬 접속에는 실제 회원 인증이나 운영 복구 토큰이 없다. hibernation, 지연·지리 분산, RNG를 사용하는 모드, 랭킹 저장은 추가 검증 대상이다.

## 전환과 서비스화 순서

1. **P0** 운영은 현 Render와 Supabase 프로젝트로 유지한다. 승인된 비운영 정적 호스트와 별도 Node·Supabase 환경, PR 자동 배포 차단을 먼저 확인한다. Firefox와 WebKit이 공식 환경에서 전체 검사를 통과해야 한다. 응답과 아티팩트에 운영 키와 개인 데이터가 없는지 확인한다.
2. **P1** 로컬 8인 결과에 이어 호스팅된 QA에서 8인 동시 접속, 실제 지연, 정상 이탈과 다시 들어오기, 배포 교체, 방 분리, 장애 후 복구 부하를 측정한다. DO를 검토할 경우 방 디렉터리와 세션 원자 전환, 결정적 RNG 또는 드롭 기록, 틱 밀림 한계와 결과 저장의 멱등성을 별도 설계한다. 현재 단일 서버에서는 2.1초 이상 타이머가 막혀도 콜백 한 번에 한 틱만 진행한다.
3. **P1** 모바일에서 한 손 조작, 방향 해제, 다시 들어오기를 실물 브라우저·WebView에서 시험한다. 무료 첫 경기, 친구 초대, 안전한 재접속을 이탈 측정에 사용한다. 사용자 행동 기록은 최소화하고 안내, 보관 기간, 삭제·오류 대응 절차를 정한다.
4. **P1** 원스토어 초안 #36의 테스트 결제 조회를 서버 검증, 비소모성 스킨 부여, 중복 요청·취소·환불·복원, 계정별 비공개 주문 이력까지 검증한 뒤 심사한다. 테스트·운영 자격 증명과 가상 결제 데이터는 분리한다. 결제 승인 전에는 무료 게임 기능만 출시 대상으로 검토한다.
5. **P2** 기능 팀이 과금 한도와 실제 SLA를 결정한다. 운영 전환은 별도 승인 후 실시하며 기존 서비스, DB와 도메인 구성을 복구 기준으로 기록한다. 단일 비용 절감 수치로 멀티플레이어의 체감 품질을 대신하지 않는다.

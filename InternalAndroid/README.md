# 팝팝 아레나 Android 내부 시험

대상은 이 저장소의 기존 웹 게임과 로컬 서버다. Capacitor 8.7.2가 공식 템플릿에서 Android 프로젝트를 매번 새로 만든다. 별도 계정과 스토어가 필요 없는 격리된 가상 단말 전용이다. 실행 중인 서버와 공개 인증서를 짝지어 사용한다. 시스템에 인증서를 설치하거나 TLS 검사를 끄지 않는다.

## 준비

Linux, OpenSSL 3, Node 24, Python 3, JDK 21과 Android SDK 플랫폼 36, 빌드 도구 35·36, Gradle을 사용할 수 있는 환경에서 실행한다. 검증에 사용한 가상 단말은 API 34 x86_64다. APK의 minSdk 24는 WebView API 호환성을 보장하지 않는다. 테스트용 단말을 새로 만들고 `adb devices`에서 일련번호를 확인한다. 계정과 개인 자료가 있는 기기를 사용하지 않는다.

저장소 루트에서 실행한다. 기준 SHA에 누적 패치를 적용했다면 추가된 웹 파일이 인덱스에 있어야 한다.

```sh
set -e
(cd Server && npm ci --ignore-scripts)
cd InternalAndroid
npm ci --ignore-scripts
npm test
node apk-loopback.mjs
```

기본 서버는 개발 게스트의 사람 대전을 차단한다. 기기끼리의 초대 시험에만 마지막 명령을 `node apk-loopback.mjs --test-guests`로 바꾼다. 서버는 127.0.0.1에만 바인드하고 로그인이나 결제 서비스에 연결하지 않는다. 실행 중의 JSON에서 `caPem` 경로를 확인한다. 해당 프로세스를 종료하면 임시 공개 인증서와 결과 폴더가 정리된다. 인증서의 유효 기간은 하루이며 프로세스를 다시 시작하면 새로운 인증서로 APK를 다시 빌드한다.

## 빌드와 설치

두 번째 터미널에서 `InternalAndroid`로 이동한다. `ANDROID_HOME`과 `JAVA_HOME`은 개발 도구 설치 경로에 맞춘다. `CA`와 `SERIAL`은 위의 출력과 새 가상 단말에 맞춰 직접 지정한다. 이 명령은 지정한 가상 단말에 디버그 패키지를 설치한다.

```bash
set -euo pipefail
CA=/absolute/path/to/apk_debug_ca.pem
SERIAL=emulator-5564
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/build-tools/36.0.0:$PATH"
[[ "$SERIAL" =~ ^emulator-[0-9]+$ ]]
[[ "$(adb -s "$SERIAL" shell getprop ro.kernel.qemu | tr -d '\r')" = 1 ]]
PROJECT=$(node stage.mjs "$CA" | tail -1)
test -d "$PROJECT/app/src/debug"
(cd "$PROJECT" && ./gradlew :app:assembleDebug)
APK="$PROJECT/app/build/outputs/apk/debug/app-debug.apk"
python3 inspect-apk.py "$APK"
for P in 44103 44104 44105; do
  adb -s "$SERIAL" reverse tcp:$P tcp:44103
done
adb -s "$SERIAL" install --no-streaming "$APK"
adb -s "$SERIAL" shell am start -W -n test.poppop.arena.internal/.MainActivity
```

## 확인과 정리

1. 타이틀의 ‘무료 AI 연습’을 누른다. 7봇과 한 경기에 들어가 실제 그림이 표시되고 방향키와 물폭탄이 동작하는지 확인한다.
2. 세로·가로 화면에서 상태 표시줄, 내비게이션 영역, 방향키와 폭탄 위치를 확인한다. 제스처 중단과 손가락 해제 때 계속 움직이지 않아야 한다.
3. HOME을 누른 뒤 복귀해 같은 경기·선수인지 확인한다. 설정 창에서 BACK을 누르면 창을 닫는다. 열린 대화상자가 없으면 앱을 백그라운드로 보낸다.
4. 개발 게스트 모드에서 친구 초대를 연다. 표시된 방 주소만 상대에게 전달하고 같은 게임에 합류하는지 확인한다. 초대 및 이메일 복귀 주소는 테스트용 루프백이어서 실제 공용 배포용 링크가 아니다.
5. 종료 후 새 가상 단말을 닫거나 아래 명령으로 이 시험에 쓰인 포트 연결만 제거한다. 서버는 Ctrl+C로 종료한다.

```bash
for P in 44103 44104 44105; do
  adb -s "$SERIAL" reverse --remove tcp:$P
done
```

## 렌더러 종료 대응

WebView의 렌더러가 종료되면 기존 WebView를 버리고 네이티브 안내와 ‘게임 다시 열기’를 표시하도록 했다. 사용자가 눌렀을 때 한 번만 새 화면을 연다. 참가자 복귀는 서버의 유예 시간과 저장된 경기 상태에 달려 있다. 단말 자체의 System UI가 응답하지 않는 문제는 이 처리로 복구할 수 없다.

## 공개 금지 경계

- 패키지 ID는 `test.poppop.arena.internal`이다. WebView 디버깅이 활성화된 내부 시험용 앱이며 release 변형은 제외했다. 스토어·실제 결제·계정 브리지, 앱 링크와 배포 서명은 포함되지 않는다. 생성한 Android 프로젝트와 로컬 키를 저장소에 추가하지 않는다.
- UI 출처는 `https://localhost`, API·소켓은 `https://127.0.0.1:44103` 및 `wss://127.0.0.1:44103`, 초대와 메일 복귀는 각각 `https://127.0.0.1:44104` 및 `https://127.0.0.1:44105`다. 격리된 가상 단말에서만 세 포트를 같은 시험 서버로 연결한다.
- 빌더는 기존 게임의 정적 파일과 설치된 라이브러리를 복사한다. 생성한 HTML에 네트워크 연결 제한과 화면 여백 정책을 추가한다. 기존 웹 게임의 소스, 그래픽, 서버 기본 설정은 그대로 유지한다.
- 별도 공개 승인에는 운영 주소와 출처 검토, 원격 CI, 실물폰 접근성·성능, 스토어 서명 및 심사, 결제·환불·복원 검증이 필요하다. [기존 승인 기준](../docs/Operations/Release-Candidate/GOAL.md)과 [검증 절차](../docs/Operations/Release-Candidate/PLAN.md)를 따른다.

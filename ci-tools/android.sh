#!/usr/bin/env bash
# Linux runner. Requires npm ci in Server, Node 24, Python 3, OpenSSL 3, JDK 21 and Android SDK 36.
set -euo pipefail
umask 077
die() { echo "Android check failed: $*" >&2; exit 1; }
[[ $# == 1 && -n $1 ]] || die 'expected one empty output directory'
[[ ! -L "$1" ]] || die 'use a directory, not a symbolic link'
out=$(realpath -m -- "$1")
if [[ -e "$out" ]]; then
  [[ -d "$out" ]] || die 'expected an output directory'
  existing=$(ls -A -- "$out")
  [[ -z "$existing" ]] || die 'output directory must be empty'
fi
cd "$(dirname "$0")/.."
root=$PWD
revision=$(git rev-parse HEAD)
gitdir=$(git rev-parse --absolute-git-dir)
[[ -f Server/node_modules/@google/model-viewer/dist/model-viewer.min.js && -d Server/node_modules/ws ]] ||
  die 'install Server dependencies first'
: "${ANDROID_HOME:?set ANDROID_HOME}" "${JAVA_HOME:?set JAVA_HOME}"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/build-tools/36.0.0:$PATH"
[[ -f "$ANDROID_HOME/platforms/android-36/android.jar" &&
   -x "$ANDROID_HOME/build-tools/35.0.0/aapt" &&
   -x "$ANDROID_HOME/build-tools/36.0.0/aapt" &&
   -x "$ANDROID_HOME/build-tools/36.0.0/apksigner" ]] ||
  die 'ANDROID_HOME must provide platform android-36 and build-tools 35.0.0 and 36.0.0'
java -version 2>&1 | grep -q 'version "21[."]' || die 'JDK 21 required'
scratch=$(mktemp -d "$root/ci-tools/.run-android-XXXXXXXX")
server=''
cleanup() {
  if [[ -n "$server" ]]; then
    kill -TERM "$server" 2>/dev/null || true
    wait "$server" 2>/dev/null || true
  fi
  rm -rf -- "$scratch"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# The Android tools may generate a debug signing key. Keep all user settings and keys disposable.
export CI=true CAPACITOR_DISABLE_TELEMETRY=1
export GRADLE_USER_HOME="${GRADLE_USER_HOME:-$HOME/.gradle}"
export HOME="$scratch/home" ANDROID_USER_HOME="$scratch/home/.android"
mkdir -p "$ANDROID_USER_HOME"
# Copy only the indexed input paths from this checkout. Keep all generated build trees isolated.
git ls-files -z -- InternalAndroid Server/src Server/public Server/package.json scripts/build-packaged-ui.mjs |
  tar -c --null -T - | tar -x -C "$scratch"
ln -s "$root/Server/node_modules" "$scratch/Server/node_modules"
cd "$scratch/InternalAndroid"
npm ci --ignore-scripts --include=dev --no-audit --no-fund --no-update-notifier
npm test
node apk-loopback.mjs > "$scratch/loopback.json" 2>"$scratch/loopback.log" &
server=$!
for _ in {1..300}; do
  [[ -s "$scratch/loopback.json" ]] && break
  kill -0 "$server" 2>/dev/null || die 'loopback startup failed, check OpenSSL and port 44103'
  sleep 0.1
done
[[ -s "$scratch/loopback.json" ]] || die 'loopback startup timed out'
ca=$(python3 -I -c 'import json,sys; print(json.load(sys.stdin)["caPem"])' < "$scratch/loopback.json")
[[ "$ca" == "$PWD"/apk-run-*/apk_debug_ca.pem && -f "$ca" ]] || die 'loopback public certificate missing'
# stage.mjs asks Git for the original list of tracked web assets.
GIT_DIR="$gitdir" GIT_WORK_TREE="$scratch" node stage.mjs "$ca" > "$scratch/stage.log" ||
  die 'Capacitor staging failed'
project=$(tail -n 1 "$scratch/stage.log")
[[ "$project" == "$PWD"/work/build-*/android && -d "$project/app/src/debug" ]] || die 'debug project not staged'
gradle_args=(--no-daemon --max-workers=2 --console=plain -Pandroid.builder.sdkDownload=false "-Duser.home=$HOME")
if [[ ${CI_GRADLE_OFFLINE:-false} == true ]]; then gradle_args+=(--offline); fi
echo 'Staged debug WebView. Running Gradle assembleDebug...'
(cd "$project" && ./gradlew "${gradle_args[@]}" :app:assembleDebug) > "$scratch/gradle.log" ||
  die 'Gradle assembleDebug failed'
apk="$project/app/build/outputs/apk/debug/app-debug.apk"
python3 -I inspect-apk.py "$apk" > "$scratch/inspection.json"
kill -TERM "$server" || die 'loopback server stopped during build'
wait "$server" || die 'loopback cleanup failed'
server=''
python3 -I - "$scratch" "$revision" <<'PY'
import json, sys
from pathlib import Path
root = Path(sys.argv[1])
inspection = json.loads((root / 'inspection.json').read_text())
loop = json.loads((root / 'loopback.json').read_text())
expected = dict(verified=True, httpsConfig=200, cors='https://localhost', devGuests=False,
                wss='playing', bots=7, sameSeat=True, sameMatch=True, serving=True)
if any(loop.get(k) != v for k,v in expected.items()) or inspection['verified'] is not True:
    raise SystemExit('debug validation incomplete')
# The ephemeral CA ceases to have a backend when this job exits. Only publish safe evidence.
record = {key: inspection[key] for key in ('sha256','bytes','verified','origins','webFiles','permissions')}
record.update(revision=sys.argv[2], package='test.poppop.arena.internal', variant='debug',
              loopback={key: loop[key] for key in expected if key != 'serving'})
(root / 'android.json').write_text(json.dumps(record, indent=2, sort_keys=True) + '\n')
print('Verified internal debug APK:', record['sha256'], record['bytes'], 'bytes')
PY
# Publish the APK and its inspection together. A failed check leaves no partial success report.
mkdir -p -- "$(dirname "$out")" "$scratch/artifacts"
install -m 600 "$apk" "$scratch/artifacts/app-debug.apk"
install -m 600 "$scratch/android.json" "$scratch/artifacts/android.json"
mv -T -- "$scratch/artifacts" "$out"

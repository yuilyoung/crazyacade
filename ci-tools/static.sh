#!/usr/bin/env bash
# Run on Linux x86-64 from the checkout root. Nothing is installed globally.
set -euo pipefail
cd "$(dirname "$0")/.."
tools="$PWD/ci-tools"
scratch=$(mktemp -d "$tools/.run-static-XXXXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
npm ci --prefix "$tools" --ignore-scripts --include=dev --no-audit --no-fund
python3 -m pip install --disable-pip-version-check --quiet --no-compile \
  --only-binary=:all: --no-deps --require-hashes --target "$scratch/python" -r "$tools/requirements.txt"

# NUL-separated paths keep spaces intact. Include new worktree files but skip generated, ignored output.
git ls-files --cached --others --exclude-standard -z -- '*.js' '*.mjs' '*.cjs' '*.py' '*.sh' > "$scratch/files"
js=() py=() sh=()
while IFS= read -r -d '' file; do
  case "$file" in
    *.py) py+=("$file") ;;
    *.sh) sh+=("$file") ;;
    *) js+=("$file") ;;
  esac
done < "$scratch/files"
(( ${#js[@]} && ${#py[@]} && ${#sh[@]} ))
printf 'Static checks: %s JavaScript, %s Python, %s shell files\n' "${#js[@]}" "${#py[@]}" "${#sh[@]}"
"$tools/node_modules/.bin/eslint" --config "$tools/eslint.config.mjs" --max-warnings 0 -- "${js[@]}"
python3 -I - "${py[@]}" <<'PY'
from pathlib import Path
import sys
for file in sys.argv[1:]:
    compile(Path(file).read_bytes(), file, "exec")
PY
# Invalid format strings, invalid control flow, duplicate literals and undefined references.
"$scratch/python/bin/ruff" check --isolated --no-cache --target-version py312 \
  --select E9,F50,F52,F6,F7,F82,F9 -- "${py[@]}"
for file in "${sh[@]}"; do bash -n -- "$file"; done
echo 'ESLint, Python compile, Ruff and bash -n passed.'

#!/usr/bin/env bash
# Usage: bash scripts/release/stage.sh sha256:<loaded-image-id> <fresh-output-dir>
set -euo pipefail
if [[ $# != 2 || ! ${1-} =~ ^sha256:[0-9a-f]{64}$ || -z ${2-} ]]; then
  echo 'Expected full Docker image ID sha256:<64 lowercase hex digits> and output directory' >&2
  exit 2
fi
export QA_IMAGE_ID=$1
output=$2
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
docker_local=(docker --host=unix:///var/run/docker.sock)
loaded=$("${docker_local[@]}" image inspect --format '{{.Id}}' "$QA_IMAGE_ID")
[[ $loaded == "$QA_IMAGE_ID" ]] || { echo 'Loaded image ID mismatch' >&2; exit 1; }
mkdir -p -- "$output"
[[ ! -e "$output/qa.json" && ! -L "$output/qa.json" ]] || { echo 'Use a fresh QA output directory' >&2; exit 1; }
project=poppop-qa-$(python3 -c 'import uuid; print(uuid.uuid4().hex)')
compose=("${docker_local[@]}" compose --project-name "$project" --file "$here/compose.yaml" --env-file /dev/null)
echo "Staging $QA_IMAGE_ID in $project"
down() { "${compose[@]}" down --timeout 5; }
trap down EXIT
trap 'exit 130' INT TERM
up=("${compose[@]}" up --detach --no-build --pull never)

# Validate the running containers, including the replacement. Never accept a mutable tag.
container_id() {
  local id observed
  id=$("${compose[@]}" ps -q "$1") || return 1
  [[ $id =~ ^[0-9a-f]{64}$ ]] || { echo "Missing or duplicate QA service $1" >&2; return 1; }
  observed=$("${docker_local[@]}" inspect --type container --format '{{.Image}} {{.HostConfig.NetworkMode}} {{.State.Running}}' "$id") || return 1
  [[ $observed == "$QA_IMAGE_ID none true" ]] || { echo "Unexpected QA service $1" >&2; return 1; }
  echo "$id"
}
probe() {
  "${docker_local[@]}" exec -i "$1" node --input-type=module - "$2" < "$here/qa.mjs"
}
"${up[@]}" practice
practice=$(container_id practice)
probe "$practice" practice

# Stop cleanly, discard the old container and recover from the same loaded image.
# This does not prove rollback to a prior production image or restore live data.
"${compose[@]}" stop --timeout 5 practice
[[ $("${docker_local[@]}" inspect --format '{{.State.ExitCode}}' "$practice") == 0 ]]
# Remove the stopped copy before starting its replacement. Copy-based storage
# drivers then need space for only one QA container at a time.
down
"${up[@]}" practice
replacement=$(container_id practice)
[[ $replacement != "$practice" ]]
probe "$replacement" practice
echo "Clean recreation passed on the same image. Previous production rollback was not tested."
down

"${up[@]}" friends
friends=$(container_id friends)
probe "$friends" friends
python3 "$here/qa-browser.py" "$friends"
down
trap - EXIT INT TERM
# Publish a success record only after every check and cleanup succeeded.
set -o noclobber
printf '{"image_id":"%s","passed":true,"practice":true,"reconnect":true,"multiplayer":true,"health":true,"rollback_rehearsal":true,"rollback_scope":"same_image_clean_recreation","previous_production_rollback_verified":false,"browser":"chromium"}\n' \
  "$QA_IMAGE_ID" > "$output/qa.json"

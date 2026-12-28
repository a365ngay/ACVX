#!/usr/bin/env bash
# Do the Linux packages open on other distributions? Needs Docker.
#   tools/linux-open/run.sh <folder with the .deb and the .AppImage> <image> [deb|appimage ...]
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd); from=$1; base=$2; shift 2
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
mkdir -p "$work/tools/linux-open" "$work/new"
cp "$here/open.sh" "$here/Dockerfile" "$work/tools/linux-open/"
sed -i 's/\r$//' "$work"/tools/linux-open/* # a checkout on Windows
find "$from" \( -name '*.deb' -o -name '*.AppImage' \) -exec cp {} "$work/new/" \;
bad=0
for kind in "${@:-deb}"; do
  tag="acvx-open-$kind:$(echo "$base" | tr ':/' '--')"
  if ! docker build -q --build-arg BASE="$base" --target "$kind" -t "$tag" -f "$work/tools/linux-open/Dockerfile" "$work" >"$work/log" 2>&1; then echo "$base $kind: could not be installed"; tail -n 15 "$work/log"; bad=1; continue; fi
  if out=$(docker run --rm --network none --shm-size 512m "$tag" 2>&1); then echo "$base $kind: $out"; else echo "$base $kind: $out"; bad=1; fi
  docker image rm -f "$tag" >/dev/null 2>&1
done
exit $bad

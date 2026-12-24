#!/bin/sh
# Builds the minimal "oumua-runner" container image used by OUMUA_SANDBOX=container, from the Node.js
# binary on this machine (no registry access needed). The image contains only node, its shared
# libraries and an unprivileged user (uid 10001); the OUMUA toolchain is mounted read-only at run time.
# Usage: sh scripts/build-runner-image.sh [image-name]     (default oumua-runner:local)
set -eu
IMAGE="${1:-oumua-runner:local}"
NODE="$(command -v node)"
ROOT="$(mktemp -d)"
trap 'rm -rf "$ROOT"' EXIT
mkdir -p "$ROOT/usr/local/bin" "$ROOT/etc" "$ROOT/tmp" "$ROOT/proc" "$ROOT/dev"
cp "$NODE" "$ROOT/usr/local/bin/node"
for lib in $(ldd "$NODE" | grep -o '/[^ ]*'); do mkdir -p "$ROOT$(dirname "$lib")"; cp -L "$lib" "$ROOT$lib"; done
printf 'root:x:0:0::/:/bin/false\nrunner:x:10001:10001::/tmp:/bin/false\n' > "$ROOT/etc/passwd"
printf 'root:x:0:\nrunner:x:10001:\n' > "$ROOT/etc/group"
chmod 1777 "$ROOT/tmp"
tar -C "$ROOT" -c . | docker import --change 'USER 10001:10001' --change 'WORKDIR /tmp' - "$IMAGE" >/dev/null
echo "built $IMAGE ($(docker image inspect "$IMAGE" --format '{{.Size}}') bytes) from $NODE ($("$NODE" --version))"

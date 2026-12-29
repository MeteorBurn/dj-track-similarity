#!/usr/bin/env bash
# Verify an FFmpeg release tarball against the FFmpeg release signing key.
# Usage: verify-ffmpeg.sh <src-dir> <ffmpeg-version>
set -euo pipefail
src="$1"; v="$2"
export GNUPGHOME="$(mktemp -d)"
trap 'rm -rf "$GNUPGHOME"' EXIT
gpg -q --import "$src/ffmpeg-devel.asc"
gpg --status-fd 1 --verify "$src/ffmpeg-$v.tar.xz.asc" "$src/ffmpeg-$v.tar.xz" 2>/dev/null \
  | grep -E 'VALIDSIG FCF986EA15E6E293A5644F10B4322F04D67658D8' \
  || { echo "ffmpeg-$v.tar.xz: no valid signature from the FFmpeg release key" >&2; exit 1; }
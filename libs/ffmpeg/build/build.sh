#!/usr/bin/env bash
# Rebuild the project's audio-only FFmpeg from verified source tarballs (MSYS2 MINGW64).
# Usage: build.sh <root> <ffmpeg-version> [jobs]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$1"; ver="$2"
src="$root/src"; work="$root/work"; deps="$root/deps"
out="$root/out/ffmpeg-$ver-win64-audio-shared"
jobs="${3:-4}"
export PKG_CONFIG_PATH="$deps/lib/pkgconfig"
export CFLAGS="-O3" CXXFLAGS="-O3"
mkdir -p "$work" "$deps"

# soxr's tarball has a symlink listed before its target; plain copies fail then.
export MSYS=winsymlinks:lnk
extract() { rm -rf "$work/$2"; tar -xf "$src/$1" -C "$work"; }
done_step() { [ -f "$deps/.done-$1" ]; }
mark() { touch "$deps/.done-$1"; }

if ! done_step ogg; then echo "### libogg"; extract libogg-1.3.6.tar.xz libogg-1.3.6
(cd "$work/libogg-1.3.6" && ./configure --prefix="$deps" --disable-shared --enable-static && make -j"$jobs" && make install); mark ogg; fi

if ! done_step vorbis; then echo "### libvorbis"; extract libvorbis-1.3.7.tar.xz libvorbis-1.3.7
(cd "$work/libvorbis-1.3.7" && ./configure --prefix="$deps" --disable-shared --enable-static --disable-docs --disable-examples --disable-oggtest --with-ogg="$deps" && make -j"$jobs" && make install); mark vorbis; fi

if ! done_step opus; then echo "### opus"; extract opus-1.6.1.tar.gz opus-1.6.1
(cd "$work/opus-1.6.1" && ./configure --prefix="$deps" --disable-shared --enable-static --disable-doc --disable-extra-programs && make -j"$jobs" && make install); mark opus; fi

if ! done_step lame; then echo "### lame"; extract lame-3.100.tar.gz lame-3.100
(cd "$work/lame-3.100" && ./configure --prefix="$deps" --disable-shared --enable-static --disable-frontend --disable-decoder --enable-nasm && make -j"$jobs" && make install); mark lame; fi

if ! done_step soxr; then echo "### soxr"; extract soxr-0.1.3-Source.tar.xz soxr-0.1.3-Source
cmake -S "$work/soxr-0.1.3-Source" -B "$work/soxr-build" -G "MSYS Makefiles" \
  -DCMAKE_BUILD_TYPE=Release -DCMAKE_C_FLAGS_RELEASE="-O3 -DNDEBUG" \
  -DCMAKE_INSTALL_PREFIX="$deps" -DCMAKE_POLICY_VERSION_MINIMUM=3.5 \
  -DBUILD_SHARED_LIBS=OFF -DWITH_OPENMP=OFF -DBUILD_TESTS=OFF -DBUILD_EXAMPLES=OFF -DWITH_LSR_BINDINGS=OFF
cmake --build "$work/soxr-build" -j "$jobs"
cmake --install "$work/soxr-build"; mark soxr; fi

echo "### ffmpeg $ver"; extract "ffmpeg-$ver.tar.xz" "ffmpeg-$ver"
# Original configure line, read from the shipped DLLs; only machine paths change.
deps_win="$(cygpath -m "$deps")"
cfg="$(cat "$here/configure.txt")"
cfg="${cfg//--prefix=\/c\/Users\/Meteorburn\/Documents\/Codex\/2026-09-21\/new-chat\/work\/..\/outputs\/ffmpeg-8.1.1-win64-audio-shared/--prefix=$out}"
cfg="${cfg//C:\/Users\/Meteorburn\/Documents\/Codex\/2026-09-21\/new-chat\/work\/deps/$deps_win}"
echo "$cfg" > "$root/configure-used.txt"
rm -rf "$out"
cd "$work/ffmpeg-$ver"
eval "./configure $cfg"
make -j"$jobs"
make install
echo "### done: $out"

#!/usr/bin/env bash
# Build the relay, the current OS's desktop packages, and the Android APK into ./release.
#
#   scripts/release.sh
#   SKIP_ANDROID=1 scripts/release.sh
#
# Requirements: Go ≥1.26, Node ≥22, JDK 21, Android SDK 36 (ANDROID_HOME), and for a signed APK
# NIAN_KEYSTORE / NIAN_KEYSTORE_PASSWORD / NIAN_KEY_ALIAS in the environment.
# Optional: NIAN_ELECTRON_DIST (an unpacked Electron 45 directory) for offline desktop builds.
set -Eeuo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
VERSION="$(node -p "require('./client/package.json').version")"
mkdir -p "$ROOT/release"
OUT="$(mktemp -d "$ROOT/release/$VERSION.XXXXXX")"
OUT_NATIVE="$OUT"
if command -v cygpath >/dev/null; then OUT_NATIVE="$(cygpath -m "$OUT")"; fi
mkdir -p "$OUT"
unset ELECTRON_RUN_AS_NODE VITE_DEMO
echo "› Nian $VERSION"

echo "› tests"
(cd server && go test ./...)
(cd client && npx vitest run --reporter=dot)

echo "› relay (linux/amd64, linux/arm64)"
for arch in amd64 arm64; do
  (cd server && CGO_ENABLED=0 GOOS=linux GOARCH=$arch go build -trimpath -ldflags="-s -w -X main.version=$VERSION" -o "$OUT/nian-server-linux-$arch" .)
done

echo "› web bundle"
(cd client && npx tsc --noEmit -p . && npx vite build)

if [[ -z "${SKIP_DESKTOP:-}" ]]; then
  desktop=()
  case "$(uname -s)" in
    MINGW*|MSYS*|CYGWIN*) [[ -n "${SKIP_WINDOWS:-}" ]] || desktop=(--win) ;;
    Darwin) desktop=(--mac) ;;
    Linux) desktop=(--linux) ;;
  esac
  extra=()
  [[ -n "${NIAN_ELECTRON_DIST:-}" ]] && extra+=(-c.electronDist="$NIAN_ELECTRON_DIST")
  if [[ ${#desktop[@]} -gt 0 ]]; then
    (cd client && npx electron-builder "${desktop[@]}" --publish never "--config.directories.output=$OUT_NATIVE/desktop" ${extra[@]+"${extra[@]}"})
    for f in "$OUT"/desktop/Nian-*"$VERSION"*.{exe,AppImage,deb,dmg}; do
      [[ ! -f "$f" ]] || cp "$f" "$OUT/"
    done
  fi
fi

if [[ -z "${SKIP_ANDROID:-}" ]]; then
  echo "› Android"
  [[ -n "${NIAN_KEYSTORE:-}" ]] || { echo 'Set NIAN_KEYSTORE to sign Android releases, or set SKIP_ANDROID=1.' >&2; exit 1; }
  (cd client && npx cap sync android)
  (cd client/android && ./gradlew assembleRelease --console=plain)
  apk=client/android/app/build/outputs/apk/release/app-release.apk
  cp "$apk" "$OUT/Nian-$VERSION.apk"
fi

echo "› download site"
mkdir -p "$OUT/web"
cp -r web/. "$OUT/web/"
if compgen -G "$OUT/Nian-*$VERSION*" >/dev/null; then
  node scripts/stage-downloads.mjs "$OUT" "$OUT/web/download"
fi
cp "$ROOT/deploy/install.sh" "$OUT/"
(
  cd "$OUT"
  if command -v sha256sum >/dev/null; then
    sha256sum nian-server-linux-amd64 nian-server-linux-arm64
  else
    shasum -a 256 nian-server-linux-amd64 nian-server-linux-arm64
  fi
) > "$OUT/SHA256SUMS-server.txt"
echo "✓ artifacts in $OUT"

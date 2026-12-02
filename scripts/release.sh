#!/usr/bin/env bash
# Build every artifact into ./release and stage the download site in ./release/web.
#
#   scripts/release.sh              # server + web + Windows + Android
#   SKIP_ANDROID=1 scripts/release.sh
#
# Requirements: Go ≥1.26, Node ≥22, JDK 21, Android SDK 36 (ANDROID_HOME), and for a signed APK
# NIAN_KEYSTORE / NIAN_KEYSTORE_PASSWORD / NIAN_KEY_ALIAS in the environment.
# Optional: NIAN_ELECTRON_DIST (an unpacked Electron 45 directory) for offline desktop builds.
set -Eeuo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
VERSION="$(node -p "require('./client/package.json').version")"
OUT="$ROOT/release"
mkdir -p "$OUT"
unset ELECTRON_RUN_AS_NODE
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

if [[ -z "${SKIP_WINDOWS:-}" ]]; then
  echo "› Windows"
  extra=()
  [[ -n "${NIAN_ELECTRON_DIST:-}" ]] && extra+=(-c.electronDist="$NIAN_ELECTRON_DIST")
  (cd client && npx electron-builder --win --publish never "${extra[@]}")
  cp client/release/Nian-Setup-"$VERSION".exe client/release/Nian-Portable-"$VERSION".exe "$OUT/"
fi

if [[ -z "${SKIP_ANDROID:-}" ]]; then
  echo "› Android"
  (cd client && npx cap sync android && node scripts/icons.mjs)
  [[ -n "${NIAN_KEYSTORE:-}" ]] || echo "  ! NIAN_KEYSTORE not set — the APK will be unsigned"
  (cd client/android && ./gradlew assembleRelease --console=plain)
  apk=client/android/app/build/outputs/apk/release/app-release.apk
  [[ -f "$apk" ]] || apk=client/android/app/build/outputs/apk/release/app-release-unsigned.apk
  cp "$apk" "$OUT/Nian-$VERSION.apk"
fi

echo "› download site"
rm -rf "$OUT/web" && cp -r web "$OUT/web" && mkdir -p "$OUT/web/download"
cd "$OUT"
files=()
for f in Nian-"$VERSION".apk Nian-Setup-"$VERSION".exe Nian-Portable-"$VERSION".exe; do [[ -f "$f" ]] && cp "$f" web/download/ && files+=("$f"); done
(cd web/download && sha256sum "${files[@]}" > SHA256SUMS.txt)
node -e '
const fs = require("fs"), path = require("path");
const v = process.argv[1], dir = "web/download";
const sums = Object.fromEntries(fs.readFileSync(path.join(dir, "SHA256SUMS.txt"), "utf8").trim().split("\n").map(l => l.split(/\s+\*?/)).map(([h, n]) => [n, h]));
const pick = (k, n) => fs.existsSync(path.join(dir, n)) ? { [k]: { name: n, sha256: sums[n], size: fs.statSync(path.join(dir, n)).size } } : {};
const files = { ...pick("apk", `Nian-${v}.apk`), ...pick("exe", `Nian-Setup-${v}.exe`), ...pick("portable", `Nian-Portable-${v}.exe`) };
fs.writeFileSync(path.join(dir, "release.json"), JSON.stringify({ version: v, date: new Date().toISOString(), files }, null, 2));
' "$VERSION"
cp "$ROOT/deploy/install.sh" "$OUT/"
sha256sum nian-server-linux-* > SHA256SUMS-server.txt
echo "✓ artifacts in $OUT"
cat web/download/SHA256SUMS.txt

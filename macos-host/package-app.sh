#!/bin/zsh
set -euo pipefail

repo_root="${0:A:h:h}"
host_root="$repo_root/macos-host"
worker_root="$repo_root/macos-worker"
app_root="$host_root/dist/DeskFlow.app"
resources="$app_root/Contents/Resources"

(cd "$repo_root/frontend" && npm run build:macos)

swift build --package-path "$host_root" -c release

if [[ ! -x "$host_root/.build/arm64-apple-macosx/release/DeskFlowMacHost" ]]; then
  print -u2 "DeskFlowMacHost release binary was not produced"
  exit 1
fi
if [[ ! -x "$worker_root/bin-self-contained/DeskFlowWorker" ]]; then
  print -u2 "Self-contained Worker was not produced"
  exit 1
fi
if [[ ! -f "$repo_root/frontend/dist-macos/index.html" ]]; then
  print -u2 "frontend/dist-macos/index.html was not found"
  exit 1
fi

signing_identity="${DESKFLOW_CODESIGN_IDENTITY:-}"
if [[ -z "$signing_identity" ]]; then
  signing_identity="$(security find-identity -v -p codesigning | sed -nE 's/^[[:space:]]*[0-9]+\) [[:xdigit:]]+ "(Apple Development:[^"]+)"$/\1/p' | head -n 1)"
fi
if [[ -z "$signing_identity" ]] || ! security find-identity -v -p codesigning | grep -Fq "\"$signing_identity\""; then
  print -u2 "A valid code signing identity was not found. Set DESKFLOW_CODESIGN_IDENTITY to a trusted local development identity."
  exit 1
fi

rm -rf "$app_root"
mkdir -p "$app_root/Contents/MacOS" "$resources/frontend/dist"
cp "$host_root/.build/arm64-apple-macosx/release/DeskFlowMacHost" "$app_root/Contents/MacOS/DeskFlowMacHost"
cp "$host_root/Info.plist" "$app_root/Contents/Info.plist"
cp "$repo_root/frontend/public/DeskFlow.ico" "$resources/DeskFlow.ico"
cp "$repo_root/scripts/ios/renew_wda.py" "$resources/renew_wda.py"
cp -R "$repo_root/frontend/dist-macos/." "$resources/frontend/dist/"
cp -R "$worker_root/bin-self-contained/." "$resources/"
chmod +x "$app_root/Contents/MacOS/DeskFlowMacHost" "$resources/DeskFlowWorker"

# A named identity keeps the designated requirement stable across builds.
# Ad-hoc signatures bind Screen Recording grants to each executable hash.
codesign --force --deep --sign "$signing_identity" "$app_root" >/dev/null

print "Created $app_root"

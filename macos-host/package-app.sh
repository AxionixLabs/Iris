#!/bin/zsh
set -euo pipefail

repo_root="${0:A:h:h}"
host_root="$repo_root/macos-host"
worker_root="$repo_root/macos-worker"
app_root="$host_root/dist/DeskFlow.app"
resources="$app_root/Contents/Resources"

swift build --package-path "$host_root" -c release

if [[ ! -x "$host_root/.build/arm64-apple-macosx/release/DeskFlowMacHost" ]]; then
  print -u2 "DeskFlowMacHost release binary was not produced"
  exit 1
fi
if [[ ! -x "$worker_root/bin-self-contained/DeskFlowWorker" ]]; then
  print -u2 "Self-contained Worker was not produced"
  exit 1
fi
if [[ ! -f "$repo_root/frontend/dist/index.html" ]]; then
  print -u2 "frontend/dist/index.html was not found"
  exit 1
fi

rm -rf "$app_root"
mkdir -p "$app_root/Contents/MacOS" "$resources/frontend/dist"
cp "$host_root/.build/arm64-apple-macosx/release/DeskFlowMacHost" "$app_root/Contents/MacOS/DeskFlowMacHost"
cp "$host_root/Info.plist" "$app_root/Contents/Info.plist"
cp "$repo_root/frontend/public/DeskFlow.ico" "$resources/DeskFlow.ico"
cp -R "$repo_root/frontend/dist/." "$resources/frontend/dist/"
cp -R "$worker_root/bin-self-contained/." "$resources/"
chmod +x "$app_root/Contents/MacOS/DeskFlowMacHost" "$resources/DeskFlowWorker"

# Re-sign the assembled bundle after copying resources so Finder and LaunchServices
# see a valid local application bundle. This is ad-hoc signing only; distribution
# signing and notarization remain outside the Phase 2 scope.
codesign --force --deep --sign - "$app_root" >/dev/null

print "Created $app_root"

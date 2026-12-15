# Films the README video. A scene's .setup.yaml runs unfilmed, then the scene itself is recorded.
# fresh-* scenes use FRESH_APP, a build whose demo starts with one day; the numbered scenes use the app
# under test, built with a long demo history.
mkdir -p "$out/video"
scenes="$here/video/scenes"
export MAESTRO_DAY
MAESTRO_DAY="$(date -v-1d +%Y-%m-%d)"
failed=0

film() {
  for scene in "$scenes"/$1*.yaml; do
    name="$(basename "$scene" .yaml)"
    case "$name" in *.setup) continue ;; esac
    if [ -f "$scenes/$name.setup.yaml" ]; then
      maestro_run "$name-setup" "$scenes/$name.setup.yaml" || { failed=1; continue; }
    fi
    xcrun simctl io "$udid" recordVideo --codec=h264 --force "$out/video/$name.mov" >/dev/null 2>&1 &
    recorder=$!
    sleep 2
    maestro_once "$name" "$scene" || failed=1
    sleep 1
    kill -INT "$recorder" 2>/dev/null || true
    wait "$recorder" || true
  done
}

install_app() {
  xcrun simctl uninstall "$udid" "$bundle"
  xcrun simctl install "$udid" "$1"
}

if [ -n "${FRESH_APP:-}" ]; then
  install_app "$FRESH_APP"
  maestro_run demo "$here/flows/demo.yaml"
  film fresh-
  install_app "$app"
fi
maestro_run start "$here/video/start.yaml"
film '[0-9]'
[ "$failed" = 0 ]

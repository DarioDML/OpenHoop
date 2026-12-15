# Films one stage of the README video. The app under test is a demo build with that stage's history;
# VIDEO_STAGE picks the scenes, such as d01 for d01-*.yaml. A scene's .setup.yaml runs unfilmed.
stage="${VIDEO_STAGE:?set VIDEO_STAGE to a scene prefix such as d01}"
mkdir -p "$out/video"
scenes="$here/video/scenes"
export MAESTRO_DAY
MAESTRO_DAY="$(date -v-1d +%Y-%m-%d)"
failed=0

maestro_run start "$here/video/start.yaml"
for scene in "$scenes/$stage"-*.yaml; do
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
[ "$failed" = 0 ]

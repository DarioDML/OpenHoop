# Films one stage of the film on the features page. The app under test is a demo build with that stage's history;
# VIDEO_STAGE picks the scenes, such as d01 for d01-*.yaml. A scene's .setup.yaml runs unfilmed.
stage="${VIDEO_STAGE:?set VIDEO_STAGE to a scene prefix such as d01}"
mkdir -p "$out/video"
scenes="$here/video/scenes"
export MAESTRO_DAY
MAESTRO_DAY="$(date -v-1d +%Y-%m-%d)"
failed=0

# A background job of a script ignores SIGINT, which is how recordVideo is told to finish the file.
record() {
  python3 -c 'import os, signal, sys; signal.signal(signal.SIGINT, signal.SIG_DFL); os.execvp(sys.argv[1], sys.argv[1:])' \
    xcrun simctl io "$udid" recordVideo --codec=h264 --force "$1.mov" >"$1.log" 2>&1 &
  recorder=$!
}

maestro_run start "$here/video/start.yaml"
for scene in "$scenes/$stage"-*.yaml; do
  clip="$(basename "$scene" .yaml)"
  case "$clip" in *.setup) continue ;; esac
  if [ -f "$scenes/$clip.setup.yaml" ]; then
    maestro_run "$clip-setup" "$scenes/$clip.setup.yaml" || { failed=1; continue; }
  fi
  record "$out/video/$clip"
  sleep 2
  maestro_once "$clip" "$scene" || failed=1
  sleep 5
  kill -INT "$recorder" 2>/dev/null || true
  wait "$recorder" || true
  [ -s "$out/video/$clip.mov" ] || { echo "No footage for $clip, see $clip.log" >&2; failed=1; }
done
[ "$failed" = 0 ]

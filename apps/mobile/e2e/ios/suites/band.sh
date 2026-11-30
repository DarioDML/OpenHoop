(cd "$here/../../../.." && npx tsx apps/mobile/e2e/ios/ble-mock/serve-band.mts) > "$out/band.log" 2>&1 &
for _ in $(seq 1 60); do
  grep -q 'simulated band' "$out/band.log" && break
  sleep 1
done
grep -q 'simulated band' "$out/band.log" || { cat "$out/band.log"; exit 1; }
maestro_run band -e SINCE="$(date -v-10d +%Y-%m-%d)" "$here/flows/band.yaml"
maestro_run band-health "$here/flows/band-health.yaml"
grep -c '^write' "$out/band.log"

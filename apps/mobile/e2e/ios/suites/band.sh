(cd "$here/../../../.." && npx tsx apps/mobile/e2e/ios/ble-mock/serve-band.mts) > "$out/band.log" 2>&1 &
for _ in $(seq 1 60); do
  grep -q 'simulated band' "$out/band.log" && break
  sleep 1
done
grep -q 'simulated band' "$out/band.log" || { cat "$out/band.log"; exit 1; }
flow_env=(-e SINCE="$(date -v-10d +%Y-%m-%d)")
maestro_flows stop "$here/flows/band.yaml" "$here/flows/band-health.yaml"
grep -c '^write' "$out/band.log"

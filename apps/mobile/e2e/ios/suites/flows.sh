failed=0
for flow in "$here"/flows/[0-9]*.yaml; do
  maestro_run "$(basename "$flow" .yaml)" "$flow" || failed=1
done
[ "$failed" = 0 ]

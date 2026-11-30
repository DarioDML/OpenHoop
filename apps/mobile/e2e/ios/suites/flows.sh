for flow in "$here"/flows/[0-9]*.yaml; do
  maestro_run "$(basename "$flow" .yaml)" "$flow"
done

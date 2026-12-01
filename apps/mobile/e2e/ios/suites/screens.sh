maestro_run demo "$here/flows/demo.yaml"
node "$here/routes.mjs" > "$out/routes.yaml"
maestro_run routes "$out/routes.yaml"
node "$here/same-screens.mjs" "$out/maestro-routes/routes/takeScreenshot"

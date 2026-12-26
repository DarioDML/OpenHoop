node "$here/routes.mjs" > "$out/routes.yaml"
maestro_flows stop "$here/flows/demo.yaml" "$out/routes.yaml"
node "$here/same-screens.mjs" "$out/maestro-routes/routes/takeScreenshot"

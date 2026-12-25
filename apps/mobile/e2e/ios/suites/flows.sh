# The first flow ends by starting the app with Maestro's default of every permission allowed. The driver remembers that for
# its session and would answer the prompts that later flows test, so those get a session of their own.
flows=("$here"/flows/[0-9]*.yaml)
failed=0
maestro_flows continue "${flows[0]}" || failed=1
maestro_flows continue "${flows[@]:1}" || failed=1
[ "$failed" = 0 ]

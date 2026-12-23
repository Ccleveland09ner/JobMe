#!/bin/sh
# PERF-026: idle frame rates and main-thread time on the street and at the desk.
# Run from the repository root with the stand-in and `next start -p 3999` up:
#   sh docs/performance/benchmarks/2026-12-23/run-026.sh before|after
B=docs/performance/benchmarks
D=$B/2026-12-23
for s in street street-rest desk desk-reduced; do
  timeout 600 node $B/2026-12-19/cdp-run.mjs $D/sc-026-$s.json > $D/out/026-$1-$s.json 2>/dev/null
  node -e 'const j=require(require("path").resolve(process.argv[1]));for(const r of j.results)console.log(process.argv[2],process.argv[3],JSON.stringify({leaving:r.leaving,fps:r.idleRenderedFps,mainMsPerS:r.idleMainThreadMsPerS,scriptMsPerS:r.idleScriptMsPerS,draws:r.idleDrawsPerFrame}))' $D/out/026-$1-$s.json $1 $s
done

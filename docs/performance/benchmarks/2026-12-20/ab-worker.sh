#!/bin/sh
# PERF-028 A/B: alternates cold landing loads with the page painting its own
# textures (Worker hidden) and with the pixel worker; one JSON line per run.
# Run from the repository root with the stand-in and `next start -p 3999` up.
B=docs/performance/benchmarks
D=$B/2026-12-20
for i in 1 2 3 4; do
  for v in off on; do
    timeout 120 node $B/2026-12-19/cdp-run.mjs $D/sc-028-$v.json > $D/out/028-ab-$v-$i.json 2>/dev/null
    node -e 'const r=require(require("path").resolve(process.argv[1])).results[0];const lv=r.leaving||1e9;const before=r.longTaskList.filter(t=>t[0]<lv);console.log(JSON.stringify({v:process.argv[2],i:process.argv[3],leaving:r.leaving,longestBefore:Math.max(0,...before.map(t=>t[1])),busyBefore:before.reduce((a,t)=>a+t[1],0)}))' $D/out/028-ab-$v-$i.json $v $i
  done
done

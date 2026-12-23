#!/bin/sh
# PERF-028 A/B again, on the Intel GPU ("gpu": true). The 2026-12-20 runs left the flag out and so ran on SwiftShader.
# Alternates cold landing loads with the page painting its own textures (Worker hidden) and with the pixel worker.
# Run from the repository root with the stand-in and `next start -p 3999` up.
B=docs/performance/benchmarks
D=$B/2026-12-23
for i in 1 2 3 4; do
  for v in off on; do
    timeout 120 node $B/2026-12-19/cdp-run.mjs $D/sc-028-gpu-$v.json > $D/out/028-gpu-$v-$i.json 2>/dev/null
    node -e 'const r=require(require("path").resolve(process.argv[1])).results[0];const lv=r.leaving||1e9;const before=r.longTaskList.filter(t=>t[0]<lv);console.log(JSON.stringify({v:process.argv[2],i:process.argv[3],gl:r.webgl.slice(0,28),leaving:r.leaving,firstDraw:r.firstDrawMs,longestBefore:Math.max(0,...before.map(t=>t[1])),busyBefore:before.reduce((a,t)=>a+t[1],0)}))' $D/out/028-gpu-$v-$i.json $v $i
  done
done

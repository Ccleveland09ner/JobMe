const r=require(process.argv[2]); const s=r.summary; const f=(k)=>s[k]?`${s[k].median} [${s[k].min}–${s[k].max}]`:"-";
console.log("##", s.label, "| runs", s.runs);
for (const k of ["ttfb","fcp","lcp","cls","longTasks","longestTask","tbtApprox","firstDrawMs","requests","transferKB","idleRenderedFps","idleDrawsPerFrame","idleTrisPerFrame","idleMainThreadMsPerS","idleScriptMsPerS","jsHeapMB"]) console.log(" ",k, f(k));
const x=r.results[0]; console.log("  lcpEl",x.lcpEl,"| finalUrl",x.finalUrl); console.log("  byType",JSON.stringify(x.byType)); console.log("  big",x.big.join(" | "));
console.log("  responsiveAt(ms, end of last long task>500ms) per run:", r.results.map(y=>{const big=y.longTaskList.filter(([a,d])=>d>500);return big.length?Math.max(...big.map(([a,d])=>a+d)):0}).join(", "));
if (x.bfcache) console.log("  bfcache", r.results.map(y=>JSON.stringify(y.bfcache)).join(" ; "));

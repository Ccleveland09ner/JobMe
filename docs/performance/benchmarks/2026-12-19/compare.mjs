// node compare.mjs <baseline.json> <after.json> [...more after files]
import fs from "node:fs";
const keys = ["fcp", "lcp", "firstDrawMs", "longestTask", "tbtApprox", "longTasks", "jsHeapMB", "idleRenderedFps", "idleMainThreadMsPerS"];
const load = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const fmt = (s) => (s ? `${s.median} [${s.min}–${s.max}]` : "—");
const files = process.argv.slice(2);
const docs = files.map(load);
console.log(["metric", ...files.map((f) => f.split(/[\\/]/).slice(-2).join("/"))].join(" | "));
for (const k of keys) console.log([k, ...docs.map((d) => fmt(d.summary?.[k]))].join(" | "));

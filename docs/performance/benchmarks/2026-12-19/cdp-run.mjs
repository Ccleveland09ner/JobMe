// Headless-Chrome lab runner over CDP (Node 24 built-in WebSocket).
// node cdp-run.mjs <scenario.json>  -> prints JSON results per run.
// scenario: { url, runs, profile: "desktop"|"mobile", cache: "cold"|"warm", cookie?, idleMs, settleMs, label,
//             instr?: "full", cpuProfile?, bfcache?, blockUrls?: string[], shots?: number[], shotDir?, shotPrefix?,
//             saveProfile?: path prefix for the raw .cpuprofile, preScript?: JS run before the page's own (e.g. "window.Worker=undefined;"),
//             reducedMotion?: true emulates prefers-reduced-motion: reduce }
// Per run, `leaving` is when the loading screen started to open (ms after navigation; 0 if it never did).
// cookie: "MINT" mints a fake signed-in session with mint.mjs (stand-in Supabase only; never a real project).
// CHROME: set the CHROME env var if Chrome is not at the Windows default path.
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const sc = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
if (sc.cookie === "MINT") sc.cookie = execFileSync(process.execPath, [fileURLToPath(new URL("./mint.mjs", import.meta.url))], { encoding: "utf8" }).trim();
const CHROME = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const port = 9300 + Math.floor(Math.random() * 500);

const INSTR = `
(() => {
  const W = window; W.__perf = { lcp: 0, lcpEl: null, lcpSize: 0, fcp: 0, cls: 0, longtasks: [], draws: 0, tris: 0, frames: [], glCtx: 0 };
  try {
    new PerformanceObserver(l => { for (const e of l.getEntries()) { W.__perf.lcp = e.startTime; W.__perf.lcpSize = e.size; const el = e.element; W.__perf.lcpEl = el ? (el.tagName + (el.id ? '#'+el.id : '') + ' "' + (el.textContent||'').trim().slice(0,40) + '"' + (e.url ? ' url=' + e.url : '')) : (e.url || null); } }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver(l => { for (const e of l.getEntries()) if (e.name === 'first-contentful-paint') W.__perf.fcp = e.startTime; }).observe({ type: 'paint', buffered: true });
    new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) W.__perf.cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
    new PerformanceObserver(l => { for (const e of l.getEntries()) W.__perf.longtasks.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true });
  } catch (e) {}
  W.__perf.leaving = 0; new MutationObserver(() => { if (!W.__perf.leaving && document.querySelector(".loading-screen[data-leaving]")) W.__perf.leaving = Math.round(performance.now()); }).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-leaving"] }); W.__perf.glMs = 0; W.__perf.slowGl = []; W.__perf.glByFn = {}; W.__perf.programs = 0; W.__perf.texUploads = 0;
  const timeAll = (proto) => {
    if (!proto) return;
    for (const fn of Object.getOwnPropertyNames(proto)) {
      let d; try { d = Object.getOwnPropertyDescriptor(proto, fn); } catch { continue; }
      if (!d || typeof d.value !== 'function' || fn === 'constructor') continue;
      const orig = d.value;
      proto[fn] = function (...a) { const t = performance.now(); try { return orig.apply(this, a); } finally { const dt = performance.now() - t; W.__perf.glMs += dt; W.__perf.glByFn[fn] = (W.__perf.glByFn[fn] || 0) + dt; if (fn === 'linkProgram') { W.__perf.programs++; try { a[0].__lt = Math.round(t); } catch (e) {} } if (fn === 'shaderSource') { try { a[0].__src = a[1]; } catch (e) {} } if (fn === 'attachShader') { try { (a[0].__sh = a[0].__sh || []).push(a[1]); } catch (e) {} } if (fn === 'linkProgram' && W.__DUMP_DEPTH) { try { const src = a[0].__sh.map(x => x.__src || '').join(String.fromCharCode(10)); if (src.indexOf('MeshDepthMaterial') >= 0) (W.__perf.depthProgs = W.__perf.depthProgs || []).push([Math.round(t), src]); } catch (e) {} } if (fn === 'texImage2D' || fn === 'texSubImage2D') W.__perf.texUploads++; if (dt > 40 && W.__perf.slowGl.length < 60) W.__perf.slowGl.push([Math.round(t), Math.round(dt), fn, (typeof a[1] === 'number' ? '0x' + a[1].toString(16) : '') + (a[0] && a[0].__lt !== undefined ? ' linkedAt=' + a[0].__lt : ''), ((() => { const L = Error.stackTraceLimit; Error.stackTraceLimit = 60; const st = new Error().stack; Error.stackTraceLimit = L; return st; })() || '').split(String.fromCharCode(10)).slice(2, 60).map(x => x.trim().split(location.origin + '/_next/static/chunks/').join('').replace('at ', '').slice(0, 48)).join(' | ')]); } };
    }
  };
  if (W.__INSTR_FULL) { timeAll(W.WebGL2RenderingContext && WebGL2RenderingContext.prototype); timeAll(W.WebGLRenderingContext && WebGLRenderingContext.prototype); }
  const wrap = (proto) => {
    if (!proto) return;
    for (const [fn, cIdx, instIdx, mode] of [['drawElements',1,-1,0],['drawArrays',2,-1,1],['drawElementsInstanced',1,4,0],['drawArraysInstanced',2,3,1]]) {
      const orig = proto[fn]; if (!orig) continue;
      proto[fn] = function (...a) { W.__perf.draws++; const prim = a[0]; const n = a[cIdx] * (instIdx >= 0 ? a[instIdx] : 1); if (prim === 4) W.__perf.tris += n / 3; return orig.apply(this, a); };
    }
  };
  wrap(W.WebGL2RenderingContext && WebGL2RenderingContext.prototype);
  wrap(W.WebGLRenderingContext && WebGLRenderingContext.prototype);
  const gc = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (t, ...r) { if (/webgl/.test(t)) W.__perf.glCtx++; return gc.call(this, t, ...r); };
  // A frame "rendered" if any draw happened since the previous rAF tick.
  let last = 0;
  const tick = (ts) => { if (W.__perf.draws !== last) { W.__perf.frames.push([Math.round(ts), W.__perf.draws - last]); last = W.__perf.draws; } requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
})();`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "perf-chrome-"));
  const args = [`--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, "--headless=new", "--no-first-run", "--no-default-browser-check", ...(sc.gpu ? ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"] : ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"]), "--autoplay-policy=no-user-gesture-required", "--window-size=1366,768", "about:blank"];
  const proc = spawn(CHROME, args, { stdio: "ignore" });
  for (let i = 0; i < 50; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/json/version`); if (r.ok) return { proc, dir, ver: (await r.json()).Browser }; } catch {} await sleep(200); }
  throw new Error("chrome did not start");
}

function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0; const pending = new Map(); const listeners = [];
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { const p = pending.get(d.id); pending.delete(d.id); d.error ? p.rej(new Error(JSON.stringify(d.error))) : p.res(d.result); } else if (d.method) listeners.forEach((l) => l(d)); };
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
  return new Promise((r) => (ws.onopen = () => r({ ws, send, on: (f) => listeners.push(f) })));
}

const PROFILES = {
  desktop: { cpu: 1, net: null, mobile: false, w: 1366, h: 768, dpr: 1 },
  // Lighthouse-like mobile: 4x CPU slowdown, 150ms RTT, ~1.6 Mbps down / 750 Kbps up.
  mobile: { cpu: 4, net: { latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 }, mobile: true, w: 412, h: 823, dpr: 1.75 },
};

let proc, dir, ver, browser;
const prof = PROFILES[sc.profile ?? "desktop"];
const results = [];

for (let run = 0; run < (sc.runs ?? 5); run++) {
  if (!browser || !sc.sharedBrowser) { if (proc) { proc.kill(); await sleep(800); try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} } ({ proc, dir, ver } = await launch()); browser = await connect((await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl); }
  const { browserContextId } = await browser.send("Target.createBrowserContext", {});
  const { targetId } = await browser.send("Target.createTarget", { url: "about:blank", browserContextId });
  const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true });
  const s = (m, p) => browser.send(m, p, sessionId);
  const reqs = new Map(); let bytes = 0; const bfEvents = [];
  browser.on((d) => {
    if (d.sessionId !== sessionId) return;
    if (d.method === "Network.responseReceived") { const r = d.params.response; reqs.set(d.params.requestId, { url: r.url, status: r.status, type: d.params.type, proto: r.protocol, fromCache: r.fromDiskCache || r.fromServiceWorker, mime: r.mimeType }); }
    if (d.method === "Network.loadingFinished") { bytes += d.params.encodedDataLength; const q = reqs.get(d.params.requestId); if (q) q.bytes = d.params.encodedDataLength; }
    if (d.method === "Page.backForwardCacheNotUsed") bfEvents.push(d.params);
  });
  await s("Page.enable"); await s("Network.enable"); await s("Performance.enable"); await s("Runtime.enable");
  if (sc.blockUrls) await s("Network.setBlockedURLs", { urls: sc.blockUrls });
  await s("Page.addScriptToEvaluateOnNewDocument", { source: (sc.preScript ?? "") + (sc.instr === "full" ? "window.__INSTR_FULL=1;" : "") + (sc.dumpDepth ? "window.__DUMP_DEPTH=1;" : "") + INSTR });
  await s("Emulation.setDeviceMetricsOverride", { width: prof.w, height: prof.h, deviceScaleFactor: prof.dpr, mobile: prof.mobile });
  if (prof.cpu > 1) await s("Emulation.setCPUThrottlingRate", { rate: prof.cpu });
  if (sc.reducedMotion) await s("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  if (prof.net) await s("Network.emulateNetworkConditions", { offline: false, ...prof.net });
  if (sc.cookie) { const [name, ...v] = sc.cookie.split("="); await s("Network.setCookie", { name, value: v.join("="), domain: "localhost", path: "/" }); }
  if (sc.cache === "warm") { await s("Page.navigate", { url: sc.url }); await sleep(sc.settleMs ?? 15000); await s("Page.navigate", { url: "about:blank" }); await sleep(500); reqs.clear(); bytes = 0; }
  if (sc.cpuProfile) { await s("Profiler.enable"); await s("Profiler.setSamplingInterval", { interval: 500 }); await s("Profiler.start"); }
  await s("Page.navigate", { url: sc.url });
  const navT0 = Date.now(); const shotLog = [];
  if (sc.shots) { for (const t of sc.shots) { const wait = t - (Date.now() - navT0); if (wait > 0) await sleep(wait); const asked = Date.now() - navT0; const img = await s("Page.captureScreenshot", { format: "jpeg", quality: 60 }); const got = Date.now() - navT0; shotLog.push({ requestedMs: t, askedAtMs: asked, capturedAtMs: got }); fs.writeFileSync(`${sc.shotDir}/${sc.shotPrefix}-run${run}-${t}ms.jpg`, Buffer.from(img.data, "base64")); } await sleep(Math.max(0, (sc.settleMs ?? 15000) - (Date.now() - navT0))); } else
  await sleep(sc.settleMs ?? 15000);
  let cpuProf = null;
  if (sc.cpuProfile) { cpuProf = (await s("Profiler.stop")).profile; if (sc.saveProfile) fs.writeFileSync(sc.saveProfile + "-" + run + ".cpuprofile", JSON.stringify(cpuProf)); }
  const m1 = Object.fromEntries((await s("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
  const pre = JSON.parse((await s("Runtime.evaluate", { expression: "JSON.stringify({p: window.__perf, nav: performance.getEntriesByType('navigation')[0]?.toJSON(), res: performance.getEntriesByType('resource').map(r=>({n:r.name.replace(location.origin,''), s:Math.round(r.startTime), e:Math.round(r.responseEnd), t:r.transferSize, i:r.initiatorType, rb:r.renderBlockingStatus})), url: location.href, webgl: (()=>{const g=document.createElement('canvas').getContext('webgl2'); if(!g) return false; const e=g.getExtension('WEBGL_debug_renderer_info'); return e? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : true})()})", returnByValue: true })).result.value);
  // Idle window: count rendered frames and main-thread time while nobody touches the page.
  if (sc.probe) pre.p.probe = (await s("Runtime.evaluate", { expression: sc.probe, returnByValue: true })).result.value;
  if (sc.dumpDepth) pre.p.depthProgs = { progs: pre.p.depthProgs, keys: (await s("Runtime.evaluate", { expression: "JSON.stringify((window.__gl && window.__gl.info.programs || []).filter(p => /depth/i.test(p.cacheKey.split(',')[0])).map(p => ({id: p.id, used: p.usedTimes, key: p.cacheKey})))", returnByValue: true })).result.value };
  const d0 = pre.p.draws, f0 = pre.p.frames.length, tr0 = pre.p.tris;
  await sleep(sc.idleMs ?? 10000);
  const m2 = Object.fromEntries((await s("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
  const post = JSON.parse((await s("Runtime.evaluate", { expression: "JSON.stringify(window.__perf)", returnByValue: true })).result.value);
  const idleS = (sc.idleMs ?? 10000) / 1000;
  const idleFrames = post.frames.length - f0;
  const lt = pre.p.longtasks;
  const fcp = pre.p.fcp;
  const tbt = lt.filter(([st]) => st >= fcp).reduce((a, [, d]) => a + Math.max(0, d - 50), 0);
  const byType = {};
  for (const r of reqs.values()) { const k = r.type ?? "Other"; byType[k] = byType[k] ?? { n: 0, bytes: 0 }; byType[k].n++; byType[k].bytes += r.bytes ?? 0; }
  const big = [...reqs.values()].filter((r) => (r.bytes ?? 0) > 50000).map((r) => `${r.type} ${Math.round((r.bytes ?? 0) / 1024)}KB ${r.url.replace(/^https?:\/\/[^/]+/, "").slice(0, 70)}`);
  const nav = pre.nav ?? {};
  results.push({
    run, shotLog, finalUrl: pre.url, webgl: pre.webgl, glContexts: post.glCtx,
    ttfb: Math.round(nav.responseStart ?? 0), fcp: Math.round(fcp), lcp: Math.round(pre.p.lcp), lcpEl: pre.p.lcpEl, cls: +pre.p.cls.toFixed(4),
    domContentLoaded: Math.round(nav.domContentLoadedEventEnd ?? 0), load: Math.round(nav.loadEventEnd ?? 0),
    longTasks: lt.length, longestTask: Math.max(0, ...lt.map(([, d]) => d)), tbtApprox: tbt,
    firstDrawMs: pre.p.frames[0]?.[0] ?? null, drawsAtSettle: d0, trisAtSettle: Math.round(tr0),
    requests: reqs.size, transferKB: Math.round(bytes / 1024), byType,
    idleRenderedFps: +(idleFrames / idleS).toFixed(1), idleDrawsPerFrame: idleFrames ? Math.round((post.draws - d0) / idleFrames) : 0, idleTrisPerFrame: idleFrames ? Math.round((post.tris - tr0) / idleFrames) : 0,
    idleMainThreadMsPerS: Math.round(((m2.TaskDuration - m1.TaskDuration) * 1000) / idleS), idleScriptMsPerS: Math.round(((m2.ScriptDuration - m1.ScriptDuration) * 1000) / idleS),
    jsHeapMB: +(m2.JSHeapUsedSize / 1048576).toFixed(1), domNodes: m2.Nodes,
    longTaskList: lt, leaving: pre.p.leaving, glMsAtSettle: Math.round(pre.p.glMs), programs: pre.p.programs, texUploads: pre.p.texUploads, slowGl: pre.p.slowGl, depthProgs: pre.p.depthProgs, probe: pre.p.probe, glTop: Object.entries(pre.p.glByFn).sort((a,b)=>b[1]-a[1]).slice(0,6).map(([k,v])=>k+"="+Math.round(v)), idleGlMsPerS: Math.round((post.glMs - pre.p.glMs)/idleS), idleTexUploadsPerS: +((post.texUploads - pre.p.texUploads)/idleS).toFixed(1), idlePrograms: post.programs - pre.p.programs, cpuTop: cpuProf ? topSelf(cpuProf) : undefined,
    big, renderBlocking: pre.res.filter((r) => r.rb === "blocking").map((r) => r.n.slice(0, 60)),
  });
  if (sc.bfcache) {
    await s("Page.navigate", { url: sc.bfcache }); await sleep(3000);
    const h = await s("Page.getNavigationHistory");
    await s("Page.navigateToHistoryEntry", { entryId: h.entries[h.currentIndex - 1].id }); await sleep(3000);
    results.at(-1).bfcache = bfEvents.length ? bfEvents.map((e) => e.notRestoredExplanations.map((x) => `${x.type}:${x.reason}`).join(",")) : "restored (no backForwardCacheNotUsed event)";
  }
  await browser.send("Target.closeTarget", { targetId });
  await browser.send("Target.disposeBrowserContext", { browserContextId });
}
proc.kill();
const med = (k) => { const v = results.map((r) => r[k]).filter((x) => typeof x === "number").sort((a, b) => a - b); return v.length ? { median: v[Math.floor(v.length / 2)], min: v[0], max: v.at(-1) } : null; };
const summary = { label: sc.label, url: sc.url, profile: sc.profile, cache: sc.cache, chrome: ver, runs: results.length };
for (const k of ["glMsAtSettle", "programs", "idleGlMsPerS", "ttfb", "fcp", "lcp", "cls", "domContentLoaded", "load", "longTasks", "longestTask", "tbtApprox", "firstDrawMs", "requests", "transferKB", "idleRenderedFps", "idleDrawsPerFrame", "idleTrisPerFrame", "idleMainThreadMsPerS", "idleScriptMsPerS", "jsHeapMB", "domNodes"]) summary[k] = med(k);
console.log(JSON.stringify({ summary, results }, null, 1));
try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}

function topSelf(p) {
  const byId = new Map(p.nodes.map(n => [n.id, n])); const self = new Map();
  const dts = p.timeDeltas; for (let i = 0; i < p.samples.length; i++) self.set(p.samples[i], (self.get(p.samples[i]) ?? 0) + (dts[i] ?? 0));
  const agg = new Map(); const aggUrl = new Map();
  for (const [id, us] of self) { const n = byId.get(id); const cf = n.callFrame; const u = (cf.url || "(native)").replace(/^.*\//, ""); const k = (cf.functionName || "(anon)") + " @" + u + ":" + cf.lineNumber; agg.set(k, (agg.get(k) ?? 0) + us); aggUrl.set(u, (aggUrl.get(u) ?? 0) + us); }
  const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => k + " = " + Math.round(v / 1000) + "ms");
  return { byFunction: top(agg, 25), byScript: top(aggUrl, 12) };
}

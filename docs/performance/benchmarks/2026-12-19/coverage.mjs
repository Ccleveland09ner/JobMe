// JS + CSS coverage for one URL: how much of each eager file executed / applied by the time the page settles.
// node coverage.mjs <url> <settleMs> [cookie]
import { spawn } from "node:child_process";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
const [url, settle = "12000", cookie] = process.argv.slice(2);
const port = 9850; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cov-"));
const proc = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", [`--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, "--headless=new", "--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--window-size=1366,768", "about:blank"], { stdio: "ignore" });
let ver; for (let i = 0; i < 50; i++) { try { ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); break; } catch { await sleep(200); } }
const ws = new WebSocket(ver.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map(); const ev = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { pend.get(d.id)?.(d); pend.delete(d.id); } else ev.push(d); };
const send = (method, params = {}, sessionId) => new Promise((r) => { const i = ++id; pend.set(i, (d) => r(d.result ?? d.error)); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
const { targetId } = await send("Target.createTarget", { url: "about:blank" });
const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
const s = (m, p) => send(m, p, sessionId);
await s("Page.enable"); await s("DOM.enable"); await s("CSS.enable"); await s("Network.enable");
if (cookie) { const [n, ...v] = cookie.split("="); await s("Network.setCookie", { name: n, value: v.join("="), domain: "localhost", path: "/" }); }
await s("Profiler.enable"); await s("Profiler.startPreciseCoverage", { callCount: false, detailed: true });
await s("CSS.startRuleUsageTracking");
await s("Page.navigate", { url }); await sleep(+settle);
const js = await s("Profiler.takePreciseCoverage");
const css = await s("CSS.stopRuleUsageTracking");
const out = { url, js: [], css: [] };
for (const sc of js.result) {
  if (!/_next\/static/.test(sc.url)) continue;
  const src = await s("Debugger.getScriptSource", { scriptId: sc.scriptId }).catch(() => null);
  let len = src?.scriptSource?.length;
  if (!len) { await s("Debugger.enable"); len = (await s("Debugger.getScriptSource", { scriptId: sc.scriptId }))?.scriptSource?.length ?? 0; }
  // Byte ranges with count 0 are unused; nested ranges override outer ones. Approximate by marking an array.
  const used = new Uint8Array(len);
  for (const fn of sc.functions) for (const r of fn.ranges) used.fill(r.count > 0 ? 1 : 0, r.startOffset, Math.min(r.endOffset, len));
  const u = used.reduce((a, b) => a + b, 0);
  out.js.push({ file: sc.url.replace(/^.*\//, ""), bytes: len, usedPct: len ? Math.round((u / len) * 100) : 0 });
}
const bySheet = new Map();
for (const r of css.ruleUsage) { const e = bySheet.get(r.styleSheetId) ?? { used: 0, total: 0 }; const n = r.endOffset - r.startOffset; e.total += n; if (r.used) e.used += n; bySheet.set(r.styleSheetId, e); }
for (const [sid, e] of bySheet) { const h = await s("CSS.getStyleSheetText", { styleSheetId: sid }); out.css.push({ sheet: sid, textBytes: h?.text?.length ?? 0, ruleBytes: e.total, usedPct: Math.round((e.used / e.total) * 100) }); }
console.log(JSON.stringify(out, null, 1));
proc.kill(); await sleep(500); try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
process.exit(0);

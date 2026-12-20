// H1: without WebGL (or after the canvas fails), does "Step inside" still reach a usable login form?
// node h1.mjs <mode: nowebgl|noglb> <shotDir>
import { spawn } from "node:child_process";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
const [mode, shotDir, startPath = "/"] = process.argv.slice(2);
const port = 9860; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "h1-"));
const args = [`--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, "--headless=new", "--window-size=1366,768", "about:blank"];
if (mode === "nowebgl") args.push("--disable-webgl", "--disable-3d-apis"); else args.push("--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist");
const proc = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", args, { stdio: "ignore" });
let ver; for (let i = 0; i < 50; i++) { try { ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); break; } catch { await sleep(200); } }
const ws = new WebSocket(ver.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { pend.get(d.id)?.(d); pend.delete(d.id); } };
const send = (method, params = {}, sessionId) => new Promise((r) => { const i = ++id; pend.set(i, (d) => r(d.result ?? d.error)); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
const { targetId } = await send("Target.createTarget", { url: "about:blank" });
const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
const s = (m, p) => send(m, p, sessionId);
await s("Page.enable"); await s("Network.enable"); await s("Runtime.enable");
if (mode === "noglb") await s("Network.setBlockedURLs", { urls: ["*recruiter.glb*"] });
await s("Page.navigate", { url: "http://localhost:3999" + startPath });
await sleep(8000);
const ev = async (expr) => (await s("Runtime.evaluate", { expression: expr, returnByValue: true })).result?.value;
const shot = async (n) => { const img = await s("Page.captureScreenshot", { format: "jpeg", quality: 60 }); fs.writeFileSync(`${shotDir}/h1-${mode}${startPath.replace(/\//g, "_")}-${n}.jpg`, Buffer.from(img.data, "base64")); };
const out = { mode, webgl: await ev("!!document.createElement('canvas').getContext('webgl2')") };
out.before = await ev("({url: location.pathname, buttons: [...document.querySelectorAll('button,a')].filter(b=>b.offsetParent).map(b=>b.textContent.trim()).slice(0,12)})");
await shot("0-before");
out.clicked = await ev("(()=>{const b=[...document.querySelectorAll('button,a')].find(b=>/step inside/i.test(b.textContent)&&b.offsetParent); if(!b) return false; b.click(); return true;})()");
for (const t of [2000, 6000]) { await sleep(t === 2000 ? 2000 : 4000); out["after" + t] = await ev("({url: location.pathname, email: (()=>{const e=document.querySelector('input[type=email],input[name=email]'); if(!e) return 'absent'; const r=e.getBoundingClientRect(); let o=1,n=e; while(n&&n.nodeType===1){o*=+getComputedStyle(n).opacity; n=n.parentElement;} return {visible: r.width>0&&r.height>0, opacity:o, inert: !!e.closest('[inert]')};})()})"); await shot("after" + t); }
console.log(JSON.stringify(out, null, 1));
ws.close(); proc.kill(); await sleep(500); try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
process.exit(0);

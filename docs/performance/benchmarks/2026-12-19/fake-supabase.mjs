// Local stand-in for Supabase Auth + PostgREST. Logs every request so the
// number and order of round trips per navigation can be counted.
// Usage: node fake-supabase.mjs <port> <delayMs> <logFile>
import http from "node:http";
import fs from "node:fs";

const port = Number(process.argv[2] ?? 54399);
const delay = Number(process.argv[3] ?? 0);
const logFile = process.argv[4] ?? "fake.log";

export const USER = {
  id: "00000000-0000-4000-8000-000000000001",
  aud: "authenticated",
  role: "authenticated",
  email: "perf@example.test",
  user_metadata: { username: "perf" },
  app_metadata: { provider: "email" },
  created_at: "2026-01-01T00:00:00Z",
};

const t0 = Date.now();
const server = http.createServer((req, res) => {
  const started = Date.now();
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    setTimeout(() => {
      const url = new URL(req.url, "http://x");
      const accept = req.headers["accept"] ?? "";
      const prefer = req.headers["prefer"] ?? "";
      let status = 200;
      let out = "[]";
      const headers = { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "content-range" };
      if (req.method === "OPTIONS") { status = 204; out = ""; }
      else if (url.pathname === "/auth/v1/user") {
        if ((req.headers.authorization ?? "").startsWith("Bearer ey")) out = JSON.stringify(USER);
        else { status = 401; out = JSON.stringify({ code: 401, msg: "no session" }); }
      } else if (url.pathname.startsWith("/auth/v1/")) {
        out = "{}";
      } else if (url.pathname.startsWith("/rest/v1/rpc/")) {
        out = "null";
      } else if (url.pathname.startsWith("/rest/v1/")) {
        if (prefer.includes("count=")) headers["content-range"] = "*/0";
        if (accept.includes("vnd.pgrst.object")) { status = 406; out = JSON.stringify({ code: "PGRST116", details: "0 rows", message: "JSON object requested, multiple (or no) rows returned" }); }
        if (req.method === "HEAD") out = "";
      }
      res.writeHead(status, headers);
      res.end(out);
      fs.appendFileSync(logFile, `${started - t0}\t${Date.now() - t0}\t${req.method}\t${url.pathname}${url.search.slice(0, 120)}\t${status}\n`);
    }, req.method === "OPTIONS" ? 0 : delay);
  });
});
server.listen(port, "127.0.0.1", () => console.log(`fake supabase on ${port}, delay ${delay}ms`));

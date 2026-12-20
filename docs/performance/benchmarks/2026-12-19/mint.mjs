const b64u = (s) => Buffer.from(s).toString("base64url");
const now = Math.floor(Date.now() / 1000);
const exp = now + 3600 * 24 * 30;
const user = { id: "00000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated", email: "perf@example.test", user_metadata: { username: "perf" }, app_metadata: { provider: "email" } };
const jwt = [b64u(JSON.stringify({ alg: "HS256", typ: "JWT" })), b64u(JSON.stringify({ sub: user.id, aud: "authenticated", role: "authenticated", email: user.email, exp, iat: now, session_id: "s1" })), "fakesig"].join(".");
const session = { access_token: jwt, token_type: "bearer", expires_in: exp - now, expires_at: exp, refresh_token: "fake-refresh", user };
process.stdout.write("sb-127-auth-token=base64-" + b64u(JSON.stringify(session)));

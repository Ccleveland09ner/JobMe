# Benchmarks, 2026-12-19

These are the raw lab evidence behind [01](../../01-performance-audit.md) and [06](../../06-performance-budgets.md). How to rerun them is in [07 § 1](../../07-testing-and-validation.md#1-the-local-harness).

## Setup

- **Build:** a `next build` of commit `31de1d9`, served by `next start` on port 3999.
- **Supabase:** a local stand-in (`fake-supabase.mjs`) on port 54399. All provider keys were blank, so no paid or hosted service was called.
- **Machine:** Windows 11, Intel UHD integrated GPU (ANGLE/D3D11), 8 GB RAM, Chrome 158 headless with the real GPU.

## What is here

| Path | Contents |
|---|---|
| `cdp-run.mjs`, `summ.js` | Lab runner and summariser |
| `fake-supabase.mjs`, `mint.mjs` | Supabase stand-in, and a fake-session minter that only the stand-in accepts |
| `coverage.mjs`, `h1.mjs` | JS/CSS coverage; no-3D sign-in check |
| `sc-*.json` | Scenarios. Signed-in scenarios say `"cookie": "MINT"`; no cookie value is stored. |
| `out/*.json` | Raw per-run results |
| `out/*.fake.log` | The stand-in's request log, one line per request: `start ms, end ms, method, path, status`. No headers or bodies. |
| `shots/` | Screenshots cited in the documents. The file name gives the requested time; the actual capture time is in `out/t-*.json` → `shotLog`. |
| `out/after/`, `shots/after/` | After PERF-008 and PERF-010 (same harness, same machine). `head-rerun-*` are plain HEAD rerun on the same day, for a same-conditions comparison. `node compare.mjs <before.json> <after.json>` prints the medians side by side. |

## Privacy

Nothing here contains real user data, credentials or interview content. The only account is a fake user (`perf@example.test`) that exists only inside the stand-in.

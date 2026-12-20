# 02 — Frontend, rendering and 3D performance

Part of the [JobMe performance audit](README.md). Evidence classes are defined in [01](01-performance-audit.md#evidence-classes). Lab numbers come from the harness in [07](07-testing-and-validation.md). "Intel UHD laptop" means the audit machine: Windows 11, integrated Intel UHD Graphics, Chrome 158 with ANGLE/D3D11, real GPU.

---

## 1. Architecture as it affects performance

```mermaid
flowchart TD
  subgraph Server["Server (every request is dynamic)"]
    P["proxy.ts: auth.getUser() (Auth RT #1)"] --> PG["page.tsx: requireUser() (Auth RT #2) → queries"]
  end
  subgraph Eager["Eager client JS on every route (~515–633 KB gzip)"]
    L["(building)/layout.tsx"] --> BP[BuildingProvider]
    L --> RP["ReceptionistProvider → supabase-js (static import)"]
    L --> RB["ReceptionistBubble → BubbleAnchor → three + @react-three/fiber"]
    L --> BB["BuildingBackdrop → dynamic(BuildingCanvas, ssr:false)"]
    L --> SL["StationLayer (Suspense) → page content"]
    L --> AU["LobbyMusic, StreetSounds"]
  end
  subgraph Lazy["Lazy after hydration (WebGL only)"]
    BC[BuildingCanvas chunk: fiber/gsap/drei] --> SC["ALL scenes mounted at once: Street, Landing, Lobby, Corridor, Room"]
    BC --> CH["2 × recruiter.glb clones; receptionist dressed + afro built on main thread"]
    BC --> TX["12 procedural detail textures built synchronously"]
    SC --> SH["~33–37 shader programs linked synchronously"]
  end
  PG --> L
  BB --> BC
```

**What is necessary at each stage:**

| Stage | Necessary | Present but not necessary yet |
|---|---|---|
| Landing first paint | HTML, CSS, title font | — |
| Landing interactive | Hydration; a visible way in | three.js core in the eager bundle; the 3D first frame gates the only visible CTA |
| Landing 3D | Street, sky, signposts, lettering font | Lobby, corridor and room scenes; **both** characters (GLB, afro, retexturing); lobby/room shader programs |
| Desk | Lobby, receptionist | Room recruiter rendered and animated every frame |
| Interview room | Room, recruiter | Receptionist (48k-triangle shell plus instanced curls) drawn every frame in both colour and shadow passes |

---

## 2. Bundles and code splitting

### 2.1 What every route downloads

**MEASURED** from the production build (`next build`, Turbopack) by summing the chunks referenced in each route's HTML (gzip -9; Vercel serves Brotli, which is typically somewhat smaller):

| Route | Eager JS (gzip) | Eager JS (raw) | CSS (gzip) | Heavy libraries in the eager set |
|---|---|---|---|---|
| `/` | **515 KB** | 1.84 MB | 15 KB | three + fiber (238 KB gz), supabase-js (67 KB gz), react-dom (64 KB gz) |
| `/login` | 514 KB | 1.84 MB | 14 KB | same |
| `/dashboard` | 633 KB | 2.32 MB | 14 KB | + zod (90 KB gz), react-pageflip |
| `/interview/new` | 628 KB | 2.32 MB | 14 KB | + zod, react-pageflip |
| `/settings` | 603 KB | 2.22 MB | 14 KB | + zod |
| `/reports` | 633 KB | 2.33 MB | 14 KB | + zod, react-pageflip |

Lazy 3D chunks loaded after hydration on WebGL devices:

| Chunk | gzip | Contents |
|---|---|---|
| canvas | 55 KB | fiber scene code, gsap, text geometry |
| GLB loader | 34 KB | GLTFLoader, meshopt decoder |
| receptionist dressing | 7 KB | afro and physical materials |

Assets loaded after hydration on the landing page (**MEASURED**, cold desktop run): `recruiter.glb` (700 KB gzip-encoded on the wire, 1.13 MB raw) and the typeface JSON (55 KB raw). The 8 fonts come to 183 KB. In total, **45 requests and 1,517 KB** transferred before the page settles (median of 5).

### 2.2 Root causes

| ID | Finding | Class | Evidence |
|---|---|---|---|
| F-B1 | **three.js + R3F in the eager bundle of every route.** The `dynamic(() => import("./BuildingCanvas"), { ssr: false })` split is defeated by one value import: `ReceptionistBubble` (rendered by the layout) imports `BUBBLE_ANCHOR` and `TAIL_TIP` from `BubbleAnchor.tsx`, which imports `useFrame` and `* as THREE`, and builds `THREE.Vector3`s at module scope. An import-graph trace from the layout, landing and login pages found **no other static path** to three. | VERIFIED + MEASURED (chunk in HTML) | [`ReceptionistBubble.tsx:16`](../../src/components/receptionist/ReceptionistBubble.tsx); [`BubbleAnchor.tsx:10-22`](../../src/components/receptionist/BubbleAnchor.tsx); [`layout.tsx:14,27`](../../src/app/(building)/layout.tsx) |
| F-B2 | **supabase-js in the eager bundle of every route**, including the anonymous landing. It is only used when a greeting is owed. | VERIFIED + MEASURED | [`ReceptionistProvider.tsx:37,184,203`](../../src/components/receptionist/ReceptionistProvider.tsx) |
| F-B3 | **zod (90 KB gz) on four routes** for a constants object and a plan parser. | VERIFIED + MEASURED | `LIMITS` from [`lib/schemas.ts`](../../src/lib/schemas.ts) via `SetupForm.tsx:34`, `JobDescriptionField.tsx:11`, `AccountNote.tsx:12`; `LedgerPages → report-document.ts → plan.ts → schemas.ts` |
| F-B4 | No `server-only` guards. `architecture.test.ts` guards some server modules but not `lib/resume/parse.ts` (unpdf), the distil modules or `lib/interview/*`. None reaches client code today. | VERIFIED | [`architecture.test.ts:15-21`](../../src/lib/architecture.test.ts) |
| F-B5 | gsap is used only inside the canvas chunk. drei is imported only for `useGLTF`, `Html` and `RoundedBox`. Both are fine. | VERIFIED | — |

**Fixes:** PERF-008 (F-B1), PERF-009 (F-B2, F-B3). After PERF-008 the three.js chunk is still downloaded by WebGL devices, but after hydration and off the critical path, so the page hydrates and accepts input earlier. **Expected effect:** about 238 KB gz less eager JS on every route (MEASURED chunk size). The time saved must be measured: the chunk's parse and compile cost on a 4× throttled CPU is part of the start-up long tasks (§4).

---

## 3. Next.js rendering and navigation

- **Every user route is dynamic** (`ƒ` in the build output). That is correct: every page is per-user, or (for `/`) checks the session.
  - `cacheComponents` and PPR are **not** recommended now: there is no shared content worth caching.
  - The layout's `useSearchParams` sits in a Suspense boundary with no fallback ([`StationLayer.tsx:23`](../../src/components/building/StationLayer.tsx)). If a route were ever made static, its content would be client-rendered and the LCP `<h1>` would leave the HTML ([docs: use-search-params.md:82-86](../../node_modules/next/dist/docs/01-app/03-api-reference/04-functions/use-search-params.md)).
- **Streamed redirects (MEASURED):** signed-in `/` and `/login` return 200 and redirect in-stream ([03 § 2.2](03-backend-and-ai-latency.md#22-why-the-redirect-is-streamed-b2)). Fix: PERF-004.
- **Desk actions wait for the server (VERIFIED).**
  - [`stationEffects.ts:67-84`](../../src/components/building/stationEffects.ts) only calls `router.push`.
  - The camera and lift follow the URL ([`BuildingProvider.tsx:160-162`](../../src/components/building/BuildingProvider.tsx); `stationEffects.ts:44-51`).
  - `/interview/new`, `/settings` and `/reports` have no `loading.tsx`. The docs state that dynamic routes without `loading.tsx` are not prefetched, and that navigation waits for the server ([linking-and-navigating.md:83-88](../../node_modules/next/dist/docs/01-app/01-getting-started/04-linking-and-navigating.md)).
  - Fix: PERF-014.
- **Held documents mount after the lift (VERIFIED).** The ledger, setup and reports render children only once the held object is open ([`StationLayer.tsx:44-58`](../../src/components/building/StationLayer.tsx)). The chain is:
  - lift 0.55 s;
  - measurer mount;
  - wait for `document.fonts.ready` + rAF ([`usePaginatedPages.tsx:44-89`](../../src/components/ui/usePaginatedPages.tsx));
  - react-pageflip init ([`book-engine.tsx:166`](../../src/components/ui/book-engine.tsx));
  - `OPEN_DELAY_MS = 380` (`Ledger.tsx:56`).

  Fix: PERF-035 (render into an `inert` measurer during the lift).
- **No `(building)/error.tsx` (VERIFIED).** Errors in `/`, `/login`, `/interview/new`, `/settings` and `/reports` bubble to `app/error.tsx`, which sits **above** the building layout. The canvas, WebGL context and audio are torn down and rebuilt on recovery, which costs a full 3D start-up, including shader compilation. Fix: PERF-038.

## 4. Main-thread work at start-up

**MEASURED**, landing page, cold first visit, desktop profile on the Intel UHD laptop. 5 runs, median [min–max]:

| Metric | Value |
|---|---|
| FCP = LCP (`<h1>` "JobMe") | 740 ms [368–1,248] |
| First WebGL draw | 1,271 ms [766–1,643] |
| Long tasks | 7 [6–9] |
| Longest task | **8,031 ms** [6,612–9,682] |
| TBT (approx.: sum of long-task time over 50 ms after FCP) | **11,612 ms** [10,689–14,449] |
| Main thread free of tasks > 500 ms at | 11.6 / 16.1 / 14.5 / 12.9 / 12.0 s (per run) |

**Warm repeat visit** (same browser profile; HTTP and GPU shader caches warm): TBT **2,897 ms** [2,458–4,848], longest task 1,922 ms, free at 3.6–6.4 s.

**Attribution** (diagnostic run with every WebGL call timed, plus a CPU profile; the instrumentation inflates totals):

| Cost | Evidence | Class |
|---|---|---|
| **Shader compilation and linking:** 33–37 programs linked at start-up; ~8.3–9.8 s of main-thread time spent waiting inside `getProgramInfoLog`, where three.js waits for the driver to finish each program because `renderer.debug.checkShaderErrors` defaults to `true` (`node_modules/three/src/renderers/WebGLRenderer.js:182`). This cost **mostly disappears on a warm visit**, when Chrome's GPU shader cache is populated. That is the cold-vs-warm gap of about 8.7 s TBT. | GL attribution run; cold vs warm comparison | MEASURED |
| **Receptionist dressing and afro build:** the 16 KB receptionist chunk alone took 0.6–2.7 s of self time across the profiled runs (afro geometry, retexturing, surface sampling). It runs in `useMemo` during render ([`Recruiter3D.tsx:56-59`](../../src/components/room/Recruiter3D.tsx) → [`dress.ts:171-277`](../../src/components/receptionist/character/dress.ts), [`afro.ts`](../../src/components/receptionist/character/afro.ts), [`retexture.ts:156-180`](../../src/components/receptionist/character/retexture.ts)). | CPU profile | MEASURED (desktop, unthrottled) |
| 12 procedural detail textures (~9 M pixel evaluations) built synchronously on the first material ([`textures.ts:93-265,310-321`](../../src/components/three/textures.ts)) | source | VERIFIED; share of time not isolated |
| GLB meshopt decode; 293 KB JSON chunk parse | GLB header parse | VERIFIED |
| Eager JS parse/compile (1.84 MB raw on `/`) | chunk sizes | MEASURED size; time not isolated |

**Why it matters:** the page *looks* ready at 0.7 s, but cannot respond to a click or key for about 12–16 s on a first visit to a Windows laptop with integrated graphics, and about 3.6–6.4 s on a repeat visit. Lab TBT is not field INP, but an 8 s task guarantees that any input arriving during it waits up to 8 s.

**Direct loads of `/login` and `/dashboard`** (MEASURED, timed screenshots, one cold run each). Each screenshot request has to wait for the renderer to produce a frame, so a long wait for a frame means nothing on screen can change:

| Route | What is on screen | When the next frame can be produced |
|---|---|---|
| `/login` | Clipboard form at 1.9 s, on a plain cream background. The 3D street is not drawn yet. | A request at 2.5 s waited until **11.0 s**. The form is on screen but frozen: typing, the caret and focus rings stay unchanged for about 8.5 s. |
| `/dashboard` (signed in) | An **empty cream page** at 0.9 s. | A request at 1.5 s waited until **11.4 s**, and that frame already shows the finished desk. Nothing usable is on screen for 11 s. |

Paint Timing gives `/login` and `/dashboard` an FCP of 10.9–11.4 s in this harness, even though the `/login` form was on screen at 1.9 s. The screenshots, not the FCP entry, show what the user sees. PERF-032 must collect field data before FCP on these routes is used as a budget. The desk page's own content is the 3D desk, so for `/dashboard` the blank screen is real.

**Fixes** (PERF-010, PERF-028, PERF-008):
1. **Prepare off the critical path.** After the street's first frame, call `renderer.compileAsync(scene, camera)` during idle time. It uses `KHR_parallel_shader_compile` where available, so the main thread polls instead of blocking. Set `gl.debug.checkShaderErrors = false` in production builds only, so three does not force synchronous status reads.
2. **Compile less, and later.** Keep the lobby, corridor and room (and their characters) out of the first render on the street, so their programs compile in the background or on approach. Keep **mounting** them, so the walk is seamless, but use `visible={false}` plus an explicit `compileAsync` before the walk.
3. **Bake what is deterministic.** Generate the detail textures and the receptionist's dressed maps at build time (or in a Web Worker / `OffscreenCanvas`). The tests already pin the pixels (`textures.test.ts`), so the visual result is identical.
4. **Defer the characters on the landing page.** Neither character is visible from the street. Start loading the GLB and dressing the receptionist after the first street frame, during idle time or on "Step inside". Direct desk or room loads keep today's behaviour.

Each fix must be measured on its own with the cold and warm landing scenarios. The attribution above shows **where** time goes on one GPU/driver. Shader compilation cost varies widely across GPUs and backends (Metal, Vulkan, D3D11), so it must be re-measured on a Mac and a mid-range Android phone (H7 in [08](08-evidence-and-references.md#6-unverified-hypotheses-and-outstanding-investigations)).

---

## 5. Continuous rendering

The canvas is `frameloop="demand"` ([`BuildingCanvas.tsx:74`](../../src/components/building/BuildingCanvas.tsx)), but three timers keep it rendering at about 30 fps.

**MEASURED**, landing page at rest (no input), Intel UHD laptop:

| Metric | Cold visit | Warm visit |
|---|---|---|
| Rendered frames per second at idle | **30.4** [29.3–30.5] | 30.4 [30.2–30.6] |
| Draw calls per frame | **~1,000** [996–1,004] | ~1,000 |
| Triangles per frame (colour + shadow pass) | **~695,000** [692k–698k] | ~695,000 |
| Main-thread time per second at idle | **428 ms** [324–569] | 212 ms [201–244] |

So with nobody touching it, the landing page uses **21–43% of the main thread**, and redraws about 700k triangles 30 times a second, on a mid-range laptop.

| Trigger | Rate | Active when | Evidence |
|---|---|---|---|
| Sky cloud drift `setInterval(invalidate, 1000/30)` | 30 fps | Street station, at rest: the **whole time `/` is open** | [`sky/Sky.tsx:76-80`](../../src/components/building/sky/Sky.tsx) (MEASURED effect) |
| Receptionist `animate` → `setTimeout(invalidate, 33)` re-armed every frame | 30 fps | Desk at rest with nothing held, or while she talks: **`/dashboard` idle, indefinitely**; also under reduced motion | [`BuildingCanvas.tsx:104`](../../src/components/building/BuildingCanvas.tsx); [`Recruiter3D.tsx:83-88`](../../src/components/room/Recruiter3D.tsx) |
| Recruiter `animate` | 30 fps | Room at rest: **the entire interview** | `BuildingCanvas.tsx:110` |
| `MouseParallax` | display rate (60–120 Hz) | Every pointer move on the street, then ~3 s of easing to 1e-4 | [`sky/MouseParallax.tsx:46,73-76`](../../src/components/building/sky/MouseParallax.tsx) |
| CameraRig timeline, doors, lifts, hovers, signpost pulse | display rate | During the animation only | `CameraRig.tsx:95`; `SwingDoor.tsx:33-43`; `Interactive.tsx:59-70,169-220`; `SignPost.tsx:219-230` |
| `ReceptionistBubble` rAF + `setState` (DOM) | display rate | While she speaks | [`ReceptionistBubble.tsx:41-50`](../../src/components/receptionist/ReceptionistBubble.tsx) |
| ~~Fallback `Recruiter3D` canvas (`frameloop` default `"always"` + an outline pass that draws nothing)~~ | — | Removed with the 2D fallback (PERF-010 second increment) | — |

**Why each frame is expensive** (VERIFIED from source; per-frame totals MEASURED above):
- **Both characters are drawn at every station.** `recruiterRig.ts:154` sets `frustumCulled = false` on every mesh and `:157` sets `castShadow = true`. `rig.update()` runs for both characters every frame (`Recruiter3D.tsx:80-82`), including the one that is out of view.
- **The receptionist's afro.** The shell is an `IcosahedronGeometry(1, 48)`: **48,020 triangles** with `MeshPhysicalMaterial` sheen ([`afro.ts:246,260-267`](../../src/components/receptionist/character/afro.ts)). The curls are an `InstancedMesh` of 80-triangle icospheres with up to 11,900 placements (`afro.ts:293-321`). Each character is ~17.6k triangles from the GLB, so **the afro very likely accounts for most of the ~695k triangles per frame** (HYPOTHESIS H12, testable by hiding her group).
- **The shadow map re-renders every frame.** One 1024² PCF shadow ([`Lighting.tsx:25,44,84`](../../src/components/building/scene/Lighting.tsx)); `gl.shadowMap.autoUpdate` is never set, although the lights are static.
- **18 skeleton updates per frame.** The GLB has 9 skins with identical joint lists; `SkeletonUtils.clone` gives each character 9 skeletons. Each skeleton also re-uploads its bone texture every frame it is drawn (`node_modules/three/src/objects/Skeleton.js:219-221`, called from `WebGLObjects.js:52`). That matches the MEASURED **~16 `texImage2D` calls per rendered frame at idle**: 488/s on `/` at 30 fps and 324/s on `/dashboard` at 20 fps. The textures are tiny float textures, so the bandwidth cost is small, but the uploads stop only when the characters stop being drawn (PERF-027).
- **~700 scene objects.** All scenes stay mounted with `matrixAutoUpdate`; each `HoverLabel` line is ~6 draws (`HoverLabel.tsx:155-160`).
- **DOM writes inside `useFrame`.** `ScreenAnchor.tsx:64-69` writes `left/top/width/height/transform` every frame. `BubbleAnchor.tsx:43-44` then reads `offsetWidth`, which forces layout. `prefersReducedMotion()` calls `matchMedia` per frame per label (`motion.ts:2-5`, `HoverLabel.tsx:121`).

**Fixes**, ordered by value per effort. None changes what the user sees.

| Task | Change | Visual risk |
|---|---|---|
| PERF-026 | Cloud drift at 10–15 fps, or stop after N s without input; coalesce parallax invalidations to one per rAF and stop easing at 1e-3; idle character rate 15–20 fps when not speaking (30 fps while speaking, for lip-sync); under reduced motion, request frames only while speaking; pause timers on `visibilitychange` | Low; check cloud motion for judder |
| PERF-027 | `visible` per character by station adjacency, skipping `rig.update` while hidden; restore frustum culling with a fixed bounding sphere; rebind each character's skinned meshes to one shared `Skeleton` (18 → 2 updates); `gl.shadowMap.autoUpdate = false` with `needsUpdate = true` from the places that already invalidate for motion | Low–medium; a missed `needsUpdate` leaves a stale shadow. Check every station and transition. |
| PERF-039 | Skip unchanged DOM writes in `ScreenAnchor`; cache bubble size with a `ResizeObserver`; cache the `MediaQueryList`; `frameloop="demand"` and no outline pass on the fallback canvas | None |
| PERF-033 | drei `PerformanceMonitor` → DPR 1–2 (start at 1.5 on coarse pointers, `hardwareConcurrency ≤ 4` or `deviceMemory ≤ 4`); on decline, a 512² shadow | Characters slightly softer on weak devices only |
| PERF-037 | Offline GLB optimisation with gltf-transform: prune unused morph targets (72 present, ~25 used); resize normal/AO/metal-roughness maps to 512². Afro shell detail 48 → 24 (~12k triangles) and lower curl density, **only with side-by-side sign-off** | Medium, needs human review |

**Do not:** remove the characters, the sky or the shadows, add KTX2/Basis now (transcoder cost not justified until GPU memory is shown to be a problem), or merge and instance geometry before draw calls are shown to matter on mobile (it costs per-object culling and maintainability).

---

## 6. React rendering efficiency

- **The React Compiler is off** (no `reactCompiler` key, `babel-plugin-react-compiler` not installed) (VERIFIED). Enabling it is **postponed** until the structural fixes land: it needs a full regression pass, and the measured bottlenecks are GPU and start-up, not React commits.
- **One context carries everything** (VERIFIED). [`BuildingProvider.tsx:239-296`](../../src/components/building/BuildingProvider.tsx) memoizes one value holding `state`, `held`, `hovered`, `focus`, `cameraAt` and `leaving`.
  - `setHovered` fires on every R3F `pointerover`/`pointerout` (`Interactive.tsx:42-48`), and `cameraAt` changes twice per walk.
  - Each change re-renders every one of the ~35 `useBuilding()` consumers, **including `BuildingCanvas` and all its unmemoized children**: `LandingScene`, `Sky`, `Lighting`, `CameraRig`, `MouseParallax`, `BubbleAnchor` and both `RecruiterModel`s (inline `position` arrays).
  - The high-frequency paths are already ref-based: speaker, camera tween, parallax and anchors.
  - CPU cost: HYPOTHESIS; measure with the React Profiler while sweeping the pointer across desk objects at 4× CPU throttling.
  - Fix: PERF-034 (split into an actions context, a state context and a hover store read through `useSyncExternalStore`; memo the canvas children).
- **setState on every animation frame** (VERIFIED). `MicCheck.tsx:66-75` (`setLevel`, ~60 renders/s during the mic test) and `ReceptionistBubble.tsx:43-49`. `Captions.tsx:30-45` already throttles correctly. Fix: PERF-039.
- **Memory and cleanup** (VERIFIED clean):
  - every rAF and window listener is cancelled or removed;
  - TTS object URLs are revoked;
  - MicCheck closes its tracks and AudioContext;
  - GPU resources go through module caches and are disposed on unmount (`rendered.ts`, `shapes.ts`, `lettering.ts`, the `undress` path, `recruiterRig.ts:358-363`);
  - minor: the receptionist's physical materials are cloned twice (`recruiterRig.ts:166`), which costs memory only.

## 7. Resource lifecycle over long sessions

- The single canvas persists for the whole visit by design, so navigating between pages **does not** create new WebGL contexts.
  - MEASURED: 2 contexts on the landing page (the `webglAvailable` probe and the R3F canvas).
  - VERIFIED: route changes do not remount the canvas; error boundaries above the layout do (PERF-038).
- Heap after settling on the landing page: **31.6 MB** [22.8–44.0] cold, 23.7 MB warm (MEASURED).
- Not yet measured: growth over a 20-minute interview and over repeated desk navigation. Procedure in [07 § 5](07-testing-and-validation.md#5-long-running-session-tests).
- The ~15 MB of procedural textures and ~40 MB of character textures (GPU, decoded, with mips) stay resident all visit (VERIFIED arithmetic from texture sizes; not measured with `gl.info`).

## 8. Fonts, CSS and animation

- **Fonts** (MEASURED from the landing response `Link` header and the build CSS):
  - **8 preloaded woff2, 183 KB**, on the landing page.
  - Comic Neue 300 (13 KB) is never used.
  - Caveat (51 KB) is used only for the tagline.
  - Cinzel and EB Garamond (normal + italic, 67 KB) are used only when a poster opens.
  - Geist Mono (23 KB) is used in three report/ledger spots.
  - The stack puts "Comic Sans MS" first ([`globals.css:80`](../../src/app/globals.css)), so Windows and macOS never render Comic Neue at all, yet still download it.
  - All faces use `font-display: swap` (VERIFIED in CSS), so text is never invisible.
  - Fix: PERF-031.
- **CSS:** one 72 KB (14 KB gz) global stylesheet plus a 5.7 KB landing font stylesheet; both are render-blocking, which is expected and fine at this size. Unused-rule coverage is reported in [01 § 7.11](01-performance-audit.md#711-reduce-unused-css).
- **CSS blur over a live canvas:** `blur-[3px]` on the full-screen canvas while a document is held ([`BuildingBackdrop.tsx:39`](../../src/components/building/BuildingBackdrop.tsx)). It only costs while the canvas keeps rendering underneath, i.e. while the receptionist talks. Low priority.
- **Reduced motion:** well supported in CSS and in the camera, but not in the frame scheduler (PERF-026).

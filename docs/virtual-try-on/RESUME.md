# Resume here — Virtual Dressing Room (parked 29 Nov 2026)

**Status: PARKED, not abandoned.** Branch `feature/on-device-virtual-try-on` is
pushed and tagged `tryon-v1-parked`. The feature is flag-gated and default-off,
so it is safe to merge and leave dormant until someone picks it up.

Read this file first, then `DECISIONS.md` (why things are the way they are) and
`IMPLEMENTATION_STATUS.md` (phase-by-phase state). `FINAL_REPORT.md` holds the
test evidence and the demo-wardrobe measurements.

---

## 1. Why it was parked

The pipeline works end to end — flag gate, entry, garment matte, mesh warp,
compositor, fit sliders, on-device purge — but the **preview looks bad**: the
garment floats over the torso like a cardboard cutout, sleeves splay outward
like a clothes hanger, and trousers paste flat across both legs.

This is not a tuning problem and no amount of matte or anchor fiddling fixes it.
The root cause is that the build has **no pose estimation and no person
segmentation** (blockers L2/L6). Two concrete consequences:

| Symptom | Cause in code |
|---|---|
| Sleeves splay outward | Anchors are derived from the *garment's own bounding box*, not the body — `frontend/src/virtualTryOn/anchors.ts` (`TEE_TEMPLATE` hardcodes `leftSleeveEnd: 0.05`, `rightSleeveEnd: 0.95`) |
| Garment scale unrelated to torso | No shoulder-to-hip measurement; placement is whatever the user's fit sliders say |
| Trousers paste across both legs | No depth ordering; only face/hair/hands are restored (`protectedRegions`, `renderer.ts`) |

Decision taken: **do not ship a visibly fake try-on.** The flag stays false, the
entry renders nothing, and iOS already refuses to fake a preview
(`VirtualDressingRoomModel.attachPhoto` says rendering is not bundled).

---

## 2. The upgrade that was scoped but not built

Replace the bounding-box templates with real landmarks, keeping the existing
mesh, compositor, store and flag gate intact. This is the minimum change that
moves the result from "paper cutout" to "clearly wearing it, slightly floppy".

### Web
- `@mediapipe/tasks-vision` — **Pose Landmarker** (33 landmarks) for joints and
  **Selfie Segmenter** for the person mask. WASM, runs on-device, no upload.
- Feed landmarks into `deriveAnchors` instead of the category templates.
- Use the segmentation mask for occlusion (garment clipped to the person, limbs
  re-composited over fabric).
- Load in a Web Worker; ~5 MB of models, fetched once.

### iOS
- `VNDetectHumanBodyPoseRequest` — 2D joints, ships in Vision, **no model to vendor**.
- `VNGeneratePersonSegmentationRequest` — per-pixel person mask, also built in.
- Wire both into `TryOnCompositor` / `TryOnAnchors`. Remove the honest-null
  "rendering not bundled" state in `VirtualDressingRoomView.attachPhoto`.

### Expected ceiling
A **good 2D warp**, not photoreal. Cloth drape, folds and shadows need a learned
generative model. Set expectations before starting.

---

## 3. Reference implementations found in market research (29 Nov 2026)

Do not start from scratch — these are the same architecture as this branch.

### `pravoobi/try-on` — the closest match, study it first
<https://github.com/pravoobi/try-on> · pipeline published as
`@practics/tryon-core` (MIT, <https://www.npmjs.com/package/@practics/tryon-core>)

```
photo ──► [Worker: LiteRT.js]
            ├─ MediaPipe Selfie Segmenter ──► person mask ──┐
            └─ MoveNet SinglePose Lightning ──► 17 kp ──► TPS ──┤
                                                                 ▼
          main thread ◄──────── compositor (canvas 2D)
```

Same privacy argument this branch already makes: server-side diffusion is
"expensive per inference, and a privacy non-starter." Uses a **thin-plate-spline**
warp (canvas 2D cannot do a true nonlinear warp, so it approximates per triangle)
and an **arm-capsule clip** that restores original arm pixels over the fabric so
a hand-on-hip pose still reads correctly. That arm handling is the occlusion fix
this branch lacks. Low star count — treat it as a portfolio piece to read, not a
dependency to trust blindly.

### `ylu1983/azhen-tryon` — the honest-copy reference
<https://github.com/ylu1983/azhen-tryon>

MediaPipe pose → piecewise affine meshes, preserves face/hair/forearms, ~40 MB
bundled models, no backend. Its README language mirrors this branch's L2/L6
disclaimer almost word for word; borrow its user-facing wording.

### Clothing Design Studio — the scale pitfall, documented
<https://marisstella.app/writing/try-on-finds-your-shoulders/>

MediaPipe Pose Landmarker "lite" (~6 MB, Apache-2.0) for shoulders only. **Read
the section on scale:** pose models mark shoulder *joints*, which sit inside the
bony shoulder points a body model measures between. Their measured span came out
0.51 where the body model expects 0.87, so their outline draws narrow. This branch
will hit the same bug — plan for a widening factor calibrated against a real
measurement rather than guessing.

### `rokib16x/virtual-try-on` — simplest landmark version
<https://github.com/rokib16x/virtual-try-on> — 33 landmarks, shoulder/hip
anchors, all client-side. Closest to improving the current code with the least
restructuring.

---

## 4. What commercial sites do (so we don't re-derive it)

Every polished product in this space uses a **generative model**, which is why
their output looks nothing like a deterministic warp:

| Site | Approach | Notes |
|---|---|---|
| Google Shopping "Try it on" | generative, free | Tops/bottoms/dresses only; 18 countries; 18+; saves photo for reuse |
| ASOS + AIUTA (Feb 2026) | hybrid: your photo **or** AI likeness | 4–7 s loads; expanded to ~⅓ of UK womenswear Oct 2026; reports 160 bp returns reduction |
| Walmart "Be Your Own Model" | Zeekit, topographic-map ML | 270k+ items; **not licensable** |
| Zara Try-On (Dec 2025) | avatar from selfie | 43 markets, 7M+ sessions by Mar 2026 |
| FitRoom / Fitty / TryDrobe | generative, upload any garment | closest consumer flow to ours |

Licensable APIs if the build-vs-buy question reopens: FASHN.ai, The New Black AI,
Tryva, AIUTA. **Caveat:** several roundup articles are vendor-published (ukti,
Fitty, Outwow, Tryva each own a product on their own list).

### Where this branch is genuinely differentiated
1. **Wardrobe integration** — try on the actual pieces from the user's own closet
   via `matching_wardrobe_items`; none of the shopping-first sites can do this.
2. **On-device privacy** — verified traffic evidence: only
   `GET /api/capabilities` and `GET /api/wardrobe/{id}`, zero writes.
3. **Fail-closed flag gating** — strict parser, 5-minute TTL, cache invalidation
   on logout/account switch.

That combination (wardrobe + on-device + gated) was not found in any product.

---

## 5. How to bring it back up

```bash
git checkout feature/on-device-virtual-try-on
git pull

# Re-enable locally only (this file is gitignored; committed default stays false)
echo 'VIRTUAL_TRY_ON_ENABLED=true' >> backend/.env
# restart the backend

cd frontend && npm start     # web: entry appears on a result after ~5 min TTL
```

iOS: Debug on **simulator** talks to `http://localhost:8001`, so it picks the flag
up. A physical device or Release build points at Railway
(`https://web-production-dfcf8.up.railway.app`) and stays disabled unless
`VIRTUAL_TRY_ON_ENABLED=true` is set there too.

Targeted tests while working:

```bash
cd frontend && CI=true npx craco test --watchAll=false \
  src/virtualTryOn/clusterMatte.test.ts \
  src/virtualTryOn/renderer.test.ts \
  src/virtualTryOn/entryTargets.test.ts

./run-ios-tests.sh --suite unit \
  --only-testing OutfitSuggestorTests/TryOnMaskTests \
  --only-testing OutfitSuggestorTests/TryOnEntryTargetsTests

backend/venv/bin/python -m pytest tests/test_capabilities_feature_flag.py -q
```

## 6. Checklist to restart

- [ ] Read this file, `DECISIONS.md` D11–D14, `IMPLEMENTATION_STATUS.md`
- [ ] Read `pravoobi/try-on`'s pipeline before designing (esp. arm capsules)
- [ ] Decide: MediaPipe (web) + Vision (iOS) vs a single bundled model per platform
- [ ] Add pose provider behind a protocol so tests can inject fake landmarks
- [ ] Calibrate shoulder width against a real measurement (see §3 pitfall)
- [ ] Add occlusion using the person mask before touching anchors further
- [ ] Keep the flag default-off and fail-closed throughout
- [ ] Update `IOS_WEB_FEATURE_PARITY.md` when iOS actually renders

# Virtual Dressing Room — implementation status

**Branch:** `feature/on-device-virtual-try-on`  
**Base SHA:** `dc52a910c390d9ee4184ed5b8b8a3e0e0de5b07f`  
**Configured model:** `deepseek-flash` (see limitation L1)  
**Feature flag:** `virtual_try_on_enabled` — default **false**

> This file is the source of truth for resume. Update it at every checkpoint.

## Phase checklist

| Phase | Scope | State |
|---|---|---|
| A | Discovery, safe branch, baseline, decisions | **passed** |
| B | Default-off flag, backend + web + iOS guards | **passed** |
| C | Shared contracts, fixtures, geometry unit tests | **passed** |
| D | Local body profile / pose / segmentation | in progress — profile + store done, pose/segmentation model missing (L2) |
| E | Wardrobe garment preparation (masks, anchors, cache) | **web + iOS core passed** (heuristic matte + quality gate) |
| F | Mesh, compositing, occlusion, lighting | **web + iOS core passed**; pixel rendering needs device/photo fixtures |
| G | UX, integration, data lifecycle, privacy | **web + iOS shell passed**; live render gated on L2/L6 |
| H | Test matrix, performance, evidence | **passed for implemented scope** (736 web, full iOS unit, 25 backend) |
| I | Final builds, docs, report, feature stays off | **passed** — see `FINAL_REPORT.md`; flag default false |

## Baseline (before feature edits)

| Command | Exit | Evidence |
|---|---|---|
| `backend/venv/bin/python -m pytest -q` | 0 | 488 passed in 314s |
| `CI=true npx craco test --watchAll=false` | 0 | 77 suites / 648 tests passed |
| `xcodegen generate` (reproducibility probe) | 0 | **not reproducible** → reverted; project edited by hand |

## Evidence log

### Phase B — backend flag
- `backend/venv/bin/python -m pytest tests/test_capabilities_feature_flag.py -q` → exit 0, **25 passed** (2026-11-28).

### Phase B — web flag client
- `CI=true npx craco test --watchAll=false src/services/featureFlags.test.ts` → exit 0, **15 passed**.
- `npx tsc --noEmit` → exit 0.
- Cache invalidated on login / OAuth / register / logout / invalid-token in `useAuthController`.

### Phase B — iOS flag client
- `./run-ios-tests.sh --suite unit --only-testing OutfitSuggestorTests/FeatureFlagServiceTests` → exit 0, **14 passed**, `** TEST SUCCEEDED **`.
- Build proves the hand-edited `project.pbxproj` entries are valid.

### Phase C — shared contracts + geometry
- Canonical vectors: `docs/virtual-try-on/test-vectors/v1/geometry.json` (29 assertions).
- Web: `CI=true npx craco test --watchAll=false src/virtualTryOn/geometry.test.ts` → exit 0, **20 passed**; `npx tsc --noEmit` → exit 0.
- iOS: `--only-testing OutfitSuggestorTests/TryOnGeometryTests` → exit 0, **13 passed**, `** TEST SUCCEEDED **`.
- **Cross-platform parity:** iOS reproduces the web mesh checksums exactly
  (`torso 811311bc`, `leftSleeve f8d93a0a`, `rightSleeve cb83fd86`,
  `leftLeg 7d222183`, `rightLeg 160b429d`) from the same shared JSON.

### Phase E/F — masks, compositing plan, storage
- Web `src/virtualTryOn/{mask,compositor,storage,renderer,anchors}.ts`.
  - `mask.test.ts` → exit 0, **21 passed** (including `chromaMatte`).
  - `storage.test.ts` → exit 0, **11 passed**.
  - `renderer.test.ts` → exit 0, **9 passed**.
  - `npx tsc --noEmit` → exit 0.
- iOS `TryOnMask.swift`, `TryOnCompositor.swift`, `TryOnStore.swift`.
  - `--only-testing TryOnMaskTests --only-testing TryOnStoreTests` → exit 0,
    **24 passed**, `** TEST SUCCEEDED **` on iPad Pro 13-inch (iOS 26.5).
- Prepared-garment matting is a deterministic flat-background matte
  (`v1-chroma`) with a quality gate, not learned segmentation (see D11).

### Phase G — entry points, dressing room, privacy
- Web `/try-on` deep link is guarded by `useVirtualTryOnFlag`; when off it renders
  `try-on-disabled` and performs no wardrobe fetch.
  - `VirtualDressingRoom.test.tsx` → exit 0, **5 passed**.
  - `TryOnEntryButton.test.tsx` → exit 0, **3 passed**.
  - `adjust.test.ts` → exit 0, **4 passed**.
  - Regression: `App.test.tsx`, `OutfitPreview.test.tsx`,
    `MainSuggestionFlow.integration.test.tsx`,
    `MainFlowSideBySideLayout.integration.test.tsx` → **29 passed**.
- iOS `VirtualDressingRoomView` + model with the same gate semantics.
  - `VirtualDressingRoomModelTests` → **7 passed**, `** TEST SUCCEEDED **`.
  - Regression `OutfitSuggestionViewTests`, `MainFlowUxContractTests` → passed.
- Delete-on-device data is available in both rooms, independent of the flag once
  the room is reachable, and backed by the account-scoped store.

## Decisions log
See `DECISIONS.md`.

## Known limitations / blockers

| ID | Limitation | Impact |
|---|---|---|
| L1 | Configured model id is `deepseek-flash`; no version attestation locally. | Cannot claim `deepseek-v4.1-flash-1017` by name alone. |
| L2 | No pose/segmentation model assets vendored (no `.task`, WASM, Core ML). | Real-inference integration tests cannot run; adapters are wired but asset-dependent. |
| L3 | No consented body-image / garment corpus in repo. | Quality gates (≥20 bodies, ≥30 garments) unmeasured. |
| L4 | No human visual review. | `RELEASE_READY` cannot be claimed by the agent. |
| L5 | Twin-UI repo rule wants parallel subagents; master plan forbids subagents. | Runs inline; conflict logged here per plan §2.1. |
| L6 | No on-device pose/segmentation model is bundled, so real body compositing cannot run. | The UI shows an honest unsupported state; heuristic garment mattes are used only after a quality gate. See D11. |

### Phase H/I — full evidence and wrap-up
- `CI=true npx craco test --watchAll=false` → exit 0, **85 suites / 736 tests**.
- `./run-ios-tests.sh --suite unit` → **all suites passed**, `** TEST SUCCEEDED **`.
- `pytest tests/test_capabilities_feature_flag.py -q` → **25 passed**.
- `npx tsc --noEmit` → exit 0.
- Final report: `docs/virtual-try-on/FINAL_REPORT.md`.
- No `.env` or committed file enables the flag; `VIRTUAL_TRY_ON_ENABLED` is absent
  everywhere, so the strict parser resolves `false`.

## Demo-wardrobe verification (28 Nov 2026)

Re-ran the whole flow against the populated demo account in the local database.
Three real defects were found and fixed (details in `FINAL_REPORT.md` and
`DECISIONS.md` D12–D14):

1. **Entry never appeared** — suggestions carry ids in `matching_wardrobe_items`,
   not `shirt_id`/`trouser_id`. Both platforms now fall back to the first matched
   item.
2. **Every real garment was rejected** — wardrobe photos use two-tone backdrops.
   `v2-cluster` now runs before `v1-chroma` and accepts the demo items.
3. **Preview was blank** — the affine was passed to `ctx.transform` in the wrong
   argument order, shearing every layer off-canvas.

`VIRTUAL_TRY_ON_ENABLED=true` was set only in the gitignored local `backend/.env`
for this run; the committed default is still `false`.

## Next action
**PARKED 29 Nov 2026** — see `RESUME.md` for the restart guide, the market
research and the concrete upgrade plan. The branch is tagged `tryon-v1-parked`.

Short version: the system is complete for what it does, but the preview reads as
a flat cutout because there is no pose estimation or person segmentation
(L2/L6). Tuning anchors or mattes does not fix that. The planned fix is
MediaPipe Pose + Selfie Segmenter on web and Vision body pose + person
segmentation on iOS, driving the existing mesh. Until then the flag stays
`false` and nothing renders in production.

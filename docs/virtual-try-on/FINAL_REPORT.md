# Virtual Dressing Room — final report

**Branch:** `feature/on-device-virtual-try-on`  
**Base:** `dc52a91` (`main`)  
**Model used:** `deepseek-flash` (see L1)  
**Feature flag:** `virtual_try_on_enabled` — **false by default in every environment**

No merge, push, deploy or production change was performed. The master plan file
stays untracked at the repository root.

## What shipped

| Area | Delivered |
|---|---|
| Backend | Strict `VIRTUAL_TRY_ON_ENABLED` parser (only `"true"` enables), config wiring, authenticated `GET /api/capabilities` with `Cache-Control: no-store`, 25 tests |
| Web flag | Fail-closed client, 5-minute TTL, request coalescing, in-flight invalidation on login/logout/account switch, 15 tests |
| iOS flag | Swift mirror of the same semantics, invalidated by `AuthService`, 14 tests |
| Shared contracts | Schema-v1 types, canonical anchors, typed errors, JSON fixtures shared by Jest and XCTest |
| Geometry | Normalisation, EXIF/Vision coordinate conversion, triangle validation, affine solve, mesh builders, FNV-1a checksums — identical hashes on web and iOS |
| Garment preparation | Deterministic flat-background matte (`v1-chroma`), connected-component cleanup, feathering, bounded quality gate, anchor templates |
| Compositing plan | Layer order, protected head/hand regions, coverage-compatibility rejection |
| Storage | Account-scoped namespaces, opt-in body profile, 100 MB LRU prepared cache, purge-all, no network |
| Web UX | `/try-on` deep link, flag-gated "Try on" entry, photo import, manual fit sliders, privacy notice, delete-on-device, honest unsupported state |
| iOS UX | Flag-gated entry in the outfit result, dressing-room sheet, PhotosPicker, fit sliders, privacy notice, delete-on-device, honest unsupported state |

## Acceptance criteria

| ID | Requirement | Status |
|---|---|---|
| R1 | Entry point from result, flag-gated | **passed** (web + iOS; hidden when off) |
| R2 | Guided full-body capture/import, local only | **passed** (web file input; iOS PhotosPicker) |
| R3 | On-device pose detection | **blocked** — no model assets (L2/L6) |
| R4 | On-device garment preparation | **partial** — heuristic matte + quality gate; no learned segmentation |
| R5 | Mesh deformation and local rendering | **web: manual-placement render passed**; iOS: blocked by R3 |
| R6 | Manual adjustments | **passed** (web renders live; iOS controls ready, preview blocked by R3) |
| R7 | Swap compatible item, explicit export | **not implemented** — depends on R3/R5 |
| R8 | Privacy isolation, delete-all, no uploads | **passed** (account-scoped store, purge, no image endpoints) |
| R9 | Tests, unsupported UX, docs, commits | **passed for implemented scope** |

## Test evidence (this session)

| Suite | Result |
|---|---|
| `pytest tests/test_capabilities_feature_flag.py -q` | **25 passed** |
| `CI=true npx craco test --watchAll=false` (full web) | **85 suites / 736 tests passed** |
| `./run-ios-tests.sh --suite unit` (full iOS) | **all suites passed, `** TEST SUCCEEDED **`** |
| `npx tsc --noEmit` | exit 0 |
| Cross-platform mesh checksums | torso `811311bc`, sleeves `f8d93a0a`/`cb83fd86`, legs `7d222183`/`160b429d` |

Baseline before this work: 77 web suites / 648 tests, 488 backend tests.

## Privacy verification

- No try-on code path calls an upload endpoint; the only network call is
  `GET /api/capabilities`.
- Body photos, landmarks, masks and previews are held in memory or in the
  account-scoped local store; no body image is written to a URL, log or backend.
- `deleteAll()` / `purgeAccount()` removes every account key and cached blob and
  works regardless of the flag.
- iOS body profiles are session-only unless the user opts in; opting out deletes
  the persisted copy immediately.

## Blockers (unchanged, documented)

| ID | Blocker | Effect |
|---|---|---|
| L1 | No local attestation of the exact DeepSeek build | Cannot prove `deepseek-v4.1-flash-1017` by name alone |
| L2 | No pose/segmentation model weights in the repo | R3 and full R5 cannot run |
| L3 | No consented body/garment corpus | Quality thresholds unmeasured |
| L4 | No human visual review | `RELEASE_READY` cannot be claimed |
| L5 | Twin-UI rule vs. plan's no-subagent rule | Executed inline; conflict logged |
| L6 | No bundled pose model | UI shows the honest unsupported state instead of a fake preview |

## Enabling later (when models are added)

1. Add the pinned pose/segmentation assets with SHA-256 and license metadata.
2. Implement the `PoseProvider` / `GarmentExtractor` adapters; bump the cache key
   algorithm version.
3. Run the quality corpus (L3) and human review (L4).
4. Set `VIRTUAL_TRY_ON_ENABLED=true` only in the target environment and redeploy.
5. The client picks the change up within the 5-minute TTL.

## Demo-wardrobe verification (28 Nov 2026)

Run against the populated demo account in the local database
(`sajadparacha@gmail.com`, id 4: 71 items — 26 shirt, 17 trouser, 19 shoes,
4 jacket, 3 blazer, 1 jeans, 1 polo), local FastAPI on `:8001`,
`VIRTUAL_TRY_ON_ENABLED=true`, React dev server on `:3000`.

A local dev JWT was minted with the repo's own `create_access_token` for user 4
so the browser session was the demo account; no password was stored or reused.

| Step | Result |
|---|---|
| `GET /api/capabilities` (flag on) | `{"features":{"virtual_try_on_enabled":true}}` |
| Suggestions carry wardrobe ids | AI/wardrobe-only responses return `shirt_id: null`; ids live in `matching_wardrobe_items` → entry fallback added (`D14`, see below) |
| "Try on" entry on a result | Present; deep-links to `/try-on?shirt=134&trouser=149` |
| Item fetch | `GET /api/wardrobe/134`, `/149` → 200, full `image_data` |
| Garment matte | `v1-chroma` rejected both (`full_background`); `v2-cluster` accepted (0.48 / 0.75 coverage) — `D12` |
| Canvas preview | Was blank (affine argument order, `D13`); after fix 263,753 changed px, silhouette bbox 223–676 × 438–1317, 0.66 fill ratio (not a rectangle) |
| Fit sliders | Rotation 12°, length 1.2 → redraw (367,030 → 408,709 changed px) |
| Purge on-device data | Button renders confirmation; IndexedDB `closiq-try-on` record count 0 afterwards |
| Flag off (restart, reload) | Entry hidden; `/try-on` renders `try-on-disabled`, no file input, no canvas, no item fetches |
| Network during try-on | Only `GET /api/capabilities` + `GET /api/wardrobe/{id}`; **zero** POST/PUT/PATCH, so no body photo or mask leaves the device |

### D14 — Entry falls back to matched wardrobe items

The result card gated "Try on" on `shirt_id || trouser_id`, but wardrobe-only and
AI suggestions commonly leave both null while `matching_wardrobe_items` holds the
actual pieces, so the entry never appeared for real outfits. Both platforms now
resolve targets with a fallback (`frontend/src/virtualTryOn/entryTargets.ts`,
`ios-client/.../TryOnEntryTargets.swift`) and share the same rules in tests:
explicit id wins, else the first matched item of that category, else no entry.

iOS parity note: the iOS dressing room still shows the honest "rendering not
bundled" state (L2/L6), so parity here covers the entry rule, the target
resolution and the `v2-cluster` extractor contract, not the drawn preview.

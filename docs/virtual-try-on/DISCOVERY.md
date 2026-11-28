# Phase A — Repository discovery (verified against the tree)

Recorded 2026-11-28 UTC. Branch `feature/on-device-virtual-try-on`, base `dc52a91`.

## Repositories

Single monorepo: `sajad/outfit-suggestor-app`. Web, backend and native iOS share one
Git history, so the feature branch is the same for all three layers.

## Actual stack (not assumed)

| Layer | Reality |
|---|---|
| Web | React 19.2, TypeScript 4.9.5, CRA 5 + `@craco/craco`, Tailwind 3.4, `react-router-dom` 6.28.2 |
| Web tests | Jest via `craco test`, Testing Library, MSW 1.3 (`src/test/msw/handlers.ts`) |
| Web build | `npm run build` → `craco build`, `homepage: https://closiq.me`, deployed to GitHub Pages |
| Web state | Hooks in `src/controllers/*`, views in `src/views/*`, DTOs in `src/models/*` |
| Backend | FastAPI, SQLAlchemy, PostgreSQL; routes in `backend/routes/*`, DI in `backend/config.py` |
| Backend tests | pytest with in-memory SQLite, mocked AI (`backend/tests/conftest.py`) |
| iOS | SwiftUI, iOS deployment target **16.0**, Xcode 27.2 available locally |
| iOS tests | XCTest, `OutfitSuggestorTests`, runner `ios-client/run-ios-tests.sh` |
| iOS project | `OutfitSuggestor.xcodeproj` is checked in; `project.yml` is **stale** (no watch targets) |

## Critical discovery: do not regenerate the Xcode project

`xcodegen generate` deletes `OutfitSuggestorWatch.xcscheme` and rewrites the main
scheme because `project.yml` predates the watch targets. New Swift files must be
added to `project.pbxproj` by hand (group + file reference + Sources build phase).

## Baseline test results (before any feature edit)

| Command | Result |
|---|---|
| `backend/venv/bin/python -m pytest -q` | **488 passed** in 314s |
| `CI=true npx craco test --watchAll=false` | **77 suites, 648 tests passed** |
| `ios-client/run-ios-tests.sh` | not run in baseline (slow); targeted classes run per slice |

`docs/virtual-try-on/IMPLEMENTATION_STATUS.md` tracks per-slice evidence.

## Existing conventions to reuse

- **Feature flags:** none exist. No capabilities endpoint, no flag provider.
  → Phase B adds one minimal authenticated endpoint; no DB table, no vendor.
- **Auth:** `get_current_active_user` dependency; JWT in `Authorization: Bearer`.
  All wardrobe routes are authenticated, so try-on is authenticated-only.
- **API client (web):** `frontend/src/services/ApiService.ts`, singleton exported as
  `apiService`; `baseUrl = process.env.REACT_APP_API_URL`.
- **API client (iOS):** `APIService` class in `Services/APIService.swift`, token via
  `AuthService.shared.authToken`.
- **Routes (web):** `src/navigation/routes.ts` (`AppView` union + path map).
- **Tokens (iOS):** `AppTheme` + `AppConfig`.
- **Images:** wardrobe images are served by the existing backend media flow; there is
  no new server-side image endpoint for this feature.

## Tooling available locally

- `xcodegen` 2.45.4 (present, but intentionally not used — see warning above)
- Xcode 27.2 (27B52), iOS simulators available
- Node + `frontend/node_modules` already installed
- `backend/venv` Python 3.12.3

## Off-peak verification

Run at **UTC 2026-11-28 16:25 (Saturday)**. Per the plan, weekends are wholly
off-peak. Weekday peak equivalents would have been 01–04 and 06–10 UTC.

## Gaps found during discovery (blockers, documented not hidden)

1. **No segmentation/pose assets in the repo.** No `.task` files, no WASM bundles,
   no Core ML models. Real model inference cannot be integration-tested without
   vendoring licensed assets; the plan requires pinned SHA256 + licence manifest.
2. **No consented body-image / garment corpus.** The plan targets ≥20 body images and
   ≥30 garments. None exist in-repo and none may be invented from customers. Quality
   gates therefore remain unmeasured (see `IMPLEMENTATION_STATUS.md`).
3. **No PixiJS / MediaPipe dependency.** Adding them requires a network install. The
   implementation is written against a renderer abstraction so a Canvas 2D baseline
   works today and a WebGL/Pixi backend can be added without changing call sites.
4. **No feature-flag UI.** Config-based kill switch only (documented, per plan §5.1).

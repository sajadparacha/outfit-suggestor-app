# iOS–Web Feature Parity

This document tracks feature parity between the **web app** and the **iOS app** so both offer the same functionality. Use it as a checklist when implementing or syncing features.

**Branch**: `feature/wardrobe-fit-evaluate`

---

## Summary

| Area | Web | iOS | Notes |
|------|-----|-----|--------|
| **Auth** | ✅ | ✅ | Register, login, logout, change password (Settings); **Google + Sign in with Apple** via `POST /api/auth/oauth` (Facebook skipped)
| **UX coherence (product story)** | ✅ | ✅ | Men's stylist promise on Suggest; three-ring empty states (Wardrobe → Insights/Week; History → Suggest); Guide demoted from web primary nav (footer/Settings); iOS Guide stays under Profile; About story-first on both |
| **Main flow simplified UX** | ✅ | ✅ | Shared contract `docs/main-flow-ux-contract.md`; creation → result; 3 actions (Generate Another, Save Look, Refine); advanced options input-side only; `productPromiseHeadline` / `productPromiseSubline` on empty creation |
| **Random picks thumbnails + input sync** | ✅ | ✅ | Item card thumbs from `matching_wardrobe_items`; left preview replaces stale upload; wardrobe-only **checkbox** (not switch) |
| **Random pick result: regenerate + upload** | ✅ | ✅ | Compact result shows upload new item + Generate Another; shared `mainFlowResultRegenerate` / `MainFlowResultRegenerateLogic` |
| **Preferences layout** | ✅ | ✅ | Occasion, season, style, notes; **Use my wardrobe only** last (auth); Colors removed from UI |
| **Get suggestion (photo)** | ✅ | ✅ | Upload image → AI suggestion |
| **Filters / preference text** | ✅ | ✅ | Occasion, season, style use shared recommended option vocabulary; free text |
| **Wardrobe-only mode** | ✅ | ✅ | Toggle when logged in (Main flow) |
| **Model image generation** | ✅ | ✅ | Toggle + model picker (DALL-E 3, Stable Diffusion, Nano Banana); full-screen view |
| **Wardrobe** | ✅ | ✅ | List, add, edit, delete, category filter (core chips: shirt/trouser/blazer/shoes/belt + extended chips when owned: polo, T-shirt, jeans, shorts, sweater, jacket, coat, tie, other), human-readable category badges, search, "Get suggestion" from item, select 1-5 items (one per slot) to complete outfit with AI; **completion panel shows clickable selection thumbnails** (tap to full-screen) beside Complete outfit with AI; completion slots: polo/T-shirt→shirt, pants/jeans/shorts→trouser, jacket/coat→**outerwear**, sweater→**sweater**, plus blazer/shoes/belt; **upper-body exclusivity** (only one of blazer, outerwear, sweater); max 5 items total; **blazer filter chip counts blazer/suit only** (jacket/coat have extended chips); inline **Preferences** (occasion/season/style/notes + wardrobe-only) synced with Suggest; **How this fits** (`POST /api/wardrobe/evaluate-fit`) — pair counts vs owned items + missing-for-goal for Insights-style lifestyle defaults |
| **Wardrobe fit evaluate** | ✅ | ✅ | Auth-only **How this fits** on wardrobe items; result panel/sheet with `summary_text`, verdict (Strong fit / Weak fit / Already covered), Works with what you own (counts + thumbs), Missing for your goal; goal defaults smart-casual · work+everyday · classic; About + Guide updated. **Check before you buy** (main upload flow, auth-only): `analyze-image` → attribute-only `evaluate-fit` (no `wardrobe_item_id`, not saved); same panel/sheet with uploaded photo as thumb; **candidate + pair thumbnails open full-screen viewer** (items without image not tappable); **View all (N) expands each pair category in place** (top 3 collapsed, "Show less" collapses); **Add to wardrobe** opens prefilled add form; "Get outfit with this item" hidden; **admin-only AI cost row** (`cost` on evaluate-fit; amount + model/tokens, cached/rules-only show no charge; hidden for non-admins) |
| **Outfit history** | ✅ | ✅ | List, search, sort (newest/oldest), delete, load into main view| **Random from wardrobe** | ✅ | ✅ | AI via `POST /api/suggest-outfit-from-wardrobe`; session variety (`previous_outfit_text`, fingerprint retry). `GET /api/wardrobe/random-outfit` legacy/non-user-facing. |
| **Random from history** | ✅ | ✅ | Button on Main; client picks from history; **Your inputs** syncs preview + **From history** caption + entry filters |
| **Duplicate detection** | ✅ | ✅ | Check before suggestion; use cached or force new |
| **Next / Alternate outfit** | ✅ | ✅ | Button after suggestion; requests a different outfit |
| **Wardrobe Insights** | ✅ | ✅ | Main nav: web **Insights**; iOS **Insights** tab (page title Wardrobe Insights; `/insights` selects tab). Insights preferences are **lifestyle mix** (primary + up to 2 more: Work, Everyday, Social/Dinner, Formal, Sport/Outdoor), **multi-select dress codes**, **year-round core** + optional **multi climate** gaps, **multi primary styles** (one Primary badge) + optional **multi accents** — not the Suggest occasion/season/style dropdowns. Extra notes are constraints only. Premium summary-first redesign: gap score + label, top 3 priorities, **Top items to add** cards (tap **Best colors** → Google Shopping; **Shop similar** per item), **Shopping list** (collapsed by default; Buy / Look for / Search online; priority badges; **canonical category labels** via `cleanShoppingItemLabel`—dedupes AI junk names, prefers taxonomy label when name mismatches), per style+color Google Shopping chips + Search all using **`men's` + category phrase** queries (e.g. men's sweater, men's jacket, men's tie; gender prefix hardcoded this iteration—future `REACT_APP_SHOPPING_GENDER` / `AppConfig` documented in spec), Copy list; WhatsApp/PDF export), **Wardrobe coverage** dashboard (7 core clothing categories—shirt, trouser, blazer, sweater, jacket, shoes, belt—plus **tie** when occasion is business/formal/office; then Colors + Styles aggregates), collapsible **Detailed category analysis** with owned/missing color & style counts, quick tip; **jacket wardrobe items count under jacket row, not blazer**; no outfit-generation CTAs from insights; preferences collapse to context bar after analysis; admin/debug gated; modes **Quick Wardrobe Check** (free) and **AI Stylist Review** (premium) in expanded preferences |
| **User Guide** | ✅ | ✅ | In-app docs; web: footer/Settings (not primary nav); iOS: Profile → Guide |
| **Integration Tests (Admin)** | ✅ | ✅ | Admin-only test runner (list/run/run-all) |
| **Settings** | ✅ | ✅ | Change password, account info, logout |
| **About** | ✅ | ✅ | App info, links |
| **Admin UX gating** | ✅ | ✅ | Non-admins never see prompts/cost/diagnostics/model selector/reports/tests; Guide/About admin sections hidden; web admin routes redirect silently |
| **60s first-run coach (Phase A)** | ✅ | ✅ | 3-step coach strip, collapsed optional preferences, empty-preview directional copy; `first_run_coach_dismissed` persistence |
| **Guest limit auth UX** | ✅ | ✅ | At 3/3 free tries: single auth surface on Suggest; nav Sign Up/Login hidden; no duplicate CTAs |
| **Logout clears main flow** | ✅ | ✅ | Logout resets image, result, prefs on Suggest |
| **Admin Reports** | ✅ | ✅ | Five tabs on web (Overview, Utilization, Users, Searches, **Errors**); four on iOS (Errors web-only); timeline + search APIs; Recharts (web) / Swift Charts (iOS); city filter web-only; Error Center web-only |
| **Week Outfit Planner** | ✅ | ✅ | Main nav label **Week Planner** (web + iOS tab); route `/week`; Mon–Sun day toggles + occasions; per-day style + wardrobe-only; **per-day pinned wardrobe slots** (pick to pin; generate fills remaining); reminder + timezone; primary CTA **Generate outfits** / **Save plan** (dirty); exceptional day status only; regenerate day; Today surface; login required; **Planning templates** (prefs + pinned slots, not full outfits; collapsed) with server-resolved limit (**default 10**); **Plan history** (past outfits, collapsed) distinct; toast for load/save; **admin preset-limit override web-only** (API enforced for all); daily wake-up reminders iOS-first; web Today in-app |
| **Virtual try-on (flag-gated)** | ✅ rendered | ⚠️ entry + contracts only | **Parked 29 Nov 2026 — resume at `docs/virtual-try-on/RESUME.md`.** Flag `virtual_try_on_enabled` (default off, fail-closed, 5-min client TTL). Entry rule identical: explicit `shirt_id`/`trouser_id`, else first item in `matching_wardrobe_items` (`entryTargets.ts` / `TryOnEntryTargets.swift`, same tests). Extractors identical in contract: `v2-cluster` then `v1-chroma`, both fail closed. Web renders the Canvas 2D preview + fit sliders + on-device purge; iOS shows the honest "rendering not bundled" state (L2/L6) and still ships masks, compositor, store, purge and the flag gate. **Quality ceiling:** without pose/segmentation the preview reads as a flat cutout on both platforms, so the flag stays off |

---

## 1. Authentication

**Web**: Register, login, logout, change password, email activation (optional), JWT in localStorage. OAuth: **Continue with Google** / **Continue with Apple** on login & register → `POST /api/auth/oauth` → same JWT.

**iOS**: Same email/password flows + Apple Sign In (AuthenticationServices). Google button present; Google Sign-In SDK hookup pending (`GoogleSignInProviding` seam). JWT stored like password login.

**API endpoints** (see API_DOCUMENTATION.md):

- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/oauth` — `{ provider: "google"|"apple", id_token }` → Token
- `GET /api/auth/me`
- `POST /api/auth/change-password`
- `GET /api/auth/activate/{token}`

**Env**: `GOOGLE_CLIENT_IDS`, `APPLE_CLIENT_IDS` (backend); `REACT_APP_GOOGLE_CLIENT_ID`, `REACT_APP_APPLE_CLIENT_ID` (web).

**Remaining**:

- [x] Enable Sign in with Apple capability (entitlements + target SystemCapabilities).
- [x] Add Google Sign-In SDK on iOS and wire `GoogleSignInProvider`.
- [ ] Configure production client IDs: `GOOGLE_CLIENT_IDS` / `APPLE_CLIENT_IDS` (backend), `REACT_APP_*` (web), `OAuth.xcconfig` (iOS). Apple Developer: enable Sign in with Apple for App ID `com.sajad.outfitsuggestor`.

---

## 2. Get Outfit Suggestion (Photo Upload)

**Shared UX contract**: `docs/main-flow-ux-contract.md` + `mainFlowUxCopy.ts` / `MainFlowUxCopy.swift`

**Flow (both platforms)**:
1. **Creation** — upload, preferences (occasion/season/style/notes), **Generate Outfit** CTA; wardrobe / random picks / advanced options collapsed on input side
2. **Result** — styled look hero (model image or placeholder, not upload repeat), context line (`Style · Season`), simplified item cards with source tags, optional **Also wear** collapsible section (sweater / outerwear / tie when API returns them — not part of core five), **Why this works** bullets
3. **Actions** — **Generate Another Look**, **Save Look**, **Refine** (formal / casual / wardrobe-only / change occasion inside menu)
4. **Layout** — side-by-side on wide viewports: creation = input column \| empty preview; result = compact input \| styled look; sticky bottom actions on result (no inline primary actions in result panel on wide). Web uses `md:` (768px) two-column grid aligned with iPad regular width; max content width 980px; shared `mainFlowLayoutLogic.ts` / `MainFlowLayoutLogic.swift`. iPhone / mobile web stay single-column stacked with scroll-to-result.

**Web**: Upload image (drag/drop or pick), optional preference text, occasion/season/style filters, **Generate Outfit**, loading state, display result. Optional: generate model image (advanced, input side).

**iOS**: Same flow in `MainFlowView` + `OutfitSuggestionView`; sticky bottom Save Look + Generate Another on result.

**iOS status**: Implemented (image + text/filters → suggestion). Missing: auth header, wardrobe-only flag, model image option.

**API**: `POST /api/suggest-outfit`

**Body (multipart)**:

- `image` (required)
- `text_input` (optional)
- `generate_model_image` (optional bool)
- `image_model` (optional: "dalle3", "stable-diffusion", "nano-banana")
- `use_wardrobe_only` (optional bool, requires auth)

**Response (optional layers, main suggest flow only)**: nullable `sweater`, `outerwear`, `tie` plus `sweater_id`, `outerwear_id`, `tie_id` for wardrobe thumbnails. Wardrobe **complete-outfit** multi-select also accepts jacket/coat (`outerwear_id`) and sweater (`sweater_id`) with upper-body exclusivity vs blazer; max 5 items total.

**iOS work**:

- [ ] Add `Authorization` header when user is logged in.
- [ ] Add optional “Use wardrobe only” toggle (when logged in).
- [ ] Optionally add “Generate model image” and model picker; handle `model_image` in response and display.

---

## 3. Wardrobe-Only Mode

**Web**: Sidebar toggle “Use my wardrobe only”. When on, suggestion request sends `use_wardrobe_only=true`; backend suggests only from user’s wardrobe items.

**iOS status**: Not implemented.

**iOS work**:

- [ ] Add toggle in suggestion screen (visible when logged in).
- [ ] Send `use_wardrobe_only` in `POST /api/suggest-outfit`.

---

## 4. Wardrobe Management

**Web**: List wardrobe items, add (with optional AI analysis), edit, delete, filter by category (core chips always visible; extended chips—polo, T-shirt, jeans, shorts, sweater, jacket, coat, tie, other—when items exist), human-readable category badges on cards, get suggestion from a single item, select 1-5 eligible items across unique outfit slots (shirt, trouser, blazer, outerwear, sweater, shoes, belt—only one of blazer/outerwear/sweater) and complete the outfit with AI. Duplicate check before add. Full-screen image view.

**Wardrobe item card actions (web + iOS)**: Primary **Style this item** + overflow menu (View image, Edit, **Past Suggestions**, Delete). Past Suggestions opens per-item outfit history modal/sheet.

**Response size (web + iOS, `api-response-size`)**: list responses carry 256 px `image_thumbnail` only (`image_data` null) for wardrobe items, history input photos and matched wardrobe items; both clients fetch `GET /api/wardrobe/{id}` / `GET /api/outfit-history/{id}` for the full photo on enlarge or when loading into the main flow, cached by id per session. History pages of 20 with load-more on scroll (header "Showing last N entries." → "Showing all N entries"; no Load All); search and Oldest First load remaining pages. Past Suggestions uses `?wardrobe_item_id=` (server filter). Random pick: `?limit=100&include_images=false` pool, then detail for the picked entry. Server gzips responses.

**iOS status**: Full parity. List, add (with "Analyze with AI" and duplicate check), edit, delete, category filter (core + extended chips when owned), human-readable category badges, "Get suggestion" from item, multi-select complete outfit with AI (jacket/coat→outerwear, sweater slot, upper-body exclusivity); history has full-screen image viewer.

**API endpoints**:

- `GET /api/wardrobe` (paginated, optional category filter)
- `POST /api/wardrobe` (add item; optional AI analysis)
- `GET /api/wardrobe/{id}`, `PUT /api/wardrobe/{id}`, `DELETE /api/wardrobe/{id}`
- `GET /api/wardrobe/summary`
- `POST /api/wardrobe/check-duplicate`
- `POST /api/wardrobe/analyze-image`
- `POST /api/suggest-outfit-from-wardrobe-item/{item_id}`
- `POST /api/suggest-outfit-from-wardrobe` with optional `selected_wardrobe_item_ids`

**iOS work** (remaining, optional):

- [ ] Filter list by category (UI).
- [ ] Add-item: optional duplicate check, optional AI analyze before form.
- [ ] “Get AI Suggestion” from a wardrobe item → call suggest-outfit-from-wardrobe-item, show result in suggestion view.

---

## 5. Outfit History

**Web**: Tab “History”. List past suggestions (with search). Delete entry. Load a cached suggestion into main view. Full-screen image for uploaded/model images.

**iOS status**: Not implemented.

**API**: `GET /api/outfit-history` (optional limit/offset), `DELETE /api/outfit-history/{id}` (if supported).

**iOS work**:

- [ ] Add history API calls (list, delete if available).
- [ ] History list screen with search.
- [ ] Delete action per entry.
- [ ] “Load” action: put entry back into main suggestion view (same shape as current suggestion).
- [ ] Full-screen image viewer for history images.

---

## 6. Random from Wardrobe

**Web & iOS**: Sidebar / Main **Random from Wardrobe** (auth required). Both call **`POST /api/suggest-outfit-from-wardrobe`** with occasion, season, style, and notes from Preferences — AI combines items from the user’s wardrobe (no photo upload). Loading copy: **“Scanning your wardrobe…”**. Result caption: **“Random from wardrobe”**; **Generate Another** re-calls the same AI endpoint.

**Session variety** (`wardrobe-random-ai-variety`): fingerprint each result (text fields + wardrobe IDs); pass `previous_outfit_text` when user already has a wardrobe-random result; track last 5 session fingerprints; retry up to 3 times on duplicate with stronger avoid wording; optional `avoid_outfit_texts` in API body. Reset session on logout, main-flow reset, and filter change.

**Legacy**: `GET /api/wardrobe/random-outfit` (DB `random.choice` per slot) — not used by user-facing flows; may remain for tests/admin.

**API**: `POST /api/suggest-outfit-from-wardrobe` with empty `selected_wardrobe_item_ids` for random; optional `previous_outfit_text`, `avoid_outfit_texts`.

**Parity**: ✅ Both platforms use AI endpoint + session variety helpers (`wardrobeRandomSession.ts` / `WardrobeRandomSession.swift`).

---

## 7. Random from History

**Web**: Sidebar “Random from History”. Client refetches history on each pick (limit ~150), deduplicates by outfit fingerprint, excludes the current look and last 5 session picks, rotates through a shuffled session deck, maps chosen entry to suggestion format, shows in main view.

**iOS**: Same flow on Main (refetch limit ~100 per pick).

**Diverse random selection** (`random-history-diverse-selection`): both platforms use the same client-side rules — fingerprint dedupe (core items + optional layers + wardrobe IDs), exclude current history id when already showing a history/random result, session recent-N avoidance with relaxed fallbacks, shuffle-deck rotation per session (reset on logout / main-flow reset). Optional once-per-session info toast when only one unique look remains after dedupe.

**Input panel sync** (`random-history-input-summary-sync`): clear stale upload/wardrobe preview; compact **Your inputs** shows entry preview, **From history** caption, and `summaryFilters` from entry occasion/season/style; wardrobe banner hidden in compact result mode.

**API**: `GET /api/outfit-history` (fresh fetch per random pick; no dedicated random endpoint).

---

## 8. Model Image Generation

**Web**: Optional “Generate model image” with model choice (DALL-E 3, etc.). Response includes `model_image` (base64). Display and full-screen view.

**iOS status**: Not implemented.

**iOS work**:

- [ ] Add optional “Generate model image” toggle and model picker.
- [ ] Send `generate_model_image` and `image_model` in suggest-outfit.
- [ ] Decode and show `model_image` in suggestion view; full-screen on tap.

---

## 9. Settings

**Web**: Change password, account info (e.g. email). Settings tab when logged in.

**iOS status**: Not implemented.

**iOS work**:

- [ ] Settings screen (when logged in): change password (call `POST /api/auth/change-password`), show email/account info from `GET /api/auth/me`.

---

## 10. About

**Web**: About tab with app description, features, links, tech stack.

**iOS status**: Not implemented.

**iOS work**:

- [ ] About screen (static content or simple web view) with same info as web About page.

---

## 11. Admin Reports

**Web**: Admin-only Reports tab with five sections — **Overview**, **Utilization**, **Users**, **Searches**, **Errors**. Shared filters (date range, user, country, **city**, operation type, endpoint, error source/code). Recharts line/bar charts; timeline from `GET /api/access-logs/timeline`; search aggregates from `GET /api/reports/searches`. **Error Center** lists API + client error events (`GET /api/admin/error-events`) with curated suggested cause/solution; clients report via `POST /api/error-events`. Network/CORS failures show friendly banner (not raw `Failed to fetch`); backend CORS allows `localhost:3000`, `127.0.0.1:3000`, `closiq.me`, `www.closiq.me`.

**iOS status**: **Implemented** for Overview/Utilization/Users/Searches — same shared filters (no **city** filter — web-only), Swift Charts where practical, same access-log/search APIs; network errors use same friendly copy as web via `ReportsErrorFormatter`. **Errors / Error Center is web-only** (same pattern as admin preset-limit override UI).

**API**: `/api/access-logs/` (list), `/stats`, `/usage`, `/timeline`; `/api/reports/searches` (outfit_history occasion/season/style aggregates); `/api/error-events` (client ingest); `/api/admin/error-events` (list/detail/summary/resolve).

**Parity gaps**:

- [ ] **City filter** — web only (by design).
- [x] Tabbed layout and copy match.
- [x] Network/CORS error copy matches (friendly message, not raw `Failed to fetch`).

---

## 12. Shared / UX

- **Error handling**: Show API errors in a consistent way (e.g. alert or inline message).
- **Loading states**: Skeleton or spinner for short async work. Long AI ops (Suggest, Insights, Week Planner server calls) use a shared **blocking** bottom progress panel (full-screen dimmed backdrop; no backdrop dismiss; Cancel only when abort is supported).
- **Offline**: Web does not require offline; iOS can add later (e.g. cache last suggestion).
- **Deep links**: Optional; not required for parity.

---

## Implementation Order (Suggested)

1. **Auth** – Required for wardrobe, history, random, settings.
2. **Wardrobe** – List, add, edit, delete, get suggestion from item.
3. **Outfit history** – List, search, delete, load cached.
4. **Random from wardrobe** – One API call + reuse suggestion UI.
5. **Random from history** – Fetch history, pick random, map to suggestion UI.
6. **Wardrobe-only toggle** – One flag on suggest-outfit.
7. **Model image** – Optional; add params and image display.
8. **Settings** – Change password, account.
9. **About** – Static screen.
10. **Admin reports** – If needed on iOS.

---

## Backend URL and Auth

- **iOS**: Configure base URL in `APIService` (or config). Use HTTPS in production.
- **Auth**: After login, store JWT and send `Authorization: Bearer <token>` on every request that requires auth (suggest-outfit with wardrobe_only, wardrobe, history, etc.).

---

## References

- [README.md](./README.md) – Project and features overview
- [API_DOCUMENTATION.md](./API_DOCUMENTATION.md) – Full API reference
- [USER_GUIDE.md](./USER_GUIDE.md) – End-user flows (web)
- [ios-client/README.md](./ios-client/README.md) – Current iOS setup

---

**Last updated**: February 2026 (branch `feature/ios-web-sync`).

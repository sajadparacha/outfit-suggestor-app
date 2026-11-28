# Capture runbook — screen footage

Everything here is executed against the **live site** with the **demo account**. Nothing is mocked, staged, or composited.

## 0. Environment (verified on this machine)

| Item | Value |
|---|---|
| macOS | 27.0.1 |
| Display | Built-in Liquid Retina XDR, 3456 × 2234 (logical 1728 × 1117) |
| `ffmpeg` | **not installed** — install with `brew install ffmpeg` |
| `screencapture` | `/usr/sbin/screencapture` (built in) |
| Live frontend | `https://closiq.me` (GitHub Pages, static) |
| API | `https://web-production-dfcf8.up.railway.app` |

**Deep-link constraint:** loading `/wardrobe`, `/insights`, `/week`, `/history` directly returns a GitHub Pages **400 Bad request**. Every take must begin at `https://closiq.me/` and reach the section through the in-app nav, or the URL bar will show an error page.

## 1. Browser profile

Create a dedicated Chrome profile named `Closiq Demo`:

- No extensions, no bookmarks bar, no personal tabs, no password manager prompts.
- Window: **1600 × 1000 CSS pixels**, positioned at a fixed origin so takes align.
- Zoom: **100%**. Browser chrome hidden where possible (`⌃⌘F` full screen for lifestyle intercutting, normal window for UI).
- OS: Do Not Disturb on, notifications off, menu bar auto-hide, desktop icons hidden.
- Screen recording colour profile: sRGB.

Do not open the account menu, settings, or any view that displays the account email, name, or ID. If the app shows an email anywhere in frame, reframe or crop.

## 2. Recording

Two acceptable methods. Use one per shoot day, not both.

**A. ffmpeg (preferred, deterministic)**

```bash
brew install ffmpeg
ffmpeg -f avfoundation -list_devices true -i ""       # find the screen index
ffmpeg -f avfoundation -framerate 30 -capture_cursor 1 -i "Capture screen 0" \
  -pix_fmt yuv420p -c:v libx264 -crf 14 -preset slow \
  footage/raw_$(date +%H%M%S).mov
```

Record the full display at native 2× (3456 × 2234). Downscale to 1920 × 1080 in the edit; keep the 2× master for close-ups and the 4K export.

**B. screencapture (no install)**

```bash
screencapture -v -V 600 -x footage/raw_screen.mov
```

`-V` is the max duration in seconds; `-x` suppresses sound. Less control over timing, acceptable for short takes.

**Take discipline**

- 3-second slate of stillness before the first action and 2 seconds after the last. Gives the editor handles.
- One action per take where possible. Name files `01_suggest_upload.mov`, `02_suggest_prefs.mov`, etc.
- Never trim inside a loading state; cut before it starts and resume after the result is stable.
- Re-take rather than fix in post if text is unreadable, an image is still loading, or the cursor dithers.

## 3. Readability gate (before recording anything)

Freeze the result screen and check at **1920 × 1080 export scale**:

- [ ] Every garment thumbnail is recognisable (navy vs charcoal distinguishable).
- [ ] Every label in the script is legible without zoom (`Generate Outfit`, `Your Styled Look`, `How this fits`, `Wardrobe coverage`, `Generate outfits`, `Change Blazer`).
- [ ] Selected state is obvious at a glance.
- [ ] No email, avatar, or ID visible.
- [ ] No scrollbar flash, no tooltip, no OS notification.

If any fails, reduce the window to 1440 × 900 CSS or capture at 2560 × 1600 and scale to 1080p.

## 4. Demo account state (verified — no seeding required)

Signed in as `sajadparacha@icloud.com` on 13 Nov 2026, the account is already populated:

`All (103)` · `Shirt (44)` · `Trousers (28)` · `Blazer (7)` · `Shoes (22)` · `Polo (10)` · `T-shirt (3)` · `Jeans (1)` · `Jacket (2)` · **`Belt (0)`**

**Do not bulk-upload a stock garment set.** The earlier plan in this section (a ~20-item stock-photo wardrobe) is withdrawn: it would mix invented garments into a real account and duplicate pieces that already exist. Film the wardrobe that is there.

### 4.1 The hero quartet, as it actually exists

| Slot | Exact in-app description | Notes |
|---|---|---|
| Shirt | `Slim fit dress shirt with a classic collar. Formal style, solid color.` | `Color: Navy blue`. Search `navy`, page 1 |
| Trousers | `Slim fit trousers with a flat front design. Formal style, solid color.` | `Color: Light gray` — **light**, not mid-gray. Search `gray`, page 1, third trousers card |
| Blazer | `Slim fit blazer with contrasting black trim on the lapels and pockets.` | `Color: Light gray`. There is **no charcoal blazer** in the account |
| Shoes | `Classic fit penny loafers with a sleek, polished finish.` | `Color: Chocolate brown`. Search `chocolate`, first shoes card |

The brief asked for a charcoal blazer. It does not exist. Either say "light gray" in the VO or swap the blazer beat for the navy blazer the Insights run recommends buying — but do not call this garment charcoal.

### 4.2 Use the wardrobe path, not uploads

The upload path needs a native file picker, which automation cannot drive, and it burns one of the free suggestion slots. The wardrobe multi-select path produces the same result with no file handling:

1. `Wardrobe` → search `navy` → `Use shirt in outfit` on the solid navy dress shirt.
2. Search `gray` → select the light gray **formal** trousers (the third trousers card), then the light gray blazer with black trim.
3. Search `chocolate` → select the chocolate brown penny loafers.
4. Confirm the sticky bar reads `4 picked: Blazer, Trousers, Shirt, Shoes`.
5. Set `Occasion` to `Work`. Click `Complete outfit with AI`.
6. Progress panel reads `Building from your wardrobe`, `Scanning your wardrobe` → `Matching colors and style` → `Building outfit recommendation`, `Elapsed 0s · Usually ~ 24s total`. Result lands on `/` as `Your Styled Look`.

Captured evidence: `captures/T01-wardrobe-generated-look.png`.

### 4.3 Two click hazards

- **Sticky selection bar.** Once one item is picked, a bottom bar (`Complete outfit with AI`, `Clear selection`) covers the lower cards and intercepts clicks. Scroll ~400px before clicking a card near the fold.
- **First-run intro overlay.** `Close intro` must be clicked once per session; until then every nav click is intercepted.

### 4.4 Insights (already run)

Run on `Work` + `Everyday`, `Smart casual`, `Year-round`, `Classic`:

- Verdict label: **`Fair`** — it is a word, not a score. Do not put a percentage on screen.
- `Top 3 priorities`: `1 Blazers (High)`, `2 Belts (High)`, `3 Sweaters (Medium)`.
- `Belts`: `No belts detected in your wardrobe`; buy-first `Black leather`, dark brown also missing.
- `Sweaters`: `Missing`. `Blazers` / `Jackets` / `Shoes`: `Weak`. `Shirts`: `Medium`. `Trousers` / `Colors`: `Good`. `Styles`: `27 style gaps to address`.
- `Shopping list` has 6 rows with colours and styles per gap.

Captured evidence: `captures/T02-insights-top.png`, `captures/T03-insights-detail.png`.

If the film adds a belt between the before and after shots, re-run the analysis and read the new `Belts` status off screen. The before value is `Missing`; the after value is whatever the app returns.

### 4.5 Pre-flight data

Before recording, produce and freeze:

- A saved look in `History` for the work occasion (the captured run is not yet saved).
- A filled `Week Planner` so the planner is not empty on first open. **Not yet done.**
- `Insights` run with the final preferences. **Done.**

### 4.6 Resolve before filming

- **Personal history on screen.** Four looks from personal use sit in `Recent looks` on the home screen and in `History`. They are visible in any wide shot of `/`. Either delete them (owner decision — destructive) or frame shots to exclude the block.
- **Account identity.** Confirm no email or display name is rendered anywhere before rolling.
- **Debug panel.** Turn `Advanced options` → `Show AI Prompt & Response` **off**. It was on at sign-in and mounts a full prompt/response panel in results.

## 5. Take-by-take action list

Run in this order. Each block is a separate take.

| Take | Section | Exact actions |
|---|---|---|
| T01 | Suggest | Land at `/`. Do not touch anything for 3s. |
| T02 | Wardrobe | Nav to `Wardrobe` → search `navy` → `Use shirt in outfit` on the solid navy dress shirt. (The upload path needs a native file picker automation cannot drive; see §4.2.) |
| T03 | Suggest | Expand `Occasion, season, style (optional)` → `Work`, `Fall`, `Classic` → type note → stop. |
| T04 | Suggest | `Generate Outfit` → hold on `Your Styled Look` → 2s stillness. |
| T05 | Suggest | `Refine` → `Make it more formal` → wait for new look → stop. |
| T06 | Suggest | `Generate Another Look` → new look → stop. |
| T07 | Suggest | `Check before you buy` on an unsaved evaluation. **Blocked for now** — it needs an overcoat-style piece and the upload path. Do not stage it with an owned garment: the label only means "unsaved until you add it". |
| T08 | Wardrobe | Nav to `Wardrobe` → select `Shirt` filter → select navy shirt → stop. |
| T09 | Wardrobe | `Trousers` → `gray` → light gray **formal** trousers; `Blazer` → `gray` → light gray blazer with black trim; `Shoes` → `chocolate` → penny loafers. Hold 0.4s after each click. Scroll ~400px when the sticky bar blocks a card. |
| T10 | Wardrobe | Scroll selection summary into frame → stop. |
| T11 | Wardrobe | Generate from selection → result → stop. |
| T12 | Wardrobe | On the light gray blazer: `How this fits` → `Works with what you own` → stop. |
| T13 | Wardrobe | Scroll to `Missing for your goal` → `View all ([N])` → `Show less` → close. |
| T14 | Wardrobe | `Style this item` on the blazer → result → stop. |
| T15 | Insights | Nav to `Insights` → `Wardrobe gap score` → `Top items to add` → stop. |
| T16 | Insights | Open `Wardrobe coverage` → hold → stop. |
| T17 | Wardrobe | **Dropped** — the belt-add beat is cancelled by owner decision (no belt photo), so nothing is added to the wardrobe. |
| T18 | Insights | **Dropped** — with no add there is no "after" reading. `t05_insights` is the before-only take, ending on `Wardrobe coverage`. |
| T19 | Planner | Nav to `Week Planner`. The week is **already fully planned** (Mon–Sun, all `Planned`) — do not enable days or set occasions, that would rewrite the owner's real plan. |
| T20 | Planner | No pinning or `Generate outfits` needed; Thursday already carries a pinned checkered shirt. |
| T21 | Planner | Open `Thursday` → hold the four garment tiles + the `Accessory` belt suggestion → `Change Blazer` → hold the picker (`Blazer (7)`) → `Cancel`. Hold 4–6s on each beat; see §5.1. |
| T22 | Planner | Week overview, full frame, 3s stillness. |
| T23 | History | Nav to `History` → scroll saved looks → stop. (Support footage, may not be in final.) |
| T24 | Any | Any re-take of a failed action, with a fresh slate. |

### 5.1 Planner footage needs long holds (not an app bug)

Planning footage first looked broken — tiles seeming to overlap with doubled captions, and the `Change Blazer` picker blurring the whole viewport. **Neither is a layout bug.** Both are Playwright headless-recorder artifacts:

1. **Post-scroll compositing.** For a second or two after any scroll the recorder composites stale tiles over fresh ones. Long holds clear it.
2. **Glass panel entrance.** The picker is translucent and its entrance transition blurs the entire viewport, modal included, for ~3–4s. It is sharp once settled.

Static screenshots never show either: six consecutive runs gave identical grid metrics (`626px` grid, `150.5px` columns), and settled captures of the day detail and picker are crisp. **Do not "fix" the frontend for this.** Just hold 4–6s per beat, and expect one dead stretch (~0:20–0:22 in `t08`) during the picker transition.



## 6. Vertical capture

Do not crop the 16:9 recording. Re-run the key takes with device emulation:

- Viewport **390 × 844**, device scale **3×**, touch enabled.
- Records: T02, T04, T09, T11, T19–T22.
- Verify the sticky footer CTA does not cover the result at phone height.
- Clear emulation after the take (`Emulation.clearDeviceMetricsOverride`).

## 7. Handover to the editor

For each take deliver: ProRes or high-bitrate H.264, 30fps constant, original audio (even if unused), and a slate file naming map:

```
footage/
  T01_suggest_idle.mov
  T02_upload_shirt.mov
  ...
  T22_week_overview.mov
  notes.txt      # drop-frame notes, retakes, which take is good
```

Also deliver `03-storyboard.md` with the verification table filled.

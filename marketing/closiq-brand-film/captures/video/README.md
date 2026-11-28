# Screen capture — real footage from the live app

Recorded 13 Nov 2026 from `https://closiq.me` while signed in as the owner's account.

**`closiq-screen-reel.mp4`** — all takes back to back, 3:13. Start here if you just want to watch it.

Everything is **1600 × 1000, 25 fps, H.264 CRF 16, silent**. Native frame rate, real interaction, no mockups.

## Takes

| File | Length | What it shows |
|---|---|---|
| `t01_suggest_landing.mp4` | 0:06 | `/` at rest. Brand line, upload target, preference control, disabled `Generate Outfit`. |
| `t02_wardrobe_select.mp4` | 0:23 | Wardrobe multi-select: search `navy` → navy dress shirt, `gray` → trousers + blazer, `chocolate` → loafers. Sticky bar reaches `4 picked: Blazer, Trousers, Shirt, Shoes`. |
| `t03_generate.mp4` | 0:29 | Occasion set to `Work`, `Complete outfit with AI`, the live progress panel, then the `Your Styled Look` reveal with `Why this works`. |
| `t04_refine.mp4` | 0:35 | Generation plus the `Refine` menu open: `Make it more formal`, `Make it more casual`, `Use wardrobe items only`, `Change occasion`. |
| `t05_insights.mp4` | 0:34 | `Analyze My Wardrobe` → `AI Stylist Review` → `Wardrobe gap score` (`Fair`), `Top 3 priorities`, shopping list, `Wardrobe coverage` (Colors 99%, Casual 70%, Formal 37%, Warm weather 30%). **Before-only** — this is the whole Insights beat. |
| `t06_planner.mp4` | 0:13 | `Week Planner` overview: all seven days already planned, each with its occasion and style (`Mon` Work · Elegant … `Sun` Work · Elegant) and a `Planned` badge. |
| `t08_planner_day.mp4` | 0:38 | Same populated week, then `Thursday` opened: pinned checkered shirt, slate-gray trousers, penny loafers, light-gray blazer with black lapel trim, plus the `Accessory` slot reading `AI Suggested — Consider adding a belt to your wardrobe`. Then `Change Blazer` opens the blazer-scoped picker (`Blazer (7)` → `Select Blazer for week plan`), cancelled back to the day detail. |
| `t07_history.mp4` | 0:10 | `History` with the saved looks. |

The reel orders `t06` and `t08` before `t07` on purpose: the two planner takes are one continuous thought (week, then one day), so they cut together.

`_qc/` holds one mid-take PNG per clip for quick inspection without a player.

## In-points

Playwright starts recording at page load, so every take opens on a few seconds of landing/loading state — including a transient empty wardrobe showing `All (0)`. Trim the head on the timeline: **roughly the first 3.5s of each clip is not usable**.

## What is real here, and what is not

Genuine: the garments, the selection states, the AI output, the `Why this works` text, the Insights verdict and priorities, the timings (~24s generation, ~30s analysis), and the planned week itself — it is the owner's real saved plan, not staged.

Not yet real:

- **`Check before you buy` is not captured.** It needs an unsaved upload, and the account has no overcoat.
- **Insights is before-only.** `Wardrobe gap score` (`Fair`), `Top items to add` and `Wardrobe coverage` are real. There is no after state: adding the recommended black leather belt needs a photo the owner chose not to supply, so the beat is dropped rather than staged. Never imply the coverage numbers move.
- **`Refine` is shown open, not actioned.** Clicking it starts another ~24s generation; the take stops at the menu so the editor can cut.
- **The `Change Blazer` choice is not committed.** The picker opens and is held, then cancelled, so the owner's saved week is untouched.

## Capture artifacts — these are NOT app bugs

Earlier in production the planner footage looked broken: garment tiles appearing to overlap with doubled captions, and the slot picker appearing to blur the whole viewport. **Both were misdiagnosed as layout defects, and they are not.** They are artifacts of Playwright's headless video recorder:

- Right after any scroll, the recorder samples the compositor mid-flight for a second or two and composites stale tiles on top of fresh ones. Long holds clear it completely.
- The picker is translucent glass. Its entrance transition blurs the whole viewport — modal included — for roughly **3–4s** after opening. It is sharp once settled.

Verified by static screenshot, which never shows either artifact: six consecutive runs produced byte-identical grid metrics (`626px` grid, `150.5px` columns, 4 slots, 5 items), and settled screenshots of both the day detail and the picker are crisp. So: **no fix is needed in the app**, and `t08` now holds 4–6s on every beat.

Consequence for editing: `t08` has one unusable stretch, **~0:20–0:22**, while the picker's glass transition runs. The picker is crisp from **~0:23** through the end of its 6s hold.

## Identity in frame

Checked frame by frame: no email address appears anywhere. The header carries only a single-letter avatar (`S`) plus `Reports`, `Settings`, `Logout`. `S` is not identifying, but if the cut must be fully anonymised, mask the top-right corner — roughly the last 320 × 56 px of the header.

The debug switch `Show AI Prompt & Response` was forced **off** in the saved session before recording, so no prompt/response panel appears in any take.

## Re-recording

`record.cjs` is re-runnable and deterministic. Session state lives at `/tmp/closiq-session.json` (outside the repo, never committed).

```bash
# one-time: sign in through a real browser window, then it saves the session
NODE_PATH=/tmp/pw-capture/node_modules node capture/record.cjs login

# all takes, or named ones (e.g. capture t06 t07)
NODE_PATH=/tmp/pw-capture/node_modules node capture/record.cjs capture

# encode WebM -> MP4 + QC frames
capture/encode.sh
```

Two traps worth knowing, both hit during this run:

- The DOM contains **three** `Refine` buttons; only one is painted. Click a `:visible` one or the menu never opens.
- Wardrobe counts paint `All (0)` for a second before the real total. Scripts wait for a non-zero count or they film an empty wardrobe.

Two more, specific to the planner (`t08`):

- The day view is opened by clicking the day card, and its slots are addressed by accessible name (`Change Top`, `Change Blazer`, …). The planner is a single `/week` route — the expanded day has no URL of its own.
- **Hold 4–6s on every beat.** Short settles are what put garbled compositing and the blurred glass transition into earlier takes. The DOM is fine; the recorder is not.


# Closiq feature checklist — verified map

Version 0.1. Two verification levels:

- **[L]** confirmed by driving the live site `https://closiq.me` on 13 Nov 2026, logged out.
- **[S]** confirmed in the current frontend source on branch `feature/api-response-size`. Must be re-confirmed on screen inside the populated demo account before it appears in the film ([C]).

Nothing in the script may use a label that is not in this file.

---

## 0. Demo account state — verified live

Confirmed 13 Nov 2026 signed in as `sajadparacha@icloud.com`. This replaces the earlier plan to seed ~20 garments from stock photography: **the account is already populated and needs no uploads.**

| Fact | Value |
|---|---|
| Wardrobe total | `All (103)` |
| Category counts | `Shirt (44)`, `Trousers (28)`, `Blazer (7)`, `Shoes (22)`, `Belt (0)`, `Polo (10)`, `T-shirt (3)`, `Jeans (1)`, `Jacket (2)` |
| Extended filter chips | Only render when count > 0 — `Polo`, `T-shirt`, `Jeans`, `Jacket` appear; `Belt` still renders at `(0)` because it is a core chip |
| Belt | **Zero items.** A real, native gap, not a staged one. The generator independently proposes a belt to fill the slot |
| Sweaters | Zero items, and no `Sweater` chip renders (count 0, non-core) |
| Hero quartet | Navy solid dress shirt (`Slim fit dress shirt with a classic collar. Formal style, solid color`) · light gray flat-front formal trousers · light gray blazer with black lapel trim · chocolate brown penny loafers |
| Charcoal blazer | **Does not exist.** See the correction in `03-storyboard.md` |
| History | 4 pre-existing looks from personal use (checkered, burgundy, dark teal shirts), dated 22 hours to 2 days before capture |
| Debug switch | `Show AI Prompt & Response` in `Advanced options` was **on** at sign-in. Must be off before any recording |
| First-run overlay | A dismissible intro (`Close intro`) covers the app once per session and blocks nav clicks |
| Late-loading counts | `Wardrobe` first paints `All (0)` / `Shirt (0)` for 1–2 s before the real counts arrive. Never cut on the first paint |

## 1. Shell

| Item | Exact label / behaviour | Level |
|---|---|---|
| Product title | `AI Outfit Suggestor` (browser tab) | [L] |
| Nav | `Suggest`, `Wardrobe`, `Week Planner`, `History`, `Insights` | [L] |
| Routes | `/` (Suggest), `/wardrobe`, `/week` (Week Planner), `/history`, `/insights` | [L/S] |
| Logged out header | `Sign Up`, `Login` | [L] |
| Deep links | Direct load of `/wardrobe` etc. returns a GitHub Pages **400 Bad request**; navigation must start at `/` and use the in-app nav. Capture always begins at `/`. | [L] |
| Brand line | `Dress Better. Every Day.` + `Upload a clothing item and get complete outfit suggestions tailored to you.` | [L] |
| Promise | `Your personal AI men's stylist` / `Upload a piece, get a complete look — then build your wardrobe and plan your week.` | [L] |

## 2. Suggest (main page)

| Item | Exact label / behaviour | Level |
|---|---|---|
| Upload | `Upload clothing photo - click or drag and drop`, plus `Take photo with camera` | [L] |
| Accepted files | `JPG, PNG, WebP up to 10 MB` | [L] |
| Preferences | Collapsed control: `Occasion, season, style (optional)` | [L] |
| Primary CTA | `Generate Outfit` (aria: `Get AI outfit suggestion`); disabled until a photo exists | [L] |
| Clear | `Clear preferences` | [L] |
| Overflow | `More options` | [L] |
| Guest meter | `3 of 3 free AI suggestions left` | [L] |
| Result title | `Your Styled Look` | [S] |
| Result actions | `Why this works`, `Refine`, `Generate Another Look`, `Save Look` | [S] |
| Refine menu | `Make it more formal`, `Make it more casual`, `Use wardrobe items only`, `Change occasion` | [S] |
| Item tags | `From your upload`, `From your wardrobe`, `From history`, `AI Suggested` | [S] |
| Optional slots | `Also wear`, `Layer`, `Outerwear`, `Tie` | [S] |
| Sidebar sections | `Preferences`, `Wardrobe`, `Random picks`, `Advanced options`, `Your inputs` | [S] |
| Recent looks | `Recent looks` block fed by history | [S] |
| Random | `Random from History` button; random picks from wardrobe | [S] |
| Unauthenticated | Upload + generate works on the 3 free suggestions; saving prompts `Sign in to save looks` | [L/S] |

**Occasion options [S]:** Everyday, Work, Date Night, Dinner / Night Out, Party, Wedding Guest, Formal Event, Travel, Workout, Errands, Lounge, Outdoor.
**Season options [S]:** Spring, Summer, Fall, Winter, Transitional, All Season.
**Style options [S]:** Classic, Minimal, Smart Casual, Streetwear, Sporty, Preppy, Boho, Edgy, Romantic, Trendy, Vintage, Elegant.

## 3. Check before you buy

| Item | Exact label / behaviour | Level |
|---|---|---|
| Entry point | Appears on Suggest **under** `Generate Outfit` once a photo is present; sign-in required | [S] |
| Copy | `Check before you buy`; loading `Checking how this would fit your wardrobe…` | [S] |
| Meaning | Shows what the piece pairs with and what is missing, using the same result view as `How this fits` | [S] |
| Persistence | Not saved unless the user taps `Add to wardrobe` | [S] |
| Verdicts | `Strong fit`, `Weak fit`, `Already covered` | [S] |
| Pair line | `Pairs with N` | [S] |

## 4. Wardrobe

| Item | Exact label / behaviour | Level |
|---|---|---|
| Logged-out gate | `Upload your clothes once and get unlimited combinations.` / `Build a digital closet and get wardrobe-aware suggestions.` | [L] |
| Core filter chips | `Shirt`, `Trousers`, `Blazer`, `Shoes`, `Belt` | [S] |
| Extended chips (only when count > 0) | `Polo`, `T-shirt`, `Jeans`, `Shorts`, `Sweater`, `Jacket`, `Coat`, `Tie`, `Other` | [S] |
| Add-item form categories | Shirt, Trousers, Blazer, Jacket, Coat, Shoes, Belt, Other | [S] |
| Item fields | Photo, category, colour, description (after automatic analysis) | [S] |
| Item actions | `Style this item` (hero, when an image exists), `How this fits`, edit, delete | [S] |
| How this fits | Opens a panel; CTA text `How this fits`; loading `Checking how this works with your wardrobe…` | [S] |
| Fit result sections | `Works with what you own`, `Missing for your goal` | [S] |
| Fit result actions | `View all (N)`, `Show less`, `Get outfit with this item`, `Change goal` | [S] |
| Fit goal line | `Goal: smart-casual · work + everyday · classic` (default) | [S] |
| Empty fit copy | `Add items to see what this pairs with.` | [S] |
| Multi-select | Multiple items can be selected for a complete outfit (max 5), with upper-body exclusivity between blazer / outerwear / layer | [S] |
| Generate from selection | Builds an outfit from the selected items | [C] |

## 5. Insights

| Item | Exact label / behaviour | Level |
|---|---|---|
| Logged-out gate | `See what your wardrobe is missing.` / `Sign in to run gap analysis on your saved items.` | [L] |
| Sections | `Wardrobe gap score`, `Top 3 priorities`, `Top items to add`, `Wardrobe coverage`, `Detailed category analysis`, `Shopping list` | [S] |
| Preferences card | `Analysis Preferences` | [S] |
| Lifestyle | Work, Everyday, Social / Dinner, Formal, Sport / Outdoor | [S] |
| Dress code | Casual, Smart casual, Business professional, Formal | [S] |
| Climate | Hot, Temperate, Cold | [S] |
| Style | primary: Classic, Smart Casual, Preppy, Minimal, Elegant, Streetwear, Sporty; accent: Vintage, Edgy, Sporty, Preppy | [S] |
| Composition | Coverage is shown by category; gaps are surfaced as missing items | [S] |
| Claim rule | Quote only the on-screen score, counts, and item names captured in the run. Never infer a coverage percentage. | — |

## 6. History

| Item | Exact label / behaviour | Level |
|---|---|---|
| Route | `/history` | [S] |
| Content | Saved looks, each with shirt / trouser / blazer / shoes / accessories and timestamps | [S] |
| Actions | Reopen a saved look, delete with confirmation, random from history | [S] |
| Use in film | Brief: supports the "more than one look from the same piece" beat | — |

## 7. Week Planner

| Item | Exact label / behaviour | Level |
|---|---|---|
| Logged-out gate | `Plan your week's outfits in one place.` / `Sign in to save day plans, generate looks, and see Today's outfit.` | [L] |
| Days | Monday–Sunday cards | [S] |
| Per-day controls | Enable day, `occasion`, per-day `style`, `use_wardrobe_only` | [S] |
| Shared controls | `shared_season`, reminder time (default `07:30`), timezone | [S] |
| Primary CTA | `Generate outfits` (disabled until at least one day is enabled) | [S] |
| After generation | CTA becomes `Save plan` while there are unsaved changes | [S] |
| Day statuses | `Needs outfit`, `Not planned`, `Generating`, `Edited` (ready is silent) | [S] |
| Day outfit slots | Top, Bottom, Shoes, Accessory + optional Blazer card | [S] |
| Change control | `Change <slot>`, e.g. `Change Blazer` | [S] |
| Pins | Wardrobe items can be pinned to slots; pinned slots show `Pinned` | [S] |
| Presets | `Save as…`, `Save`, planning templates (`No planning templates yet…`) | [S] |
| Today | `Today's outfit` surface | [L gate copy] |
| Claim rule | Do not describe a travel-week preset or category preset. Only per-day enable, occasion, style, pins, generate, change, save. | — |

## 8. Categories the app actually supports

Form supports: **shirt, trouser, blazer, jacket, coat, shoes, belt, other**.
Tie and knitwear-style items exist as extended filters (`Tie`, `Sweater`) and appear as slots (`Also wear`, `Layer`).
The backed enum additionally names `suit`, `polo`, `t_shirt`, `jeans`, `shorts` — all of which normalise into the core slots.

**Implication for the film:** the wardrobe must be built around the four core slots (shirt, trousers, shoes + optional blazer), with belt, coat, sweater and tie as supporting pieces. Every garment on camera must exist in the demo account under the same category the app shows.

## 9. Copy we must not say

| Avoid | Why |
|---|---|
| "It fits you" / "true to size" | `How this fits` is wardrobe compatibility only. |
| "It learns your style over time" | No such claim is visible in the UI. |
| "Unlimited free" | Guests get `3 of 3 free AI suggestions left`; the paid boundary is unverified. |
| "One click" | The real flow is upload → preferences → generate. |
| Any price, discount, or availability claim | Not in scope of current app copy. |
| "Travel mode" / "week preset" | Per-day occasions and pins exist; dedicated presets were not verified. |

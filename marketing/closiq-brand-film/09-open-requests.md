# Open requests

Everything blocked, with exactly what unblocks it.

## 1. Demo account — RESOLVED, with two carry-over decisions

Signed in as `sajadparacha@icloud.com` on 13 Nov 2026. The account is already populated (`All (103)`), so the seeding plan is withdrawn — see `04-capture-runbook.md` §4.

Two decisions still sit with the owner because both touch personal data:

- [ ] **History cleanup.** Four looks from personal use (checkered, burgundy, dark teal shirts) are visible in `Recent looks` on `/` and in `History`. Either approve deleting them, or accept filming around the block. Not deleted without approval.
- [ ] **Account identity on camera.** Confirm no email, avatar, or display name renders in any shot before rolling.

Also true of this account and worth knowing before production: it is a **personal** account, not a brand-owned demo. There is no clean transfer at handover, and footage of it is footage of the owner's real wardrobe.

**Still standing:** do not use `sajadparacha@gmail.com` (the production test account in `.env.production.test`). Its password is in a plaintext repo file. Treat it as compromised and keep it off camera.

## 2. Brand decisions

- [ ] **Pronunciation of Closiq.** Working assumption: "CLOH-seek". Confirm before the VO session.
- [ ] **Demo character.** Suggested: a man in his early 30s, client-facing job, one trip in the week. Approve or replace.
- [ ] **Core outfit.** The brief asked for navy shirt, gray trousers, **charcoal** blazer, brown loafers. The account has no charcoal blazer — the real piece is a **light gray blazer with black lapel trim**, and the trousers are **light gray**, not mid-gray. Decide: say "light gray" on the VO, or make the blazer a buy-next beat.
- [ ] **The "considered purchase".** Suggested: camel overcoat. Nothing like it exists in the account, so this beat currently cannot be filmed.
- [x] **The Insights gap — decided: no add on camera.** App recommends, in order: **Blazers (High)**, **Belts (High)**, **Sweaters (Medium)**. The only genuine add would be a **black leather belt** (`Belts` reads `Missing`, and the generator independently proposes a belt), but that needs a belt photo the owner declined to supply. Dropped: Insights is shot **before-only**.

## 3. Garment images

- [ ] Choose: free-licence shortlist (limited, inconsistent), paid stock shortlist, or a 2-hour in-house flat-lay shoot.
- [ ] If in-house: who shoots, when, and which garments are available.
- [ ] If paid stock: who holds the licence account.
- [x] ~~One photo of a black leather belt, needed for the only genuine wardrobe addition.~~ **Dropped by owner decision.** The belt-add beat is cancelled and Insights is shot **before-only**. No belt image is required.

## 4. Voice-over

- [ ] Hire a human VO artist (male, 30s–40s, warm conversational).
- [ ] Provide audition sides: read lines 1–4 and 29–30 from `02-script.md`.
- [ ] Confirm pronunciation from the audition.
- [ ] Deliver: 48 kHz 24-bit WAV, dry, no processing, plus a second take of the CTA.

## 5. Footage and music

- [ ] Talent + location for the lifestyle shots (wardrobe, flat-lay, desk, exit).
- [ ] Wardrobe continuity: the same four hero garments, clean and pressed.
- [ ] Music: licensed track with **paid social** coverage.
- [ ] SFX library with commercial licence.

## 6. Technical

- [ ] Approval to `brew install ffmpeg` (needed for deterministic screen recording).
- [ ] macOS **Screen Recording** permission for the terminal app, when prompted.
- [ ] Confirmation that a 1600 × 1000 browser window is acceptable for the capture (versus full screen).
- [x] ~~A planner bug is blocking shot 26.~~ **Retracted — there is no app bug.** The "overlapping tiles" and "blurred picker" were Playwright headless-recorder artifacts (post-scroll compositing and the glass panel's 3–4s entrance), not layout defects. Six identical runs and crisp settled screenshots confirm the app renders correctly, and `Change Blazer` is now captured in `t08_planner_day.mp4`. No frontend change is needed. See `captures/video/README.md`.


## 7. Edit and delivery

- [ ] Who edits, and in what NLE (project files must be handed over).
- [ ] Delivery date.
- [ ] Confirm the export matrix in `08-review-and-delivery.md` §4.

---

## What I will do the moment the email arrives

1. Register, request activation, wait for your confirmation.
2. Seed the wardrobe in the exact order in §4 of the runbook (keeping one genuine gap).
3. Run Insights, save three looks, build a prior week in the planner.
4. Execute takes T01–T16 and T19–T24; T17/T18 are dropped (Insights is before-only).
5. Fill the verification table and replace every `[PLACEHOLDER]` in the script and captions with captured values.
6. Hand you footage, the filled storyboard, and a capture log.

# Closiq — "From one outfit to the whole week"

Production package for the Closiq brand film. Version 0.2 (13 Nov 2026 — live account inspected, first captures taken).

This package is written to be executed: a human editor, a human voice-over artist, and (optionally) a camera crew can take it and shoot, record, cut, and deliver. Screen footage is produced from the real, logged-in application using `04-capture-runbook.md`.

## Honest scope

| Deliverable | Status | Owner |
|---|---|---|
| Feature checklist with exact UI labels | Done (v0.2), live-account confirmed | Agent |
| Final script + 3 social cut scripts | Draft v1, VO-timed | Agent, director approves |
| Time-coded storyboard / shot list | Draft v1 | Agent |
| Screen capture runbook + capture of the real app | **Video captured** — 8 takes, 3:13 reel, 1600×1000 @ 25 fps, in `captures/video/` | Agent |
| Garment image sourcing (free commercial licence) | Superseded for the app wardrobe; still needed for flat-lay plates | Agent |
| Demo account population | **Not needed** — account already holds 103 items | Agent |
| Voice-over performance | Not producible by an AI agent | Human VO artist |
| Menswear / lifestyle footage | Not producible by an AI agent | Human crew or licensed stock |
| Music + SFX licensing | Shortlist only | Human producer |
| Edit, grade, mix, stems, masters, project files | Not producible by an AI agent | Human editor |

Anything marked "blocked" has a defined input in `09-open-requests.md`.

## Reading order

1. `01-feature-checklist.md` — what the app does, in its own words. Source of truth for every claim.
2. `02-script.md` — main film (112s) plus 30s, 15s vertical, 6s bumper.
3. `03-storyboard.md` — time-coded shot list for the main film.
4. `04-capture-runbook.md` — exact setup and action order to record clean product footage.
5. `05-garment-shortlist.md` + `06-asset-register.csv` — garment imagery and rights tracking (flat-lay plates only).
6. `captions/` — SRT files (main, 30s, 15s, 6s).
7. `07-post-copy.md` — social copy and CTAs.
8. `08-review-and-delivery.md` — QC, export specs, handover checklist.
9. `09-open-requests.md` — everything I need from the brand owner to finish.
10. `captures/` — real screenshots and video takes pulled from the live account.
11. `capture/` — the Playwright harness (`record.cjs`, `encode.sh`) that produced `captures/video/`.

## Rules this package follows

- Every feature name in the script matches the live UI string, not a paraphrase.
- No number appears in the voice-over until it is captured on screen and recorded in the verification table (`03-storyboard.md`).
- "How this fits" is described as wardrobe compatibility: a verdict, a pair count, and missing pieces for a goal. It is never described as physical fit or sizing.
- "Check before you buy" is described as an unsaved preview unless the user taps **Add to wardrobe**.
- The demo account is separate from the owner's personal account. No credentials, email addresses, or names appear on screen.

# Review and delivery

## 1. Review with sound on

- [ ] Hook lands in the first 3 seconds without on-screen text.
- [ ] Every VO line matches the picture it describes. If the cursor is behind the words, recut.
- [ ] No line over-promises. Cross-check each against `01-feature-checklist.md`.
- [ ] "How this fits" is described as wardrobe compatibility, never body fit.
- [ ] "Check before you buy" is described as unsaved until added.
- [ ] Music never covers a consonant. Dialogue at −18 LUFS relative, music ≥12 dB below.
- [ ] Pronunciation of *Closiq* is the approved one, every time.
- [ ] Silence is preserved at the two reveals (0:38, 1:41).
- [ ] End card URL is audible and clear.

## 2. Review on mute

- [ ] The story reads without sound for 15s and 6s versions.
- [ ] Selected garments are recognisable at normal size.
- [ ] Every result shown is readable: outfit pieces, verdict, week overview.
- [ ] Captions fit within safe margins and never cover the product.
- [ ] No frame shows an email, avatar, account name, or notification.
- [ ] No loading spinner, half-loaded image, or empty state in the final cut.

## 3. Continuity

- [ ] Navy shirt, gray trousers, charcoal blazer, brown loafers are the same garments in footage, flat-lay, and app results.
- [ ] The AI-generated result in the film matches the outfit the talent wears in the lifestyle shots.
- [ ] Lighting and grade are consistent across app screen, flat-lay, and talent.
- [ ] No garment appears in a slot it does not belong to (e.g. a coat shown as a blazer).

## 4. Export specification

| Version | Resolution | Aspect | Codec | Audio | Loudness |
|---|---|---|---|---|---|
| Master | 1920 × 1080 (or 3840 × 2160 if captured at 2×) | 16:9 | ProRes 422 HQ | 48 kHz 24-bit stereo | −18 LUFS program |
| Web MP4 | 1920 × 1080 | 16:9 | H.264 High, 16–20 Mbps | AAC 320 kbps | −16 LUFS, TP −1 dBTP |
| Social 16:9 | 1920 × 1080 | 16:9 | H.264, 12–16 Mbps | AAC 256 kbps | −14 LUFS, TP −1 dBTP |
| Social 9:16 | 1080 × 1920 | 9:16 | H.264, 12–16 Mbps | AAC 256 kbps | −14 LUFS, TP −1 dBTP |
| Bumper | 1080 × 1080 or 1080 × 1920 | 1:1 / 9:16 | H.264, 12 Mbps | AAC 256 kbps | −14 LUFS |

All exports: constant frame rate matching capture (30 or 25 fps), sRGB / Rec.709, no interlacing.

## 5. Package contents

```
exports/
  closiq_main_112s_master.mov
  closiq_main_112s_web.mp4
  closiq_main_112s_captioned.mp4
  closiq_30s_16x9.mp4
  closiq_30s_captioned.mp4
  closiq_15s_9x16.mp4
  closiq_15s_9x16_captioned.mp4
  closiq_6s_bumper_9x16.mp4
  closiq_main_thumbnail.png
  closiq_30s_thumbnail.png
  closiq_15s_thumbnail.png
captions/
  en-main.srt
  en-30s.srt
  en-15s-vertical.srt
  en-6s-bumper.srt
audio/
  vo_main_112s.wav
  stems/dialogue.wav
  stems/music.wav
  stems/sfx.wav
project/
  project file + linked media folder
  fonts.txt
  grade notes.txt
docs/
  01-feature-checklist.md
  02-script.md
  03-storyboard.md
  04-capture-runbook.md
  05-garment-shortlist.md
  06-asset-register.csv
  06-licensing.md
  07-post-copy.md
```

## 6. Thumbnails

| Format | Frame | Reason |
|---|---|---|
| 16:9 | Shot 12 result, full outfit readable | Shows the product payoff |
| 9:16 | Shot 4 flat-lay, four garments | Legible as a small tile |
| 1:1 | Shot 26 populated week, cropped | "Whole week" promise |

Add no text to the thumbnail beyond the existing UI. If a title is required, use two words maximum.

## 6b. Assessment of existing assets in the repo

| Asset | What it is | Usable in the film? |
|---|---|---|
| `screenshots/suggest outfit screenshot.png` | 2156 × 3606 full-page capture, Jul 2026 | No — full-page aspect, no interaction, older UI |
| `screenshots/wardrobe screenshot.png` | 2156 × 8326 full-page capture | No — far too tall, unreadable when scaled |
| `screenshots/Insight screenshot.png` | 2976 × 7830 full-page capture | No |
| `screenshots/History Screenshot.png` | 2976 × 16384 full-page capture | No |
| `screenshots/week_wardrobe screenshot.png` | 2976 × 4386 full-page capture | No |
| `screenshots/wardrobe-fit/`, `screenshots/apple-watch/` | Feature stills | Reference only |
| Draft videos / storyboard | **None found in the repository** | — |

These are full-page 2× captures with no motion and no selected states. They are useful for confirming layout intent, and nothing else. All footage must be re-recorded from the live app.

## 7. Final gate

The film ships only when:

1. Every value in the verification table (`03-storyboard.md`) is filled from a real capture.
2. Every asset in `06-asset-register.csv` has `visual_qc = pass` and a licence URL.
3. The demo account password has been rotated to a brand-controlled value.
4. The owner has watched the captioned master on a phone, on mute.
5. The owner has approved the pronunciation of *Closiq* in the final mix.

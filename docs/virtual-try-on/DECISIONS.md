# Virtual Dressing Room — decisions

Format: decision · reason · consequence. Newest last.

## D1 — Single monorepo branch

Web, backend and iOS share one repository, so one branch
`feature/on-device-virtual-try-on` carries all three layers. No cross-repo
coordination is needed.

## D2 — Flag is server-delivered, authenticated, default off

`VIRTUAL_TRY_ON_ENABLED` is parsed strictly (`"true"` only, case-insensitive,
trimmed; anything else is `false`) in `backend/config.py`. It is exposed through a
new `GET /api/capabilities` that requires an authenticated user. Consequence: an
anonymous visitor and any config failure both read as disabled; no new DB table or
remote flag vendor is introduced.

## D3 — Client cache TTL 5 minutes, fail-closed

Both clients cache the flag for 300 s. Any of: missing key, invalid body, non-2xx,
network error, or expired cache without a successful refresh → **disabled**.
Logout/account switch clears the cache. Consequence: an offline device can run with
the last-known-enabled state only inside the TTL; after that it disables.

## D4 — Renderer abstraction with a Canvas 2D baseline

`Renderer` is an interface. The required implementation is deterministic
part-based piecewise-affine mesh rendering. Web ships a Canvas 2D implementation
(per-triangle affine draw with shared vertices to avoid seams) because it has no
new dependency and works on every modern browser. A WebGL/Pixi backend can be added
behind the same interface. Consequence: no WebGL-specific failure modes today, at
the cost of some throughput; this is documented as a performance limitation.

## D5 — Same topology and coordinates on both platforms

Orientation-normalised, unmirrored image; x→right, y→down; normalised `[0,1]`;
pixel origin top-left. Apple Vision returns lower-left-normalised coordinates, so a
single conversion function (`y' = 1 - y`) is applied exactly once at the adapter
boundary. Anatomical left/right always refer to the subject.

## D6 — Deterministic geometry, no learned drape

Garment placement is anchor-driven piecewise-affine deformation. No TPS solver, no
learned drape, no generative fill. Consequence: if the source clothing covers more
skin than the target garment (e.g. long sleeves on a photo → short-sleeve tee), the
result is **rejected**, never hallucinated.

## D7 — Session-only photos by default

The body photo, landmarks, masks and previews are transient unless the user
explicitly chooses "Remember on this device". Persisted data is account-namespaced
and deletable even when the flag is off. No body photo, landmark, mask or preview is
ever sent to the backend, logged, or stored in a URL.

## D8 — No new Swift package, use native Vision

iOS uses `VNDetectHumanBodyPoseRequest` and, on iOS 17+, foreground-instance
masking, all guarded by availability checks. The 16.0 deployment target is unchanged.
Consequence: on iOS 16 the semantic/foreground mask provider reports unavailable and
the flow degrades to an honest unsupported state rather than shipping a fake mask.

## D9 — No subagents / no model substitution

The master plan forbids other models and subagents. This session runs inline on the
configured `deepseek-flash` model. Repository Twin-UI rules that normally require
parallel subagents are not triggered and are superseded here by the explicit plan
instruction; the conflict is logged in `IMPLEMENTATION_STATUS.md`.

## D10 — Xcode project edited by hand

`project.yml` is stale (omits watch targets) and regenerating would delete
`OutfitSuggestorWatch.xcscheme`. New Swift files are therefore added directly to
`project.pbxproj`.

## D11 — Deterministic matting fallback (no bundled ML assets)

The plan asks for a pinned on-device matting/pose model. No model weights are
vendored in this repository (no `.task`, WASM or Core ML asset), so the runtime
cannot yet run learned pose or semantic segmentation (blocker L2/L6).

What ships instead:

- A deterministic flat-background matte (`v1-chroma`): sample the border colour,
  flood-remove only *border-connected* background within a colour tolerance, keep
  the seeded 4-connected component, feather conservatively.
- A bounded quality gate (`assessMaskQuality`) that rejects empty, tiny,
  full-background and multi-component results.

Consequences:

- Studio/product photos on a flat background prepare correctly. Complex
  backgrounds are rejected with `mask_failed`, never rendered with a fake cutout.
- The matte is intentionally *not* described as segmentation in UI or docs.
- Replacing `v1-chroma` with a pinned model only requires a new `GarmentExtractor`
  adapter plus a cache-key version bump; geometry, compositing and storage are
  unchanged.

## D12 — Cluster matte (`v2-cluster`) is the first extractor tried

Verifying against the real demo wardrobe (71 items, `sajadparacha@gmail.com`)
showed that `v1-chroma` rejects essentially every stored garment photo: those
images use two-tone studio backdrops and the garment frequently touches an image
edge, so a single border colour does not exist (measured: 0.5 % of border pixels
within tolerance, 99.5 % "opaque" coverage → `full_background`).

Additions:

- `clusterMatte` (`v2-cluster`): deterministic k-means (fixed, evenly spaced
  initial centres — no RNG) over RGB; any cluster that dominates the border ring
  while staying rare in the central 40 % core is background; the largest remaining
  4-connected component is the garment; then feather.
- Extractors are tried in order: `v2-cluster`, then `v1-chroma`, then a typed
  `mask_failed` rejection. Both remain heuristics and both fail closed.
- Measured on the demo wardrobe: shirt #134 → 0.48 coverage, trousers #149 → 0.75,
  i.e. both inside the quality gate, where `v1-chroma` rejected both.
- Clustering is still not segmentation: busy scene photos have no dominant border
  cluster and still throw (`clusterMatte: no background cluster found`).

## D13 — Renderer affine argument order (bug fixed during demo verification)

`Canvas2DRenderer` passed the repo's `Affine` (`x' = a·x + b·y + c`,
`y' = d·x + e·y + f`) straight into `ctx.transform(a, b, c, d, e, f)`. Canvas
expects `(m11, m12, m21, m22, dx, dy)`, i.e. column-major, so skew and
translation were scrambled and every layer was drawn off-canvas: the preview
rendered the body photo only (measured: 222 changed pixels, all antialiasing).

Fixed by `canvasTransformArgs(matrix) → [a, d, b, e, c, f]`, unit-tested against
both conventions. Lesson recorded: draw-command tests must assert the *canvas*
argument order, not just the geometry matrix — jsdom has no 2D context, so this
was only visible in a real browser.

# TacticalScene 1.1 reader contract

This checkpoint integrates the C7c path contract, C7c-R appearance scopes and C7c-R2 body treatments into the existing Football Formation readers. The integration starts at merged C7b `4c88634907a71b9b9be389994f848f97cf5945db`. The approved visual study is `4a4c6fe`. The review fixture uses synthetic scenes in a mixed-version bundle.

## Geometry and revision identity

- TacticalScene 1.0 retains its existing schema, property order, staging, render path and print provenance. No reader converts or restyles a historical arrow.
- TacticalScene 1.1 adds a path annotation. A path is a rooted, directed tree of stable node and segment IDs. Each endpoint is rendered once at its authored world position. A segment is straight or cubic. Cubic control vectors are offsets from their respective endpoints in metres. A node records corner or smooth intent. Each leaf corresponds to exactly one option with a stable ID and optional role and label.
- A route can share one or more segments before a decision. Shared geometry is rendered once. Options identify terminal nodes and don't copy their shared segments. Labels and branch colour are display metadata. A reveal selection names option IDs for a specific stage and track. Omission shows all options. Filtering options leaves the shared stem's style, position and framing stable.
- A saved diagram uses organisation, scene ID, immutable scene revision and its exact saved time. Scene lookup never chooses the latest revision as a substitute. Stage visibility follows the established scene evaluator. Grid Plan draws the same pinned scene in all illustrative stations. Stations and printed guides use existing activity geometry and pin resolution.
- Bounds for paths use analytic cubic extrema. View fitting allows for appearance ink, including heads, body width, outlines and effects. Station dimensions, spacing and reported footprint use world geometry. Clipping and compact readability never change stored coordinates.

## Appearance

The path-wide style supplies colour, opacity, stroke width, pattern, cap, join, start and end heads, and nullable outline, shadow and halo. When no body is supplied, it uses the straight SVG stroke treatment. Overrides resolve from path default to shared stem or terminal option, followed by the segment override. Only the path default supplies a start head. An omitted override inherits. Explicit null clears a nullable feature.

| Field | Contract |
| --- | --- |
| Stroke | Solid, dash, dot, dash-dot or double-line, 0.5–12 px. Butt, round or square cap. Miter, round or bevel join. |
| Heads | Classic, open, stealth, broad, chevron or double-chevron. Length 3–40 px and width 3–32 px. Shaped bodies support defined, blended or swept shoulders. The default is blended. Terminal position and tangent stay stable as appearance changes. |
| Body profiles | Uniform, widening or narrowing across each contiguous paint run. The tapered end is 22% of the widest point. Screen-space ribbon, hollow channel, colour trail and bevel bodies use a 1–24 px maximum width. |
| Other body treatments | Chevron repeat, wave and terminal block. A corridor can express a fixed 1–8 m paint width. Loft is a display treatment. Neither represents collision, playable dimensions or an aerial trajectory. |
| Colour and effects | Six-digit RGB. Opacity 0–1. Outline at most 6 px, halo at most 10 px, shadow offset at most 12 px per axis and softness at most 8 px. Shadow and halo primitives are excluded from selection. |
| Compact display | Stroke target at least 1.35 display px and both head targets 7.5 × 5.5 display px where segment length permits. Hollow walls target at least 1 display px. Thin casing and short-route head reservations keep the line readable. |

Solid shaped paths are built from bounded samples. Tight turns can fall back to a native stroke when offset rails would produce unreadable or unsafe ink. Short ends shrink together to preserve a shared tip and space for the shaft. Colour trails use at most 18 deterministic bands. Decorative repeat treatments use at most 18 repetitions. A visibly stepped trail at close zoom and a stroke fallback on extreme bends are known limits of this renderer. Editable width points and true aerial trajectories require a later contract.

## Resource limits and failure behaviour

| Limit | Budget |
| --- | --- |
| One path | 64 nodes, 63 segments, 16 options, 80 characters per option label |
| One advanced scene | 128 paths, 2,048 path nodes, 1,984 segments, 512 options and 24,576 weighted path work units |
| One mixed snapshot | 2,048 scenes, 131,072 weighted path work units and 10 MiB encoded scene bytes |
| Portable package | Existing 8 MiB transport cap, exact referenced-scene limits and weighted snapshot budget |
| Render expansion | At most 32 samples per shaped cubic, 18 gradient bands, 18 decorative repeats and four shadow passes |

Strict objects reject unknown properties, unknown kinds, version aliasing, cycles, duplicate style overrides and non-finite geometry. Bounds and budgets are applied to raw input before constructing or rendering an advanced model. A valid 1.1 organisation snapshot is available for reading. An unsupported scene version returns a compatibility error and no substitute snapshot. Package recovery preserves the stored bytes and reports the unsupported version or failed integrity check explicitly. An earlier recoverable snapshot remains a deliberate choice.

## Compatibility matrix

| Application entry point | Reader behaviour | Evidence |
| --- | --- | --- |
| Tactical Editor | Opens the exact attached 1.1 scene and saved moment. Save and editing controls are disabled. | Edge reader scenarios and captures |
| Session Designer | Imported or retained 1.1 packages support exact diagram inspection. Local authoring and replacement are blocked for those packages. | Edge file and IndexedDB scenarios, companion tests |
| Saved Session Viewer | Shows the saved revision and time through the existing viewer and coaching presentation. | Edge scenarios at both viewport sizes |
| Ground Layout | Renders through a shared SVG definition across four stations. Metrics remain based on world geometry. | Edge Grid Plan and analytic extent tests |
| Activity thumbnails | The Explorer's compact cover shares the reader and exact pin rules. | Edge cover capture and remount timings |
| Calendar | Opens saved booking diagrams and revision controls. Booking mutations stay blocked for a mixed snapshot. | Edge Calendar scenario |
| Session Library | Preview advances between 1.0 and 1.1 attachments without changing the saved selection on the server. | Edge preview switch scenarios |
| Presentations | Existing saved playback resolves scene and time exactly. Presentation mutations are blocked while a mixed snapshot is open. | Edge playback and server boundary tests |
| Portable packages and local recovery | Matching 1.1 envelope and mixed scenes round-trip. Current and retained snapshots are checked before a write. | Mixed package and recovery tests |
| SVG and existing guide | Shared SVG primitives work in screen, compact and print modes. The unmodified guide layout records advanced renderer provenance and exact scene pins. | Legacy comparison manifest, three-page guide, unit print test |

The evidence generator is `scripts/c7c-reader-evidence.ts`. It runs against an unchanged C7b tactical engine for parity and calls the real server guide composer against a mixed fixture. Browser captures use actual application routes with fixture API responses and loopback only. Timing records reflect local Edge end-to-end interactions and two animation frames. They are indicative measurements from two viewport sizes on the same machine.

## Writer activation gates

1. Obtain owner acceptance of the reader contract, captured geometry and rollback plan. Publish or activate any reader only after separate release approval.
2. Prove every deployed reader and rollback target understands both scene versions before any 1.1 data can be persisted. Once a 1.1 revision exists, rollback requires a dual reader with writing disabled. Validate unsupported-reader messaging and keep protected copies of exact revisions.
3. Review and separately authorise the organisation store and RPC changes. The checked-in `202610260001_coaching_persistence.sql` table constraints and the replacement `20261031115109_coaching_revision_conflict_pt409.sql` RPC currently admit version 1.0. Preserve organisation scope, immutable revisions, exact references and transactional version checks. The bundle envelope can remain at 1.0 with versioned scenes.
4. Apply and verify writer capability explicitly on every write surface, including shared saves, attachments, guides, presentations, package creation, local recovery and stale clients. Keep old-client projected writes from dropping a new nested revision. Verify retry, conflict, failure and rollback using synthetic data first.
5. Implement and test C7d appearance authoring before enabling its writes. C7e flex points, C7f decision branches and C7g styling and reveal are separate authoring checkpoints.

Checkpoint D stays stopped. Production release remains unapproved and issue #17 stays open.

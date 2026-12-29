# WidgetKit architecture

## Status

Phase 1 established the shared-data boundary. Phase 2 added the read-only `systemSmall` progress widget. Phase 3 added the read-only `systemMedium` Next Wave widget. These two families are the complete supported set: a read-only `systemLarge` surface would duplicate the ordered habits already available after one tap into Wavelength without adding enough glanceable value.

The Capacitor app remains the source of truth for habit state and Next Wave decisions. Whenever Home renders an authoritative Next Wave result, the native app publishes one compact snapshot to the shared App Group. WidgetKit decodes that snapshot and renders it in SwiftUI; it does not inspect the WebView DOM or read WebKit LocalStorage.

```text
Wavelength JavaScript decision engine
        |
        | versioned JSON snapshot
        v
Capacitor WidgetSnapshot plugin
        |
        | atomic replacement
        v
group.com.bocametrics.wavelength/widget-snapshot-v1.json
        |
        v
WidgetKit TimelineProvider and SwiftUI views
```

## Version 1 snapshot

The top-level fields are:

- `schemaVersion`: integer `1`.
- `revision`: snapshot generation time in Unix milliseconds.
- `generatedAt`: ISO 8601 generation timestamp.
- `dayKey`: local `YYYY-MM-DD` date represented by the snapshot.
- `timeZone`: device IANA time-zone identifier when available.
- `expiresAt`: local midnight. The entire snapshot fails closed after this time.
- `nextRefreshAt`: a soft opportunity for WidgetKit to request a newer snapshot, capped at `expiresAt`. It does not invalidate otherwise trustworthy guidance.
- `progress`: completed and total scheduled-habit counts.
- `nextWave`: allowlisted presentation fields only: state, eyebrow, habit ID, habit emoji, title, target label, detail, action label, `freshUntil`, and an optional `retainUntil` for last-suggested identity only.
- `habits`: today's scheduled habits in canonical user order, stable-partitioned with incomplete rows before completed rows. Each row contains only identity, presentation, completion, and optional measured-progress fields.

Raw LocalStorage, history, location, weather payloads, category definitions, user profile data, and recommendation evidence are never copied into the shared snapshot. Environmental copy expires at the earliest applicable recommendation boundary, source-freshness boundary, or local midnight.

The JavaScript publisher converts runtime-only recommendation boundaries into absolute context and retention deadlines. Swift receives those deadlines and presentation fields, not recommendation evidence, and never recreates scheduling or recommendation logic. See [`widgetkit-freshness-contracts.md`](widgetkit-freshness-contracts.md).

## Native storage contract

- App Group: `group.com.bocametrics.wavelength`
- Snapshot file: `widget-snapshot-v1.json`
- Maximum encoded size: 64 KiB
- Write mode: atomic file replacement
- Supported schema: version 1 only
- Timeline reload kind: `WavelengthWidget`

The Swift bridge rejects unsupported schemas, non-JSON payloads, oversized snapshots, unavailable App Group containers, and failed writes. The browser/PWA build exposes no widget publisher and remains a no-op.

## Implemented `systemSmall` widget

The first visible widget shows today’s completed/total count inside a circular progress treatment. The extension:

- Preserves the `.systemSmall` progress presentation alongside the separately rendered `.systemMedium` family; large is intentionally not exposed.
- Reads at most 64 KiB from the shared snapshot file and accepts schema version 1 only.
- Rejects malformed JSON, invalid progress bounds, unavailable App Group storage, expired snapshots, and snapshots for a different local day.
- Uses the snapshot’s valid IANA time zone when checking `dayKey`, otherwise the device time zone.
- Adds a fail-closed timeline entry at `expiresAt`, ensuring yesterday’s progress disappears at local midnight even if WidgetKit delays a reload.
- Uses `nextRefreshAt` and `expiresAt` for timeline scheduling without treating either recommendation refresh opportunities or recommendation freshness as progress expiry.
- Shows **Progress unavailable** without a CTA when no valid snapshot is available.
- Uses semantic foregrounds, `containerBackground(for: .widget)`, `widgetRenderingMode`, and `widgetAccentable()` to adapt across full-color, accented/tinted, and vibrant contexts.
- Marks progress as privacy-sensitive and remains read-only; tapping the widget uses WidgetKit’s default app-launch behavior.

## Implemented `systemMedium` widget

The medium widget renders the current app-authored Next Wave presentation model. The extension does not repeat scheduling, weather, habit-selection, or recommendation logic. Because iOS already labels the widget **Wavelength**, the medium surface omits a redundant internal header and vertically centers its recommendation. The main block mirrors the in-app card with a 44-point rounded-square accent tile for the habit emoji on the left and a right-hand stack: uppercase eyebrow, stable habit title plus an optional `·` target, detail, and final 40-point-high action affordance. The eyebrow uses semantic `caption` semibold type and the habit title uses semantic `title3` semibold type. Both stay on one line and truncate at the tail instead of shrinking based on character count, while Dynamic Type remains active.

- The schema-v1 `nextWave` object is required and is decoded only into its allowlisted state, eyebrow, habit ID, habit emoji, title, target label, detail, action label, and `freshUntil` fields. A missing or malformed object invalidates the whole snapshot.
- `freshUntil` may equal or outlive `nextRefreshAt`, but it must not exceed `expiresAt`. A recommendation is current only while `freshUntil` is later than the timeline date.
- Recommendation staleness does not invalidate same-day progress. At `freshUntil` the medium timeline strips the context and timing claim from an explicitly retainable habit; at `retainUntil`, or immediately if there is no eligible retained habit, it shows progress only. The whole snapshot fails closed at `expiresAt`.
- The timeline includes the applicable presentation cutoffs and local midnight without relying on a successful reload when a deadline passes. The reload request is scheduled separately and its execution is controlled by WidgetKit.
- The placeholder has no sample habit or sample progress. The gallery snapshot reads the same app-authored data and timing rules as the normal timeline.
- Fresh and retained habits use the same card. The retained card says **Last suggested** and omits the stale detail. Quiet Moment and other states without a habit use the shared progress view instead. The eyebrow and title retain one-line tail truncation; styles and backgrounds still adapt to WidgetKit rendering modes.
- Recommendation content is privacy-sensitive. The final action is a visual launch affordance rather than a completion control; the widget remains read-only, with no direct completion, App Intent, weather lookup, or independent shared-state mutation.
- A medium recommendation uses one widget URL for the whole tile. It carries the habit ID, recommendation day, and presentation expiry capped at the timeline's local cutoff, not the title or target text. The iOS scene queues it through cold launch, or forwards it to the ready tracker when warm. The app validates the current local day, deadline, schedule, and completion before opening a habit; invalid targets use Home. If the habit discard prompt is already open, Keep editing preserves the draft and cancels the tap. Discard rechecks the newest queued tap before routing. Small and progress-only medium keep the default app launch.
- At accessibility sizes the generic **Your next small win** visually becomes **Next Up**, keeping its full spoken label. Other timing headings are unchanged; long habit names retain the existing tail ellipsis and full accessibility label. The shared progress view uses bars at accessibility sizes, and medium without a recommendation stays progress-only.

## Supported families and limitations

1. `systemSmall`: today’s completion indicator — implemented in Phase 2.
2. `systemMedium`: current Next Wave recommendation — implemented in Phase 3.
3. `systemLarge`: intentionally not supported. The two compact widgets already provide progress and recommendation entry points, while the full app remains the better place to browse or complete ordered habits.

Both widgets are read-only. Taps open Favorable; direct completion via App Intents remains deferred. The app must run to publish a new recommendation. WidgetKit controls reload timing, and the extension only renders, strips or hides content from the last snapshot.

## Historical appearance verification (before last-suggested retention)

The final simulator matrix covers both supported families in light and dark system appearances:

- Ordinary Home Screen rendering was exercised with the system’s full-color appearance.
- The simulator’s real Home Screen customization was switched to its tinted appearance, exercising WidgetKit’s accented rendering mode and the production `.widgetAccentable()` grouping.
- The explicit `.vibrant` source branch was compiled and rendered through a QA-only forced-mode build in both color schemes. This verifies Wavelength’s semantic colors, clear background branch, hierarchy, and geometry; the actual desaturation and material effect remain system-controlled in the Lock Screen and low-light StandBy contexts where iOS selects vibrant rendering.

The QA-only snapshot, family, Home Screen customization, appearance, and forced rendering-mode changes are never committed. Verification restores the production snapshot, the original `systemSmall` Home Screen placement, the original customization archive, dark appearance, and the exact production widget source and artifact.

## Accessibility refinement verification

The follow-up simulator matrix covers `systemSmall` progress, medium Quiet Moment, and medium recovery in light and dark under two text profiles:

- Default Dynamic Type (`large`) with Bold Text off.
- Bold Text on with `extra-large` Dynamic Type.

All 12 captures passed independent visual review. The shorter Quiet Moment title remained fully visible. Recovery retained the 44-point tile and right-hand content stack. The small widget’s Dynamic-Type-aware `caption2` header and caption plus `title3` fraction remained legible without clipping, overlap, or contact with the unchanged progress ring. The accessibility variants are naturally denser, but they preserve the intended hierarchy.

## Physical-device acceptance

The signed production build was installed in place on the physical iPhone without uninstalling the existing app. An immediate pre/post-install comparison proved that installation preserved the WebKit LocalStorage contents. After launch, all non-telemetry values remained identical; the only semantic change was expected prospective Next Wave recommendation evidence recorded by the running app.

Both supported families were then added to the physical Home Screen and accepted in the production full-color appearance. The small widget rendered its centered **TODAY’S HABITS** hierarchy, completion fraction, **COMPLETED** caption, and progress ring. The medium widget rendered its rounded-square habit tile, eyebrow, title and target, detail, and **View habit** affordance. Both retained the external **Wavelength** system label, showed current content without clipping, truncation, or overlap, and opened Wavelength when tapped.

During the first refresh, the medium widget briefly displayed its honest open-app recovery state before the containing app republished a current snapshot; it then returned to the full recommendation and remained current during acceptance. This is the intended fail-closed behavior rather than stale-guidance rendering.

The later semantic-freshness and accessibility refinement was installed in place from verified checkpoint `8b0901d`. The pre-install and immediate post-install LocalStorage databases were byte-identical. After launch, the structured preservation check found no changes outside the explicitly allowed launch-time domains. The already-pinned small and medium widgets were accepted as clear and fully legible at the device’s current text settings. Recovery was not artificially triggered on the physical device; its copy and layout remain covered by the independently accepted simulator matrix.

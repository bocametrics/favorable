# Habit rules: maintainer note

This note records the behavior to preserve when editing Next Up, the habit editor, or Daily schedule. It summarizes design decisions from the recovery history and checks them against public source at `adaeeb7b90cdf108802d645c733b187c0a0d29a0`. The navigation, branding, rule editor, schedule, and Settings work are already present on `main`. Do not replay the old branch to recover them.

## Recommendation rules

- Built-in and custom habits use the same inspectable recommendation model. Categories organize habits; they do not change their eligibility. Keep each habit’s own settings visible, and distinguish those settings from shared safety, freshness, and selection rules.
- **Preferred time** guides when a habit is a good fit. **Finish by** and daylight can impose real limits, including whether the planned duration fits. Do not turn a preference into a deadline or infer a new preference from a legacy value on an unrelated save.
- **Related habits → After completing any of these** creates a suggestion prompt, not a prerequisite or automatic completion. Links use stable habit IDs. Archiving a source pauses its link rather than deleting it; restoring the source must not replay old completions. Collapsing **Advanced settings** does not clear hidden values or bypass validation.
- A cue shown on a habit card is not necessarily a cue used in suggestions. Keep card copy, selection eligibility, and evidence distinct. An outdoor condition is not proof that the user went outside.

## Daily schedule and saved data

- **Settings → Daily schedule** is the shared place to edit scheduled wake time and bedtime, even when either anchor habit is archived. These are planned local times, not observations. A habit reset must preserve the latest saved clocks, including a change written in another tab.
- Keep stable IDs, storage keys, and backup payload markers during branding or editor changes. Preserve explicit opt-outs, unset values, valid legacy durations and timing windows, and historical progress. Changes to current rules must not reinterpret historical evidence.
- The app exports backup version 12 and reads compatible older versions. Recommendation configuration is a separate part of that payload. Validate incoming references and history before applying them; keep recovery and rollback tests for the journaled writes. A fixture passing one-shot fault tests is not a promise of recovery under repeated storage failures. Reminder consent, schedule, and OS permission stay device-local and are not backup settings.

## What the old native QA proves

The archived transparent-rules receipt recorded **12/12 simulator cases** (six cases in Day and Night) on the exact historical `3b563b0` candidate. The checklist included launch, duration validation, preferred-time editing, related-habit selection, reminder-time editing with reminders off, and visual reachability. It does **not** establish current-build iOS acceptance, physical-device upgrade or data preservation, OS pending requests, delivery, or tap-through. Run and record those gates on the exact native build when needed. Pages CI and browser checks are separate from native acceptance.

## Where to verify changes

- Rules and preservation: [rule model](../tests/transparent-rules-regression.mjs), [rule preservation](../tests/transparent-rule-preservation-parent.mjs), [backup compatibility](../tests/transparent-backup-parent.mjs).
- Shared clocks: [Daily schedule browser flow](../tests/browser/daily-schedule-e2e.cjs), [two-tab reset coverage](../tests/browser/daily-schedule-reset-concurrency-e2e.cjs).
- Web release and rollback: [Favorable Pages publishing](favorable-pages.md).

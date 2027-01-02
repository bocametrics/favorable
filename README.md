# Favorable — iPhone-first habit tracker

Favorable is an iPhone-first, installable habit tracker. **[Open Favorable](https://bocametrics.github.io/favorable/)**. This repository contains the app source and publishes the site directly. The tracked file `tests/fixtures/friday_app_2026-07-12.html` is a byte-identical compatibility mirror, not a separately maintained interface.

### Favorable v62

Settings now groups controls under **Your routine**, **Habits**, **Personalization**, and **Your data**. Expandable rows show current values, habit-management shortcuts return to Settings, and the iOS app reads its version and build number from the installed bundle. The header shows the ISO week number again, and the Routines introduction has more space above the list.

### Favorable v61 changes retained

The habit editor distinguishes editable settings from built-in settings and links Wake time and Bedtime to **Daily schedule**. Brush teeth stays optional. Its default suggestions fit within the first 90 minutes after scheduled wake. A recently completed related habit can prompt it later that day, but not before scheduled wake. You can log it anytime.

In Settings, changes to Wake time and Bedtime stay unsaved until **Save daily schedule**. If you leave with changes, choose **Save changes**, **Discard changes**, or **Keep editing**. These times guide suggestions; they do not create notifications.

First-time setup is two steps: choose areas, then review the suggested habits. The optional Next Up example does not log anything. The review identifies missing times, lets you keep only the habits you want, and offers **Start with no habits**. Local conditions is optional and does not request location unless you enable it.

On Home, **Why now?** sits beside **Next Up** and expands the explanation without hiding the suggestion’s status. **All today** shows app-wide completion regardless of the selected routine; **Manage** offers **Manage habits** and **Manage routines**. Routines group habits you like to see together. Each habit keeps its own schedule. The wording change does not alter existing names, assignments, or backup data.

The Pages test installs the exact published v61 HTML and worker, upgrades two returning browser tabs to v62, and checks the candidate shell online and offline. It verifies that the saved completion and fixture storage values survive, the old app cache is retired, and unrelated caches stay intact. This test does not establish a live deployment or an iOS installation.

### Earlier Favorable web release notes (v56)

Next Up gives equally suitable habits fair turns, whether they came with the app or you created them. A habit is not ordinarily suggested before its preferred time; an active cue or a closing window can still bring it forward. Dinner uses the editable preference and finish-by time, while explicit saved timing and suggestion opt-outs are respected. Brush teeth stays optional; if you add it, it can be suggested unless you turn that off. This update keeps the existing Pages URL, data keys, and backup format.

For existing profiles that bypass setup, opening the tracker does not start or advance the saved Next Up rotation. It resumes with the first trusted input — tap, key, scroll or swipe — even when Home is already showing a card, so keyboard use alone saves the visible turn without a rerender or navigation.

Each tab records at most one Next Up turn per habit per day, and a save reconciles the latest shared ledger first, so two open tabs each keep their first turn instead of the later write erasing the other tab's exposure.

### Favorable web release (v55)

Favorable keeps the existing Pages URL and local data identifiers. New profiles choose areas, review starter habits, then finish setup or start with an empty Home. Existing profiles keep their habits and settings. **Settings → Review starter habits** can add new habits without resetting a profile. **Add a habit** puts creation and the library on one screen, with user archives kept separate. Insights uses the theme’s green for the streak heading and completion trend. Backup format 12 is unchanged; formats 1–11 remain importable. Export a backup before changing installs or going back to an older version.

During water setup, the selected unit is shown beside both amounts. The setup actions move out of the way while the on-screen numeric keyboard is open and return when it closes. The Brush teeth starter includes the guidance “Brush for 2 minutes.”

If another tab changes saved data, Favorable can ask you to reload before exporting a backup or checking off a habit. If a restore preview refuses its safety export for this reason, reload before exporting or replacing; the existing data is not changed by the refused action.

Turning off Local conditions prevents an automatic position lookup from starting even if an earlier permission check is still pending. Daylight-only suggestions use daylight evidence with its own freshness, independent of temperature or air-quality updates. Holding Space on **Mark done** will not complete a different Next Up habit if the suggestion changes before release.

For profiles without a saved Breakfast timing rule, **Preferred time** defaults to the first hour after scheduled wake, and **Finish by** defaults to 180 minutes after wake. Both are editable; the deadline affects Next Up only, not manual tracking. Existing Breakfast timing rules are preserved.

For profiles without a saved Lunch timing rule, **Finish by** defaults to 3:00 p.m. local time. The preferred time stays the same. Users can edit or clear the deadline and still log Lunch later.

Open **Why now?** on a Next Up suggestion to see its reasoning and an **Edit habit** link. The link opens that habit’s settings; it does not log a completion.

Uncustomized Dinner starts being eligible for Next Up five hours before scheduled bedtime and stops two hours before. Both boundaries are editable, with no separate preferred-window length required. Breakfast, Lunch, and Dinner no longer assume a planned duration; an explicitly saved duration still applies. Backups with the new start-only timing option require a build that supports it.

On iOS, empty WebKit storage or a saved setup draft can open onboarding only when the app can read its shared container and finds neither a widget snapshot nor a previous tracker marker. Existing WebKit profiles still open the tracker, and ambiguous native startup or an invalid recovery journal cannot start a new setup. The marker contains no habit data and is not a backup.

The read-only `systemMedium` widget shows Next Up alongside progress when there is a recommendation, and centers progress alone otherwise. **View habit** opens Favorable to the named habit when the suggestion is still valid; expired, missing, or completed targets open Home instead. At accessibility text sizes the generic **Your next small win** heading displays as **Next Up** and keeps its full spoken label. The progress ring switches to bars at those sizes. GitHub Pages publishes the web app only. This release does not renew Apple signing, distribute an iOS app or widget, or verify physical iPhone upgrade behavior. A native installation and its data-preservation checks are separate.

### Development and verification

The [habit rules maintainer note](docs/habit-rules-maintainer-note.md) describes the recommendation, schedule, and saved-data behavior to preserve, along with the limits of historical native QA.

Use the Node and npm versions in `.nvmrc` and `package.json`. Run `npm ci`, `npm run native:web`, then `npm test` from the checkout root. `npm run test:pages` uses an isolated Chromium profile and serves the real `/favorable/` route; set `FAVORABLE_BROWSER` to use a local Chromium executable, or run `npm run browser:install` for the pinned Chrome for Testing fallback. The production HTML and its tracked mirror are byte-identical. See `tests/fixtures/README.md` for the independent historical selector fixture.

The following sections document earlier releases and may use their previous name, UI labels and backup formats.

### Shared habit fields: release v51

**Published and installed:** [PR #4](https://github.com/bocametrics/wavelength-mobile/pull/4), release commit `1e35b19abc2ef5ceb103edd22f4f75b7415936e8`. Live HTML/SW bytes and 36 live browser cases are verified. App/Widget **1.0 (4)** were built from that exact commit, signed and installed in place. Installed-app and running-process readbacks passed; all 12 LocalStorage keys stayed byte-identical before installation, before first launch and after launch. Existing free Personal-Team profiles expire **2026-10-23T00:05:05Z** (App) and one second later (Widget); this release did not renew them. See the [completion checkpoint](.hermes/plans/2026-10-20-shared-fields-release.md) for exact scope and retained receipts.

Release metadata is cache **`wavelength-mobile-v51`** and App/Widget **1.0 (4)**. Release HTML is **`bfa822b983d7cc851ff08eeb26a0eb7e03e1ebdfb1805e699d2d95af284b5508`**. Pre-commit review found and reproduced a clock-anchor default-save regression, then verified its one-line repair. Both new ordinary Save/reload cases now pass alongside all original boundary assertions: **21/21 per theme**. A fresh complete release matrix passes **72/72 browser runs**, with **59/59 source suites**, 1,404 matching navigation responses, 154 verified screenshots and all 72 owned profiles removed. The 48-state visual recapture is byte-identical to the reviewed layout. Publication, exact-commit native packaging and phone data preservation remain separate gates in the [release plan](.hermes/plans/2026-10-20-shared-fields-release.md). The checkpoint below is historical and does not accept the repaired source by itself.

The isolated candidate uses one authoritative completion Goal. Amount measured in `min`, `mins`, `minute` or `minutes` drives a live read-only Duration; other tracking modes may have an independent planned Duration. Wake time and In bed retain their clock anchors with Duration **Not applicable**. Water and Gratitude replace competing bespoke targets through explicit review. Dinner can keep its legacy finish-by timing, replace it with common Preferred time, or clear it without reviving a hidden deadline.

Recorded completions and quantities are preserved. Tracking changes after today's activity begin tomorrow; otherwise they may begin today. Editors show authored settings while Home, Next Wave, widget snapshots and import reconciliation use date-effective settings. Unknown legacy history does not acquire invented units or quantities. Catalog schema 2 retains the existing storage key; backup 11 explicitly accepts versions 1–10.

Candidate `5c893bb0a4379ad7c9a1eb6d389453ebf99ec0bfe9f283f8ca9aa502cbac6a27` is accepted for this local source/browser phase: **59/59 source suites**, a fresh **72/72 actual Edge browser runs across 36 suites**, and **19/19 boundary cases per theme**. Parent verification reconciled 1,388 navigation-response hashes, 154 screenshot hashes/dimensions, zero unexpected runtime errors, two intentionally expected corrupt-catalog recovery errors, and removal of all 72 owned profiles. The final-source 48-state visual rerun is byte-identical to the independently reviewed mobile layouts. Independent source reviews and the final narrow budget repair retain separate source-specific receipts; earlier failed/superseded runs are not counted as acceptance. Local application is recorded in the [phase plan](.hermes/plans/2026-10-20-habit-shared-field-model.md); the [shared-field contract](docs/shared-duration-foundation.md) describes migration semantics. No commit, push, publication, native build or device installation is included. Earlier records below describe their own source candidates, not this one.

### Identity-row cleanup (historical local acceptance)

The editor no longer duplicates target values beneath the habit name. Amounts, counts and times remain in their labeled settings; Home-card target qualifiers are unchanged. Emoji/name labels and controls are top-aligned with consistent spacing and 44px base controls, while long-name textareas can still grow. Candidate `fc326999dd18394bc335ac572a15f2e34c4e15e381fd41b6476e1e0e30d5dcde` is source/browser accepted: **56/56 source suites** and a fresh **60/60 browser runs across 30 suites** pass, including 71 focused identity cases per theme. Independent source/pixel review passed; parent verification confirmed source/test seals, 150 screenshot hashes/dimensions, 850 actual navigation responses, zero runtime errors and cleanup of all 60 owned profiles. No commit, push, deployment or device changes. Earlier receipts below remain historical. See the [identity cleanup acceptance record](.hermes/plans/2026-10-20-habit-editor-identity-cleanup.md).

### Field-label typography follow-up (local)

Peer field labels share one 14px medium style across custom and system editors; control values stay regular, helpers/counters stay smaller, and page/notice headings remain distinct. This CSS-only follow-up is source/browser accepted against candidate `b90190024fd9cf3664b85f3c2ba68b223e2508b8f8aafd2c1178afa8410a6549`: **56/56 source suites** and a fresh **58/58 browser runs across 29 suites** pass, including 27 focused typography cases per theme. Independent CSS/pixel review passed. All markup and both scripts are unchanged. An earlier HTTP503 failure and passing unchanged retry remain separately retained, not merged into the clean final matrix. No commit, deployment or device changes. See the [follow-up acceptance record](.hermes/plans/2026-10-20-habit-editor-label-typography.md).

### Earlier editor-consistency acceptance (2026-10-20; historical)

The local, uncommitted candidate uses one New/Edit layout for custom and system habits: identity, description, category, tracking, repeat, duration, timing, setting, Next Wave inclusion and cue details. System-managed values remain visible and read-only; unsupported fields say **Not available**. Strength and Wind down use **Duration** with meaning-specific helpers; dinner’s **Preferred time** remains a finish-by deadline. All shipped names/descriptions already meet the 30/32-character limits, so default copy is unchanged.

**Settings → Daily anchors** opens the existing Wake time/Bedtime habit editors without duplicate settings. Archived anchors are disabled with restore guidance. **Reset habit defaults** is a lower-emphasis text button with confirmation; changing tracking type can remove this habit’s numeric progress across historical dates. Noncanonical system timing displays **Saved window**, stays intact on unrelated saves, and can be explicitly replaced or cleared.

Verification: **56/56 source suites** and **56/56 browser runs across 28 suites** pass against HTML SHA-256 `d2f52f05c2105034064c79964b14b108415e7d5fdcc296b4ad8669b8323c11fe`. The matrix includes 52 theme-aware runs in Day/Night and 4 legacy theme-unaware runs. Independent final review passed; parent verification checked 142 screenshots, 838 actual navigation-response hashes, zero runtime errors and cleanup of 56 owned profiles. The local source/browser phase is accepted. Native picker, package/widget, physical-device and release/deployment acceptance remain outside this phase. See the [scope and acceptance record](.hermes/plans/2026-10-20-habit-editor-consistency.md) and [machine-readable receipt](.hermes/baselines/habit-editor-consistency/20261020/summary.json).

### Previous release/recovery record (historical)

The restored release candidate is App/Widget **1.0 (3)** with cache `wavelength-mobile-v50`. Custom habit lifecycle, explicit Next Wave opt-in, preferred-time authoring and matched authored cues are implemented. Retained final evidence covers 56 source suites and 52 browser runs across 26 suites (48 theme-aware runs plus 4 legacy theme-unaware runs). Exact-source recovery restored and launched this candidate on the physical iPhone; installation is not blanket native acceptance. Publication is authorized but has not occurred; final publication gates and remote/Pages readback remain separate.

Immediate pre/post-install storage matched all 12 raw rows. Strict postlaunch preservation **failed**: exactly one derived current-day recommendation `lastShownAt` refreshed; all other existing values remained intact. The restored interface “looks good” confirms the interface only. Native OS pending requests, notification delivery/tap-through, physical picker/widget human gates and tinted/accented/vibrant widget modes remain unverified. See [current recovery, signing deadlines and native acceptance](docs/habit-editor-native-acceptance.md); earlier stage receipts are historical checkpoints, not broader release acceptance.

## What is ready

- Mobile-first layout with iPhone safe-area support
- 44px-class touch targets plus dedicated grip-based category and category-scoped habit reordering
- Web App Manifest and Apple Home Screen icon
- Standalone/full-screen presentation when installed
- Offline app shell via service worker
- Capacitor 8 iOS shell with official Local Notifications and Geolocation bridges, a Favorable app icon, and a branded launch screen
- Native WidgetKit support: the app exports a compact, versioned snapshot through `group.com.bocametrics.wavelength`; the read-only `systemSmall` widget renders today’s completion progress with Dynamic-Type-aware labels, while the read-only `systemMedium` widget keeps app-authored Next Up guidance visible through soft refresh opportunities until its semantic hard deadline and mirrors the in-app rounded-tile card hierarchy, including Quiet Moment and recovery states
- Fixed **Home / Insights / Settings** dock with iPhone safe-area clearance
- First Name, Appearance, Backup/Share, and Import controls on the dedicated **Settings** page
- Full-screen **Categories → Manage Category → Edit Habit** navigation, with per-habit Monday–Sunday schedules and all seven days selected by default
- Three per-habit measurement types: **Check once**, **Count**, and **Amount** with a configurable goal, increment, and unit
- Custom habits through the existing editor, plus reversible archiving and **Add** for archived habits, with retained identity, configuration, category assignment, order, progress, history, and evidence
- Date-effective lifecycle eligibility: a new custom habit does not lower historical percentages before its creation, and archival/restoration does not rewrite earlier eligibility
- Existing localStorage history and habit editing retained; version-11 backups include custom definitions, lifecycle status, shared field settings and tracking/budget history alongside categories, First Name, timing, schedules, legacy parameters, measurements, progress, prospective evidence and custom Next Up consent/settings; versions 1–10 remain importable
- Pending-day-aware streaks: an unfinished today does not erase a qualifying streak through yesterday
- Three appearance modes: **System**, **Day**, and **Night**, shared across iPhone, Android, and desktop
- A personalized Home greeting with the calm **Friend** fallback, time-consistent icons, and a roomier mobile streak card with the decorative left icon suppressed at widths up to 600px
- A native system type stack with 16px habit identities, secondary 14px medium-weight target qualifiers, 14px card summaries, 13px environmental anchors, and larger supporting text across Home, Insights, Settings, and Manage

## Appearance behavior

Open **Settings → Appearance** and choose:

- **System** — follows the device's light/dark setting and updates live when it changes
- **Day** — always uses Favorable's high-contrast coastal light palette
- **Night** — always uses the original dark palette

Existing installations without a saved appearance preference start in Night to avoid an unexpected visual change. New installations start in System. The choice is stored under `wavelength_theme` and does not alter habit history or backup data.

Day mode keeps the completed-card background subtle, uses a brighter Night-family blue for completed checkboxes and the large streak count, and uses separate vivid/dark success greens for chart graphics and chart text. The split preserves cross-theme color identity while meeting the 3:1 non-text/large-text and 4.5:1 regular-text contrast floors.

Android Chrome uses the active palette for browser/PWA chrome through the dynamic `theme-color` metadata. The manifest remains standalone-installable, all three appearance buttons meet the 44px mobile touch-target minimum, and the System mode uses the standard `prefers-color-scheme` media query on Android, iOS, Windows, and other modern platforms.

## Add and archive habits

### Add a new habit

On Home or in Manage, choose **Add a habit** to create one or browse the library. On Home it appears after incomplete habits and before **Completed · N**; Manage keeps it outside the reorderable habit rows. **Archived habits (N)** appears beneath it only when there are retained habits to restore.

1. Open the routine where the habit belongs, or open All.
2. Choose **Add a habit**, then **Create a habit** to open **New Habit**.
3. Enter a unique Habit name and, optionally, a Card description. New names are limited to 30 characters; new descriptions to 32, with live counters on their label rows. Active and archived names participate in duplicate checking.
4. Confirm Routine, Repeat, and Track as, then choose **Add habit**.

Category launches preselect that category. All launches require you to choose an active real category explicitly. New habits default to an editable ⭐, all seven weekdays, **Check once**, and **No cue**. Emoji quick picks and the custom emoji field accept one emoji grapheme, including joined and skin-tone emoji. They return to the Home or Manage scope where creation began. Back, Escape, and browser/native Back ask **Discard unsaved changes?** before leaving a changed draft.

Custom habits support tracking, completion history, category-scoped reordering and explicit **Include in suggestions** opt-in. New habits default off with Setting **Either**. Choose **Indoor**, **Outdoor** or **Either**, and Preferred time **Any time**, **Morning**, **Afternoon**, **Evening** or **Specific time**; noncanonical legacy timing remains a **Saved window**. Any time clears only timing. Selecting a Habit cue never opts a habit into recommendations or notifications. Authored cue messages require fresh matched conditions; environmental cues require explicit Outdoor, while solar cues work across valid settings. Advisory cues remain independent of recommendation consent.

### Archive without deleting history

Open the habit through Manage, then choose **Archive habit**. The confirmation explains: **It will stop appearing in your daily habits. Your history will be kept.** Choose **Archive habit** to confirm, or **Cancel** to keep it active.

Archiving removes the habit from current Home/Manage lists, today's eligible totals, Next Up, and the active native snapshot. Its stable ID, saved configuration, category assignment, canonical ordering slot, completion/numeric progress, and Insights evidence remain retained. A completed habit can be archived too. Today's displayed percentage may change, but earlier dates use their own lifecycle state instead of losing that habit retroactively.

### Restore an archived habit

Choose **Archived habits (N)** on Home or in Manage. **Archived habits** lists retained archived habits in order, scoped to the current routine. **View all archived habits** appears only when archived habits exist in another routine. Never-added items appear in the library, not the archive.

Choose **Restore habit** on a row to reactivate it. If its previous routine is active, the habit is restored directly. If that routine is archived, **Choose a routine** asks for an active routine. Cancelling leaves everything unchanged. If no active routine exists, create or restore a routine first, then retry.

Adding an archived habit preserves its identity, configuration, history, and retained ordering slot. If the habit was already complete today, it can return under **Completed · N** rather than the incomplete group. **Take medication as prescribed** is the initially archived shipped example; adding it into the saved catalog is not undone by later launches.

The global empty state reads **No archived habits yet** and **Habits you archive will appear here.** A scoped empty list says **No archived habits in {category name}**. Archive is reversible; there is no permanent habit-deletion action in this feature.

For developer details, see the [habit lifecycle design contract](references/habit-lifecycle-design.md) and [category personalization contract](references/category-personalization-design.md).

## Habit measurement types

Open **Manage Habits → Track as** for any habit:

- **Check once** preserves the original tap-to-complete behavior.
- **Count** tracks whole-number repetitions toward a goal, such as 3 glasses or 2 sessions. Use the `−` and `+1` controls on the habit card.
- **Amount** tracks a quantity toward a goal using a chosen increment and unit, such as 64 oz in 12 oz increments or 30 min in 10 min increments. Goals, increments, and recorded amounts support up to two decimal places.

Count and Amount habits count as one completed habit only after their goal is reached. Their individual increments do not inflate Today's Habits, streaks, weekly percentages, or category totals. When an amount increment crosses the goal, Favorable records the full amount, so 60 oz followed by `+12 oz` becomes 72 / 64 oz. The add control then stops; subtracting removes one full configured increment.

Changing a goal recalculates today's completion from the amount already recorded without rewriting that amount or earlier completion history. Existing completed checkmarks remain completed if a habit is first converted to Count or Amount. Changing a habit's measurement type removes that habit's incompatible numeric progress across all dates, while prior completion snapshots remain intact for streaks and weekly totals. **Reset today** clears both checkmarks and measured progress for the current date.

## Card layout and category organization

Every habit card uses the same fixed height (104px on a 390px iPhone viewport), regardless of measurement type. Measured progress appears as a compact chip inline with the habit note, plus a 3px progress bar along the card's bottom edge — not a full-width meter that grows the card. The `−` and `+` controls sit in a vertical 40px rail on the right.

On mobile, the icon and checkbox tracks match their rendered 26px and 24px widths, leaving equal 9px gaps on both sides of the checkbox without moving the habit text column. Favorable uses the native system font stack directly, so the Capacitor and iPhone PWA experiences use Apple's system typography without an external font request.

The `weight` field (w1/w2) is no longer editable in Manage and is not written to new saves or exports. Older backups containing `weight` remain importable for backward compatibility, but the field is discarded during normalization. Version-4 backups add the optional First Name profile field to the structured parameter and insight schema.

System-designed habits retain stable, locked action titles and typed clock parameters. Shared Duration supplies applicable planning budgets; recognized minute Amount Goals are the sole authority for their read-only Duration. Wake and In bed keep their editable clock anchors with Duration Not applicable. Legacy quantity/count/duration parameters remain compatibility evidence rather than a second active Goal after explicit shared intent. The editor shows each amount, count or time only in its labeled setting rather than duplicating a target preview beneath the name; built-in **Habit cue** values now use the shared field layout with a disabled condition selector and visible read-only threshold/message values. A **Favorable habit** notice explains managed restrictions; descriptions, schedules, and tracking remain fully editable. Hydration's Amount progress chip is its single visible quantity Goal. An unresolved legacy Water/Gratitude target remains visible as provenance until explicitly reviewed; standard tracking does not silently inherit it as a daily Goal. Exact legacy clock titles such as "Wake at 7:30 AM" and "In bed by 11:30 PM" migrate to structured parameters on load or import. Unrecognized custom system titles survive unchanged as read-only legacy labels for both parameterized and unparameterized defaults, including across unrelated Manage saves and version-1 through version-7 backup imports. This also repairs already-imported version-2 wake titles the next time the corrected app loads. Bedtime is intentionally constrained to an evening window so its derived sleep and wind-down windows never cross midnight.

Home groups the live compact count with **Today's habits** on the left and keeps the two 44×44 management controls as a right-side pair. On screens up to 600px, the horizontal category rail extends through the safe-area-aware page gutters while its first and last pills receive an additional 4px optical inset. The rail no longer ends in a trailing plus. **All** remains a permanent, protected aggregate on Home and in Manage Habits, but it is not shown as an editable category card. Categories starts at the top of the viewport with its sticky, safe-area-aware 17px header and uses full-column cards with 16px/500 names. A compact six-dot grip keeps a 44px target: after a 250ms touch hold, a full-card proxy follows only the finger's vertical movement, neighboring rows animate around a same-height placeholder, and the proxy settles into place on release. Reduced-motion users get the same reorder without transitions, and keyboard arrows remain available. Real categories can be created, renamed, assigned a curated quick-pick icon or one emoji from the system emoji keyboard, and reordered. The editor keeps Save in the content card, uses 16px inputs to avoid iOS focus zoom, opens without summoning the keyboard, labels the primary action **Add Category** or **Save Changes**, and asks before discarding a changed draft. Favorable validates one emoji grapheme but cannot force the native emoji keyboard to open. A new category with no assigned habit shows only its lifecycle actions, not an empty habit card or internal category ID. Once a category has assigned habits, opening it shows every active assigned habit, regardless of today’s schedule or completion state; archived habits are available through **Add an archived habit**. Habits move one at a time from their focused editor, retain their identity and history, and can be reordered only inside their real category.

Each real category has an icon-only **Category options** menu. Shipped categories offer **Edit category** and neutral **Archive category**; custom categories offer **Edit category** and irreversible red **Delete category**. Category archival requires no active assigned habits, even if some active habits are not scheduled today; archived habits may retain that category without blocking its archival. Permanent deletion of a custom category requires no retained assignments at all, including archived habits. Guidance names the active and/or archived references that must move or be reassigned first. Both paths use an in-app confirmation. Archiving preserves the category's stable ID, name, icon, assignment references, and ordering slot; archived categories appear inline under **Archived · N** and can be restored in place, including custom categories archived by an earlier version. Deleting an unreferenced custom category removes only its definition and ordering slot, never habits, completion history, Insights evidence, or recommendation context. Home keeps completed tracking cards grouped beneath **Completed · N** and has no competing user-facing Reorder mode. Lifecycle actions are not reorder targets and hide during an armed Manage drag without shifting its layout.

## Habit cues (stored as rhythm anchors)

A habit can be anchored to an environmental condition so Favorable can surface context-aware guidance on the card. The custom Habit Editor labels this **Habit cue**, with solar timing, feels-like temperature, and environmental-quality choices plus **No cue**. Built-in cues are managed, read-only summaries; existing stored opt-outs remain compatible:

| Type | Meaning |
|------|---------|
| `none` | No cue; existing stored explicit opt-outs from shipped defaults are retained |
| `sunrise` | Within 1 hour of sunrise |
| `sunset` | Within 1 hour of sunset |
| `temp-above` | Feels-like temperature exceeds a threshold |
| `temp-below` | Feels-like temperature is below a threshold |
| `uv-above` | UV index reaches or exceeds a threshold |
| `aqi-below` | US AQI is at or below a threshold |

When live environmental data loads from Open-Meteo, `updateRhythmAnchors()` updates a small accent-colored label on each anchored card. The forecast endpoint supplies feels-like temperature, sunrise, sunset, and UV index; Open-Meteo's air-quality endpoint supplies US AQI. Live labels use a compact `reading · meaning/action` pattern, while no-data fallbacks retain the configured threshold. AQI labels name the standard US AQI category instead of narrating a numeric comparison. An optional custom action is limited to 60 characters and rejects dense comparison punctuation or phrasing; invalid local legacy notes are dropped without removing their anchor, while strict backup imports reject them. Exact former shipped notes migrate to the current concise defaults. Manage does not persist rhythm overrides that are identical to shipped defaults.

Phase 2 requests two days of hourly weather and AQI context. After both independent requests settle, Favorable normalizes their exact local timestamps into a chronological, timezone-matched union capped at 50 entries. Each runtime entry may contain `apparentTemperature`, `uv`, `isDay`, `precipitationProbability`, and `aqi`; malformed channels, fields, or readings are dropped without discarding valid data from the other request.

Phase 3 added a runtime-only opportunity-window evaluator, and Phase 4 now applies it to every true outdoor habit rather than using browse categories as behavior. **Get outdoor light after waking** and **Outdoor walk or movement** use their full 10- and 20-minute durations; **Use sun protection outdoors** uses hourly UV without pretending its two-minute preparation task represents the later outdoor exposure. Cardio remains excluded because its setting is explicitly either indoor or outdoor. Candidate starts advance every 15 minutes over the remainder of today, stay within a three-hour horizon, and require the full outdoor duration to fit inside the effective preference window. Daylight uses minute-accurate sunrise and sunset when available, with hourly day/night as fallback and validation. AQI uses the stricter of the habit threshold and the safety ceiling of 100. For an activity that touches two forecast hours, the evaluator uses the highest overlapping AQI, apparent temperature, UV, and precipitation probability. Adjacent viable starts become one bounded window.

Heat, UV, and precipitation remain modifiers rather than new anchors. Rain probability below 50% is ignored, 50–69% is a soft modifier, and 70% or higher is a strong modifier. A later candidate is considered materially better only when it begins within three hours and rain falls by at least 30 points to below 50%, apparent temperature falls by at least 5°F across the 85°F heat cue, or AQI crosses from blocked to acceptable. Phase 4 says **Better window ahead**, never “best time,” and keeps rain probabilistic: for example, `Feels like 84°F · Rain chance 30% around 6:00 PM.` Morning-light copy cannot defer the habit beyond its urgency boundary, and a live UV reading keeps precedence over forecast UV. Phase 5 also reuses each true outdoor exposure card’s existing one-line anchor slot: with safe observed air and a full-duration current candidate, movement can show `AQI 31 · Rain 60%`; a materially drier later candidate can replace that with a compact timing cue. Unsafe AQI remains ahead of rain, sunscreen remains UV-only, and `setting: "either"` habits remain excluded. The full accessible label retains the words **Rain chance** even when the visible card line is abbreviated.

Forecast data and timestamped current readings each expire after 90 minutes. While the app remains foregrounded, a separate 30-minute soft deadline refreshes provider data without extending that hard copy lifetime. Initial/empty failures, reconnects, and foreground resumes retry through one generation-guarded request; paired lifecycle events join the same in-flight promise. Requests have a bounded timeout, explicit location denial is remembered for the session rather than prompting repeatedly, and stale labels actively return to neutral anchor copy when replacement data is unavailable. Weather and AQI still fail independently. Missing, malformed, future-dated, stale, or timezone-mismatched data cannot drive recommendation or card copy.

Rhythm anchors do not change streaks, daily targets, or completion logic. They remain advisory context for choosing the right form of the same intention.

### Next Up

The Home view begins with a single **Next Up** recommendation in the former Streak-card position. Its surface uses the same 135-degree surface-to-accent gradient and rounded-square icon language as Insights cards while retaining the distinct accent border. It considers only habits that are scheduled today and not yet complete, then combines their state with the current time and available environmental readings. The selector first chooses the habit using the established order: genuine closing windows, fresh completion cues, safety adaptations, current environmental opportunities, then ideal/flexible/late/available habit timing. Forecast context may then revise the eyebrow and detail only for that same selected true outdoor habit; it cannot select or displace another habit. Forecast decoration cannot displace dinner or daylight urgency, a completion-linked cue, poor-air indoor movement, or a darkness/low-light fallback. Within the current environmental layer, active UV protection remains ahead of morning light and outdoor movement. Hydration is ideal during the first two hours after the configured wake time but remains eligible for Next Up through its existing 9:00 PM boundary; a measured daily goal can be recorded throughout the day, independently of that recommendation window, rather than becoming due in the morning. When every scheduled habit is complete, the card changes to a calm completion message.

Every habit-backed recommendation keeps the current habit title as its stable identity. The eyebrow names the recommendation state, while a separate target qualifier communicates the configured quantity, duration, or timing and the detail explains timing, conditions, or an adapted form. For example, **Outdoor walk or movement** remains the title while `Better window ahead` and `Rain chance drops to 30% around 6:00 PM.` explain a bounded improvement; **Use sun protection outdoors** can use `Forecast UV 4 · Protect before going out.` without turning the protection step into an outdoor session. Measured hydration uses **Drink water** as the identity and leaves the amount to its progress chip. **View habit** selects the relevant category, scrolls to that habit, and briefly highlights it without changing completion. For Count and Amount habits, opening a recommendation and then making a positive incomplete increment gives that habit a 60-minute quiet cooldown. Favorable rotates to another honest fit when one exists, or acknowledges the step when it does not. The habit remains incomplete until its target is reached. If location is denied or data is unavailable, the card still chooses a helpful habit-based fallback rather than showing a technical weather error.

AQI health guidance always follows the fixed US AQI bands: a custom movement threshold may be stricter than 100, but it can never loosen the outdoor-opportunity safety ceiling above 100. An explicit `rhythm: null` suppresses environmental opportunity and forecast copy for that habit, including sunrise-specific daylight advice. While forecast copy is fresh, Favorable rerenders the Next Up and outdoor card context just after each 15-minute candidate boundary and at the existing timing, solar, and local-midnight boundaries. The foreground timer performs the 30-minute soft refresh; `online`, `visibilitychange`, and `pageshow` recover missing, failed, or soft-due snapshots without starting duplicate requests.

The checked-in 390px Edge flows are `tests/browser/next-wave-e2e.cjs` and `tests/browser/next-wave-context-e2e.cjs`. The context flow asserts exact forecast copy for movement, morning light, and sun protection; verifies compact outdoor-card rain context and accessibility in Day and Night; checks mobile overflow; and preserves the earlier timing/adaptation priorities. Set `WAVELENGTH_ORIGIN` and `WAVELENGTH_URL` to run the same harness against the deployed Pages build.

## Home, Insights, and Settings

The fixed bottom dock separates action from reflection:

- **Home** contains the greeting, Next Up, category controls, today's habits, and Reset today. When a category is selected, **All today** identifies the completion count as app-wide. The header uses the local date's ISO week and week-year, matching the Monday–Sunday Insights grid even when a week crosses January 1.
- **Why now?** expands the current Next Up reasoning without picking another habit. It explains the rule that actually led to the suggestion, such as a linked completion, a deadline, a preferred time, or a matching condition. Forecast guidance stays separate if it only changes advice for the chosen habit.
- **Mark done** checks off a suggested check-once habit from Next Up. **Undo** stays in the card until the next tracking change, reload, or day rollover. Measured habits keep **View habit** and use their normal progress controls.
- **Check-once habits** can be checked and unchecked with Space or Enter. The control announces the habit and its state, and focus stays with the habit when it moves into or out of Completed. Measured habits still use their own plus and minus buttons.
- **Insights** begins with Streak/Today completion, followed by This week and a rolling Last 30 days trend. Evidence-qualified adaptive cards appear beneath those progress summaries. Local conditions status shows whether readings are off, being checked, unavailable, or available for new insights. Progress and qualified past insights remain available when readings are off or unavailable.
- **Settings** contains the local First Name field, Appearance, Backup/Share, and Import. Inside the Capacitor iOS app, it also contains an opt-in **Daily reminder** with a user-selected time. The name is used only in the Home greeting; an empty field displays **Friend** without storing that fallback as user data.

The three dock buttons explicitly expose `aria-current="page"`, meet the 48px touch-target floor, and reserve enough bottom and safe-area space that the last card remains scrollable above the dock.

**Manage Habits** opens as a full-screen page in the category currently selected on Home. For example, opening Manage from Hygiene shows **Manage Hygiene** and only Hygiene habits, regardless of whether they are scheduled or complete today; opening it from Home's All tab still opens the protected aggregate. Manage Category uses Home-scale 16px/500 titles and 14px descriptions on separate rows, a compact six-dot grip with a 44px interaction target, and the same placeholder/proxy 250ms vertical long-press reorder behavior as Categories. Icon-only Back controls return to the actual origin: Home-originated Manage returns to Home, while Categories-originated Manage returns to Categories. Escape and browser/native Back preserve the same hierarchy, and edited habit or category drafts prompt before discarding unsaved changes. Mobile Home, Categories, Manage, Insights, and Settings retain vertical scrolling while suppressing visible scrollbars and horizontal document movement.

In normal tracking mode, every category keeps incomplete habits first and moves completed habits beneath a quiet **Completed · N** heading. Both groups preserve their relative positions from the saved canonical order; completion is a view-only partition and never rewrites `wavelength_wpb_order`. Canonical ordering is edited only in **Manage Category**, where each real category has dedicated reorder grips. Unmarking a check-once habit or reducing a measured habit below its target returns it to the active group immediately.

**Next Up** treats categories as navigation rather than timing rules. Shipped habits carry independent recommendation context: eligible start/end boundaries, an ideal interval, an optional flexible interval, an optional late form, genuine urgency where a real opportunity closes, indoor/outdoor setting, expected duration, and whether daylight is required. Supported habits share **Preferred time** controls. Specific time stores the exact selected minute as a one-minute ideal interval; broad Morning/Afternoon/Evening choices use explicit intervals. Existing noncanonical intervals display **Saved window** and survive unrelated edits; explicit **Any time** clears with own null. Eligibility and late/flexible phases are still derived from validated preferences and context. Wake/In bed keep their clock parameters; Dinner explicitly keeps its old finish-by semantics or replaces/clears that authority. Unsupported system timing controls remain visibly disabled, without erasing retained windows. Preferences travel per habit in backups and never rename or recategorize the habit. Outdoor card forecast context resolves that same effective preference window rather than evaluating against a separate schedule.

The selector derives `available`, `ideal`, `flexible`, `late`, and `urgent` phases from the effective window, then schedules rerenders at every phase boundary. For the current mobility template, 7 AM–noon is ideal, noon–8:30 PM remains flexible, and 8:30–9:30 PM uses a gentler late form. At 9:09 PM the card therefore reads **Keep it gentle / 10-minute mobility / A lighter session can still work tonight.** Moving mobility from Morning to Movement later would not alter those phases. Good AQI can strengthen an eligible outdoor opportunity but cannot override darkness, insufficient remaining daylight, or a more urgent practical window. A 20-minute outdoor habit enters a calm daylight-closing phase during its final 15-minute margin and becomes ineligible once its full duration no longer fits before sunset; both transitions schedule automatic rerenders. If nothing honestly fits, the card says so instead of forcing a recommendation. The card also rerenders at static timing and solar boundaries, while visibility/pageshow recovery still handles iOS background throttling. Outdoor movement now carries an explicit indoor version: 10 minutes of gentle movement. Its data-driven conditions cover darkness, insufficient remaining daylight, and two poor-air bands. A genuine closing window and a completion-linked cue still outrank poor-air adaptation; darkness and low-light alternatives remain fallbacks when no eligible action fits. The stable title stays **Outdoor walk or movement**, while the eyebrow and detail explain the adaptation. Literal targets close when they pass, so **In bed by 10 PM** is not suggested after 10 PM.

Floss has an explicit follow-on relationship with breakfast and dinner, independent of the Fuel and Hygiene navigation categories. Checking either meal creates a session-only 15-minute cue with the stable title **Floss**, the eyebrow **An easy next step**, and a meal-specific detail such as `Breakfast is done. Take two minutes to floss.` Genuine closing windows retain priority. The cue is never written to backups and clears when Floss is completed, the source meal is unmarked, or the 15-minute window expires; Floss's ordinary evening recommendation remains available without a meal cue.

Completion-response toasts reserve the dock plus iPhone safe-area footprint. Their settled rectangle is browser-tested to remain at least 8px above the fixed Home/Insights/Settings dock in both themes, so encouragement such as milestone and completion messages is never painted underneath navigation.

**This week** keeps its seven-day calendar strip, but its percentage counts only elapsed eligible days through today. Future days remain visible without lowering the result before they happen. **Last 30 days** plots each elapsed day’s scheduled-habit completion rate on a 0–100% line chart and shows a weighted average plus the exact number of tracked days. A faint dashed line marks that weighted rolling average behind the solid daily series, making recent above/below-baseline days visible without adding another score or duplicate plot label. The stored app-creation timestamp anchors the beginning of tracking, so a real zero-completion first day remains visible while earlier dates are gaps rather than invented zeroes. The header pairs the week number with the year instead of repeating the month already shown in the full date. At widths up to 420px, it removes only the secondary **Daily Health Compass** tagline so long full dates remain readable on one line without shrinking the primary brand or date.

### Prospective evidence and adaptive cards

Favorable does not reconstruct past conditions. After the weather and AQI requests settle, it records only the final eligible recommendation actually shown while Home is visible under `wavelength_insights_v1`. Insight schema version 2 is a strict tagged union. **Observed** records retain the exact reading, source channel, observation/first-shown/last-shown timestamps, cue rule, and optional View habit and completion timestamps. **Forecast** records cover only `forecast-window`, `forecast-conditions`, and `forecast-uv`; they retain the acquisition time, matching timezone, policy version, bounded baseline/candidate interval and readings needed to prove the displayed claim, material reasons, policy limits, and only the Open-Meteo channels actually used. They never contain an observed timestamp, coordinates, a city, request URL, or the full hourly timeline.

Forecast episodes deduplicate only when that bounded snapshot is identical; a changed acquisition or claim creates a new episode. View and completion attribution applies only to the latest matching episode, completion remains reversible, and the daily 12-record cap refuses new evidence instead of evicting older records and changing what the day proves. Version-1 insight documents migrate deterministically to version 2 as observed evidence. Forecast records never enter the observed-condition denominators and are reported only as **forecasts**, not proof that forecast weather occurred, that the action happened outdoors, or that the forecast caused completion. Reset today and invalidating goal edits remove affected evidence, and retention remains bounded to 400 dates.

Condition cards remain hidden until there are at least 10 distinct relevant days. Eligible cards rotate one at a time and always disclose the exact numerator and denominator, for example **You marked “Use sun protection outdoors” complete on 8 of 10 days when UV conditions shaped your Next Up suggestion.** plus **Observed in your history · Based on 10 past days with UV conditions**. **More insights forming** reports the closest stable habit-and-condition pattern that has not yet reached 10 days; an already eligible pattern never remains displayed as “10 of 10” progress or hides a separate pattern that is still forming. Current card families are Sun-wise, Heatwise, Morning light, Poor-air follow-through, Good-air follow-through, and Evening rhythm. None claims that movement occurred indoors or that a checkbox produced a medical outcome.

**✅ Follow-through** evolves the earlier one-day follow-through story into a rolling 30-day report. Its headline counts distinct days on which at least one prospectively recorded context-aware Next Up suggestion was completed after it was shown. The detail counts verified suggested habits, distinguishes current conditions from forecasts, and names the most recent date and actions. It can appear after one verified completion, counts a busy day only once in the headline, and never infers that one habit substituted for another. The same evidence ledger powers condition learning and Waves ridden, but neither report reconstructs past weather, treats a forecast as an observation, or claims a medical outcome.

Favorable exports version 12 backups and accepts compatible versions 1–11. The existing lifecycle catalog storage key carries catalog schema 2, adding strict per-habit `fieldSettings` for shared intent and dated tracking/budget provenance. The schema-v2 insight ledger, shipped overrides and legacy parameters, First Name, timing, categories, complete order, completion history, numeric progress and separate `customNextWave` configuration remain. Newly created definitions live in `habitCatalog.customDefinitions`; `customHabits` remains the shipped override map. Versions 1–10 remain importable. Existing schema-1 catalogs adapt without a separate load-time rewrite. Versions 1–8 synthesize the legacy lifecycle catalog; versions 9–10 retain their validated custom/archived catalog and complete order. Imports 1–9 atomically reset custom Next Up configuration to empty/manual instead of carrying destination consent. Import replaces the destination snapshot, so exporting a separate backup first is recommended. Older cached readers are not claimed to understand schema 2 or backup 11.

Versions 9–11 validate every retained identity, including custom and archived habits, across order, categories, completion/progress and evidence. Versions 10–11 also require exact boolean/setting configuration records referencing retained custom IDs, including archived definitions. Malformed lifecycle/configuration documents, inconsistent references, future-dated lifecycle activation/transitions or invalid insight union arms fail before any import writes. Valid future tracking cutovers are distinct from lifecycle dates and remain supported. The journaled commit covers all eight persisted documents: state/progress, order, First Name, Insights evidence, categories, shipped overrides, lifecycle catalog and custom Next Up configuration. Streak and displayed evidence reconciliation are staged before commit; rendering the committed snapshot does not issue separate late state/evidence writes. A one-shot write failure restores raw prior values and absence across the whole snapshot. Recovery validates every journal entry before restoration, preserving existing seven-key and subset formats; this does not claim durability under repeated storage failures. Corrupt custom Next Up configuration blocks export with visible feedback, but a valid explicit import can replace that configuration. A malformed/newer catalog instead pauses bootstrap and exposes an independent raw recovery-file download; it does not offer automatic restoration or a working Import action on the paused page. The accepted runtime integration now consumes only explicit valid stored/imported consent, defaulting absent, disabled or invalid configuration to manual. All catalog rebuilds receive that validated model, with incoming import consent staged before commit; ordinary custom authoring rejects stale/corrupt configuration before writes. Custom Include in suggestions and Setting authoring is now accepted locally after 47 source suites, 100 targeted Edge cases, 46 full-browser runs and independent preservation review. Creation/editing stages consent with catalog, categories and derived state/Insights in a single six/five-document journal; legacy text, cue/window and unchanged raw configuration survive. Automatic Save returns and repeated Forward saves avoid redundant post-commit writes while independent later renders remain writable. Preferred-time/Any time authoring and strict authored-message activation subsequently passed their source/browser gates, as recorded below; the earlier counts here are historical checkpoints. Runtime acceptance separately passed 46 source suites, 56 targeted Edge cases, all 42 full-browser runs and independent preservation review; native/device and release gates remain separate. See [Stage 2 storage scope](docs/habit-editor-stage2-storage.md).

Category schema 2 retains its optional single-grapheme `emoji` beside the curated fallback `iconKey` and still uses `wavelength_categories_v1`. Category schemas 1 and 2 normalize to schema 2 without changing category IDs, order, sparse assignments, or archive state. Versions 6–8 keep their validated category documents; versions 1–5 receive deterministic shipped categories. Legacy schema-v1 insight records migrate to schema 2 as observed evidence. **All** remains virtual, never serialized or assignable. Appearance and native reminder preferences/permission are device-local and are not included in the backup.

The complete dock/evidence browser flow is `tests/browser/navigation-insights-e2e.cjs`. It verifies 390px layout, safe-area clearance, bounded exact-source/no-coordinate evidence, observed/forecast separation, latest-episode View and reversible completion, gated reports, malformed-evidence rejection before writes, and v1 migration. Lifecycle/configuration transfer and eight-document rollback coverage lives in `tests/habit-backup-regression.mjs`, `tests/custom-next-wave-backup-regression.mjs` and the actual-import Day/Night flow `tests/browser/custom-next-wave-backup-e2e.cjs`.

### Card copy

Habit titles, target qualifiers, card summaries, and rhythm labels stay on one line in daily cards, including beside Count or Amount steppers. On mobile, target qualifiers use 15px semibold neutral text: close enough to the 16px action title to feel intentional, but visually secondary without borrowing the blue action color. Every shipped system action title, target qualifier, and summary must fit without an ellipsis at the approved 390px mobile type scale; ellipsis remains a defensive fallback for legacy or user-authored text. Longer guidance belongs in a future detail surface rather than the daily card.

Habit Editor authoring limits are **30** characters for Habit name and **32** for Card description, measured from the raw edited value before copy normalization, with live counters above the fields. Storage/import validation still accepts valid legacy custom definitions up to 48/42 and longer legacy system descriptions. Each unchanged legacy field survives an unrelated save independently; only a changed field must meet its raw and normalized budgets. Over-budget saved fields show field-specific explanations and auto-growing textareas; saved multiline descriptions and custom cue messages display all lines. Untouched system descriptions and valid saved custom cue messages retain original spaces and LF/CRLF bytes on save and reload. Favorable never silently truncates saved text. New or changed names, units and cue messages reject unsafe/invisible-only content while retaining visible Unicode and joined emoji. Amount units retain literal glyphs and internal spaces. Managed cue overrides, including explicit opt-outs, survive unrelated saves. Manage titles wrap fully, descriptions clamp to two lines, and rows grow with content while controls remain vertically centered. Home cards and category-row truncation are unchanged. See [Stage 1 scope and copy audit](docs/habit-editor-stage1.md).

The editor uses a standalone accessible Back chevron and centered heading. Full-width **Add habit** / **Save** follows the fields, before separate Archive/reset actions. Category is first and full width; Emoji sits beside Habit name. Amount pairs Goal with Unit, then a separate **Add per tap** with a literal-unit plus-button preview. Examples `e.g. 16`, `e.g. ounces`, and `e.g. 2` are placeholders, never automatic values. Fields retain entered values across tracking-mode switches. Visible field-specific errors and `aria-invalid`/descriptions identify the actual failing input; a blocked-save explanation remains visible without painting untouched blank fields red.

System-habit edits stage projected measurement/completion and Insights reconciliation before committing overrides, categories, state and Insights together through the existing storage journal. A failed write rolls back all four documents before any live runtime values change, keeps the editor and dirty draft open, and shows a form-level save error for retry. The post-commit render does not issue a second Insights write.

Custom cue controls are stacked at full width. Threshold labels specify °F, UV index, or AQI; missing thresholds are independent of Amount errors. **Cue message (optional)** explains: **Shown on the habit card when cue conditions are met.** Stage 1 leaves cue activation unchanged. Stage 2 advances portable backups to v10 and its accepted runtime integration honors explicit valid stored/imported consent without default or inferred opt-in. Generic customs do not receive shipped forecast roles or irrelevant AQI expiry, and the old system time picker remains restricted to shipped identities so unrelated custom saves preserve legacy timing. Custom opt-in/Setting controls are accepted locally, defaulting new habits off/Either and retaining setting/cue/window when off. Custom Preferred time/Any time controls are now accepted locally after 49 source suites, 68 targeted Day/Night Edge cases, all 48 full-browser runs, eight inspected mobile screenshots and independent preservation review. The select offers Any time, Morning, Afternoon, Evening and Specific time; valid noncanonical legacy windows remain honestly labeled Saved window. Specific time is a conditional native time input: newly choosing it starts blank, mode switches retain typed clocks, and exact midnight/end-of-day minutes round-trip without guessing a legacy window’s center. Any time explicitly clears timing without opting into recommendations or changing setting/cue; invalid timing gets a timing-specific error before writes. Accepted schemas, atomic writers and routing remain unchanged. Strict authored-message activation is accepted locally. The user subsequently resumed native acceptance: the production simulator reminder picker and declared 16-case full-color WidgetKit matrix are now accepted; enabled reminder delivery, physical picker/reminder/widget human acceptance, additional host rendering modes and publication remain pending; installed-app/process recovery is recorded separately above. Exact concise-copy changes are audited in [docs/habit-editor-stage1.md](docs/habit-editor-stage1.md).

The complete authored-cue phase is accepted locally at HTML `61cc592f111b8bd1c3b9fa90e0185cba2a6054a25cb4bdb5d46123123d721e42`: 54 source suites, 54 strengthened final integration groups, 28 targeted Edge cases, ten actual JavaScript timer callback receipts, six inspected mobile screenshots and all 52 fresh full-browser runs across 26 suites passed, with 80 hash-sealed tests. Authored reminders require matched fresh conditions; missing, stale or unpaired data retains neutral configured context. Environmental cues require explicit Outdoor; solar works across valid settings, and advisory cues remain independent of recommendation consent. Selected authored suggestions preserve ordinary identity/reason/order, refuse specialized Insights evidence and retain genuine weather/AQI/hourly phase deadlines. Independent complete-phase review found no blocking logic/security defect. These browser/fixture and JavaScript widget-metadata gates do not establish live-provider availability or native WidgetKit/iPhone acceptance. See [Stage 2 accepted scope and historical pause boundary](docs/habit-editor-stage2-storage.md), and [current native acceptance](docs/habit-editor-native-acceptance.md).

The focused `tests/browser/habit-editor-polish-e2e.cjs` flow exercises actual 390×844 Day/Night Edge create/edit, emoji, live counters, Amount/cue validation, literal-unit saves, independent legacy-field guards, dirty navigation, and Manage geometry. Supply the exact `WAVELENGTH_SOURCE_SHA256`. The parent-owned `typography-e2e.cjs` expectations have been reconciled to the 32-character editor budget. `habit-editor-integrity-e2e.cjs` also covers untouched legacy LF/CRLF cues and one-shot failures at each of the four system-save storage keys, including draft retention and successful retry. These browser checks do not establish native or physical-device release acceptance.

### Reviewed default habits

Default habit names and notes are location-agnostic. Local conditions start off, including for older profiles that never explicitly enabled them. With both Favorable opt-in and current OS/browser permission, Favorable sends coordinates to Open-Meteo for weather and air quality. It no longer stores coordinates or sends them to a reverse geocoder. Turning local conditions off keeps habits and past activity and discards live readings. **Only suggest during daylight** requires positive daylight information; missing or expired readings do not qualify. This rule only affects suggestions, not manual logging. With location enabled, Favorable uses local conditions for four defaults:

| Habit | Default anchor | Purpose |
|-------|----------------|---------|
| Get outdoor light after waking | Sunrise | Connect the morning cue to local daylight |
| Drink water | Feels-like above 85°F | Surface a concise extra-water cue during heat |
| Outdoor walk or movement | US AQI at or below 100 | Identify a more favorable outdoor-air window |
| Use sun protection outdoors | UV index at or above 3 | Surface protection when UV reaches the configured cue |

The other 18 shipped defaults intentionally have no anchor because their natural cue is a schedule, meal, prescription, supplement routine, or personal routine rather than an environmental condition. The daylight and supplements habits start on August 28, 2026, so they do not lower completion percentages for earlier dates. Existing saved order is preserved with new habits appended. In legacy versions 1–8, complete 22-shipped-habit order imports unchanged, the exact 21-habit legacy set appends `supplements`, and the exact older 20-habit set appends `daylight` then `supplements`; other missing, unknown, or duplicate IDs remain invalid. Version 9 instead requires the full retained imported catalog, including all custom and archived identities, exactly once. If location permission is denied or unavailable, Favorable stays location-neutral; it does not substitute West Palm Beach or any other city. Active habits remain usable, and environmental labels stay advisory. Previously saved explicit opt-outs on anchored defaults survive reloads, backups, and imports; their editor summary remains read-only.

## Streak behavior

Only habits scheduled for a date appear in **Today's Habits** or count toward that date's totals. The displayed count, progress ring, weekly percentages, and category totals all use the scheduled set as their denominator. Changing a habit's selected weekdays recalculates those views immediately; an unscheduled completion remains stored but does not inflate the visible totals.

A scheduled day qualifies after `min(5, habits scheduled that day)` habits are completed. This keeps the target attainable on lighter days. While today is below its target, the displayed current streak is counted through the previous scheduled day. A date with no scheduled habits is a rest day: it neither extends nor breaks the streak. A missed scheduled day still breaks the current chain.

Current and longest streaks are recalculated from retained completion history under the current weekday schedule and each date's lifecycle-active subset. Custom habits are excluded before their creation date; shipped/custom archive and restore transitions determine eligibility for the relevant date. Archiving today does not retroactively remove a previously eligible habit, and restoring today does not insert it into its archived interval. Sparse schedules scan to the earliest stored completion rather than using a fixed calendar-day cap.

Run the regression coverage for both mobile and desktop builds with:

```bash
node tests/streak-regression.mjs
node tests/theme-regression.mjs
node tests/greeting-responsive-regression.mjs
node tests/last-30-days-regression.mjs
node tests/schedule-regression.mjs
node tests/measurement-regression.mjs
node tests/default-habits-regression.mjs
node tests/navigation-insights-regression.mjs
node tests/prospective-forecast-evidence-regression.mjs
node tests/next-wave-regression.mjs
node tests/settings-manage-regression.mjs
node tests/preference-windows-regression.mjs
node tests/native-geolocation-regression.mjs
node tests/native-notifications-regression.mjs
node tests/capacitor-shell-regression.mjs
node tests/typography-content-regression.mjs
node tests/habit-lifecycle-regression.mjs
node tests/habit-lifecycle-ui-regression.mjs
node tests/habit-lifecycle-visual-regression.mjs
node tests/habit-backup-regression.mjs
node tests/category-personalization-regression.mjs
```

All cross-build suites use the tracked desktop fixture at `tests/fixtures/friday_app_2026-07-12.html`, so they run from a clean repository checkout. When shared behavior changes, update both the external standalone desktop file and this byte-identical fixture.

Overrides for shipped habits are limited to text, note, typed system parameters, valid nonempty weekday arrays, valid measurement settings, valid rhythm settings, and valid preferred-time windows. New custom definitions are separately validated in the lifecycle catalog and bounded to 100 identities. Legacy `weight` values are accepted only for backward-compatible import and are discarded during normalization. Rhythm overrides require a supported anchor type; threshold-based anchors require finite positive numbers, optional rhythm notes are limited to 60 characters and one concise clause, and `rhythm: null` records an explicit opt-out from a shipped default anchor. Imported structural fields, invalid parameter, measurement, or rhythm combinations, and malformed progress are rejected. Invalid legacy schedules safely fall back to every day, legacy habits without measurement settings remain Check once, and displayed custom text is escaped before insertion into HTML.

The 390×844 lifecycle browser flow is `tests/browser/habit-lifecycle-e2e.cjs`. It exercises actual creation from every origin, archive/add retention, custom reordering, recommendation changes, native bridge publication/scheduling mocks, category reassignment rollback, dirty navigation, focus, wrapping, touch targets, and settled Day/Night contrast. Supply `WAVELENGTH_SOURCE_SHA256` for the exact served app bytes when running it. Its fallback hash targets the current synchronized candidate so an unintended source change fails closed. Browser bridge mocks do not replace native or physical-device acceptance.

## Requirement for iPhone installation

The folder must be published at an **HTTPS URL**. Opening a Windows `file://` path or OneDrive filesystem path on an iPhone cannot provide a proper installable/offline web app.

## Native iOS shell and reminders

The browser app remains Favorable's source of truth. The optional native shell wraps the same tested HTML, CSS, and JavaScript in Capacitor 8 with the identifier `com.bocametrics.wavelength`.

```bash
npm install
npm run native:web
npm run native:sync
```

`native:web` copies the app shell into generated `www/` files and bundles only the small native bridge. `native:sync` updates `ios/App/`, including the official Capacitor Local Notifications and Geolocation packages. The iOS project uses Swift Package Manager and opens in Xcode on macOS. Its checked-in `Package.resolved` locks remotely resolved Swift dependencies for reproducible builds.

The opt-in **Daily reminder** is a habit check-in, not a promise that a suggestion is ready. It is off by default, requests iOS notification permission only after the user enables it, and schedules a rolling 14-day horizon at the selected local time. It omits today after the time has passed or when today's scheduled habits are already complete. Tapping the notification returns to Home, where Next Up is recomputed from local state. The reminder contains no habit names, weather readings, calendar details, health data, or location.

Reminder preference and iOS permission are device-local. They are deliberately excluded from backups, including version 9, so restoring a backup never silently enables notifications on another device. Safari/Home Screen local storage also does not automatically move into the Capacitor web view; use **Backup / Share** and **Import backup** for a deliberate migration.

Inside Capacitor, Favorable requests approximate location through the official native Geolocation bridge. This produces one Favorable-branded iOS prompt and avoids the second `localhost` website prompt created by `navigator.geolocation` inside a web view. The browser and installed PWA retain their normal web-geolocation fallback. Denial or native failure remains location-neutral, and coordinates are not added to backups or insight evidence.

Historical native acceptance on earlier builds included location, notification and widget checks; those results do not transfer to this release. For the restored candidate, historical production-simulator acceptance covers the reminder picker and the declared 16-case full-color small/medium WidgetKit matrix under its recorded text-size, Bold Text and appearance conditions. Exact-source physical recovery establishes installed version and running process, not picker/widget human acceptance or strict postlaunch preservation. Enabled native OS pending requests/scheduling, actual delivery/tap-through, physical picker/reminder/widget checks and tinted/accented/vibrant host modes remain unverified. See [the native acceptance ledger](docs/habit-editor-native-acceptance.md) for the bounded receipts and preservation failure.

Favorable does not request calendar or HealthKit access. Its complete WidgetKit family set is the read-only `systemSmall` progress widget and read-only `systemMedium` Next Up widget. A read-only `systemLarge` ordered-habits surface is intentionally excluded because the compact widgets already provide useful click-through entry points and the full app is the better place to browse or complete habits. App Intent interactions remain deferred until shared-state reconciliation is proven reliable.

This Windows/WSL checkout can generate and synchronize the Xcode project, run native-bridge regression coverage, and run the 390px mock-bridge browser flows in `tests/browser/native-geolocation-e2e.cjs` and `tests/browser/native-notifications-e2e.cjs`. Building and simulator testing require macOS and Xcode. Physical-device testing, archiving, and App Store submission also require Apple Developer signing.

## Install Favorable on iPhone

1. [Open Favorable](https://bocametrics.github.io/favorable/) in Safari on your iPhone.
2. Tap **Share**.
3. Tap **Add to Home Screen**.
4. Launch Favorable from its Home Screen icon.

If you're moving from an older Home Screen install and it still opens, export a backup first. Import that backup on the new install and verify your habits and history before removing the old icon. Home Screen installs may store data separately.

## Moving data between Favorable installations

1. In Favorable, open **Settings**.
2. Select **Backup / Share** to create a JSON backup.
3. Send the JSON file to the other device (AirDrop, Files, email to self, etc.).
4. On the destination app, open **Settings → Import backup** and choose that JSON file.
5. Review the export date, active habit count, and days with logged activity. You can **Export current backup** before replacing anything, **Cancel** without changing your data, or select **Replace with backup**. Restore replaces rather than merges and stops if the destination changed while you reviewed it.

Older compatible backups still import even if their filenames say `wavelength`. If Favorable pauses because it cannot read the habit catalog safely, its separate recovery download is named `favorable-recovery-<timestamp>.json`. It preserves the saved data for troubleshooting, but it is not a regular backup to import. Store either file privately.

### Existing Windows `file://` data

The original desktop file stores data inside that browser/file origin. A new HTTPS iPhone installation cannot read it automatically. If preserving the existing desktop history matters, add a one-time export control to the original desktop build or re-enter the current habit customizations on the iPhone. Do not assume the old data has migrated until an imported backup has been verified.

## Publish options

Preferred: GitHub Pages from this folder or another static HTTPS host such as Cloudflare Pages/Netlify. No server-side code is required.

The [Pages publishing runbook](docs/favorable-pages.md) covers releases and rollback from this repository.

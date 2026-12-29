import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

const widgetSource = read('ios/App/WavelengthWidget/WavelengthWidget.swift');
const readme = read('README.md');
const architecture = read('references/widgetkit-architecture.md');

assert.match(widgetSource, /private struct SnapshotNextWave:\s*Decodable,\s*Equatable/,
  'the schema-v1 Next Wave presentation model must be decoded explicitly');
for (const field of ['state', 'eyebrow', 'habitId', 'icon', 'title', 'targetLabel', 'detail', 'action']) {
  assert.match(widgetSource, new RegExp(`let ${field}: String`),
    `Next Wave must decode the allowlisted ${field} field`);
}
assert.match(widgetSource, /let freshUntil:\s*Date/);
assert.match(widgetSource, /let nextWave:\s*SnapshotNextWave/,
  'the widget snapshot must require its schema-v1 Next Wave object');
assert.match(widgetSource, /snapshot\.nextWave\.freshUntil\s*>=\s*snapshot\.nextRefreshAt/,
  'the app-provided refresh boundary may precede the hard recommendation freshness deadline');
assert.match(widgetSource, /snapshot\.nextWave\.freshUntil\s*<=\s*snapshot\.expiresAt/,
  'recommendation freshness must not outlive the local-day snapshot');
assert.match(widgetSource, /nextWave\.freshUntil\s*>\s*now/,
  'only fresh recommendations can display current context');

assert.match(widgetSource, /let nextWave:\s*SnapshotNextWave\?/,
  'timeline entries must distinguish a current recommendation from a stale or unavailable one');
// Exact refresh and expiry transitions are exercised in widget-retention-native.swift.

assert.match(widgetSource, /@Environment\(\\\.widgetFamily\)/);
assert.match(widgetSource, /case \.systemMedium:/);
assert.match(widgetSource, /supportedFamilies\(\[\.systemSmall,\s*\.systemMedium\]\)/,
  'the final supported family set must expose small and medium only');
assert.doesNotMatch(widgetSource, /\.systemLarge/,
  'the intentionally excluded systemLarge family must not be exposed');

assert.doesNotMatch(widgetSource, /Text\("YOUR NEXT WAVE"\)|widgetSectionHeader\("YOUR NEXT WAVE"/,
  'the external Wavelength label makes an internal medium-widget header redundant');
assert.match(widgetSource, /Text\(nextWave\.eyebrow/);
assert.match(widgetSource, /Text\(nextWave\.icon/,
  'the medium card must use the JavaScript-authored habit emoji');
assert.match(widgetSource, /Text\(nextWave\.title\)/);
assert.match(widgetSource, /Text\(nextWave\.targetLabel\)/);
assert.doesNotMatch(widgetSource, /Text\(nextWave\.detail\)/,
  'the compact recommendation pane does not show a description');
assert.match(widgetSource, /Text\(nextWave\.action\)/,
  'the medium card must finish with the JavaScript-authored action label');

const nextWaveView = widgetSource.slice(
  widgetSource.indexOf('private func nextWaveView'),
  widgetSource.indexOf('private func progressView'),
);
const mediumView = widgetSource.slice(widgetSource.indexOf('private var mediumWidgetView'),
  widgetSource.indexOf('private func widgetSectionHeader'));
assert.match(mediumView,
  /if let nextWave = entry\.nextWave[\s\S]*?HStack[\s\S]*?smallWidgetView[\s\S]*?Divider\(\)[\s\S]*?nextWaveView\(nextWave\)[\s\S]*?else\s*\{\s*smallWidgetView/,
  'only medium with a recommendation splits into shared progress and a separated recommendation pane');
assert.match(nextWaveView, /ViewThatFits\(in:\s*\.horizontal\)[\s\S]*?Text\(nextWave\.icon\)/,
  'the habit emoji is optional when the title and icon do not fit together');
assert.match(nextWaveView, /Text\(eyebrow\)[\s\S]*?\.textCase\(\.uppercase\)/,
  'the eyebrow must retain the in-app card’s uppercase treatment');
const eyebrowBlock = nextWaveView.slice(
  nextWaveView.indexOf('Text(eyebrow)'),
  nextWaveView.indexOf('ViewThatFits(in: .horizontal'),
);
assert.match(eyebrowBlock, /\.font\(\.caption2\.weight\(\.semibold\)\)/,
  'the medium eyebrow must match the small widget header semantic size and weight');
assert.match(eyebrowBlock, /\.lineLimit\(1\)[\s\S]*?\.truncationMode\(\.tail\)/,
  'the medium eyebrow must truncate rather than shrink');
assert.doesNotMatch(eyebrowBlock, /minimumScaleFactor/,
  'the medium eyebrow must not become smaller for longer copy');
const titleBlock = nextWaveView.slice(
  nextWaveView.indexOf('Text(nextWave.title)'),
  nextWaveView.indexOf('VStack(alignment: .leading'),
);
assert.match(widgetSource, /@ScaledMetric\(relativeTo:\s*\.title3\)\s*private var recommendationTitleSize:\s*CGFloat\s*=\s*19\b/,
  'medium titles default to 19 points while retaining Dynamic Type relative to title3');
assert.match(titleBlock, /\.font\(\.system\(size:\s*min\(recommendationTitleSize,\s*32\),\s*weight:\s*\.semibold\)\)/,
  'the same scaled semibold font applies to every medium title, bounded to fit the fixed-height split');
assert.match(titleBlock, /\.lineLimit\(1\)[\s\S]*?\.truncationMode\(\.tail\)/,
  'long medium habit titles must use a one-line trailing ellipsis');
assert.doesNotMatch(titleBlock, /minimumScaleFactor/,
  'medium habit titles must truncate instead of silently shrinking');
assert.match(titleBlock, /\.accessibilityLabel\(Text\(nextWave\.title\)\)/,
  'the visually truncated title retains its full accessibility label');
assert.doesNotMatch(nextWaveView, /nextWave\.state\s*==|switch\s+nextWave\.state/,
  'fresh and retained habits must share the medium-card layout');
assert.match(nextWaveView,
  /Text\(nextWave\.targetLabel\)[\s\S]*?Text\(nextWave\.action\)[\s\S]*?\.background\([\s\S]*?Capsule\(\)/,
  'the compact View habit launch affordance follows the timing row');
assert.match(widgetSource, /nextWaveView\(nextWave\)[\s\S]*?\.privacySensitive\(\)/,
  'recommendation content must be privacy-sensitive');
assert.match(widgetSource, /if nextWave\.action == "View habit"/,
  'only the real habit affordance may be rendered');
assert.match(widgetSource, /case \.fullColor:/);
assert.match(widgetSource, /case \.accented:/);
assert.match(widgetSource, /case \.vibrant:/);
assert.match(widgetSource, /\.widgetAccentable\(\)/);
assert.match(widgetSource, /\.containerBackground\(for:\s*\.widget\)/);
assert.doesNotMatch(widgetSource, /\bButton\s*\(|\bToggle\s*\(|AppIntent/,
  'Phase 3 remains read-only');
assert.doesNotMatch(widgetSource, /\bLink\s*\(/, 'the recommendation split has one shared tap destination');
assert.match(mediumView, /\.widgetURL\(entry\.habitURL\)[\s\S]*?else\s*\{\s*smallWidgetView/, 'only medium recommendations route to a habit');

assert.match(readme, /`systemMedium`[^\n]*Next Up/i,
  'README must identify the implemented medium Next Wave surface');
assert.match(architecture, /Implemented `systemMedium` widget/,
  'architecture reference must document the implemented medium surface');
assert.match(architecture, /freshUntil/,
  'architecture reference must document recommendation-specific freshness');

console.log('systemMedium WidgetKit regression checks passed');

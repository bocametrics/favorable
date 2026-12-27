import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

const widgetSource = read('ios/App/WavelengthWidget/WavelengthWidget.swift');
const widgetInfo = read('ios/App/WavelengthWidget/Info.plist');
const widgetEntitlements = read('ios/App/WavelengthWidget/WavelengthWidget.entitlements');
const project = read('ios/App/App.xcodeproj/project.pbxproj');
const capacitorPackage = read('ios/App/CapApp-SPM/Package.swift');

assert.match(widgetSource, /import WidgetKit/);
assert.match(widgetSource, /import SwiftUI/);
assert.match(widgetSource, /static let kind\s*=\s*"WavelengthWidget"/);
assert.match(widgetSource, /group\.com\.bocametrics\.wavelength/);
assert.match(widgetSource, /widget-snapshot-v1\.json/);
assert.match(widgetSource, /64\s*\*\s*1024/);
assert.match(widgetSource, /schemaVersion\s*==\s*1/);
assert.match(widgetSource, /snapshot\.generatedAt\s*<=\s*now/);
assert.match(widgetSource, /snapshot\.revision\s*==\s*expectedRevision/);
assert.match(widgetSource, /snapshot\.nextRefreshAt\s*<=\s*snapshot\.expiresAt/);
assert.match(widgetSource, /snapshot\.expiresAt\s*>\s*now/);
assert.match(widgetSource, /snapshot\.dayKey\s*==\s*localDayKey/);
assert.match(widgetSource, /progress\.completed\s*>=\s*0/);
assert.match(widgetSource, /progress\.completed\s*<=\s*progress\.total/);
assert.match(widgetSource, /data\.count\s*<=\s*maximumSnapshotBytes/);

assert.match(widgetSource, /let overnight = snapshot\.validatedOvernight\(in: timeZone\)/,
  'the midnight entry counts must come from the validated, zone-bound precomputed overnight entry');
assert.match(widgetSource, /let rollover = localExpiry == snapshot\.expiresAt \? overnight : nil/,
  'an earlier device midnight must not present the publishing zone’s overnight counts');
assert.match(widgetSource, /WavelengthEntry\(date:\s*localExpiry,\s*progress:\s*rollover\?\.progress,\s*nextWave:\s*nil\)/,
  'timeline includes a fail-closed entry at local-midnight expiry with no carried suggestion');
assert.match(widgetSource, /WavelengthEntry\(date:\s*now,\s*progress:\s*overnight\.progress,\s*nextWave:\s*nil\)/,
  'a post-midnight request may reuse verified progress only, never the prior recommendation');
assert.match(widgetSource, /supportedFamilies\(\[\.systemSmall,\s*\.systemMedium\]\)/,
  'the final supported family set must preserve systemSmall and systemMedium');
assert.doesNotMatch(widgetSource, /\.systemLarge/,
  'the intentionally excluded systemLarge family must not be exposed');

assert.match(widgetSource, /@Environment\(\\\.widgetRenderingMode\)/);
assert.match(widgetSource, /case \.fullColor:/);
assert.match(widgetSource, /case \.accented:/);
assert.match(widgetSource, /case \.vibrant:/);
assert.match(widgetSource, /\.widgetAccentable\(\)/);
assert.match(widgetSource, /\.containerBackground\(for:\s*\.widget\)/);
assert.match(widgetSource, /\.privacySensitive\(\)/);
assert.match(widgetSource, /Circle\(\)/);
assert.match(widgetSource, /\.trim\(from:\s*0,\s*to:/);
assert.match(widgetSource, /Text\("COMPLETED"\)/,
  'the progress caption must explain what the completed/total count represents');
assert.doesNotMatch(widgetSource, /Text\("TODAY"\)/,
  'today is implicit in the widget and must not replace the progress meaning');
assert.match(widgetSource,
  /private func widgetSectionHeader\(_ title:\s*String,\s*alignment:\s*Alignment\)[\s\S]*?Text\(title\)[\s\S]*?\.font\(\.caption2\.weight\(\.semibold\)\)[\s\S]*?\.tracking\(0\.7\)/,
  'both small-widget states must use an 11-point-at-default Dynamic Type header treatment');
assert.equal((widgetSource.match(/widgetSectionHeader\("TODAY’S HABITS",\s*alignment:\s*\.center\)/g) || []).length, 2,
  'the small-widget progress and recovery headers must both use the shared centered treatment');
assert.doesNotMatch(widgetSource, /Text\("WAVELENGTH"\)|wave\.3\.right/,
  'the system app label already identifies Wavelength beneath the widget');
const progressView = widgetSource.slice(
  widgetSource.indexOf('private func progressView'),
  widgetSource.indexOf('private var unavailableView'),
);
assert.match(progressView,
  /Text\("\\\(progress\.completed\)\/\\\(progress\.total\)"\)[\s\S]*?\.font\(\.title3\.weight\(\.bold\)\.monospacedDigit\(\)\)/,
  'the progress fraction must step down to the Dynamic Type-aware 20-point default title style');
assert.match(progressView,
  /Text\("COMPLETED"\)[\s\S]*?\.font\(\.caption2\.weight\(\.semibold\)\)/,
  'the progress caption must retain an 11-point-at-default Dynamic Type floor');
assert.match(progressView, /Circle\(\)[\s\S]*?lineWidth:\s*9[\s\S]*?Circle\(\)[\s\S]*?lineWidth:\s*9/,
  'the typography-first refinement must preserve the accepted progress-ring geometry');
assert.match(widgetSource, /progress\.total\s*==\s*1\s*\?\s*"habit"\s*:\s*"habits"/,
  'VoiceOver progress copy must use singular and plural habit grammar');
assert.match(widgetSource, /Text\("Progress unavailable"\)/,
  'missing or invalid progress has a quiet, non-actionable label');
assert.doesNotMatch(widgetSource, /\bButton\s*\(|\bToggle\s*\(|AppIntent/,
  'Phase 2 remains read-only');

assert.match(widgetInfo, /<string>com\.apple\.widgetkit-extension<\/string>/);
assert.match(widgetEntitlements, /<string>group\.com\.bocametrics\.wavelength<\/string>/);

assert.match(project, /WavelengthWidget\.appex/);
assert.match(project, /productType = "com\.apple\.product-type\.app-extension"/);
assert.match(project, /WavelengthWidget\.swift in Sources/);
assert.match(project, /WavelengthWidget\.appex in Embed Foundation Extensions/);
assert.match(project, /PBXTargetDependency/);
assert.match(project, /CODE_SIGN_ENTITLEMENTS = WavelengthWidget\/WavelengthWidget\.entitlements;/g);
assert.equal((project.match(/CODE_SIGN_ENTITLEMENTS = WavelengthWidget\/WavelengthWidget\.entitlements;/g) || []).length, 2,
  'widget Debug and Release must both use App Group entitlements');
assert.equal((project.match(/PRODUCT_BUNDLE_IDENTIFIER = com\.bocametrics\.wavelength\.WavelengthWidget;/g) || []).length, 2,
  'widget Debug and Release need the extension bundle identifier');
assert.equal((project.match(/IPHONEOS_DEPLOYMENT_TARGET = 17\.0;/g) || []).length, 2,
  'widget Debug and Release deployment targets must match');
assert.doesNotMatch(project, /DEVELOPMENT_TEAM\s*=/,
  'Personal Team identifiers must remain local and uncommitted');
assert.match(capacitorPackage, /platforms:\s*\[\.iOS\(\.v15\)\]/,
  'adding an iOS 17 widget must not raise the Capacitor app package above its iOS 15 deployment target');

console.log('systemSmall WidgetKit regression checks passed');

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const swift=readFileSync(new URL('../ios/App/WavelengthWidget/WavelengthWidget.swift',import.meta.url),'utf8');
const view=swift.slice(swift.indexOf('private struct WavelengthWidgetView: View'),swift.indexOf('@main\n'));

test('full-color widget uses the approved Day fern and Night mint accents and surfaces',()=>{
  assert.match(view,/widgetPaletteColor\(day: 0x14724F, night: 0x9EE3B9\)/,'reviewed fern/mint accents missing');
  assert.match(view,/widgetPaletteColor\(day: 0xFFFFFF, night: 0x111C17\)/,'reviewed surfaces missing');
  assert.match(view,/@Environment\(\\\.colorScheme\)/);
});
test('medium recommendation keeps both the progress panel and the actionable recommendation',()=>{
  assert.match(view,/case \.systemMedium:\s+mediumWidgetView/,'medium currently replaces progress with the recommendation');
  const composition=view.slice(view.indexOf('private var mediumWidgetView'),view.indexOf('private func widgetSectionHeader'));
  assert.match(composition,/if let nextWave = entry.nextWave[\s\S]*smallWidgetView[\s\S]*Divider\(\)[\s\S]*nextWaveView\(nextWave\)[\s\S]*else \{\s+smallWidgetView/);
  assert.match(view,/nextWave\.action == "View habit"/);
  assert.match(view,/\.privacySensitive\(\)/);
});
test('unavailable data remains explicit until a separately verified rollover fallback ships',()=>{
  assert.match(view,/Text\("Progress unavailable"\)/);
});

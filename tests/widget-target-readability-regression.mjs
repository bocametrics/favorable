import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const source=fs.readFileSync(path.join(root,'ios/App/WavelengthWidget/WavelengthWidget.swift'),'utf8');
const view=source.slice(source.indexOf('private func nextWaveView'),source.indexOf('private func progressView'));
assert(view.includes('Text(nextWave.title)')&&view.includes('Text(nextWave.targetLabel)'),'actual production recommendation view must contain title and target');
const title=view.slice(view.indexOf('Text(nextWave.title)'),view.indexOf('VStack(alignment: .leading'));
const target=view.slice(view.indexOf('if !nextWave.targetLabel.isEmpty'),view.indexOf('if nextWave.action'));
assert.match(view,/title\s*\}\s*if !nextWave\.targetLabel\.isEmpty\s*\{\s*Text\(nextWave\.targetLabel\)/,
  'timing follows the title as a separate vertical row, so long titles cannot starve its width');
assert.match(title,/\.lineLimit\(1\)[\s\S]*?\.truncationMode\(\.tail\)/,'the long habit title remains a one-line truncatable title');
assert.match(source,/@ScaledMetric\(relativeTo:\s*\.title3\)\s*private var recommendationTitleSize:\s*CGFloat\s*=\s*19\b/,'approved modestly smaller Dynamic-Type-relative habit font stays 19');
assert.match(title,/\.font\(\.system\(size:\s*min\(recommendationTitleSize,\s*32\),\s*weight:\s*\.semibold\)\)/);
assert.doesNotMatch(title,/minimumScaleFactor/,'do not shrink the habit font to bypass target clipping');
assert.match(target,/\.font\(\.system\(size:\s*13,\s*weight:\s*\.semibold\)\)[\s\S]*?\.lineLimit\(1\)[\s\S]*?\.minimumScaleFactor\(0\.8\)/,'keep target typography and existing scaling policy unchanged');

console.log('PASS: native medium title/target source allocation contract; native WidgetKit pixels and AX width remain separate required gates.');

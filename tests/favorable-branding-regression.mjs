import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const failures=[];let checks=0;
function check(label,fn){checks++;try{fn();}catch(e){failures.push({label,message:e.message});}}
function extract(source,name){const start=source.indexOf(`function ${name}(`);assert.ok(start>=0,`${name} exists`);const brace=source.indexOf('{',start);let depth=0,quote=null,escaped=false;for(let i=brace;i<source.length;i++){const c=source[i];if(quote){if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c===quote)quote=null;continue;}if(c==='"'||c==="'"||c==='`'){quote=c;continue;}if(c==='{')depth++;if(c==='}'&&!--depth)return source.slice(start,i+1);}throw Error('unterminated '+name);}
const builds=['index.html','tests/fixtures/friday_app_2026-07-12.html'];
for(const file of builds){const html=read(file);const test=(name,fn)=>check(file+': '+name,fn);
 test('document title',()=>assert.ok(html.includes('<title>Favorable — Habits that adapt</title>')));
 test('Home brand retains a single text name alongside the decorative lockup',()=>assert.match(html,/<div class="logo"><span class="logo-label">Favorable<\/span><svg class="logo-art"[^>]*aria-hidden="true"[^>]*focusable="false"/));
 test('browser favicon exposes the multiresolution ICO',()=>assert.match(html,/<link rel="icon" type="image\/x-icon" sizes="16x16 32x32 48x48" href="icons\/favicon\.ico">/));
 test('Home NEXT UP compass',()=>assert.match(html, /id="nextWaveHeading">🧭 Next Up<\/h3>/));
 test('initial generic recommendation compass',()=>assert.match(html,/id="nextWaveIcon"[^>]*>🧭<\/div>/));
 test('Insights exact Next Up wording',()=>{assert.equal((html.match(/shaped your Next Up suggestion\./g)||[]).length,2);assert.doesNotMatch(html,/shaped your Next Wave/);});
 test('Follow-through identity is only presentation',()=>{assert.match(html,/id:'waves-ridden', icon:'✅', eyebrow:'Follow-through'/);assert.ok(html.includes('function getWavesRiddenCard('));});
 test('suggestion Settings and editor copy',()=>{assert.ok(html.includes('id="nativeNotificationHeading">Daily reminder</span>'));assert.ok(html.includes('aria-label="Daily reminder"'));assert.ok(html.includes('Include in suggestions</span>'));});
 test('Favorable reminder and system notice',()=>{assert.ok(html.includes("title:'Time for a quick check-in'"));assert.ok(html.includes("body:'Open Favorable to check in on your habits.'"));assert.ok(html.includes('<strong>Favorable habit</strong>'));assert.ok(html.includes('Some fields are managed by Favorable and can’t be edited.'));});
 test('backup display names and legacy payload',()=>{assert.ok(html.includes('`favorable-backup-${'));assert.ok(html.includes("title: 'Favorable backup'"));assert.ok(html.includes("payload.app !== 'wavelength'"));assert.ok(html.includes("app: 'wavelength'"));});
 test('recovery download filename is Favorable without changing its payload marker',()=>{
   assert.match(html,/const payload = \{ app:'wavelength-recovery', version:1, createdAt:new Date\(\).toISOString\(\), storage:retained \}/);
   assert.ok(html.includes('link.download = `favorable-recovery-${Date.now()}.json`;'), 'expected a Favorable recovery filename');
 });
 test('legacy namespaces remain',()=>{for(const value of ['wavelength_theme','wavelength_wpb','wavelength_wpb_habits','wavelength_habit_catalog_v1','wavelength_custom_next_wave_v1','wavelength_categories_v1','wavelength_import_journal_v1','wavelength_insights_v1','wavelength_native_notifications','wavelength_native_notification_ids'])assert.ok(html.includes(`'${value}'`),value);assert.ok(html.includes('window.WavelengthNative'));});
 test('old feature branding removed from presentation',()=>{assert.doesNotMatch(html, /Waves ridden|Your next wave|Your Next Wave|shaped your Next Wave|Include in Next Wave|Next Wave reminder|Small wave\. Big tide|Small waves make big tides/);});
 test('meaningful outdoor habit icon preserved',()=>assert.match(html,/id:'beach',\s+cat:'movement', icon:'🌊'/));
 test('actual Follow-through counts and evidence unchanged',()=>{
   const context={};vm.createContext(context);
   vm.runInContext(`const CONTEXT_INSIGHT_REASONS = new Set(['aqi-opportunity']);\n${extract(html,'isValidDateKey')}\n${extract(html,'getWavesRiddenCard')}\nglobalThis.card=getWavesRiddenCard;`,context);
   const now=new Date(2026,9,22,12),at=now.getTime();
   const rec=(id)=>({habitId:id,habitLabel:id,reason:'aqi-opportunity',shownAt:at-1000,completedAt:at,evidenceType:'observed'});
   const history={days:{'2026-10-22':{recommendations:[rec('one'),rec('one'),rec('two')],completions:{one:at,two:at}}}};
   const card=JSON.parse(JSON.stringify(context.card(history,now)));
   assert.equal(card.id,'waves-ridden');assert.equal(card.eyebrow,'Follow-through');assert.equal(card.icon,'✅');assert.equal(card.days,1);assert.equal(card.completed,2);assert.ok(card.title.endsWith('shaped your Next Up suggestion.'));assert.equal(card.detail,'2 suggested habits completed in the last 30 days. Most recently on Oct 22: “one” and “two”.');
   assert.equal(context.card({days:{}},now),null);
 });
}
check('HTML mirrors byte-identical',()=>assert.ok(builds.every(p=>read(p)===read('index.html'))));
const config=JSON.parse(read('capacitor.config.json')),manifest=JSON.parse(read('manifest.webmanifest'));
check('native display label',()=>assert.equal(config.appName,'Favorable'));
check('native identity retained',()=>assert.equal(config.appId,'com.bocametrics.wavelength'));
check('PWA metadata',()=>{assert.equal(manifest.name,'Favorable — Habits that adapt');assert.equal(manifest.short_name,'Favorable');assert.equal(manifest.description,'Habits that adapt.');});
check('PWA origin identity retained',()=>{assert.equal(manifest.id,'./');assert.equal(manifest.start_url,'./');assert.equal(manifest.scope,'./');});
for(const file of ['ios/App/App/Info.plist','ios/App/WavelengthWidget/Info.plist'])check(file+' display name',()=>assert.match(read(file),/<key>CFBundleDisplayName<\/key>\s*<string>Favorable<\/string>/));
check('location explanations',()=>{const p=read('ios/App/App/Info.plist');assert.equal((p.match(/Favorable uses your approximate location/g)||[]).length,2);});
check('widget brand and quiet empty label',()=>{const w=read('ios/App/WavelengthWidget/WavelengthWidget.swift');assert.ok(w.includes('.configurationDisplayName("Favorable")'));assert.match(w,/Text\("Progress unavailable"\)/);assert.doesNotMatch(w,/Open (?:Favorable|Wavelength)/);});
check('App Group and signing project identities retained',()=>{assert.ok(read('ios/App/App/App.entitlements').includes('group.com.bocametrics.wavelength'));assert.ok(read('ios/App/WavelengthWidget/WavelengthWidget.entitlements').includes('group.com.bocametrics.wavelength'));const p=read('ios/App/App.xcodeproj/project.pbxproj');assert.ok(p.includes('PRODUCT_BUNDLE_IDENTIFIER = com.bocametrics.wavelength;'));assert.ok(p.includes('PRODUCT_BUNDLE_IDENTIFIER = com.bocametrics.wavelength.WavelengthWidget;'));});
check('cache advances without namespace rename',()=>assert.match(read('sw.js'),/const CACHE_NAME = 'favorable-web-v62';/));
console.log(JSON.stringify({suite:'favorable-branding',checks,passed:checks-failures.length,failures},null,2));
assert.equal(failures.length,0,'Approved public Favorable / Next Up / Follow-through presentation is required');

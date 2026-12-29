import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url));
function extract(source,name){
 const start=source.indexOf(`function ${name}(`);assert.notEqual(start,-1,`${name} missing`);let depth=0,quote=null,escaped=false;
 for(let i=source.indexOf('{',start);i<source.length;i++){const c=source[i];if(quote){if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c===quote)quote=null;continue;}if(c==='"'||c==="'"||c==='`'){quote=c;continue;}if(c==='{')depth++;else if(c==='}'&&--depth===0)return source.slice(start,i+1);}throw new Error(`${name} unterminated`);
}
for(const [label,file] of [['mobile','../index.html'],['desktop','fixtures/friday_app_2026-07-12.html']]){
 const html=fs.readFileSync(path.resolve(here,file),'utf8');
 assert.match(html,/const BACKUP_VERSION\s*=\s*12\s*;/,`${label}: backup v12 retains the isolated custom recommendation settings introduced in v10`);
 const exporter=extract(html,'createBackupPayload'),importer=extract(html,'importBackupFile');
 assert.match(exporter,/assertCustomNextWaveStorageIntegrity\(/,`${label}: export cannot silently replace corrupt retained settings with read fallback`);
 assert.match(exporter,/customNextWave\s*:/,`${label}: v10 has the explicit separate transfer document`);
 assert.match(importer,/payload\.version >= 9 && !payload\.habitCatalog/,`${label}: v9 and v10 require catalogs`);
 assert.match(importer,/const importedHabitCatalog = payload\.version >= 9/,`${label}: v9 customs are not remigrated after the version bump`);
 assert.match(importer,/payload\.version >= 9 \? importedHabitCatalog : null/,`${label}: v9 and v10 validate complete order against incoming lifecycle state`);
 assert.match(importer,/payload\.version >= 9 \? importedCompleteHabits : DEFAULT_HABITS/,`${label}: legacy order migration is confined to versions1–8`);
 const validation=importer.indexOf('normalizeCustomNextWaveState(payload.customNextWave');
 const commit=importer.indexOf('commitStorageSnapshot(localStorage, importedSnapshot)');
 assert.ok(validation>=0&&commit>validation,`${label}: strict incoming configuration validation precedes every import write`);
 assert.match(importer,/createDefaultCustomNextWaveState\(/,`${label}: older imports explicitly reset consent to empty/manual`);
 assert.match(exporter,/assertRecommendationIntegrity\(habitCatalogState\)/,`${label}: export rejects stale or corrupt retained shared rules`);
 assert.match(exporter,/recommendationConfig:recommendationState/,`${label}: v12 exports the exact retained shared document including history`);
 assert.match(importer,/payload\.version >= 12 && !Object\.hasOwn\(payload,'recommendationConfig'\)/,`${label}: v12 cannot silently omit its shared document`);
 assert.match(importer,/const importedRecommendationState = payload\.version >= 12 && payload\.recommendationConfig !== null[\s\S]*normalizeRecommendationState\(payload\.recommendationConfig, recommendationKnownIds\(importedHabitCatalog\),DEFAULT_HABITS\.map\(h=>\[h\.id,h\.context\?\.afterCompletion \|\| \[\]\]\)\) : null/,`${label}: v1-v11 absence and explicit v12 null clear destination rules, while v12 data is strictly normalized against incoming identities and preset links`);
 assert.match(importer,/commitStorageSnapshot\(localStorage, importedSnapshot\)[\s\S]*recommendationState = importedRecommendationState/,`${label}: runtime rule publication follows the actual journal commit`);
 const snapshot=importer.slice(importer.indexOf('const importedSnapshot = {'),commit);
 const constants=['RECOMMENDATION_CONFIG_KEY','STORAGE_KEY','ORDER_KEY','FIRST_NAME_STORAGE_KEY','INSIGHT_STORAGE_KEY','CATEGORY_STATE_KEY','CUSTOM_HABITS_KEY','HABIT_CATALOG_KEY','CUSTOM_NEXT_WAVE_KEY'];
 for(const name of constants)assert.match(snapshot,new RegExp(`\\[${name}\\]\\s*:`),`${label}: atomic import includes ${name}`);
 assert.equal((snapshot.match(/^\s*\[[A-Z_]+\]\s*:/gm)||[]).length,9,`${label}: import has exactly nine authoritative documents`);
 const key=name=>{const found=html.match(new RegExp(`const ${name}\\s*=\\s*'([^']+)'`));assert.ok(found);return found[1];};
 const sandbox={JSON};vm.createContext(sandbox);vm.runInContext(`const IMPORT_JOURNAL_KEY=${JSON.stringify(key('IMPORT_JOURNAL_KEY'))};\n${extract(html,'commitStorageSnapshot')}\nglobalThis.commit=commitStorageSnapshot`,sandbox);
 vm.runInContext(['normalizeRecommendationPolicy','normalizeRecommendationState'].map(name=>extract(html,name)).join('\n'),sandbox);
 const policy={included:true,anchor:false,setting:'indoor',preference:{mode:'any'},constraints:{daylight:false,finishBy:null},rhythm:null,cueEffect:'advisory',purpose:'none',afterAny:['source'],alternative:null};
 const retained={schemaVersion:1,settings:[{habitId:'target',policy,history:[{at:0,policy:{...policy,included:false}},{at:123456,policy}]}]};
 const normalized=JSON.parse(JSON.stringify(sandbox.normalizeRecommendationState(retained,['source','target'])));
 assert.deepEqual(normalized,retained,`${label}: normalization retains timestamp-effective policy provenance exactly`);
 for(const invalid of [
  {...retained,schemaVersion:2},
  {...retained,settings:[...retained.settings,...retained.settings]},
  {...retained,settings:[{...retained.settings[0],history:[{at:1,policy}]}]},
  {...retained,settings:[{...retained.settings[0],history:[{at:0,policy},{at:0,policy}]}]},
  {...retained,settings:[{...retained.settings[0],policy:{...policy,afterAny:['missing']}}]},
 ])assert.throws(()=>sandbox.normalizeRecommendationState(invalid,['source','target']),/Invalid|baseline/,`${label}: corrupt rule/provenance is rejected`);
 assert.throws(()=>sandbox.normalizeRecommendationState(retained,['source','target'],[['source',['target']]]),/cycle/,`${label}: incoming rules are checked against untouched preset edges`);
 // Execute the actual incoming-rule normalization and snapshot/commit seam.
 // Other validated documents are fixtures; neither the journal nor rule codec is stubbed.
 const ruleDeclaration=importer.slice(importer.indexOf('const importedRecommendationState ='),importer.indexOf('const importedCompleteHabits ='));
 const commitSeam=snapshot.slice(0,snapshot.indexOf('if (review)'))+'commitStorageSnapshot(localStorage, importedSnapshot);';
 assert.match(snapshot,/await review\(payload, importedHabits, importedState, destinationIsCurrent\)/,`${label}: interactive restores review the same validated snapshot`);
 for(const payload of [...Array.from({length:11},(_,i)=>({version:i+1})),{version:12,recommendationConfig:null},{version:12,recommendationConfig:retained}]){
  const values=new Map([[key('RECOMMENDATION_CONFIG_KEY'),'old destination rules']]);
  const box={JSON,payload,DEFAULT_HABITS:[{id:'source'},{id:'target'}],importedHabitCatalog:{customDefinitions:[]},
   importedState:{done:{},progress:{}},importedOrder:['source','target'],importedFirstName:'',importedInsightHistory:{},importedCategoryState:{},customHabits:{},importedCustomNextWave:{schemaVersion:1,settings:[]},
   localStorage:{getItem:k=>values.has(k)?values.get(k):null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)}};
  vm.createContext(box);
  vm.runInContext([...constants,'IMPORT_JOURNAL_KEY'].map(name=>`const ${name}=${JSON.stringify(key(name))};`).join('\n')+'\n'+
   ['normalizeRecommendationPolicy','normalizeRecommendationState','recommendationKnownIds','commitStorageSnapshot'].map(name=>extract(html,name)).join('\n')+'\n'+ruleDeclaration+'\n'+commitSeam,box);
  if(payload.version<12||payload.recommendationConfig===null)assert.equal(values.has(key('RECOMMENDATION_CONFIG_KEY')),false,`${label}: v${payload.version} absent/null incoming rules clear destination configuration`);
  else assert.deepEqual(JSON.parse(values.get(key('RECOMMENDATION_CONFIG_KEY'))),retained,`${label}: normalized v12 policy/history bytes reach the actual atomic snapshot`);
  assert.equal(values.has(key('IMPORT_JOURNAL_KEY')),false,`${label}: import seam finishes its journal`);
 }
 for(const missing of [false,true]){
  const initial=Object.fromEntries(constants.filter((_,i)=>!missing||i%2===0).map(name=>[key(name),`raw previous\r\n${name}`]));
  const replacement=Object.fromEntries(constants.map((name,i)=>[key(name),i%3===0?null:`replacement ${name}`]));
  for(let failAt=1;failAt<=11;failAt++){
   const values=new Map(Object.entries(initial));let mutations=0,triggered=false;
   const mutate=fn=>{if(++mutations===failAt){triggered=true;throw new Error('one-shot quota');}fn();};
   const storage={getItem:k=>values.has(k)?values.get(k):null,setItem:(k,v)=>mutate(()=>values.set(k,String(v))),removeItem:k=>mutate(()=>values.delete(k))};
   assert.throws(()=>sandbox.commit(storage,replacement),/one-shot quota/);assert.ok(triggered);
   assert.deepEqual(Object.fromEntries(values),initial,`${label}: boundary${failAt} restores all nine raw values/absence, missing=${missing}`);
  }
 }
 console.log(`${label}: v12 separate settings, v9 compatibility and nine-document rollback contracts passed`);
}

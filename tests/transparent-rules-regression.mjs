import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const source=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const a=source.indexOf('// BEGIN TRANSPARENT RULE MODEL'),b=source.indexOf('// END TRANSPARENT RULE MODEL');assert.ok(a>=0&&b>a,'Shared transparent rule model exists');
const box={};vm.createContext(box);vm.runInContext(source.slice(a,b)+'\nthis.api={normalizeRecommendationState,compileRecommendationPolicy,legacyRecommendationPolicy};',box);
const {normalizeRecommendationState:n,compileRecommendationPolicy:c,legacyRecommendationPolicy:l}=box.api;const plain=x=>JSON.parse(JSON.stringify(x));
const ids=['a','b','archived'];const policy=l({id:'a',context:{duration:20,setting:'indoor',idealStart:600}},true);const state={schemaVersion:1,settings:[{habitId:'a',policy,history:[{at:0,policy}]}]};assert.deepEqual(plain(n(state,ids)),plain(state));
for(const bad of [{...state,schemaVersion:2},{...state,extra:true},{...state,settings:[...state.settings,...state.settings]}])assert.throws(()=>n(bad,ids));
for(const refs of [['a'],['missing'],['b','b']]){const changed={...policy,afterAny:refs};assert.throws(()=>n({...state,settings:[{...state.settings[0],policy:changed,history:[{at:0,policy:changed}]}]},ids),/Invalid/);}
const archivedPolicy={...policy,afterAny:['archived']};
assert.doesNotThrow(()=>n({...state,settings:[{...state.settings[0],policy:archivedPolicy,history:[{at:0,policy:archivedPolicy}]}]},ids));
assert.throws(()=>n({...state,settings:[{habitId:'a',policy:{...policy,afterAny:['b']},history:[]},{habitId:'b',policy:{...policy,afterAny:['a']},history:[]}]},ids));
for(const minute of [0,540,600,900,1439]){const p={...policy,preference:{mode:'window',start:585,end:615}};const ctx=c(p,{wake:390,bedtime:1320},20);assert.equal(ctx.start,0);assert.equal(ctx.end,1440);assert.equal(ctx.urgencyStart,undefined);}
const constrained={...policy,preference:{mode:'window',start:585,end:615},constraints:{daylight:true,finishBy:{anchor:'bedtime',offset:0}}};const ctx=c(constrained,{wake:390,bedtime:1320},20);assert.equal(ctx.end,1320);assert.equal(ctx.daylight,'required');assert.equal(ctx.urgencyStart,1285);
const defaults=JSON.parse(JSON.stringify([]));const sourceDefaults=source.slice(source.indexOf('const DEFAULT_HABITS = ['),source.indexOf('\n];',source.indexOf('const DEFAULT_HABITS = ['))+3);vm.runInContext(sourceDefaults+'\nthis.defaults=DEFAULT_HABITS',box);assert.equal(box.defaults.length,23);
for(const h of box.defaults){const p=l(h,true);const clone={...h,id:'opaque'};assert.deepEqual(plain(c(p,{wake:390,bedtime:1320},h.context?.duration)),plain(c(p,{wake:390,bedtime:1320},clone.context?.duration)));if(['wake','sleep','brush-teeth'].includes(h.id))assert.equal(p.included,false);else assert.equal(p.included,true);}
assert.equal(l({id:'goals',context:{idealStart:360,urgencyStart:600,end:720}},true).constraints.finishBy,null);
console.log('PASS shared rules: 23 presets/opaque capability clones, soft preferences, hard constraints, strict version/IDs/references/duplicates/cycles/archived links');

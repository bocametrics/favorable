import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const start=source.indexOf('function renderRecommendationFields(');
const end=source.indexOf('\nfunction getHabitEditorRelatedIds(',start);
assert.ok(start>=0&&end>start,'actual render function located');
const sandbox={ALL_HABITS:[],habitCatalogState:{},dateKey:()=> '2026-11-07',isHabitActiveOnDate:()=>true,escapeHtml:s=>String(s)};
vm.createContext(sandbox);
vm.runInContext(source.slice(start,end)+'\nthis.render=renderRecommendationFields;',sandbox);
const policy={included:true,anchor:false,setting:'outdoor',preference:{mode:'relative',anchor:'wake',offset:30,span:30},constraints:{daylight:true,finishBy:null},rhythm:null,cueEffect:'favor',purpose:'exposure',afterAny:[],alternative:{duration:10}};
const html=Object.values(sandbox.render({id:'beach'},policy)).join('\n');
const failures=[];
for(const [label,check] of [
 ['daylight uses plain-language label',()=>assert.match(html,/Only suggest during daylight/)],
 ['finish-by avoids technical constraint wording',()=>assert.doesNotMatch(html,/Finish-by constraint|No finish-by constraint/)],
 ['cue influence uses explicit user action',()=>assert.match(html,/Use this cue in suggestions/)],
 ['outdoor semantics use plain-language label',()=>assert.match(html,/Outdoor conditions/)],
 ['relative timing has no competing anchor control in suggestion rules',()=>assert.doesNotMatch(html,/eh-relative-anchor/)],
 ['retired indoor fallback has no authoring controls',()=>assert.doesNotMatch(html,/eh-alternative-enabled|eh-alternative-duration/)]
]){try{check();console.log('PASS',label);}catch(error){failures.push(label);console.error('FAIL',label,'—',error.message);}}
console.log(JSON.stringify({checks:6,failed:failures.length,failures}));
if(failures.length)process.exitCode=1;

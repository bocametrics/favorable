import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {test} from 'node:test';
process.env.TZ='America/New_York';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const section=(pattern)=>{const matches=[...html.matchAll(new RegExp(pattern,'gm'))]; assert.equal(matches.length,1,pattern); const start=matches[0].index,end=html.indexOf('\n}',start); assert.ok(end>start,pattern); return html.slice(start,end+2);};
const names='legacyRecommendationPolicy normalizeRecommendationPolicy normalizeRecommendationState compileRecommendationPolicy projectRecommendationCatalog normalizeSystemHabitParams parseSystemClockTime formatSystemClockTime normalizeMeasurementConfig getHabitProgress isHabitProgressComplete dateKey normalizeHabitDays isHabitScheduledOn getScheduledHabits isConciseRhythmNote normalizeRhythmConfig getAqiCategory parseDisplayClockMinutes getDaylightState getEffectiveRecommendationContext getHabitRecommendationFit getHabitAdaptiveSuggestion getNextWaveSuggestion createNextUpSelection getAuthoredHabitCueState'.split(' ');
const context=vm.createContext({});
vm.runInContext([
 html.match(/^const DEFAULT_HABITS = \[[\s\S]*?^\];/m)[0],html.match(/^const SYSTEM_HABIT_PARAMETER_DEFS = \{[\s\S]*?^\};/m)[0],html.match(/^const SYSTEM_HABIT_IDS\s*=\s*[^;]+;/m)[0],html.match(/^const RHYTHM_TYPES\s*=\s*[^;]+;/m)[0],...names.map(name=>section(`^function ${name}\\(`)),`this.api={DEFAULT_HABITS,${names.join(',')}}`,
].join('\n'),context);
const a=context.api, [brush,breakfast,lunch,floss]=['brush-teeth','breakfast','lunch','floss'].map(id=>a.DEFAULT_HABITS.find(h=>h.id===id));
const ids=a.DEFAULT_HABITS.map(h=>h.id), plain=x=>JSON.parse(JSON.stringify(x));
function run(clock,{wake='06:30',source=null,override=null,done=false,age=0,legacy=null}={}) {
 const at=new Date(`2026-12-29T${clock}:00-05:00`), key=a.dateKey(at);
 const state=override && a.normalizeRecommendationState({schemaVersion:1,settings:[{habitId:brush.id,history:[],policy:{...a.legacyRecommendationPolicy(brush,true),...override}}]},ids);
 const projected=a.projectRecommendationCatalog([legacy?{...brush,...legacy}:brush,breakfast,lunch,floss,{id:'wake',params:{targetTime:wake}}],state,null);
 const [current]=projected, habits=projected.filter(h=>h.id===brush.id || h.id===source);
 const dayDone={...(source?{[source]:true}:{}),...(done?{[brush.id]:true}:{})};
 const cue=source?{habitId:source,dateKey:key,completedAt:at.getTime()-age}:null;
 const result=a.getNextWaveSuggestion(habits,{[key]:dayDone},{},at,null,cue,null,null,a.createNextUpSelection(at,habits));
 return {current,result,floss:projected.find(h=>h.id===floss.id)};
}
test('Brush teeth inherits visible Breakfast and first 90 minutes after scheduled wake',()=>{
 const {current,floss:flossPolicy}=run('06:30');
 assert.equal(current.recommendationPolicy.included,true);
 assert.deepEqual(plain(current.recommendationPolicy.preference),{mode:'relative',anchor:'wake',offset:0,span:90});
 assert.deepEqual(plain(current.recommendationPolicy.afterAny),['breakfast']);
 assert.deepEqual(plain(flossPolicy.recommendationPolicy.afterAny),['breakfast','dinner']);
 assert.equal(brush.initiallyActive,false);
});
test('ordinary Brush teeth prompts are limited to the wake window, with no late fallback',()=>{
 for(const clock of ['02:52','06:29','08:00','21:00']) assert.equal(run(clock).result.habitId,null,clock);
 for(const clock of ['06:30','07:59']) assert.equal(run(clock).result.habitId,'brush-teeth',clock);
 assert.equal(run('09:59',{wake:'10:00'}).result.habitId,null);
 assert.equal(run('10:00',{wake:'10:00'}).result.habitId,'brush-teeth');
 assert.equal(run('11:30',{wake:'10:00'}).result.habitId,null);
 assert.equal(run('07:00',{done:true}).result.habitId,null);
});
test('a fresh Breakfast completion can cue Brush teeth after wake, but not overnight',()=>{
 assert.equal(run('02:52',{source:'breakfast'}).result.habitId,null);
 assert.equal(run('08:30',{source:'breakfast'}).result.reason,'completion-cue');
 assert.equal(run('08:30',{source:'breakfast',age:16*60_000}).result.habitId,null);
 assert.equal(run('12:15',{source:'lunch'}).result.habitId,null);
 assert.equal(run('12:15',{source:'lunch',override:{afterAny:['breakfast','lunch']}}).result.reason,'completion-cue');
});
test('explicit Any time or custom timing and links are not overwritten',()=>{
 const any=run('02:52',{override:{preference:{mode:'any'},afterAny:[]}});
 assert.equal(any.result.habitId,'brush-teeth');
 assert.deepEqual(plain(any.current.recommendationPolicy.afterAny),[]);
 const custom=run('12:15',{source:'lunch',override:{preference:{mode:'window',start:720,end:780},afterAny:['lunch']}});
 assert.equal(custom.result.reason,'completion-cue');
 assert.deepEqual(plain(custom.current.recommendationPolicy.preference),{mode:'window',start:720,end:780});
});

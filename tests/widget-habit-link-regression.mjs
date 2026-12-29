import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const html = read('../index.html');
const routing = html.match(/function applyWidgetHabitLink\(link, now = new Date\(\)\) \{[\s\S]*?\n\}/)?.[0];
assert.ok(routing, 'Widget View habit must have its own validated destination');
const now = new Date(2026, 11, 27, 12);
const calls = [];
const habit = {id:'brush-teeth', cat:'hygiene'};
const context = vm.createContext({
  Date, HABITS:[habit], state:{done:{}, progress:{}}, currentActiveView:'settings',
  dateKey: () => '2026-12-27', getScheduledHabits: habits => habits,
  ensureCurrentRenderedDate: () => true, isHabitProgressComplete: (_, progress) => Boolean(progress),
  getHabitProgress: done => done['brush-teeth'],
  navigatePrimaryView: (page, after) => { calls.push(page); after?.(); },
  revealWidgetHabit: id => calls.push(id),
  document:{getElementById:()=>({open:false})},
});
vm.runInContext(routing, context);
const link = {habitId:habit.id, dayKey:'2026-12-27', expiresAt:Math.trunc(now.getTime()/1000)+60};
if (process.argv.includes('--discard')) {
  const nodes = Object.fromEntries(['habitDiscardDialog','habitDiscardKeep','habitDiscardConfirm'].map(id=>[id,{open:false,focus(){},showModal(){this.open=true;},close(){this.open=false;}}]));
  context.document={getElementById:id=>nodes[id]};
  context.habitEditorDirty=true;
  vm.runInContext('let pendingWidgetDiscardLink = null;\n'+html.match(/function showHabitDiscardDialog\(discard\) \{[\s\S]*?\n\}/)[0], context);
  for (const accept of [true,false]) {
    context.showHabitDiscardDialog(()=>calls.push('original leave'));
    context.applyWidgetHabitLink({...link, expiresAt:Math.trunc(Date.now()/1000)+60}, new Date());
    assert.deepEqual(calls,[],'widget routing must wait for the existing prompt');
    nodes[accept?'habitDiscardConfirm':'habitDiscardKeep'].onclick();
    assert.deepEqual(calls.splice(0),accept?['home',habit.id]:[]);
  }
  process.exit(0);
}
context.applyWidgetHabitLink(link, now);
assert.deepEqual(calls.splice(0), ['home', habit.id]);
context.applyWidgetHabitLink({...link,expiresAt:link.expiresAt+15*3600}, now);
assert.deepEqual(calls.splice(0), ['home',habit.id],'same-day travel must not invalidate an otherwise current link');
for (const invalid of [{...link, expiresAt:link.expiresAt-60}, {...link, habitId:'deleted'}, {...link, expiresAt:Infinity}, {...link, expiresAt:link.expiresAt+172800}, {...link,dayKey:'2026-12-26'}, {...link,dayKey:undefined}]) {
  context.applyWidgetHabitLink(invalid, now);
  assert.deepEqual(calls.splice(0), ['home']);
}
context.state.done['2026-12-27'] = {[habit.id]:true};
context.applyWidgetHabitLink(link, now);
assert.deepEqual(calls.splice(0), ['home']);
const widget = read('../ios/App/WavelengthWidget/WavelengthWidget.swift');
assert.match(widget, /\.widgetURL\(/, 'a text label alone does not route a widget tap');
assert.match(widget, /dynamicTypeSize\.isAccessibilitySize[^\n]*[Yy]our next small win[^\n]*Next Up/, 'only the long generic heading has a short accessibility rendering');
assert.match(widget, /\.accessibilityLabel\(Text\(nextWave\.eyebrow\)\)/);
const scene = read('../ios/App/App/SceneDelegate.swift');
assert.match(scene, /connectionOptions\.urlContexts/);
assert.match(scene, /func scene\([^\n]*openURLContexts[\s\S]*queueWidgetHabitURL/);
console.log('Widget View habit: valid, expired, already complete, deleted, and malformed routes; targeted heading fallback.');

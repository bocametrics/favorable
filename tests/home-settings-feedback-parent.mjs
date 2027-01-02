import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const root=process.env.WAVELENGTH_REPO || process.cwd();
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const checks=[
 ['Daily schedule precedes Appearance in the redesigned Settings groups',()=>{
  const settings=html.slice(html.indexOf('<section class="app-view" id="settingsView"'),html.indexOf('<section class="management-view" id="categoriesView"'));
  assert.ok(settings.includes('id="firstNameHeading"')&&settings.includes('id="appearanceHeading"')&&settings.includes('id="habitAnchorsHeading"'));
  assert.ok(settings.indexOf('id="firstNameHeading"')<settings.indexOf('id="appearanceHeading"'));
  assert.ok(settings.indexOf('id="habitAnchorsHeading"')<settings.indexOf('id="appearanceHeading"'),'Daily schedule belongs before Appearance');
 }],
 ['Home greeting has no recurring motivational subtitle or empty paragraph',()=>{
  const greeting=html.match(/<div class="greeting">([\s\S]*?)<\/div>/)?.[1];assert.ok(greeting);
  assert.doesNotMatch(greeting,/<p\b|Small steps add up/,'Static greeting subtitle remains');
  assert.match(greeting,/id="greeting"/);
 }],
 ['Rendered editor removes technical one-hour pause helper without deleting paused-link guidance',()=>{
  assert.doesNotMatch(html,/Adding Count or Amount progress pauses this habit(?:'|&#39;)s suggestions for one hour/,'Technical progress-pause paragraph remains');
  assert.ok(html.includes('No active related habits. These connections are paused.'));
 }],
];
let failed=0;for(const [name,check] of checks){try{check();console.log('PASS '+name);}catch(e){failed++;console.error('FAIL '+name+' — '+e.message);}}
console.log(JSON.stringify({total:checks.length,passed:checks.length-failed,failed}));if(failed)process.exitCode=1;

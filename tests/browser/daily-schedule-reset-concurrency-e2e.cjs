'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),p=require('puppeteer-core');
const theme=process.env.WAVELENGTH_THEME||'light',origin=process.env.WAVELENGTH_ORIGIN,out=process.env.WAVELENGTH_SHOT_DIR;assert.ok(origin&&out);fs.mkdirSync(out,{recursive:true});
const evidence={theme,cases:[],errors:[]};let browser,profile;
async function test(name,fn){console.log('START',name);try{await fn();evidence.cases.push({name,passed:true});console.log('PASS',name);}catch(error){evidence.cases.push({name,passed:false,error:error.stack});console.log('FAIL',name,error.stack);}}
(async()=>{try{
 profile=fs.mkdtempSync(path.join(out,'owned-profile-'));
 browser=await p.launch({executablePath:'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',headless:true,protocolTimeout:15000,userDataDir:profile,args:['--no-sandbox','--disable-gpu','--no-first-run'],defaultViewport:{width:390,height:844}});
 for(const id of ['wake','sleep'])for(const encoding of ['schedule-ui','legacy-title'])await test(id+' reset preserves newer '+encoding+' clock from another tab',async()=>{
  const a=await browser.newPage(),b=await browser.newPage();for(const page of [a,b])page.on('pageerror',error=>evidence.errors.push(String(error)));
  try{
   console.log('STEP open A',id,encoding);await a.bringToFront();await a.goto(origin+'/?reset-schedule-a',{waitUntil:'networkidle0'});
   await a.evaluate(t=>{localStorage.clear();localStorage.setItem(THEME_STORAGE_KEY,t);},theme);await a.reload({waitUntil:'networkidle0'});
   await a.evaluate(id=>{beginManagementFlow();openHabitEditorPage(id);},id);
   const cached=await a.evaluate(id=>ALL_HABITS.find(h=>h.id===id).params.targetTime,id);
   console.log('STEP open B',id,encoding);await b.bringToFront();await b.goto(origin+'/?reset-schedule-b',{waitUntil:'networkidle0'});await b.evaluate(()=>setActiveView('settings'));
   const target=id==='wake'?'09:25':'23:35';
   if(encoding==='schedule-ui'){
    await b.$eval(id==='wake'?'#dailyWakeTime':'#dailyBedtime',(n,value)=>{n.value=value;for(const type of ['input','change'])n.dispatchEvent(new Event(type,{bubbles:true}));},target);
    if (!await b.$eval('#settingsSchedule', n=>n.open)) await b.click('#settingsSchedule > summary');
    await b.click('#dailyScheduleSave');
    await b.waitForFunction(()=>document.getElementById('habitAnchorHelp').textContent==='Daily schedule saved.');
   }else await b.evaluate(({id})=>{const overrides=JSON.parse(localStorage.getItem(CUSTOM_HABITS_KEY)||'{}');overrides[id]={text:id==='wake'?'Wake at 9:25 AM':'In bed by 11:35 PM',note:'Keep shared time'};localStorage.setItem(CUSTOM_HABITS_KEY,JSON.stringify(overrides));},{id});
   const fresh=await b.evaluate(()=>({raw:localStorage.getItem(CUSTOM_HABITS_KEY),peer:JSON.parse(localStorage.getItem(CUSTOM_HABITS_KEY)||'{}')}));
   assert.notEqual(cached,target,'fixture must actually leave the first tab stale');
   assert.equal(await a.evaluate(id=>ALL_HABITS.find(h=>h.id===id).params.targetTime,id),cached,'first tab must retain stale runtime before reset');
   const dialogs=[];a.on('dialog',async dialog=>{dialogs.push(dialog.message());await dialog.accept();});
   console.log('STEP reset',id,encoding);await a.bringToFront();await a.click('#habitEditorReset');console.log('STEP clicked',id,encoding);await a.waitForFunction(()=>!habitEditorDirty);
   const actual=await a.evaluate(id=>({clock:ALL_HABITS.find(h=>h.id===id).params.targetTime,raw:JSON.parse(localStorage.getItem(CUSTOM_HABITS_KEY)||'{}'),journal:localStorage.getItem(IMPORT_JOURNAL_KEY)}),id);
   assert.equal(dialogs.length,1,'actual reset confirmation must occur');
   assert.equal(actual.clock,target,'Reset must preserve latest authoritative schedule, not stale cached habit time');
   assert.equal(actual.raw[id].params.targetTime,target);
   const peer=id==='wake'?'sleep':'wake';assert.deepEqual(actual.raw[peer],fresh.peer[peer],'peer clock override remains exact');
   assert.equal(actual.journal,null);await b.reload({waitUntil:'networkidle0'});await b.evaluate(()=>setActiveView('settings'));assert.equal(await b.$eval(id==='wake'?'#dailyWakeTime':'#dailyBedtime',n=>n.value),target);
  }finally{await a.close();await b.close();}
 });
 await test('No unexpected runtime errors',async()=>assert.deepEqual(evidence.errors,[]));
}catch(error){evidence.fatal=error.stack;}finally{
 if(browser)await browser.close();if(profile)fs.rmSync(profile,{recursive:true,force:true});evidence.profileRemoved=!!profile&&!fs.existsSync(profile);evidence.passed=!evidence.fatal&&evidence.cases.length===5&&evidence.cases.every(c=>c.passed)&&evidence.profileRemoved;fs.writeFileSync(path.join(out,theme+'-schedule-reset-concurrency-evidence.json'),JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));if(!evidence.passed)process.exitCode=1;
}})();

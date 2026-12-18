'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const puppeteer=require('puppeteer-core');
const theme=process.env.WAVELENGTH_THEME||'light';
const origin=process.env.WAVELENGTH_ORIGIN||'http://127.0.0.1:8795';
const out=process.env.WAVELENGTH_SHOT_DIR;
assert.ok(out,'explicit evidence directory required');fs.mkdirSync(out,{recursive:true});
const report={theme,checks:[],errors:[],screenshots:[]};let browser,page,profile;
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function equal(name,actual,expected){assert.deepEqual(actual,expected,name);report.checks.push({name,passed:true});}
async function settle(){await page.evaluate(()=>document.fonts.ready);await new Promise(r=>setTimeout(r,400));}
async function shot(name){await settle();const selector={home:'#homeView',settings:'#settingsView',editor:'#habitEditorView',insights:'#insightsView'}[name];equal('visible screenshot surface '+name,await page.$eval(selector,e=>!e.hidden&&e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden'&&getComputedStyle(e).opacity==='1'),true);const file=path.join(out,`${theme}-favorable-${name}.png`);await page.screenshot({path:file,fullPage:true});report.screenshots.push({file,sha256:hash(fs.readFileSync(file))});}
(async()=>{try{
 profile=fs.mkdtempSync(path.join(process.env.TEMP||out,'favorable-branding-'));
 browser=await puppeteer.launch({executablePath:process.env.WAVELENGTH_BROWSER||'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',headless:true,pipe:true,userDataDir:profile,defaultViewport:{width:390,height:844,deviceScaleFactor:1},args:['--no-sandbox','--disable-gpu','--no-first-run']});
 page=await browser.newPage();page.on('pageerror',e=>report.errors.push(String(e)));
 const response=await page.goto(origin+'/?favorable-branding='+theme,{waitUntil:'networkidle0'});report.sourceHash=hash(await response.buffer());
 if(process.env.WAVELENGTH_SOURCE_SHA256)equal('exact served source',report.sourceHash,process.env.WAVELENGTH_SOURCE_SHA256);
 await page.evaluate(theme=>{localStorage.clear();localStorage.setItem('wavelength_theme',theme);},theme);await page.reload({waitUntil:'networkidle0'});await settle();
 equal('actual theme',await page.evaluate(()=>document.documentElement.dataset.theme),theme);
 equal('title',await page.title(),'Favorable — Habits that adapt');
 equal('Home brand',await page.$eval('.logo',e=>e.textContent.trim()),'Favorable');
 equal('rendered Adaptive F fits without overlapping the date',await page.$eval('.logo',e=>{
   const art=e.querySelector('.logo-art');if(!art)return false;
   const box=art.getBoundingClientRect(),date=document.querySelector('.date-display').getBoundingClientRect();
   return box.width>110&&box.height>18&&box.right<=date.left&&art.getBBox().width>0&&art.getAttribute('aria-hidden')==='true';
 }),true);
 equal('lockup uses the approved palette for the actual theme',await page.$$eval('.logo-art path',paths=>paths.map(p=>getComputedStyle(p).fill)),theme==='dark'?['rgb(243, 238, 228)','rgb(165, 195, 168)','rgb(243, 238, 228)']:['rgb(26, 40, 43)','rgb(69, 107, 91)','rgb(26, 40, 43)']);
 const {nodes}=await (await page.createCDPSession()).send('Accessibility.getFullAXTree');
 equal('only one accessible Home brand label',nodes.filter(n=>!n.ignored&&n.role.value==='StaticText'&&n.name?.value==='Favorable').length,1);
 equal('Next Up heading',await page.$eval('#nextWaveHeading',e=>e.textContent.trim()),'🧭 Next Up');
 equal('heading uppercase rendering',await page.$eval('#nextWaveHeading',e=>getComputedStyle(e).textTransform),'uppercase');
 equal('no Home overflow',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 equal('unbranded Home text removed',await page.evaluate(()=>!/Wavelength|Your next wave|Small waves make big tides/i.test(document.getElementById('homeView')?.innerText||document.querySelector('main').innerText)),true);
 await shot('home');
 const before=await page.evaluate(()=>{
   const date=new Date();date.setDate(date.getDate()-1);const key=dateKey(date);
   state.done[key]={...(state.done[key]||{}),daylight:true};saveState();
   firstName='Rebrand test';localStorage.setItem(FIRST_NAME_STORAGE_KEY,firstName);
   const payload=createBackupPayload();delete payload.exportedAt;
   return payload;
 });
 await page.reload({waitUntil:'networkidle0'});
 const after=await page.evaluate(()=>{const p=createBackupPayload();delete p.exportedAt;return p;});
 equal('reload preserves complete exported data',after,before);
 equal('legacy backup app marker retained',after.app,'wavelength');
 const shared=await page.evaluate(async()=>{
   let received;const original=Object.getOwnPropertyDescriptor(navigator,'share'),can=Object.getOwnPropertyDescriptor(navigator,'canShare');
   Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>true});
   Object.defineProperty(navigator,'share',{configurable:true,value:async request=>{received={title:request.title,text:request.text,name:request.files[0].name,payload:JSON.parse(await request.files[0].text())};}});
   try{await exportBackup();return received;}finally{if(original)Object.defineProperty(navigator,'share',original);else delete navigator.share;if(can)Object.defineProperty(navigator,'canShare',can);else delete navigator.canShare;}
 });
 equal('share display title',shared.title,'Favorable backup');equal('share display text',shared.text,'Favorable habit data backup');equal('export filename Favorable',/^favorable-backup-\d{4}-\d{2}-\d{2}\.json$/.test(shared.name),true);
 const exportData=structuredClone(shared.payload);delete exportData.exportedAt;equal('export retains data contract',exportData,before);
 const imported=await page.evaluate(async payload=>{
   state.done={};saveState();
   await importBackupFile(new File([JSON.stringify(payload)],'wavelength-backup-legacy.json',{type:'application/json'}));
   const result=createBackupPayload();delete result.exportedAt;return result;
 },shared.payload);
 equal('Wavelength-named compatible backup imports intact',imported,before);
 await page.evaluate(()=>setActiveView('settings'));await settle();
 equal('Settings copy',await page.$eval('#settingsView',e=>!e.innerText.includes('Wavelength')),true);
 equal('reminder heading',await page.$eval('#nativeNotificationHeading',e=>e.textContent.trim()),'Suggestion reminder');
 equal('reminder accessibility',await page.$eval('#nextWaveNotificationsEnabled',e=>e.getAttribute('aria-label')),'Suggestion reminders');
 const requests=await page.evaluate(()=>getNextWaveNotificationRequests({enabled:true,time:'23:59'},[{id:'test'}],{}, {},new Date(),1).map(r=>({title:r.title,body:r.body,extra:r.extra})));
 equal('native request branding (not OS delivery)',requests,[{title:'Your Next Up suggestion is ready',body:'Open Favorable for one useful next step.',extra:{route:'home'}}]);
 await shot('settings');
 await page.evaluate(()=>{habitEditorDirty=false;openHabitEditorPage('beach');});await settle();
 equal('system notice Favorable',await page.$eval('.eh-system-notice',e=>e.textContent.replace(/\s+/g,' ').trim()),'Favorable habitSome fields are managed by Favorable and can’t be edited. You can choose the emoji.');
 equal('suggestion inclusion label',await page.$eval('.eh-next-wave-toggle>span',e=>e.textContent.trim()),'Include in suggestions');
 equal('editor no overflow',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await shot('editor');
 await page.click('#habitEditorBack');
 await page.waitForFunction(()=>document.getElementById('habitEditorView').hidden);
 await page.click('#navInsights');
 await page.waitForFunction(()=>!document.getElementById('insightsView').hidden&&document.getElementById('habitEditorView').hidden);
 await page.evaluate(()=>{
   const now=new Date();const days={};
   for(let i=0;i<10;i++){
     const d=new Date(now);d.setDate(d.getDate()-(10-i));d.setHours(9,0,0,0);const key=dateKey(d),at=d.getTime(),complete=i<8;
     const record={evidenceType:'observed',habitId:'sunscreen',habitLabel:'Sun protection before outdoor time',measurementType:'check',reason:'uv-protect',shownAt:at,lastShownAt:at,observedAt:at,ruleVersion:1,rule:{channel:'weather',reading:'uv',operator:'>=',threshold:3},conditions:{uv:5},sources:{weather:'open-meteo',aqi:'open-meteo'},...(complete?{completedAt:at}:{})};
     days[key]={recommendations:[record],completions:complete?{sunscreen:at}:{}};
   }
   insightHistory={version:2,days};renderAdaptiveInsights(now);
 });await settle();
 equal('Follow-through heading',await page.$eval('#adaptiveDayEyebrow',e=>e.textContent),'Follow-through');equal('Follow-through icon',await page.$eval('#adaptiveDayIcon',e=>e.textContent),'✅');
 equal('Follow-through exact actual count and wording',await page.$eval('#adaptiveDayTitle',e=>e.textContent),'You followed through on 8 days when conditions shaped your Next Up suggestion.');
 equal('condition card exact actual denominator and wording',await page.$eval('#conditionInsightTitle',e=>e.textContent),'You marked “Sun protection before outdoor time” complete on 8 of 10 days when UV conditions shaped your Next Up suggestion.');
 equal('Follow-through detail preserves completion count',await page.$eval('#adaptiveDayDetail',e=>/^8 suggested habits completed in the last 30 days\./.test(e.textContent)),true);
 equal('Insights no old feature branding',await page.$eval('#insightsView',e=>!/Waves ridden|Next Wave|Wavelength/.test(e.innerText)),true);
 equal('Insights no overflow',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await shot('insights');
 equal('no runtime errors',report.errors,[]);
}catch(e){report.fatal={message:e.message,stack:e.stack};console.error(e.stack);}finally{
 if(browser)await browser.close();if(profile)fs.rmSync(profile,{recursive:true,force:true});report.profileRemoved=!!profile&&!fs.existsSync(profile);report.passed=!report.fatal&&report.checks.length>0&&report.errors.length===0&&report.profileRemoved;
 fs.writeFileSync(path.join(out,theme+'-favorable-evidence.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({passed:report.passed,checks:report.checks.length,fatal:report.fatal}));if(!report.passed)process.exitCode=1;
}})();

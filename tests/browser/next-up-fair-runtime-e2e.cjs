'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const path=require('node:path');
const {createHash}=require('node:crypto');
const puppeteer=require(process.env.FAVORABLE_PUPPETEER || 'puppeteer-core');
const root=path.resolve(__dirname,'../..');
const sha=b=>createHash('sha256').update(b).digest('hex');
const html=fs.readFileSync(path.join(root,'index.html'));
const projectPath='/favorable/';
const scenarios=['brush-default','explicit-off','preference','cue','dinner','tie','tie-phase','hidden-turn','offscreen-turn','urgent-fit','urgent-tie','cue-fit','protected-bootstrap','protected-keyboard','interleaved-tabs'];
const selected=process.argv.slice(2);
assert.ok(selected.every(s=>scenarios.includes(s)) && new Set(selected).size===selected.length,'unknown or duplicate scenario');
const runScenarios=selected.length ? selected : scenarios;
const receipt={source:sha(html),runs:[]};
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://loopback');
 if (!url.pathname.startsWith(projectPath)) return res.writeHead(404).end();
 const file=url.pathname.slice(projectPath.length);
 if (file==='' || file==='index.html') return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}).end(html);
 if (!/^(?:sw\.js|manifest\.webmanifest|favicon\.ico|icons\/[a-zA-Z0-9._-]+)$/.test(file)) return res.writeHead(404).end();
 const p=path.join(root,file);
 if(!fs.existsSync(p))return res.writeHead(404).end();
 const type={'.js':'text/javascript','.webmanifest':'application/manifest+json','.ico':'image/x-icon','.svg':'image/svg+xml','.png':'image/png'}[path.extname(p)];
 res.writeHead(200,{'Content-Type':type||'application/octet-stream'}).end(fs.readFileSync(p));
});
async function suite(browser,origin,theme,scenario){
 const result={theme,scenario,checks:[],pages:[],errors:[]}; receipt.runs.push(result);
 const cx=await browser.createBrowserContext();
 try {
  const page=await cx.newPage();
  async function configure(tab){
   tab.setDefaultTimeout(6500);
   await tab.setBypassServiceWorker(true);
   await tab.setViewport({width:390,height:844,isMobile:true,hasTouch:true});
   await tab.emulateTimezone('America/New_York');
   await tab.emulateMediaFeatures([{name:'prefers-color-scheme',value:theme}]);
   await tab.setRequestInterception(true);
   tab.on('pageerror',e=>result.errors.push(String(e)));
   tab.on('request',r=>(r.url().startsWith(origin)?r.continue():r.abort()).catch(e=>result.errors.push(String(e))));
   await tab.evaluateOnNewDocument(()=>{
    const D=Date;
    window.reviewClock=new D(sessionStorage.getItem('qa-next-up-clock')||'2026-12-18T09:11:00').getTime();
    window.Date=class extends D{constructor(...a){super(...(a.length?a:[window.reviewClock]));}static now(){return window.reviewClock;}};
    Object.defineProperty(navigator,'geolocation',{configurable:true,value:null});
    if(sessionStorage.getItem('qa-next-up-protected')){
     const key='wavelength_next_up_shown_v1', write=Storage.prototype.setItem, remove=Storage.prototype.removeItem;
     window.rotationWrites=[];
     Storage.prototype.setItem=function(name,value){
      if(this===localStorage&&name===key)window.rotationWrites.push(['set',value]);
      return write.call(this,name,value);
     };
     Storage.prototype.removeItem=function(name){
      if(this===localStorage&&name===key)window.rotationWrites.push(['remove']);
      return remove.call(this,name);
     };
     const permission=new Promise(resolve=>{window.finishBootPermission=()=>resolve({state:'prompt'});});
     Object.defineProperty(navigator.permissions,'query',{value:()=>{
      window.bootPermissionChecked=true;
      return permission;
     }});
    }
   });
  }
  await configure(page);
  async function load(reload=false,tab=page){
   const r=reload?await tab.reload({waitUntil:'load'}):await tab.goto(origin,{waitUntil:'load'});
   const nav={status:r.status(),sha:sha(await r.buffer()),sw:r.fromServiceWorker()}; result.pages.push(nav);
   assert.deepEqual(nav,{status:200,sha:receipt.source,sw:false});
  }
  const home=()=>page.waitForSelector('#nextWaveCard',{visible:true});
  const paint=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))));
  const turns=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('wavelength_next_up_shown_v1')));
  const state=()=>page.evaluate(()=>({theme:document.documentElement.dataset.theme,local:dateKey(new Date()),
   id:document.getElementById('nextWaveAction').dataset.habitId,title:document.getElementById('nextWaveTitle').textContent,
   eye:document.getElementById('nextWaveEyebrow').textContent,
   habits:HABITS.map(h=>({id:h.id,context:h.context,policy:h.recommendationPolicy,fit:getHabitRecommendationFit(h,new Date(),rhythmWeatherData,getPreferenceWindowsMap(HABITS)[h.id])}))}));
  async function check(name,body){try{await body();result.checks.push({name,passed:true});}catch(e){result.checks.push({name,passed:false,error:e.stack});}}
  async function reloadAt(day,time='09:11'){
   await page.evaluate(({day,time})=>sessionStorage.setItem('qa-next-up-clock',`${day}T${time}:00`),{day,time});
   await load(true); await home(); await paint(); const s=await state();assert.equal(s.local,day);assert.equal(s.theme,theme);return s;
  }
  const custom='habit_e5cccccc-4444-4555-8666-cccccccccccc';
  async function seed(branch){
   const response=await page.evaluate(async({branch,custom})=>{
    const day=dateKey(new Date()), backup=createBackupPayload();
    const base=['brush-teeth','dinner','floss','winddown'];
    const tieFixture=['tie','tie-phase','hidden-turn','offscreen-turn','protected-bootstrap','protected-keyboard','interleaved-tabs'].includes(branch), cueFixture=['cue','cue-fit'].includes(branch);
    const urgentFixture=['urgent-fit','urgent-tie'].includes(branch);
    const use=tieFixture?['brush-teeth']:branch==='preference'?['winddown']:branch==='dinner'?['dinner']:cueFixture?['breakfast','floss']:urgentFixture?['learn','meditate']:base;
    for(const r of backup.habitCatalog.status){const active=use.includes(r.habitId);r.changes=active===r.initialActive?[]:[{date:day,active}];}
    backup.order=ALL_HABITS.map(h=>h.id);
    backup.customHabits={dinner:{params:{targetTime:'20:08'}},sleep:{params:{targetTime:'22:07'}}};
    if(tieFixture||branch==='cue-fit'){
     backup.habitCatalog.customDefinitions.push({id:custom,cat:'hygiene',icon:'⭐',text:'Equal custom habit',note:'',activeFrom:day,days:[0,1,2,3,4,5,6],measurement:'check'});
     backup.order.push(custom);
     const p={...ALL_HABITS.find(h=>h.id==='brush-teeth').recommendationPolicy,included:true,setting:'indoor',preference:{mode:'around',minute:551}};
     backup.recommendationConfig={schemaVersion:1,settings:tieFixture?['brush-teeth',custom].map(habitId=>({habitId,policy:p,history:[]})):[{habitId:custom,policy:{...p,afterAny:['breakfast']},history:[]}]};
    } else if(urgentFixture) {
     backup.recommendationConfig={schemaVersion:1,settings:use.map(habitId=>{
      const p=ALL_HABITS.find(h=>h.id===habitId).recommendationPolicy;
      const clock=branch==='urgent-tie'&&habitId==='meditate'?556:571;
      return {habitId,policy:{...p,preference:{mode:'any'},constraints:{daylight:false,finishBy:{clock}}},history:[]};
     })};
    } else if(branch==='explicit-off'){
     const p={...ALL_HABITS.find(h=>h.id==='brush-teeth').recommendationPolicy,included:false};
     backup.recommendationConfig={schemaVersion:1,settings:[{habitId:'brush-teeth',policy:p,history:[]}]};
    }
    await importBackupFile(new File([JSON.stringify(backup)],'disposable-next-up.json',{type:'application/json'}));
    return {message:document.getElementById('toast').textContent,ids:HABITS.map(h=>h.id),expected:[...use,...(tieFixture||branch==='cue-fit'?[custom]:[])]};
   },{branch,custom});
   assert.match(response.message,/Backup imported/);
   assert.deepEqual([...response.ids].sort(),[...response.expected].sort());
   await load(true); await home(); await paint();
  }
  await load(); await page.click('#onboardingSkip'); await home();
  await seed(scenario);
  if(scenario==='brush-default'){
   await check('active inherited Brush teeth is included and wins a relevant morning',async()=>{
    const a=await reloadAt('2026-12-18','07:15'); result.initial=a;
    assert.equal(a.habits.find(h=>h.id==='brush-teeth').policy.included,true);
    assert.equal(a.id,'brush-teeth');
   });
  }
  if(scenario==='explicit-off'||scenario==='preference'){
   await check('before a soft preference, early-only candidates do not fill the card',async()=>{
    const a=await state();result.initial=a;
    assert.equal(a.habits.find(h=>h.id==='winddown').fit.eligible,true,'not a hard cutoff');
    if(scenario==='explicit-off')assert.equal(a.habits.find(h=>h.id==='brush-teeth').policy.included,false);
    assert.equal(a.id,'');assert.equal(a.title,'Nothing stands out right now.');
   });
  }
  if(scenario==='cue'){
   await check('a real fresh linked completion can bring Floss forward',async()=>{
    await page.$eval('#habitList .habit[data-id="breakfast"]',n=>n.click());
    await page.waitForFunction(()=>document.getElementById('nextWaveAction').dataset.habitId==='floss');
    assert.match((await state()).eye,/An easy next step/i);
   });
  }
  if(scenario==='dinner'){
   await check('visible preferred time and true deadline work without hidden Dinner opening',async()=>{
    const early=await state(); result.initial=early;
    const dinner=early.habits.find(h=>h.id==='dinner');
    assert.equal(dinner.fit.eligible,true,'no hidden earliest start in the inherited policy');
    assert.equal(early.id,'','early ordinary recommendations are deferred');
    assert.equal(dinner.context.duration,undefined,'a legacy clock deadline does not create a meal duration');
    for(const [time,id,eyebrow] of [['17:52','',null],['17:53','dinner','Ideal now'],['19:23','dinner','Still fits today'],['19:53','dinner','Window closing'],['20:07','dinner','Window closing'],['20:08','',null]]){
     await page.evaluate(time=>{window.reviewClock=new Date(`2026-12-18T${time}:00`).getTime();renderNextWave(new Date());},time);
     const current=await state(); assert.equal(current.id,id,time);
     if(eyebrow)assert.equal(current.eye,eyebrow,time);
    }
   });
  }
  if(scenario==='tie'){
   const first=await state(); result.initial=first;
   await check('equal effective fit and origin-neutral fair turns, stable on repeats/reload',async()=>{
    assert.equal(first.habits.length,2);
    assert.deepEqual(first.habits[0].context,first.habits[1].context);
    assert.deepEqual(first.habits[0].fit,first.habits[1].fit);
    assert.ok(['brush-teeth',custom].includes(first.id));
    await page.evaluate(()=>{for(let i=0;i<5;i++)renderNextWave(new Date());});
    assert.equal((await state()).id,first.id);
    assert.equal((await reloadAt('2026-12-18')).id,first.id);
    const second=await reloadAt('2026-12-19');result.nextDay=second;
    assert.equal(second.id,first.id===custom?'brush-teeth':custom,'the other exact peer must get a turn, regardless of origin');
    assert.equal((await reloadAt('2026-12-19')).id,second.id);
    assert.equal((await reloadAt('2026-12-20')).id,first.id);
   });
  }
  if(scenario==='tie-phase'){
   await check('identical peers keep the same turn across a shared timing phase transition',async()=>{
    const first=await state(), initial=await turns();
    assert.equal(first.eye,'Ideal now'); assert.equal(initial.id,first.id);
    await page.evaluate(()=>{window.reviewClock=new Date('2026-12-18T09:26:00').getTime();renderNextWave(new Date());});
    await paint(); const after=await state();
    assert.equal(after.eye,'Still fits today'); assert.equal(after.id,first.id);
    assert.deepEqual((await turns()).turns,initial.turns);
    assert.equal((await reloadAt('2026-12-18','09:26')).id,first.id);
   });
  }
  if(scenario==='protected-bootstrap'||scenario==='protected-keyboard'){
   const previous={version:1,day:'2026-12-17',id:'brush-teeth',cohort:'',turns:[['brush-teeth',1]]};
   const stored=await page.evaluate(previous=>{
    const key='wavelength_next_up_shown_v1';
    // Emulate an upgraded tracker with tied habits and present (noncanonical) ledger bytes.
    localStorage.removeItem('favorable_onboarding_complete_v1');
    // Preserve the pending-permission stress case with explicit app opt-in.
    localStorage.setItem('favorable_local_conditions_v1','on');
    localStorage.removeItem('wavelength_loc');
    localStorage.setItem(key,JSON.stringify(previous,null,2));
    sessionStorage.setItem('qa-next-up-protected','1');
    return localStorage.getItem(key);
   },previous);
   await load(true); await home(); await paint();
   await page.waitForFunction(()=>window.bootPermissionChecked===true);
   const read=()=>page.evaluate(()=>({raw:localStorage.getItem('wavelength_next_up_shown_v1'),writes:window.rotationWrites}));
   const first=await state(); result.initial=first;
   assert.equal(first.theme,theme);
   assert.equal(first.habits.length,2);
   assert.deepEqual(first.habits[0].fit,first.habits[1].fit);
   assert.equal(first.id,custom,'read-only boot still selects the least recently shown tied peer');
   await check('protected boot paints an exact tie without advancing or rewriting its ledger',async()=>{
    result.beforePermission=await read();
    assert.deepEqual(result.beforePermission,{raw:stored,writes:[]});
   });
   await check('late boot permission and lifecycle rerenders cannot save a protected exposure',async()=>{
    await page.evaluate(async()=>{
     window.dispatchEvent(new Event('pageshow'));
     document.dispatchEvent(new Event('visibilitychange'));
     window.finishBootPermission();
     await rhythmWeatherRefreshPromise;
    });
    await paint();
    result.afterPermission=await read();
    assert.deepEqual(result.afterPermission,{raw:stored,writes:[]});
   });
   if(scenario==='protected-keyboard')await check('first trusted Tab saves the already visible card without a rerender or navigation',async()=>{
    const before=await page.evaluate(()=>{
     window.rotationRenders=0;
     const render=renderNextWave;
     renderNextWave=(...args)=>{window.rotationRenders++;return render(...args);};
     window.rotationKeys=[];
     document.addEventListener('keydown',e=>window.rotationKeys.push({key:e.key,trusted:e.isTrusted}),true);
     const title=document.getElementById('nextWaveTitle').getBoundingClientRect();
     return {visible:document.visibilityState,home:!document.getElementById('homeView').hidden,
      inViewport:title.top>=0&&title.bottom<=innerHeight,focus:document.activeElement.tagName};
    });
    assert.deepEqual(before,{visible:'visible',home:true,inViewport:true,focus:'BODY'});
    await page.evaluate(()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true})));
    await paint();
    assert.deepEqual(await read(),{raw:stored,writes:[]},'synthetic keyboard input must not unlock boot');
    await page.keyboard.press('Tab');
    await paint();
    const focus=await page.evaluate(()=>({home:!document.getElementById('homeView').hidden,tag:document.activeElement.tagName,
     renders:window.rotationRenders,keys:window.rotationKeys}));
    result.focus=focus;
    assert.equal(focus.home,true);assert.notEqual(focus.tag,'BODY');assert.equal(focus.renders,0);
    assert.deepEqual(focus.keys,[{key:'Tab',trusted:false},{key:'Tab',trusted:true}]);
    const after=await read(); result.afterKeyboard=after;
    assert.deepEqual(await turns(),{
     version:1,day:'2026-12-18',id:custom,cohort:JSON.stringify([custom,'brush-teeth'].sort()),turns:[['brush-teeth',1],[custom,2]],
    },'first trusted Tab must persist the visible fair turn');
    assert.deepEqual(after.writes,[['set',after.raw]]);
   });
   if(scenario==='protected-bootstrap')await check('real dock navigation resumes fair turn persistence in the same legacy session',async()=>{
    await page.click('#navSettings');
    await page.waitForSelector('#settingsView',{visible:true}); await paint();
    const away=await read();
    await page.click('#navHome'); await home(); await paint();
    const after=await read(); result.afterNavigation=after;
    assert.equal((await state()).id,custom);
    assert.deepEqual(await turns(),{
     version:1,day:'2026-12-18',id:custom,cohort:JSON.stringify([custom,'brush-teeth'].sort()),turns:[['brush-teeth',1],[custom,2]],
    });
    assert.deepEqual(after.writes.slice(away.writes.length),[['set',after.raw]],'only the exposed Home card advances the turn');
   });
  }
  if(scenario==='interleaved-tabs'){
   // Separate windows keep both same-origin documents visible while their
   // real intersection deliveries are held to establish a deterministic order.
   const other=await cx.newPage({type:'window'});
   await configure(other); await load(false,other);
   await other.waitForSelector('#nextWaveCard',{visible:true});
   for(const tab of [page,other])await tab.evaluate(()=>{
    window.rotationDeliveries=[];
    const Observer=window.IntersectionObserver;
    window.IntersectionObserver=class extends Observer{
     constructor(callback,options){
      super((entries,observer)=>{
       if(entries.some(e=>e.target.id==='nextWaveTitle'&&e.isIntersecting&&e.intersectionRatio>0)){
        window.rotationDeliveries.push(()=>callback(entries,observer));
       }else callback(entries,observer);
      },options);
     }
    };
   });
   const key='wavelength_next_up_shown_v1';
   const previous={version:1,day:'2026-12-17',id:custom,cohort:'',turns:[]};
   await page.evaluate(({key,previous})=>localStorage.setItem(key,JSON.stringify(previous)),{key,previous});
   const arm=(tab,id)=>tab.evaluate(id=>{
    HABITS=HABITS.filter(h=>h.id===id);
    renderNextWave(new Date());
    return {id:document.getElementById('nextWaveAction').dataset.habitId,theme:document.documentElement.dataset.theme,
     visible:document.visibilityState};
   },id);
   const pending=tab=>tab.waitForFunction(()=>window.rotationDeliveries.length===1);
   const release=tab=>tab.evaluate(()=>{window.rotationDeliveries.shift()();});
   const a=custom,b='brush-teeth';
   await check('two tabs arm visible cards before either callback, then preserve both first turns',async()=>{
    assert.deepEqual(await arm(page,a),{id:a,theme,visible:'visible'});
    assert.deepEqual(await arm(other,b),{id:b,theme,visible:'visible'});
    await pending(page); await pending(other);
    assert.deepEqual(await turns(),previous,'neither native intersection has been delivered yet');
    await release(page);
    result.afterFirst=await other.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);
    assert.deepEqual(result.afterFirst,{version:1,day:'2026-12-18',id:a,cohort:'',turns:[[a,1]]});
    await release(other);
    result.afterSecond=await turns();
    assert.deepEqual(result.afterSecond,{version:1,day:'2026-12-18',id:b,cohort:'',turns:[[a,1],[b,2]]},
     'the second callback must not erase the first tab’s previously persisted turn');
    assert.deepEqual(await turns(),result.afterSecond);
   });
   await check('a repeat render of the same exposed card in the first tab does not spend another turn',async()=>{
    const before=await turns(); assert.equal(before.id,b);
    assert.deepEqual(await arm(page,a),{id:a,theme,visible:'visible'});
    await pending(page); await release(page);
    result.afterRepeat=await turns();
    assert.deepEqual(result.afterRepeat,{version:1,day:'2026-12-18',id:a,cohort:'',turns:before.turns},
     'the same per-tab held state must not spend another turn');
   });
  }
  if(scenario==='hidden-turn'){
   await check('Categories dock exit to Settings does not consume an unseen turn',async()=>{
    const first=await state(), initial=await turns();
    assert.equal(initial.id,first.id);
    await page.click('#homeManageBtn');
    await page.click('#manageCategoriesBtn');
    await page.waitForSelector('#categoriesHeading',{visible:true});
    await page.evaluate(()=>{window.reviewClock=new Date('2026-12-19T09:11:00').getTime();});
    await page.click('#navSettings');
    await page.waitForSelector('#settingsView',{visible:true}); await paint();
    assert.deepEqual(await turns(),initial);
    await page.click('#navHome'); await home(); await paint();
    const next=await state();assert.notEqual(next.id,first.id);
    assert.equal((await turns()).id,next.id);
   });
  }
  if(scenario==='offscreen-turn'){
   await check('a refreshed but offscreen Home card counts only after scrolling into view',async()=>{
    const first=await state(), initial=await turns();
    assert.equal(initial.id,first.id);
    await page.setViewport({width:390,height:400,isMobile:true,hasTouch:true});
    await page.evaluate(()=>window.scrollTo(0, document.scrollingElement.scrollHeight));
    await page.waitForFunction(()=>document.getElementById('nextWaveTitle').getBoundingClientRect().bottom<=0);
    await page.evaluate(()=>{window.reviewClock=new Date('2026-12-19T09:11:00').getTime();renderNextWave(new Date());});
    await paint(); const offscreen=await state();assert.notEqual(offscreen.id,first.id);
    assert.deepEqual(await turns(),initial);
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.waitForFunction(id=>JSON.parse(localStorage.getItem('wavelength_next_up_shown_v1'))?.id===id,{},offscreen.id);
    assert.equal((await turns()).day,'2026-12-19');
   });
  }
  if(scenario==='urgent-tie'){
   await check('equal urgent latest-start cutoffs rotate even with different finish-by times',async()=>{
    await page.evaluate(()=>{
     localStorage.setItem('wavelength_next_up_shown_v1',JSON.stringify({version:1,day:'2026-12-17',id:'learn',cohort:'',turns:[['learn',1]]}));
     renderNextWave(new Date());
    });
    await paint(); const current=await state(); result.competition=current;
    assert.deepEqual(current.habits.map(h=>h.fit.phase),['urgent','urgent']);
    assert.deepEqual(current.habits.map(h=>h.context.end-h.context.duration),[551,551]);
    assert.equal(current.id,'meditate');
   });
  }
  if(scenario==='urgent-fit'||scenario==='cue-fit'){
   const cue=scenario==='cue-fit', expected=cue?custom:'learn';
   await check(cue?'stronger timing wins when both habits share a fresh cue':'earlier full-fit cutoff wins even if recently shown',async()=>{
    await page.evaluate(id=>localStorage.setItem('wavelength_next_up_shown_v1',JSON.stringify({version:1,day:'2026-12-17',id,cohort:'',turns:[[id,1]]})),expected);
    if(cue)await page.$eval('#habitList .habit[data-id="breakfast"]',n=>n.click());
    else await page.evaluate(()=>renderNextWave(new Date()));
    await paint(); const actual=await state();result.competition=actual;
    assert.equal(actual.eye,cue?'An easy next step':'Window closing');
    if(!cue)assert.deepEqual(actual.habits.map(h=>h.fit.phase),['urgent','urgent']);
    assert.equal(actual.id,expected);
   });
  }
  if(scenario==='urgent-fit'){
   await check('the live card respects sunset even without a planned duration',async()=>{
    const reads=await page.evaluate(()=>{
     const daylightCheck={id:'daylight-check',cat:'movement',icon:'☀️',text:'Daylight check',measurement:'check',
      context:{transparent:true,recommend:true,start:0,end:1080,urgencyStart:1065,setting:'outdoor',daylight:'required',authoredDuration:true}};
     const indoorTen={id:'indoor-ten',cat:'movement',icon:'•',text:'Indoor ten',measurement:'check',
      context:{transparent:true,recommend:true,start:0,end:1085,urgencyStart:1065,setting:'indoor',duration:10,authoredDuration:true}};
     HABITS=[indoorTen,daylightCheck];
     const at=(time, weather)=>{
      window.reviewClock=new Date(`2026-12-18T${time}:00`).getTime();
      const now=new Date();
      if(weather)rhythmWeatherData={...weather,sunset:'5:52 PM',weatherObservedAt:now.getTime()};
      const fits=HABITS.map(h=>getHabitRecommendationFit(h,now,rhythmWeatherData));
      renderNextWave(now);
      return {id:document.getElementById('nextWaveAction').dataset.habitId,phases:fits.map(f=>f.phase)};
     };
     return [at('17:48',{sunrise:'6:00 AM'}),at('17:52'),at('17:48',{isDay:true}),at('17:52'),at('17:53')];
    });
    result.sunset=reads;
    const before={id:'daylight-check',phases:['urgent','urgent']}, after={id:'indoor-ten',phases:['urgent','unavailable']};
    assert.deepEqual(reads,[before,after,before,after,after]);
   });
  }
  assert.deepEqual(result.errors,[]); assert.ok(result.checks.length);
 } catch(e){result.error=e.stack;}
 finally{await cx.close();}
}
(async()=>{
 let browser;
 try {
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const executablePath=process.env.WAVELENGTH_BROWSER||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const userDataDir=process.env.NEXT_UP_PROFILE;
  const args=['--disable-gpu', ...(process.platform==='linux'?['--no-sandbox']:[])];
  browser=await puppeteer.launch({executablePath,userDataDir,headless:true,pipe:true,timeout:60000,protocolTimeout:30000,args});
  for(const theme of ['light','dark'])for(const scenario of runScenarios)await suite(browser,`http://127.0.0.1:${server.address().port}${projectPath}`,theme,scenario);
 } finally {
  if(browser)await browser.close();
  await new Promise(r=>server.close(r));
  if(process.env.NEXT_UP_RECEIPT)fs.writeFileSync(process.env.NEXT_UP_RECEIPT,JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({source:receipt.source,runs:receipt.runs.map(r=>({theme:r.theme,scenario:r.scenario,error:r.error,checks:r.checks}))},null,2));
 }
 assert.equal(receipt.runs.length,2*runScenarios.length); assert.ok(receipt.runs.every(r=>!r.error&&r.checks.length&&r.checks.every(c=>c.passed)));
})().catch(e=>{console.error(e);process.exitCode=1;});

const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {createServer} = require('node:http');
const {join} = require('node:path');
const {launch} = require('puppeteer-core');
const html = readFileSync(join(__dirname,'../../index.html'));
(async () => {
 const server=createServer((req,res)=>req.url==='/'?res.writeHead(200,{'Content-Type':'text/html'}).end(html):res.writeHead(204).end());
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser, failures=0;
 try {
  browser=await launch({executablePath:process.env.FAVORABLE_BROWSER,headless:true,pipe:true,args:['--no-sandbox']});
  for (const theme of ['light','dark']) for (const width of [320,390,900]) {
   const ctx=await browser.createBrowserContext();
   try {
    const p=await ctx.newPage(); await p.setViewport({width,height:844});
    const errors=[]; p.on('pageerror',e=>errors.push(e.message));
    await p.evaluateOnNewDocument(theme=>{localStorage.setItem('wavelength_theme',theme);navigator.serviceWorker.register=async()=>{};},theme);
    const reply=await p.goto(`http://127.0.0.1:${server.address().port}/`,{waitUntil:'domcontentloaded'}); assert.deepEqual(await reply.buffer(),html);
    if(await p.$('#onboardingSkip')) await p.click('#onboardingSkip');
    await p.waitForFunction(()=>document.documentElement.dataset.favorableBoot==='tracker');
    async function check(name,fn){try{await fn(); console.log('PASS',theme,width,name);}catch(e){failures++;console.error('FAIL',theme,width,name,e.message);}}
    await check('header week shares the ISO week oracle and fits',async()=>{
      const offsets=await p.evaluate(()=>{updateDateDisplay(new Date(2027,0,1,12));const h=document.querySelector('header #headerWeek');const r=h?.getBoundingClientRect();const date=document.getElementById('dateDay').getBoundingClientRect();const logo=document.querySelector('header .logo-area').getBoundingClientRect();return [h?.textContent,document.querySelector('#dateLabel').textContent,Boolean(r&&r.width>0&&r.right<=innerWidth&&date.left>=logo.right-1)];});
      assert.deepEqual(offsets,['Week 53 · 2026','Week 53 · 2026',true]);
    });
    await p.click('#homeManageBtn'); await p.click('#manageCategoriesBtn');
    await p.waitForSelector('#categoriesView',{visible:true});
    await check('Routines explanation has breathing room',async()=>{
      const gap=await p.evaluate(()=>{const v=document.querySelector('#categoriesView');const a=[...v.querySelectorAll('p')].find(n=>n.textContent.startsWith('Group habits you like'));return document.querySelector('#categoriesList').firstElementChild.getBoundingClientRect().top-a.getBoundingClientRect().bottom;});
      assert.ok(gap>=16,`only ${gap}px between explanation and first routine`);
    });
    await p.click('#navSettings'); await p.waitForSelector('#settingsView',{visible:true});
    await check('group order and one expandable editor at a time',async()=>{
      const groups=await p.$$eval('#settingsView [data-settings-group] > h2',rows=>rows.map(n=>n.textContent));
      assert.deepEqual(groups,['Your routine','Habits','Personalization','Your data']);
      const stored=()=>p.evaluate(()=>JSON.stringify(Object.entries(localStorage).sort())); const before=await stored();
      assert.equal(await p.$$eval('#settingsView details[open]',n=>n.length),0);
      assert.equal(await p.$eval('#nativeNotificationCard',e=>e.hidden),true,'reminder is native-only');
      await p.click('#settingsSchedule > summary'); await p.waitForSelector('#dailyWakeTime',{visible:true});
      await p.click('#settingsAppearance > summary'); await p.waitForSelector('[data-theme-option="system"]',{visible:true});
      assert.equal(await p.$eval('#settingsSchedule',e=>e.open),false); assert.equal(await stored(),before);
      assert.ok(await p.$eval('#settingsAppearance > summary',e=>e.getBoundingClientRect().height>=44));
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.equal(await p.$eval('#settingsBuild',e=>e.hidden),true,'web does not claim an installed iOS build');
      await p.click('#settingsBackup > summary');
      assert.equal(await p.$eval('#importBtn',e=>e.textContent),'Review a backup');
      assert.ok(await p.$$eval('#settingsBackup button',es=>es.every(e=>e.getBoundingClientRect().height>=44)));
      assert.equal(await stored(),before);
      await p.click('#settingsBackup > summary');
      if (process.env.WAVELENGTH_SHOT_DIR && width===390) {
        await p.evaluate(()=>scrollTo(0,0));
        await p.screenshot({path:join(process.env.WAVELENGTH_SHOT_DIR,`settings-${theme}.png`)});
      }
    });
    await check('Settings shortcuts return to Settings',async()=>{
      await p.click('#settingsManageHabits'); await p.waitForSelector('#manageCategoryView',{visible:true});
      assert.equal(await p.$eval('#manageCategoryView h1',e=>e.textContent),'Manage habits');
      assert.equal(await p.$eval('#categoryOptionsBtn',e=>e.hidden),true,'the All routines list has no single-routine options');
      await p.goBack(); await p.waitForSelector('#settingsView',{visible:true});
      assert.equal(await p.evaluate(()=>document.activeElement.id),'settingsManageHabits');
      await p.click('#settingsRoutines'); await p.waitForSelector('#categoriesView',{visible:true});
      await p.goBack(); await p.waitForSelector('#settingsView',{visible:true});
      assert.equal(await p.evaluate(()=>document.activeElement.id),'settingsRoutines');
    });
    if (width===390) await check('iOS Settings uses installed version and keeps reminder separate',async()=>{
      const native=await ctx.newPage();
      try {
        await native.evaluateOnNewDocument(()=>{
          navigator.serviceWorker.register=async()=>{};
          window.WavelengthNative={isNative:true,getInstalledVersion:async()=>({version:'3.7',build:'204'}),notifications:{
            getPending:async()=>({notifications:[]}),addActionListener:()=>{},
            requestPermissions:async()=>{throw new Error('Opening Settings must not prompt');},
          }};
        });
        await native.goto(`http://127.0.0.1:${server.address().port}/`,{waitUntil:'domcontentloaded'});
        await native.click('#navSettings');
        await native.waitForSelector('#settingsBuild',{visible:true});
        assert.equal(await native.$eval('#settingsBuild',n=>n.textContent),'Version 3.7 (204)');
        await native.click('#nativeNotificationCard > summary');
        await native.waitForSelector('#nextWaveNotificationTime',{visible:true});
        assert.equal(await native.$eval('#nextWaveNotificationsEnabled',n=>n.checked),false);
        assert.equal(await native.$eval('#settingsSchedule',n=>n.open),false);
      } finally {await native.close();}
    });
    assert.deepEqual(errors,[]);
   } finally {await ctx.close();}
  }
 } finally { await browser?.close(); server.close(); }
 process.exitCode=Number(failures>0);
})().catch(e=>{console.error(e);process.exitCode=1;});

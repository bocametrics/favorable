'use strict';
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {createServer} = require('node:http');
const {launch} = require('puppeteer-core');
const shell = readFileSync(require('node:path').resolve(__dirname,'../../index.html'));
const server = createServer((req,res)=>{if(req.url==='/'){res.setHeader('Content-Type','text/html');res.end(shell);}else{res.statusCode=404;res.end();}});
(async()=>{
  let browser;
  const failures=[];
  async function test(label,fn){try{await fn();console.log('PASS',label);}catch(e){console.error('FAIL',label,e.message);failures.push(label);}}
  try {
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    browser=await launch({executablePath:process.env.FAVORABLE_BROWSER,headless:true,pipe:true,defaultViewport:{width:375,height:800}});
    const page=await browser.newPage(), errors=[];
    page.on('pageerror',e=>errors.push(String(e)));
    page.on('dialog',dialog=>dialog.accept());
    const origin=`http://127.0.0.1:${server.address().port}`;
    await page.setRequestInterception(true);
    page.on('request',r=>r.url().startsWith(origin+'/')?r.continue():r.abort());
    await page.goto(origin);
    await page.evaluate(()=>{localStorage.setItem(THEME_STORAGE_KEY,'dark');});
    await page.reload();
    page.setDefaultTimeout(6000);
    async function editor(id){await page.evaluate(id=>openHabitEditorPage(id),id);await page.waitForSelector('#habitEditorView .eh-text',{visible:true});}
    await test('built-in rename persists under the same ID; reset restores the original name',async()=>{
      await editor('beach');
      const original = await page.$eval('.eh-text',n=>n.value);
      assert.equal(await page.$eval('.eh-text',n=>n.readOnly||n.disabled),false,'built-in name can be edited');
      await page.$eval('.eh-text',n=>{n.value='Walk the dog';n.dispatchEvent(new Event('input',{bubbles:true}));});
      await page.click('#habitEditorSave');
      await page.waitForFunction(()=>document.querySelector('#habitEditorView').hidden);
      await page.reload();
      await editor('beach');
      assert.equal(await page.$eval('.eh-text',n=>n.value),'Walk the dog');
      assert.equal(await page.evaluate(()=>ALL_HABITS.find(h=>h.id==='beach').text),'Walk the dog');
      const resetAction=await page.evaluateHandle(()=>[...document.querySelectorAll('#habitEditorView button')].find(b=>/reset.*defaults/i.test(b.textContent)));
      await resetAction.asElement().click();
      await page.waitForFunction(original=>document.querySelector('#habitEditorView .eh-text')?.value===original,{},original);
      await page.reload();
      await editor('beach');
      assert.equal(await page.$eval('.eh-text',n=>n.value),original);
    });
    await test('Outdoor walk displays a fixed setting without a disabled control',async()=>{
      await editor('beach');
      const row=await page.$('details[data-editor-disclosure="setting"]');
      await row.$eval('summary',n=>{if(!n.parentElement.open)n.click();});
      assert.match(await row.evaluate(n=>n.innerText),/outdoor/i);
      assert.equal(await row.$eval('div',n=>!!n.querySelector('select.eh-setting:disabled')),false,'no disabled setting dropdown');
    });
    await test('Wake offers an actionable Daily schedule link; no dead suggestion switch',async()=>{
      await editor('wake');
      assert.equal(await page.$('#habitEditorView .eh-next-wave-enabled:disabled'),null,'no dead Next Up switch');
      const preferred=await page.$('details[data-editor-disclosure="preferred"]');
      if(preferred) await preferred.$eval('summary',n=>{if(!n.parentElement.open)n.click();});
      const action=await page.evaluateHandle(()=>[...document.querySelectorAll('#habitEditorView button, #habitEditorView a')].find(n=>/edit in daily schedule/i.test(n.textContent)));
      assert.ok(action.asElement(),'Daily schedule has an actionable link');
      await action.asElement().click();
      await page.waitForSelector('#habitAnchorsHeading',{visible:true});
    });
    await test('Brush teeth can also be renamed without changing its suggestion rule',async()=>{
      // Activate the optional shipped habit through its real library action.
      await page.evaluate(()=>openAddHabitPage('hygiene','home'));
      await page.click('[data-library-habit="brush-teeth"]');
      await page.click('#confirmLibraryHabit');
      await page.waitForFunction(()=>HABITS.some(h=>h.id==='brush-teeth'));
      await editor('brush-teeth');
      assert.equal(await page.$eval('.eh-text',n=>n.readOnly||n.disabled),false,'Brush teeth is not an exception to editable display names');
      assert.equal(await page.$eval('.eh-next-wave-enabled',n=>n.checked),true);
      const before = await page.evaluate(()=>JSON.stringify(ALL_HABITS.find(h=>h.id==='brush-teeth').recommendationPolicy));
      await page.$eval('.eh-text',n=>{n.value='Brush my teeth';n.dispatchEvent(new Event('input',{bubbles:true}));});
      await page.click('#habitEditorSave');
      await page.waitForFunction(()=>document.querySelector('#habitEditorView').hidden);
      await page.reload();
      await editor('brush-teeth');
      const after = await page.evaluate(()=>{const h=ALL_HABITS.find(h=>h.id==='brush-teeth');return [h.text,JSON.stringify(h.recommendationPolicy)];});
      assert.deepEqual(after,['Brush my teeth',before]);
    });
    await test('no runtime errors',()=>assert.deepEqual(errors,[]));
  } finally {if(browser) await browser.close();server.close();}
  assert.deepEqual(failures,[]);
})().catch(e=>{console.error(e);process.exitCode=1;});

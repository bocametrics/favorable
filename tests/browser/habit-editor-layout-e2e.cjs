'use strict';
const assert = require('node:assert/strict');
const {launch} = require('puppeteer-core');
const {createServer} = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const shell = fs.readFileSync(path.resolve(__dirname,'../../index.html'));
const server = createServer((req, res) => {
  if (req.url === '/') { res.setHeader('Content-Type','text/html'); res.end(shell); }
  else { res.statusCode = 404; res.end(); }
});
(async () => {
  let browser;
  const failures = [];
  const test = async (label, f) => { try { await f(); console.log('PASS', label); } catch (e) { failures.push(label); console.error('FAIL', label, e.message); } };
  try {
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    assert.ok(process.env.FAVORABLE_BROWSER, 'provide FAVORABLE_BROWSER');
    browser = await launch({executablePath:process.env.FAVORABLE_BROWSER,headless:true,pipe:true,args:['--no-sandbox'],defaultViewport:{width:320,height:760}});
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.setRequestInterception(true);
    const origin = `http://127.0.0.1:${server.address().port}`;
    page.on('request', req => req.url().startsWith(origin+'/') ? req.continue() : req.abort());
    await page.goto(origin);
    const heading = () => page.$eval('#habitEditorHeading', n => n.textContent.trim());
    const save = () => page.$eval('#habitEditorSave', n => n.textContent.trim());
    const sections = () => page.$$eval('#habitEditorView [data-editor-section]', ns => ns.map(n => n.dataset.editorSection));
    const getRows = () => page.$$eval('#habitEditorView details[data-editor-disclosure]', ns => ns.map(n => [n.dataset.editorDisclosure,n.open,n.querySelector('summary').innerText]));
    for (const theme of ['light','dark']) {
      await page.evaluate(theme => { localStorage.clear(); localStorage.setItem(THEME_STORAGE_KEY,theme); }, theme);
      await page.reload();
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme),theme);
      await page.evaluate(() => openNewHabitEditorPage('mind','home'));
      await page.waitForSelector('#habitEditorView .eh-text',{visible:true});
      await test(`${theme}: shared mobile layout and blank/create actions`, async () => {
        assert.equal(await heading(),'New habit');
        assert.equal(await save(),'Add habit');
        assert.deepEqual(await sections(),['identity','tracking','schedule','next-up']);
      });
      await test(`${theme}: optional rows are independently openable with visible summaries and do not write`, async () => {
        const before = await page.evaluate(() => JSON.stringify(localStorage));
        const rows = await getRows();
        assert.deepEqual(rows.map(([name])=>name),['category','description','duration','repeat','preferred','finish-by','setting','cue','related']);
        assert.ok(rows.every(([,open,summary])=>!open && summary.trim()));
        for (const key of ['repeat','cue']) await page.click(`details[data-editor-disclosure="${key}"] > summary`);
        assert.deepEqual((await getRows()).filter(([,open])=>open).map(([k])=>k),['repeat','cue']);
        assert.equal(await page.evaluate(() => JSON.stringify(localStorage)),before);
        for (const width of [320,375,390,430]) {
          await page.setViewport({width,height:760});
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true,`${width}px horizontal overflow`);
        }
        for (const key of ['repeat','cue']) await page.click(`details[data-editor-disclosure="${key}"] > summary`);
      });
      await test(`${theme}: a basic habit saves without opening optional rows`, async () => {
        assert.ok((await getRows()).every(([,open])=>!open));
        const name = `Layout ${theme} tracer`;
        await page.type('.eh-text',name);
        await page.waitForFunction(() => !document.querySelector('#habitEditorSave').disabled);
        await page.click('#habitEditorSave');
        await page.waitForFunction(() => document.querySelector('#habitEditorView').hidden);
        const id = await page.evaluate(name => ALL_HABITS.find(h => h.text === name)?.id,name);
        assert.ok(id,'created habit exists');
        await page.reload();
        await page.evaluate(id => openHabitEditorPage(id),id);
        await page.waitForSelector('#habitEditorView .eh-text',{visible:true});
        assert.equal(await page.$eval('.eh-text',n=>n.value),name);
      });
      await page.evaluate(() => openHabitEditorPage('beach'));
      await page.waitForSelector('#habitEditorView .eh-text',{visible:true});
      await test(`${theme}: built-in Edit reuses sections and existing locks`, async () => {
        assert.equal(await heading(),'Edit habit');
        assert.equal(await save(),'Save changes');
        assert.deepEqual(await sections(),['identity','tracking','schedule','next-up']);
        assert.equal(await page.$('select.eh-setting'),null);
        assert.equal(await page.$eval('.eh-setting-value',n=>n.textContent),'Outdoor');
        assert.equal(await page.$eval('.eh-text',n=>n.disabled||n.readOnly),false);
      });
    }
    await test('no page errors', () => assert.deepEqual(errors,[]));
  } finally {
    if(browser) await browser.close();
    server.close();
  }
  assert.deepEqual(failures,[]);
})().catch(e=>{console.error(e);process.exitCode=1;});

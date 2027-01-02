const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { launch } = require('puppeteer-core');
const html = readFileSync(path.join(__dirname, '../../index.html'));
const server = createServer((req, res) => {
  if (new URL(req.url, 'http://local').pathname === '/favorable/') res.writeHead(200, {'Content-Type':'text/html'}).end(html);
  else res.writeHead(204).end();
});
const mode = process.argv[2] || 'all';
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/favorable/`;
  const browser = await launch({executablePath:process.env.FAVORABLE_BROWSER, headless:true, pipe:true, args:['--no-sandbox']});
  try {
    for (const theme of ['light','dark']) {
      const context = await browser.createBrowserContext();
      try {
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        await page.setViewport({width:390,height:760});
        await page.evaluateOnNewDocument(theme => {
          if (!localStorage.getItem('wavelength_theme')) localStorage.setItem('wavelength_theme', theme);
          navigator.serviceWorker.register = async () => {};
          window.calls = [];
          window.permission = new EventTarget();
          window.permission.state = 'denied';
          Object.defineProperty(navigator.permissions, 'query', {value:async () => {
            calls.push('check');
            if (window.holdPermission) return new Promise(resolve => { window.resolvePermission = resolve; });
            return permission;
          }});
          Object.defineProperty(navigator.geolocation, 'getCurrentPosition', {value:success => {
            calls.push('position'); success({coords:{latitude:12.34,longitude:56.78}});
          }});
          const realFetch = window.fetch;
          window.fetch = (url, options) => {
            if (/^https:\/\//.test(String(url))) {
              calls.push(String(url));
              if (window.holdProviders) return new Promise(resolve => {
                (window.releaseProviders ||= []).push(() => resolve(new Response(JSON.stringify({current:{apparent_temperature:70,us_aqi:20}}))));
                options.signal.addEventListener('abort', () => calls.push('abort'), {once:true});
              });
              return Promise.resolve(new Response(JSON.stringify({current:{apparent_temperature:70,us_aqi:20}})));
            }
            return realFetch(url, options);
          };
        }, theme);
        const providers = () => page.evaluate(() => calls.filter(row => row.startsWith('https://')));
        const refresh = () => page.evaluate(async () => { await renderInsights(); });
        const storage = () => page.evaluate(() => Object.fromEntries(Object.entries(localStorage).sort()));
        const click = async selector => {
          await page.waitForSelector(selector,{visible:true});
          await page.locator(selector).click();
        };
        await page.goto(url);
        await page.waitForFunction(() => document.documentElement.dataset.favorableBoot === 'tracker');
        if (mode !== 'backup') {
          await page.evaluate(() => {
            localStorage.setItem('wavelength_loc',JSON.stringify({lat:12.34,lon:56.78,ts:Date.now()}));
            calls.length = 0;
          });
          await refresh();
          assert.deepEqual(await providers(), [], 'legacy cached coordinates never send without explicit app consent');
          await page.evaluate(() => { permission.state = 'granted'; calls.length = 0; });
          await refresh();
          assert.deepEqual(await providers(), [], 'an OS grant alone is not app consent');
          await click('#navSettings');
    if (!await page.$eval('#starterWeatherSettings', n=>n.open)) await page.click('#starterWeatherSettings > summary');
          await click('#starterWeatherToggle');
          await page.waitForFunction(() => calls.filter(x => x.startsWith('https://')).length === 2);
          await page.evaluate(async () => { await rhythmWeatherRefreshPromise; });
          assert.ok((await providers()).every(url => new URL(url).hostname.endsWith('.open-meteo.com')));
          await page.evaluate(() => { permission.state = 'denied'; permission.dispatchEvent(new Event('change')); calls.length = 0; });
          await refresh();
          assert.deepEqual(await providers(), [], 'revoked OS permission blocks provider calls');
          assert.equal(await page.evaluate(() => rhythmWeatherData?.feel ?? null), null);
          await page.evaluate(() => { permission.state = 'granted'; window.holdProviders = true; void renderInsights(); });
          await page.waitForFunction(() => window.releaseProviders?.length === 2);
          const peer = await context.newPage();
          await peer.setRequestInterception(true);
          peer.on('request', request => request.url().startsWith(url) ? request.continue() : request.abort());
          await peer.goto(url);
          await peer.evaluate(() => localStorage.setItem('favorable_local_conditions_v1','off'));
          await page.waitForFunction(() => calls.filter(x => x === 'abort').length === 2);
          await page.evaluate(async () => { const pending = rhythmWeatherRefreshPromise; releaseProviders.forEach(fn => fn()); await pending; });
          assert.equal(await page.evaluate(() => rhythmWeatherData?.feel ?? null), null, 'an aborted response cannot repopulate readings');
          assert.equal(await page.evaluate(() => document.querySelector('#starterWeatherToggle').textContent), 'Use local conditions');
          for (const native of [false,true]) {
            await page.evaluate(native => {
              calls.length = 0;
              window.holdPermission = true;
              window.resolvePermission = null;
              window.WavelengthNative = native ? {isNative:true,geolocation:{
                checkPermissions:async () => window.resolvePermission ? {location:'granted'} : new Promise(resolve => { window.resolvePermission = resolve; }),
                getCurrentPosition:async () => { calls.push('position'); return {coords:{latitude:12.34,longitude:56.78}}; },
              }} : undefined;
              localStorage.setItem('favorable_local_conditions_v1','on');
              window.pendingConsentLookup = getLocation();
            }, native);
            await page.waitForFunction(() => typeof window.resolvePermission === 'function');
            await peer.evaluate(() => localStorage.setItem('favorable_local_conditions_v1','off'));
            await page.evaluate(async native => {
              window.resolvePermission(native ? {location:'granted'} : permission);
              await window.pendingConsentLookup;
            },native);
            assert.equal(await page.evaluate(() => calls.includes('position')),false,`${native ? 'native' : 'browser'} consent Off during the permission wait must prevent position lookup`);
            assert.deepEqual(await providers(), []);
          }
          await page.evaluate(() => { window.WavelengthNative = undefined; window.holdPermission = false; });
          await peer.close();
          console.log(`${theme}: location consent passed`);
        }
        if (mode !== 'location') {
          await click('#navSettings');
          if (!await page.$eval('#settingsBackup', n=>n.open)) await click('#settingsBackup > summary');
          await page.waitForSelector('#importBtn',{visible:true});
          const payload = await page.evaluate(() => {
            const payload = createBackupPayload();
            payload.state = {...payload.state, done:{[dateKey(new Date())]:{wake:true}}};
            return {...payload, firstName:'Incoming'};
          });
          const select = p => page.evaluate(payload => {
            const input = document.querySelector('#importFile');
            const transfer = new DataTransfer();
            transfer.items.add(new File([JSON.stringify(payload)], 'synthetic.json', {type:'application/json'}));
            input.files = transfer.files;
            input.dispatchEvent(new Event('change',{bubbles:true}));
          }, p);
          const before = await storage();
          await select(payload);
          await page.waitForFunction(() => document.querySelector('#backupRestoreDialog')?.open || localStorage.getItem('wavelength_first_name') === 'Incoming');
          assert.deepEqual(await storage(), before, 'selecting a valid file must not replace current storage');
          const dialog = () => page.evaluate(() => document.querySelector('#backupRestoreDialog').open);
          assert.equal(await dialog(), true);
          assert.match(await page.evaluate(() => document.querySelector('#backupRestoreDialog').textContent), /replac(e|ing).*habit/is);
          assert.equal(await page.evaluate(() => document.activeElement.id), 'backupRestoreCancel');
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
          assert.match(await page.evaluate(() => document.querySelector('#backupRestoreSummary').textContent), /Exported .*active habits?, 1 day with logged activity/);
          if (process.env.WAVELENGTH_SHOT_DIR) await page.screenshot({path:path.join(process.env.WAVELENGTH_SHOT_DIR,`${theme}-backup-preview.png`)});
          await page.evaluate(() => {
            Object.defineProperty(navigator,'canShare',{value:() => true});
            Object.defineProperty(navigator,'share',{value:async ({files}) => { window.exportedBeforeRestore = JSON.parse(await files[0].text()); }});
          });
          await click('#backupRestoreExport');
          await page.waitForFunction(() => window.exportedBeforeRestore);
          await page.waitForFunction(() => document.querySelector('#backupRestoreExportStatus').textContent.includes('Backup shared'));
          assert.notEqual(await page.evaluate(() => window.exportedBeforeRestore.firstName), 'Incoming');
          assert.equal(await dialog(),true);
          await page.keyboard.press('Escape');
          await page.waitForFunction(() => !document.querySelector('#backupRestoreDialog').open && document.activeElement.id === 'importBtn');
          assert.deepEqual(await storage(), before, 'cancel writes nothing');
          assert.equal(await page.evaluate(() => document.activeElement.id),'importBtn');
          {
            const peer = await context.newPage();
            await peer.evaluateOnNewDocument(() => { navigator.serviceWorker.register = async () => {}; });
            await peer.goto(url);
            await peer.locator('.habit-toggle[data-habit-id="affirm"]').click();
            await peer.waitForFunction(() => JSON.parse(localStorage.getItem(STORAGE_KEY)).done[dateKey(new Date())]?.affirm === true);
            await peer.close();
            await page.bringToFront();
            await page.waitForFunction(() => nextUpStorageConflict);
            await page.evaluate(() => { window.exportedBeforeRestore = null; });
            await select(payload);
            await page.waitForFunction(() => document.querySelector('#backupRestoreDialog').open);
            await click('#backupRestoreExport');
            await page.waitForFunction(() => window.exportedBeforeRestore || /reload/i.test(document.querySelector('#backupRestoreExportStatus').textContent));
            const backup = await page.evaluate(() => window.exportedBeforeRestore);
            assert.equal(backup, null, 'a stale pre-restore export must refuse rather than offer an incomplete safety backup');
            assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem(STORAGE_KEY)).done[dateKey(new Date())].affirm), true);
            assert.equal(await page.$eval('#backupRestoreConfirm', el => el.disabled), true, 'a refused safety export requires reloading before replacing');
            await page.reload();
            await click('#navSettings');
            await page.evaluate(() => {
              Object.defineProperty(navigator,'canShare',{value:() => true});
              Object.defineProperty(navigator,'share',{value:async ({files}) => { window.exportedBeforeRestore = JSON.parse(await files[0].text()); }});
            });
            await select(payload);
            await click('#backupRestoreExport');
            await page.waitForFunction(() => window.exportedBeforeRestore);
            assert.equal(await page.evaluate(() => window.exportedBeforeRestore.state.done[dateKey(new Date())].affirm), true, 'retry includes the peer completion');
            assert.equal(await page.evaluate(() => Number.isFinite(window.exportedBeforeRestore.insightHistory.days[dateKey(new Date())].completions.affirm)), true, 'retry includes peer Insights evidence');
            await click('#backupRestoreCancel');
            await page.waitForFunction(() => !document.querySelector('#importBtn').disabled);
          }
          const currentBefore = await storage();
          await select({...payload,order:['invalid']});
          await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('Import failed'));
          assert.equal(await dialog(), false);
          assert.deepEqual(await storage(), currentBefore, 'invalid import writes nothing');
          await select(payload);
          await page.waitForFunction(() => document.querySelector('#backupRestoreDialog').open);
          await page.evaluate(() => localStorage.setItem('wavelength_first_name','Newer destination'));
          await click('#backupRestoreConfirm');
          await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('changed'));
          assert.equal(await page.evaluate(() => localStorage.getItem('wavelength_first_name')), 'Newer destination');
          await select(payload);
          await page.waitForFunction(() => document.querySelector('#backupRestoreDialog').open);
          await click('#backupRestoreConfirm');
          await page.waitForFunction(() => localStorage.getItem('wavelength_first_name') === 'Incoming');
          assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem(STORAGE_KEY)).done[dateKey(new Date())].wake),true);
          assert.equal(await page.evaluate(() => localStorage.getItem(IMPORT_JOURNAL_KEY)),null);
          const legacy = {...payload, version:11, firstName:'Legacy restore'};
          delete legacy.exportedAt;
          delete legacy.recommendationConfig;
          await page.waitForFunction(() => !document.querySelector('#importBtn').disabled);
          await select(legacy);
          await page.waitForFunction(() => document.querySelector('#backupRestoreDialog').open);
          assert.match(await page.evaluate(() => document.querySelector('#backupRestoreSummary').textContent), /Export date unavailable/);
          await click('#backupRestoreConfirm');
          await page.waitForFunction(() => localStorage.getItem('wavelength_first_name') === 'Legacy restore');
          console.log(`${theme}: backup restore passed`);
        }
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server.close());

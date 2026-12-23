import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile, readdir, mkdtemp, rm} from 'node:fs/promises';
import {resolve, join} from 'node:path';
import {tmpdir} from 'node:os';
import {launch} from 'puppeteer-core';
const [candidate, live] = process.argv.slice(2);
assert.ok(candidate && (!live || live === '--live'), 'usage: node scripts/test-favorable-url.mjs <projection> [--live]');
const dirs = new Map([['/wavelength-mobile/',new URL('../',import.meta.url).pathname],['/favorable/',resolve(candidate)]]);
const MIME = {'html':'text/html','js':'text/javascript','webmanifest':'application/manifest+json','png':'image/png','ico':'image/x-icon'};
const allowed = /^(?:index\.html|sw\.js|manifest\.webmanifest|icons\/[a-z0-9.-]+)$/;
let offline = false;
const server = createServer(async (req,res) => {
  if (offline) { req.socket.destroy(); return; }
  const url = new URL(req.url,'http://localhost');
  const folder = [...dirs.keys()].find(prefix => url.pathname.startsWith(prefix));
  const file = folder && (url.pathname.slice(folder.length) || 'index.html');
  if (!file || !allowed.test(file)) {res.writeHead(404).end(); return;}
  try {
    const bytes = await readFile(join(dirs.get(folder),file));
    res.writeHead(200, {'Content-Type':MIME[file.split('.').at(-1)],'Cache-Control':'no-cache'}).end(bytes);
  } catch {res.writeHead(404).end();}
});
if (!live) await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
const origin = live ? 'https://bocametrics.github.io' : `http://127.0.0.1:${server.address().port}`;
const START = {old:'/wavelength-mobile/', newer:'/favorable/'};
const headlessProfile = await mkdtemp(join(tmpdir(),'favorable-url-proof-'));
let browser;
let backup;
try {
  browser = await launch({executablePath:process.env.WAVELENGTH_BROWSER,headless:true,pipe:true,userDataDir:headlessProfile,args:['--no-sandbox']});
  for (const fresh of [false,true]) {
    const ctx = await browser.createBrowserContext({downloadBehavior:{policy:'allow',downloadPath:headlessProfile}});
    try {
      const page = await ctx.newPage(), errors = [];
      page.on('pageerror', e => errors.push(e.message));
      const diagnostics = [];
      page.on('console', msg => {if (['error','warn'].includes(msg.type())) diagnostics.push(msg.text());});
      const devtools = await page.createCDPSession();
      devtools.on('ServiceWorker.workerErrorReported', ({error})=>diagnostics.push(error.errorMessage));
      await devtools.send('ServiceWorker.enable');
      await page.evaluateOnNewDocument(() => {
        Object.defineProperty(navigator,'geolocation',{configurable:true,value:null});
        if (location.pathname === '/wavelength-mobile/' && !sessionStorage.getItem('qa-seeded')) {
          localStorage.setItem('wavelength_first_name','Existing Favorable QA');
          localStorage.setItem('wavelength_theme','dark');
          sessionStorage.setItem('qa-seeded','yes');
        }
      });
      const cacheSnapshot = name => page.evaluate(async name => {
        if (!await caches.has(name)) return null;
        const cache = await caches.open(name);
        return Promise.all((await cache.keys()).map(async req => [req.url, (await cache.match(req)).status]));
      }, name);
      const storage = () => page.evaluate(() => ({...localStorage}));
      const navigate = async (folder, expectOffline=false) => {
        const url = origin+folder;
        const response = await page.goto(url,{waitUntil:'domcontentloaded',timeout:25_000});
        assert.equal(response.status(),200);
        assert.equal(page.url(),url,'no redirect or origin change');
        if (expectOffline) assert.ok(response.fromServiceWorker(),'offline shell is from worker');
        assert.deepEqual(await response.buffer(), await readFile(join(dirs.get(folder),'index.html')));
        try {
          await page.waitForFunction(worker=>navigator.serviceWorker.controller?.scriptURL===worker,{timeout:15_000},url+'sw.js');
        } catch (error) {
          console.error(JSON.stringify({url,diagnostics,registrations:await page.evaluate(async()=> (await navigator.serviceWorker.getRegistrations()).map(r=>[r.scope,r.active?.state,r.installing?.state]))}));
          throw error;
        }
        assert.equal(await page.$eval('.logo-label',e=>e.textContent),'Favorable');
        assert.equal(await page.evaluate(async ()=> (await navigator.serviceWorker.getRegistration()).scope),url);
      };
      let before, oldCache, oldCacheName;
      if (!fresh) {
        await navigate(START.old);
        oldCacheName = (await readFile(join(dirs.get(START.old),'sw.js'),'utf8')).match(/const CACHE_NAME = '([^']+)'/)[1];
        before = await storage();
        assert.equal(before.wavelength_first_name,'Existing Favorable QA');
        assert.equal(before.wavelength_theme,'dark');
        oldCache = await cacheSnapshot(oldCacheName);
        assert.ok(oldCache.some(([u])=>u===origin+START.old+'index.html'));
      }
      await navigate(START.newer);
      assert.equal(await page.evaluate(()=>document.querySelector('link[rel="manifest"]').href),origin+START.newer+'manifest.webmanifest');
      const manifest = await page.evaluate(async()=>await (await fetch('manifest.webmanifest')).json());
      for (const field of ['id','scope','start_url']) assert.equal(new URL(manifest[field],origin+START.newer+'manifest.webmanifest').href,origin+START.newer);
      assert.equal(manifest.display,'standalone');
      const newCacheName = (await readFile(join(dirs.get(START.newer),'sw.js'),'utf8')).match(/const CACHE_NAME = '([^']+)'/)[1];
      assert.match(newCacheName,/^favorable-web-v\d+$/);
      const newCache = await cacheSnapshot(newCacheName);
      assert.ok(newCache.some(([u])=>u===origin+START.newer+'index.html'));
      assert.ok(newCache.every(([u,s])=>u.startsWith(origin+START.newer)&&s===200));
      if (before) {
        assert.deepEqual(await storage(),before,'existing profile bytes unchanged at new address');
        assert.deepEqual(await cacheSnapshot(oldCacheName),oldCache,'new worker did not change the old cache');
        assert.equal(await page.$eval('#firstNameInput',e=>e.value),'Existing Favorable QA');
      } else assert.equal((await storage()).wavelength_first_name,undefined);
      offline = true; await page.setOfflineMode(true);
      await navigate(START.newer,true);
      if (before) {
        await navigate(START.old,true);
        assert.deepEqual(await storage(),before,'old address and profile still work offline');
      }
      offline = false; await page.setOfflineMode(false);
      const click = async selector => {
        await page.waitForSelector(selector,{visible:true});
        await page.click(selector);
      };
      if (!fresh) {
        await click('#navSettings');
        await click('#exportBtn');
        for (let i=0;i<100 && !backup;i++) {
          backup = (await readdir(headlessProfile)).find(file=>/^favorable-backup-.*\.json$/.test(file));
          if (!backup) await new Promise(resolve=>setTimeout(resolve,50));
        }
        assert.ok(backup,'legacy install exported a regular backup');
        backup = join(headlessProfile,backup);
        assert.equal(JSON.parse(await readFile(backup,'utf8')).firstName,'Existing Favorable QA');
      } else {
        await click('#onboardingSkip');
        await click('#navSettings');
        const file = await page.$('#importFile');
        assert.ok(file);
        await file.uploadFile(backup);
        await page.waitForFunction(()=>localStorage.getItem('wavelength_first_name')==='Existing Favorable QA');
        assert.equal(await page.$eval('#firstNameInput',e=>e.value),'Existing Favorable QA');
      }
      assert.deepEqual(errors,[]);
      console.log(JSON.stringify({origin,profile:fresh?'fresh':'existing',standaloneManifest:true,verifiedScopes:fresh?[START.newer]:[START.old,START.newer],offline:true,preservedKeys:before?Object.keys(before):null,backup:fresh?'imported from separate profile':'exported at old address'}));
    } finally { offline = false; await ctx.close(); }
  }
} finally {
  await browser?.close();
  if (server.listening) await new Promise(resolve=>server.close(resolve));
  await rm(headlessProfile,{recursive:true,force:true});
}

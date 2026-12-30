import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Browser, computeExecutablePath } from '@puppeteer/browsers';
import { launch, PUPPETEER_REVISIONS } from 'puppeteer-core';

const root = new URL('../', import.meta.url);
const pathPrefix = '/favorable/';
const [mode, ...extraArgs] = process.argv.slice(2);
assert.ok(extraArgs.length === 0 && (mode === undefined || mode === '--cache-only'), 'usage: test-pages.mjs [--cache-only]');
const cacheOnly = mode === '--cache-only';
const media = new Map([
  ['index.html', 'text/html; charset=utf-8'],
  ['sw.js', 'application/javascript'],
  ['manifest.webmanifest', 'application/manifest+json'],
  ['icons/apple-touch-icon.png', 'image/png'],
  ['icons/icon-192.png', 'image/png'],
  ['icons/icon-512.png', 'image/png'],
  ['icons/icon-maskable-512.png', 'image/png'],
  ['icons/favicon.ico', 'image/x-icon'],
]);
const files = new Map(await Promise.all([...media.keys()].map(async name => [name, await readFile(new URL(name, root))])));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const cacheFrom = bytes => bytes.toString().match(/const CACHE_NAME = '([^']+)'/)[1];
const cacheName = cacheFrom(files.get('sw.js'));
// Public deployment whose bytes were verified at the Pages project URL.
const previousRelease = '8d05148bcfa2335cb25bc57039da72864de79f2a';
const previousHashes = {
  'index.html':'0dce6e1810f8d389329fe8719ce3faddef086a9d3b8cc9f22c3fe0551783b488',
  'sw.js':'e965448d5e3e56ff6baf89f874ff05fb692424331c3bc87420769a3d787570aa',
};
const oldShell = process.env.FAVORABLE_PAGES_PREVIOUS;
const legacyFiles = new Map(await Promise.all(Object.entries(previousHashes).map(async ([name, expected]) => {
  const bytes = oldShell ? await readFile(join(oldShell, name)) :
    execFileSync('git', ['show', `${previousRelease}:${name}`], { cwd:root });
  assert.equal(hash(bytes), expected, `exact previously deployed ${name}`);
  return [name, bytes];
})));
let serveLegacy = false;
let serveOffline = false;
const executablePath = process.env.FAVORABLE_BROWSER || process.env.WAVELENGTH_BROWSER || computeExecutablePath({
  cacheDir: fileURLToPath(new URL('./node_modules/.cache/chrome-for-testing', root)),
  browser: Browser.CHROME,
  buildId: PUPPETEER_REVISIONS.chrome,
});
await access(executablePath);
const area = await mkdtemp(join(tmpdir(), 'favorable-pages-'));
const output = process.env.FAVORABLE_PAGES_EVIDENCE || area;
const server = createServer((req, res) => {
  // CDP offline emulation is page-targeted; also fail network requests from
  // the service worker itself so an offline pass cannot come from the server.
  if (serveOffline) { req.socket.destroy(); return; }
  const requestURL = new URL(req.url, 'http://loopback');
  const route = requestURL.pathname;
  const name = route.startsWith(pathPrefix) ? route.slice(pathPrefix.length) || 'index.html' : '';
  if (name === 'support-fixture.html' || name === 'missing-fixture.html' ||
      (name === 'index.html' && requestURL.searchParams.has('shell-outage'))) {
    const status = name === 'support-fixture.html' ? 200 : name === 'missing-fixture.html' ? 404 : 503;
    res.writeHead(status, { 'Content-Type':'text/html; charset=utf-8', 'Cache-Control':'no-store' });
    res.end(`<!doctype html><title>Fixture ${status}</title>`);
    return;
  }
  if (!['GET', 'HEAD'].includes(req.method) || !files.has(name)) { res.writeHead(404).end(); return; }
  const bytes = (serveLegacy && legacyFiles?.get(name)) || files.get(name);
  res.writeHead(200, { 'Content-Type': media.get(name), 'Content-Length': bytes.length, 'Cache-Control':'no-cache' });
  res.end(req.method === 'HEAD' ? undefined : bytes);
});
let browser;
try {
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const projectURL = `http://127.0.0.1:${server.address().port}${pathPrefix}`;
  const swHash = hash(files.get('sw.js'));
  const sourceHash = hash(files.get('index.html'));
  for (const name of ['', ...files.keys()]) {
    const result = await fetch(new URL(name + '?release-check=bytes', projectURL));
    assert.equal(result.status, 200, name);
    assert.deepEqual(Buffer.from(await result.arrayBuffer()), files.get(name || 'index.html'), name);
  }
  assert.equal((await fetch(new URL('/index.html', projectURL))).status, 404, 'requires the Pages project subpath');
  browser = await launch({executablePath, headless:true, pipe:true, args:['--no-sandbox'], userDataDir:join(area, 'offline-profile'), defaultViewport: {width:390,height:844}});
  const legacyCache = cacheFrom(legacyFiles.get('sw.js'));
  assert.equal(legacyCache, 'favorable-web-v59', 'the deployed baseline uses cache v59');
  assert.notEqual(legacyCache, cacheName);
  assert.equal(cacheName, 'favorable-web-v60', 'the release worker installs cache v60');
  const siblingEntries = [
    ['sibling-pages-v1', '/sibling/data.json', 'other project data'],
    // Cache names need not correspond to URL paths on an origin. Overlapping
    // URLs prove that retaining a sibling cache cannot shadow the app shell.
    ['wavelength-mobile-v55-preview', `${pathPrefix}index.html`, 'not the Favorable app'],
    ['wavelength-mobile-v56', `/wavelength-mobile/index.html`, 'retired path cache stays untouched'],
    ['favorable-web-v56-preview', `${pathPrefix}icons/icon-192.png`, 'not the Favorable icon'],
    ['favorable-web-v59-preview', `${pathPrefix}index.html`, 'not the retired Favorable cache'],
  ];
  const retiredEntries = ['favorable-web-v56', 'favorable-web-v57', 'favorable-web-v58'].map(name =>
    [name, `${pathPrefix}older-cache-fixture`, 'older Favorable data']);
  const activeEntry = [cacheName, `${pathPrefix}active-cache-fixture`, 'existing current cache data'];
  const siblingNames = siblingEntries.map(([name]) => name);
  const expectedEntry = ([name, path, body]) => [[new URL(path, projectURL).href, 203,
    [['content-type', 'text/plain;charset=UTF-8'], ['x-pages-cache-fixture', name]], body]];
  const expectedActive = expectedEntry(activeEntry);
  for (const upgrade of [false, true]) {
    const context = await browser.createBrowserContext();
    try {
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.evaluateOnNewDocument(upgrade => {
        const RealDate = Date;
        const fixedTime = new RealDate('2026-12-18T09:11:00').getTime();
        window.Date = class extends RealDate {
          constructor(...args) { super(...(args.length ? args : [fixedTime])); }
          static now() { return fixedTime; }
        };
        Object.defineProperty(navigator, 'geolocation', {configurable:true,value:null});
        if (upgrade && !sessionStorage.getItem('pages-test-seeded')) {
          localStorage.setItem('wavelength_first_name', 'Existing web profile');
          localStorage.setItem('wavelength_theme', 'dark');
          sessionStorage.setItem('pages-test-seeded', '1');
        }
      }, upgrade);
      const setOffline = async offline => {
        serveOffline = offline;
        await page.setOfflineMode(offline);
      };
      const storage = () => page.evaluate(() => ({ ...localStorage }));
      const cacheNames = () => page.evaluate(async () => (await caches.keys()).sort());
      const readEntries = names => page.evaluate(async names => Promise.all(names.map(async name => {
        if (!await caches.has(name)) return null;
        const cache = await caches.open(name);
        return Promise.all((await cache.keys()).map(async request => {
          const response = await cache.match(request);
          return [request.url, response.status, [...response.headers], await response.text()];
        }));
      })), names);
      serveLegacy = upgrade;
      if (upgrade) {
        const worker = await fetch(new URL('sw.js', projectURL));
        assert.equal(worker.status, 200);
        assert.equal(hash(Buffer.from(await worker.arrayBuffer())), previousHashes['sw.js'], 'served prior worker bytes');
      }
      const response = await page.goto(projectURL, {waitUntil:'networkidle0'});
      assert.equal(hash(await response.buffer()), upgrade ? previousHashes['index.html'] : sourceHash);
      await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
      assert.equal(await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r=>r.scope)), projectURL);
      const expectedCaches = (upgrade ? [cacheName, ...siblingNames] : [cacheName]).sort();
      let before, siblingBefore;
      if (upgrade) {
        assert.deepEqual(await cacheNames(), [legacyCache]);
        const priorShell = await page.evaluate(async name => {
          const response = await caches.match('./index.html', {cacheName:name});
          return [...new Uint8Array(await response.arrayBuffer())];
        }, legacyCache);
        assert.equal(hash(Buffer.from(priorShell)), previousHashes['index.html'], 'the deployed prior worker cached the prior shell');
        await page.waitForSelector('html[data-favorable-boot="tracker"]');
        const activeId = await page.evaluate(() => getScheduledHabits(HABITS, new Date())
          .find(habit => normalizeMeasurementConfig(habit).type === 'check')?.id);
        assert.ok(activeId, 'fixture has a scheduled check-once habit');
        await page.evaluate(id => toggleHabit(id), activeId);
        assert.equal(await page.evaluate(id => state.done[dateKey(new Date())]?.[id], activeId), true, 'prior shell saved a completion');
        before = await storage();
        assert.ok(before.wavelength_wpb, 'prior shell persisted nonempty tracker state');
        assert.equal(Object.keys(before).length, 5, 'prior shell persisted the full five-key fixture');
        await setOffline(true);
        const priorOffline = await page.goto(new URL('?offline-before-upgrade=1', projectURL).href, {waitUntil:'networkidle0'});
        assert.equal(priorOffline.fromServiceWorker(), true, 'installed v59 controls offline navigation');
        assert.equal(hash(await priorOffline.buffer()), previousHashes['index.html'], 'installed v59 serves the exact prior shell offline');
        assert.deepEqual(await storage(), before, 'prior offline load retained every fixture storage value');
        await setOffline(false);
        // Seed after the previous worker has activated, before the candidate is served.
        const entries = [...siblingEntries, ...retiredEntries, activeEntry];
        await page.evaluate(async entries => {
          for (const [name, path, body] of entries) {
            const cache = await caches.open(name);
            await cache.put(path, new Response(body, {status:203, headers:{'x-pages-cache-fixture':name}}));
          }
        }, entries);
        assert.deepEqual(await cacheNames(), [legacyCache, ...entries.map(([name]) => name)].sort(), 'seeded caches before update');
        siblingBefore = await readEntries(siblingNames);
        assert.deepEqual(siblingBefore, siblingEntries.map(expectedEntry), 'unrelated cache contents seeded before update');
        assert.deepEqual(await readEntries([cacheName]), [expectedActive], 'active-cache contents seeded before update');
        serveLegacy = false;
        await page.evaluate(async () => {
          window.pagesPriorController = navigator.serviceWorker.controller;
          await (await navigator.serviceWorker.getRegistration()).update();
        });
        await page.waitForFunction(() => navigator.serviceWorker.controller !== window.pagesPriorController &&
          navigator.serviceWorker.controller?.state === 'activated');
        const afterActivation = await cacheNames();
        assert.ok(!afterActivation.includes(legacyCache), `retired Pages cache ${legacyCache} cleared`);
        assert.deepEqual(afterActivation, expectedCaches, 'activation removes only the exact retired Favorable caches');
        assert.deepEqual(await readEntries(siblingNames), siblingBefore, 'activation retained unrelated cache contents');
        const current = await page.reload({waitUntil:'networkidle0'});
        assert.equal(hash(await current.buffer()),sourceHash);
        await page.waitForSelector('html[data-favorable-boot="tracker"]');
        assert.deepEqual(await storage(), before, 'upgrade retains every pre-existing storage value');
        console.log(`Existing Pages cache upgraded from ${legacyCache} to ${cacheName}; ${Object.keys(before).length} fixture storage keys unchanged.`);
      } else {
        await page.waitForSelector('#onboardingSkip',{visible:true});
        await page.click('[data-onboarding-area="hygiene"]');
        await setOffline(true);
        const draftReload = await page.reload({waitUntil:'networkidle0'});
        assert.equal(draftReload.fromServiceWorker(),true);
        assert.equal(hash(await draftReload.buffer()),sourceHash);
        assert.equal(await page.evaluate(()=>document.querySelector('[data-onboarding-area="hygiene"]').getAttribute('aria-pressed')),'true');
        await setOffline(false);
        await page.click('#onboardingSkip');
        await page.waitForSelector('#navInsights',{visible:true});
        assert.deepEqual(await page.evaluate(() => HABITS.map(habit=>habit.id)),[]);
        await page.evaluate(() => localStorage.setItem('wavelength_theme', 'dark'));
      }
      assert.deepEqual(await cacheNames(), expectedCaches);
      const cached = await page.evaluate(async name => (await (await caches.open(name)).keys()).map(r=>r.url), cacheName);
      for (const name of ['', ...[...files.keys()].filter(n=>n!=='sw.js')]) assert.ok(cached.includes(new URL(name, projectURL).href), name);
      for (const [path, status] of [['support-fixture.html', 200], ['missing-fixture.html', 404]]) {
        const documentResponse = await page.goto(new URL(path, projectURL).href, {waitUntil:'networkidle0'});
        assert.equal(documentResponse.status(), status, 'non-app documents keep their network status');
        assert.equal(await page.title(), `Fixture ${status}`, 'non-app documents keep their network body');
      }
      await setOffline(true);
      const offline = await page.goto(new URL('?offline-check=1', projectURL).href, {waitUntil:'networkidle0'});
      assert.equal(offline.fromServiceWorker(), true);
      assert.equal(hash(await offline.buffer()), sourceHash, 'unrelated 200 and 404 navigations cannot replace the offline app shell');
      assert.equal(offline.status(), 200);
      assert.equal(await page.title(), 'Favorable — Habits that adapt');
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
      if (upgrade) {
        assert.deepEqual(await storage(), before, 'offline upgraded shell retains the same storage values');
        const icon = await page.evaluate(async () => [...new Uint8Array(await (await fetch('./icons/icon-192.png')).arrayBuffer())]);
        assert.equal(hash(Buffer.from(icon)), hash(files.get('icons/icon-192.png')), 'offline icon comes from the active cache, not a sibling');
        assert.deepEqual(await readEntries(siblingNames), siblingBefore, 'upgrade and offline load retained unrelated cache contents');
        const [activeRecords] = await readEntries([cacheName]);
        assert.deepEqual(activeRecords.filter(([url]) => url === expectedActive[0][0]), expectedActive, 'activation and reload retained existing active-cache data');
        console.log(`Retired ${legacyCache}; preserved contents of ${siblingNames.join(', ')} and existing ${cacheName} data.`);
      }
      await page.click('#navInsights'); await page.waitForFunction(() => !document.querySelector('#insightsView').hidden);
      await page.click('#navSettings'); await page.waitForFunction(() => !document.querySelector('#settingsView').hidden);
      await setOffline(false);
      const outage = await page.goto(new URL('index.html?shell-outage=1', projectURL).href, {waitUntil:'networkidle0'});
      assert.equal(outage.status(), 200, 'app navigation falls back to the installed shell on a server error');
      assert.equal(hash(await outage.buffer()), sourceHash);
      assert.deepEqual(errors, []);
      console.log(`${upgrade ? 'Upgraded' : 'Fresh'} Pages bytes, ${cacheName} worker, offline reload and navigation passed: HTML ${sourceHash}; SW ${swHash}`);
    } finally {
      serveOffline = false;
      await context.close();
    }
  }
  await browser.close(); browser = undefined;
  const run = (name, theme, timeout, env = {}) => new Promise((resolve,reject) => {
    const start = Date.now();
    const proc = spawn(process.execPath,[`tests/browser/${name}-e2e.cjs`],{
      stdio:'inherit',cwd:root,timeout,
      env:{...process.env, WAVELENGTH_BROWSER:executablePath, WAVELENGTH_THEME:theme,
        WAVELENGTH_ORIGIN:projectURL, WAVELENGTH_SOURCE_SHA256:sourceHash, WAVELENGTH_SHOT_DIR:output,
        FAVORABLE_PUPPETEER:'puppeteer-core', FAVORABLE_CHROME:executablePath, FAVORABLE_HTML_ROOT:fileURLToPath(root),
        FAVORABLE_PROJECT_PATH:pathPrefix, FAVORABLE_CASE_FILTER:'', TEMP:area, TMPDIR:area, ...env},
    });
    proc.once('error',reject).once('exit',(code,signal)=>{
      console.log(`${name} ${theme}: ${code??signal} (${((Date.now()-start)/1000).toFixed(2)}s)`);
      if (code===0) resolve(); else reject(new Error(`${name} ${theme}: ${code??signal}`));
    });
  });
  if (!cacheOnly) {
    for (const theme of ['light','dark']) await run('favorable-branding',theme,90_000,{WAVELENGTH_ORIGIN:projectURL.slice(0,-1)});
    for (const theme of ['light','dark']) await run('onboarding-first-run',theme,150_000);
    for (const theme of ['light','dark']) await run('dinner-window',theme,90_000);
    await run('next-up-fair-runtime','both',150_000,{NEXT_UP_RECEIPT:join(output,'pages-next-up.json')});
    await run('consent-restore','both',90_000,{FAVORABLE_BROWSER:executablePath});
    await run('daylight-keyboard','both',90_000,{FAVORABLE_BROWSER:executablePath});
    await run('next-up-why','both',90_000,{FAVORABLE_BROWSER:executablePath});
    await run('next-up-complete','both',90_000,{FAVORABLE_BROWSER:executablePath});
    await run('insights-clarity','both',90_000,{FAVORABLE_BROWSER:executablePath});
  }
} finally {
  await browser?.close();
  server.close();
  await rm(area, {recursive:true,force:true});
}
if (cacheOnly) console.log('PAGES CACHE-ONLY PASS — browser and profile cleaned up; downstream browser suites not run.');

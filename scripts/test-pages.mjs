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
const pathPrefix = '/wavelength-mobile/';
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
const previousRelease = 'fefe794c59e273eed8ac7770530310fc15ee024b';
const previousHashes = {
  'index.html':'190fb0e987066a536540fe7f25fa38307016775094afcfd191f29ddfead34693',
  'sw.js':'f7d440d04645d08af071f363fcdfd4a7b06b54ac7c6e2ec3cafe1731c9cbefe5',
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
const executablePath = process.env.WAVELENGTH_BROWSER || computeExecutablePath({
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
  const route = new URL(req.url, 'http://loopback').pathname;
  const name = route.startsWith(pathPrefix) ? route.slice(pathPrefix.length) || 'index.html' : '';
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
  assert.notEqual(legacyCache, cacheName);
  const olderCaches = ['wavelength-mobile-v53', 'wavelength-mobile-v54'];
  const siblingEntries = [
    ['sibling-pages-v1', '/sibling/data.json', 'other project data'],
    // Cache names need not correspond to URL paths on an origin. Overlapping
    // URLs prove that retaining a sibling cache cannot shadow the app shell.
    ['wavelength-mobile-v55-preview', `${pathPrefix}index.html`, 'not the Favorable app'],
    ['wavelength-mobile-v52', `${pathPrefix}icons/icon-192.png`, 'not the Favorable icon'],
  ];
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
        assert.equal(hash(Buffer.from(priorShell)), previousHashes['index.html'], 'the real v55 install cached the prior shell');
        await page.waitForSelector('html[data-favorable-boot="tracker"]');
        const activeId = await page.evaluate(() => getScheduledHabits(HABITS, new Date())
          .find(habit => normalizeMeasurementConfig(habit).type === 'check')?.id);
        assert.ok(activeId, 'fixture has a scheduled check-once habit');
        await page.evaluate(id => toggleHabit(id), activeId);
        assert.equal(await page.evaluate(id => state.done[dateKey(new Date())]?.[id], activeId), true, 'prior shell saved a completion');
        before = await storage();
        assert.ok(before.wavelength_wpb, 'prior shell persisted nonempty tracker state');
        assert.equal(Object.keys(before).length, 5, 'prior shell persisted the full five-key fixture');
        // v55 deletes other caches during activation. Seed only after it has
        // activated and while its bytes are still the ones served at /sw.js.
        const entries = [
          ...siblingEntries, activeEntry,
          ...olderCaches.map(name => [name, `${pathPrefix}retired-cache-fixture`, name]),
        ];
        await page.evaluate(async entries => {
          for (const [name, path, body] of entries) {
            const cache = await caches.open(name);
            await cache.put(path, new Response(body, {status:203, headers:{'x-pages-cache-fixture':name}}));
          }
        }, entries);
        assert.deepEqual(await cacheNames(), [legacyCache, ...entries.map(([name]) => name)].sort(), 'seeded caches before v56 update');
        siblingBefore = await readEntries(siblingNames);
        assert.deepEqual(siblingBefore, siblingEntries.map(expectedEntry), 'unrelated cache contents seeded before v56 update');
        assert.deepEqual(await readEntries([cacheName]), [expectedActive], 'active-cache contents seeded before v56 update');
        serveLegacy = false;
        await page.evaluate(async () => {
          window.pagesPriorController = navigator.serviceWorker.controller;
          await (await navigator.serviceWorker.getRegistration()).update();
        });
        await page.waitForFunction(() => navigator.serviceWorker.controller !== window.pagesPriorController &&
          navigator.serviceWorker.controller?.state === 'activated');
        const afterActivation = await cacheNames();
        for (const name of [legacyCache, ...olderCaches]) assert.ok(!afterActivation.includes(name), `retired Pages cache ${name} cleared`);
        assert.deepEqual(afterActivation, expectedCaches, 'only verified retired Wavelength caches may disappear during v56 activation');
        assert.deepEqual(await readEntries(siblingNames), siblingBefore, 'v56 activation retained unrelated cache contents');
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
      await setOffline(true);
      const offline = await page.reload({waitUntil:'networkidle0'});
      assert.equal(offline.fromServiceWorker(), true);
      assert.equal(hash(await offline.buffer()), sourceHash, 'offline shell comes from the active cache, not a sibling');
      assert.equal(await page.title(), 'Favorable — Habits that adapt');
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
      if (upgrade) {
        assert.deepEqual(await storage(), before, 'offline upgraded shell retains the same storage values');
        const icon = await page.evaluate(async () => [...new Uint8Array(await (await fetch('./icons/icon-192.png')).arrayBuffer())]);
        assert.equal(hash(Buffer.from(icon)), hash(files.get('icons/icon-192.png')), 'offline icon comes from the active cache, not a sibling');
        assert.deepEqual(await readEntries(siblingNames), siblingBefore, 'upgrade and offline load retained unrelated cache contents');
        const [activeRecords] = await readEntries([cacheName]);
        assert.deepEqual(activeRecords.filter(([url]) => url === expectedActive[0][0]), expectedActive, 'activation and reload retained existing active-cache data');
        console.log(`Retired ${[legacyCache, ...olderCaches].join(', ')}; preserved contents of ${siblingNames.join(', ')} and existing ${cacheName} data.`);
      }
      await page.click('#navInsights'); await page.waitForFunction(() => !document.querySelector('#insightsView').hidden);
      await page.click('#navSettings'); await page.waitForFunction(() => !document.querySelector('#settingsView').hidden);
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
  }
} finally {
  await browser?.close();
  server.close();
  await rm(area, {recursive:true,force:true});
}
if (cacheOnly) console.log('PAGES CACHE-ONLY PASS — browser and profile cleaned up; downstream browser suites not run.');

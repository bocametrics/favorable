import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url));
const text = (path) => read(path).toString('utf8');
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const assets = 'ios/App/App/Assets.xcassets';
const nativeIcon = `${assets}/AppIcon.appiconset/AppIcon-512@2x.png`;
const png = (bytes, size) => {
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(bytes.subarray(12, 16).toString(), 'IHDR');
  assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [size, size]);
  assert.ok([0, 2].includes(bytes[25]), 'platform icon must be opaque with no alpha channel');
  for (let p = 8; p < bytes.length;) {
    assert.notEqual(bytes.subarray(p + 4, p + 8).toString(), 'tRNS', 'PNG must not contain transparency');
    p += 12 + bytes.readUInt32BE(p);
  }
};

test('PWA exposes opaque any/maskable and Apple touch icons under stable paths', () => {
  const manifest = JSON.parse(text('manifest.webmanifest'));
  assert.deepEqual(manifest.icons.map(({src, sizes, purpose}) => [src, sizes, purpose]), [
    ['icons/icon-192.png', '192x192', 'any'],
    ['icons/icon-512.png', '512x512', 'any'],
    ['icons/icon-maskable-512.png', '512x512', 'maskable'],
  ]);
  for (const {src, sizes} of manifest.icons) png(read(src), Number(sizes.split('x')[0]));
  png(read('icons/apple-touch-icon.png'), 180);
  assert.match(text('index.html'), /rel="apple-touch-icon" sizes="180x180" href="icons\/apple-touch-icon\.png"/);
  assert.notDeepEqual(read('icons/icon-512.png'), read('icons/icon-maskable-512.png'), 'maskable icon has separate safe-area framing');
});

test('browser favicon has real 16, 32 and 48 px opaque PNG frames', () => {
  const ico = read('icons/favicon.ico');
  assert.deepEqual([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)], [0, 1, 3]);
  let nextOffset = 6 + 3 * 16;
  for (const [i, size] of [16, 32, 48].entries()) {
    const p = 6 + 16 * i;
    assert.deepEqual([ico[p], ico[p + 1]], [size, size]);
    assert.equal(ico.readUInt32LE(p + 12), nextOffset);
    const end = nextOffset + ico.readUInt32LE(p + 8);
    png(ico.subarray(nextOffset, end), size);
    nextOffset = end;
  }
  assert.equal(nextOffset, ico.length);
});

test('iOS has a replaced opaque square icon and matching updated launch assets', () => {
  const icon = read(nativeIcon);
  png(icon, 1024);
  assert.notEqual(hash(icon), '1796a1411707d92a4407297b93f3fe032d9fef275d6a24455490261673260ae5');
  const splash = read(`${assets}/Splash.imageset/splash-2732x2732.png`);
  png(splash, 2732);
  assert.notEqual(hash(splash), '3fee9c62e5c829c95cc02416bdfd09eeffb81058c4293529d8b9ffdf7d7b8eb2');
  for (const suffix of ['-1', '-2']) assert.deepEqual(read(`${assets}/Splash.imageset/splash-2732x2732${suffix}.png`), splash);
});

test('worker refreshes the unchanged branding URLs during cache migration', () => {
  const sw = text('sw.js');
  assert.match(sw, /const CACHE_NAME = 'favorable-web-v62';/);
  assert.match(sw, /const RETIRED_CACHES = \['favorable-web-v56', 'favorable-web-v57', 'favorable-web-v58', 'favorable-web-v59', 'favorable-web-v60', 'favorable-web-v61'\];/);
  assert.match(sw, /cache\.addAll\(APP_SHELL\.map\(url => new Request\(url, \{ cache: 'reload' \}\)\)\)/);
  for (const name of ['manifest.webmanifest', 'icons/apple-touch-icon.png', 'icons/favicon.ico', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png']) assert.ok(sw.includes(`'./${name}'`), name);
});

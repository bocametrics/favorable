// Export a committed public release into a new, empty deployment directory.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
const [commit, output, ...extra] = process.argv.slice(2);
assert.match(commit ?? '', /^[a-f0-9]{40}$/, 'provide the full public source commit SHA');
assert.ok(output && !extra.length, 'usage: node scripts/build-favorable-pages.mjs <sha> <empty-output>');
const git = (...args) => execFileSync('git', args, { cwd: new URL('../', import.meta.url) });
assert.equal(git('remote', 'get-url', 'origin').toString().trim(), 'https://github.com/bocametrics/wavelength-mobile.git');
git('merge-base', '--is-ancestor', commit, 'refs/remotes/origin/main');
const files = [
  'index.html', 'manifest.webmanifest', 'sw.js', 'icons/apple-touch-icon.png',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/favicon.ico',
];
const assets = new Map(files.map(file => [file, git('show', `${commit}:${file}`)]));
const manifest = JSON.parse(assets.get('manifest.webmanifest'));
assert.deepEqual([manifest.id, manifest.start_url, manifest.scope], ['./', './', './']);
const worker = assets.get('sw.js').toString();
const declarations = worker.match(/^const (?:CACHE_NAME|RETIRED_CACHES) = .*;$/gm);
assert.equal(declarations?.length, 2);
assert.match(declarations[0], /^const CACHE_NAME = 'wavelength-mobile-v\d+';$/);
assert.match(declarations[1], /^const RETIRED_CACHES = \[(?:'wavelength-mobile-v\d+'(?:, )?)*\];$/);
assets.set('sw.js', declarations.reduce((text, declaration) =>
  text.replace(declaration, declaration.replaceAll('wavelength-mobile-v', 'favorable-web-v')), worker));
assets.set('.nojekyll', '');
assets.set('release.json', JSON.stringify({ source: 'bocametrics/wavelength-mobile', commit }, null, 2) + '\n');
const target = resolve(output);
mkdirSync(target, {recursive:true});
assert.deepEqual(readdirSync(target), [], 'deployment output must be empty');
for (const [file, bytes] of assets) {
  const path = resolve(target, file);
  mkdirSync(dirname(path), {recursive:true});
  writeFileSync(path, bytes, {flag:'wx'});
}
console.log(`Exported ${assets.size} files from ${commit}`);

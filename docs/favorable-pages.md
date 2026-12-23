# Favorable Pages publishing

- **Public app:** `https://bocametrics.github.io/favorable/`. The `bocametrics/favorable` repository publishes an allowlisted web snapshot from `main` at `/`. It is not a second source repository.
- **App source and compatibility site:** `bocametrics/wavelength-mobile`. GitHub Pages still serves `https://bocametrics.github.io/wavelength-mobile/` from source `main`. Do not redirect, disable or rename it while existing Home Screen installs depend on it. No custom domain is attached to either site.
- Browser tabs on the same host can share local storage. The paths have separate manifest IDs, service worker scopes and offline cache names. Moving to a new Home Screen icon is a new installation: keep the old one, export a backup, import and verify on the new one, then optionally remove the old icon. No data is transferred over a server.

## Publish a new web release

1. Run the usual source and Pages release checks. After merging, fetch `origin/main` in the canonical HTTPS checkout and choose the exact public release commit (full SHA).
2. Export into a **new, empty** directory: `node scripts/build-favorable-pages.mjs <source-sha> <empty-output>`. This reads only committed runtime assets. HTML, manifest and icons are copied byte-for-byte. The generated service worker substitutes `favorable-web-v` for `wavelength-mobile-v` in the active and retired cache declarations only. `release.json` records the source revision. Advance the source worker cache version when app-shell updates require it, and retire only known versions.
3. From the canonical source checkout at that release, install dependencies (`npm ci`) and run `WAVELENGTH_BROWSER=/path/to/chromium node scripts/test-favorable-url.mjs <empty-output-now-populated>`. The test checks offline launches, scopes, shared browser storage and independent caches using disposable Chrome profiles.
4. In a separate clean checkout of `https://github.com/bocametrics/favorable.git`, replace the tracked runtime snapshot with the export. Inspect the exact diff and allow only `.nojekyll`, `index.html`, `manifest.webmanifest`, `sw.js`, `icons/` and `release.json`. Commit and publish to deployment `main`. Do not push source history, native files, backups, test data or build outputs to the deployment repo.
5. Verify the Pages deployment commit, exact live asset bytes and `release.json`. Run `WAVELENGTH_BROWSER=/path/to/chromium node scripts/test-favorable-url.mjs <export-dir> --live` from canonical source at the deployed compatibility release. The legacy URL must still open directly and work offline; the public URL must launch from its own worker in a fresh profile and preserve existing same-browser data.

## Rollback

Revert the faulty commit in **deployment** `main` (no force push), verify Pages rebuilt and both URLs still open. Repoint the public About and README links to the previous address temporarily if the new site is unhealthy. Do not clear browser storage or unregister the old worker. Source and native rollbacks are separate decisions.

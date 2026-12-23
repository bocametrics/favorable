# Favorable Pages publishing

The only active source and web deployment repository is [bocametrics/favorable](https://github.com/bocametrics/favorable). GitHub Pages publishes `main` from the repository root at [bocametrics.github.io/favorable/](https://bocametrics.github.io/favorable/). There is no separate deployment push, no custom domain, and no legacy Pages site.

## Release

1. Open a PR and wait for **Release checks**. It runs source tests, the production dependency audit, and browser tests at the real `/favorable/` subpath. To reproduce locally, run `npm ci`, `npm run native:web`, `npm test`, then `FAVORABLE_BROWSER=/path/to/chromium npm run test:pages` (or use `npm run browser:install` for the pinned browser).
2. When the app shell changes, update the `favorable-web-v` cache version and retire only the branded names known to have shipped. Keep the relative manifest ID, scope and start URL stable; do not rename storage keys, backup payload markers or native IDs as part of a web release.
3. Merge to `main`. Verify GitHub Pages built that exact commit. Read back the live HTML, service worker, manifest and any changed assets. Confirm the branded URL is still the repo's website and verify offline behavior with an isolated browser profile.

## Rollback

Revert the release through a PR; do not force-push `main`. If the bad worker activated, give the restored shell a fresh cache version so that installed PWAs fetch it reliably. Verify the deployed commit, assets, and offline launch on the same public URL. Do not clear user storage or change the manifest ID to force a refresh. Website rollback does not affect installed native builds.

The earlier static deployment snapshot and two-site instructions remain in history. Do not recreate the old repo or Pages route as part of an ordinary rollback.

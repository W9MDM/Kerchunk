# Development

## Prerequisites

- Node.js 22.13 or newer (vitest 5, eslint and electron-builder's asar packer
  need it; CI and the release workflows use Node 22)
- npm

## Install and run

```bash
npm install
npm run dev
```

Since Electron 42, `npm install` no longer downloads the Electron binary; the first
`npm run dev` does (one download from GitHub, cached in `node_modules/electron`).
Behind a firewall that blocks it, run `npx install-electron --no` once where
github.com is reachable. Packaging is unaffected: electron-builder fetches its own
copy.

## Tests and checks

```bash
npm test
npm run lint
npm run typecheck
```

`npm test` runs vitest through `scripts/vitest.mjs` rather than calling it
directly. On Windows, a terminal opened on `c:\...` (VS Code does this) makes Node
load vitest from `c:/` while Vite resolves the tests' `import 'vitest'` to `C:/`;
two copies load and every suite fails with "Cannot read properties of undefined
(reading 'config')". The wrapper loads vitest through an upper-case drive path.
Run `npm test`, not `npx vitest`, from such a terminal.

### Dependency overrides

The scheduled security scan (cve-scanner, nightly) opens a Gitea issue for every
vulnerable package in `package-lock.json`, dev tooling included, and closes it
once the lockfile is clean. `overrides` in `package.json` move electron-builder's
own dependencies to the versions electron-builder 27 uses, because 26.x still
pins vulnerable ones:

| Override | Why |
| --- | --- |
| `@electron/asar` ^4 | asar 3 pulls in glob 7. asar writes `app.asar`, so check the packaged app still starts after changing this. |
| `@electron/universal` ^3 | matches asar 4 (macOS universal builds only; not built here) |
| `minimatch@^10` to ^11, `tar@^7` to ^8 | fixed versions; tar 8 is also what node-gyp 13 uses |
| `rimraf` > `glob` ^14 | the last glob 7, under `rimraf@2.6.3` in the Squirrel.Windows target, which Kerchunk does not build |
| `semver@^7` to ^7.8.6 | electron-updater and app-builder-lib pin `~7.7.3`, which has a ReDoS in range parsing (GHSA-rfgr-cjwv-66j6). electron-updater ships inside the app. |

Write a glob override in that nested form, not as `"glob@^7"`: npm 10 (the npm
that ships with Node 22, used by the release workflows) does not apply a
version-keyed override the way npm 11 does, so `npm ci` fails there with
"Missing: glob@7.2.3 from lock file". Check a lockfile change with
`npx npm@10 ci` before tagging. Drop an override once electron-builder depends on
a fixed version itself.

## Packaging

```bash
npm run dist:win     # Windows installer + portable .exe → release/
npm run dist:mac     # macOS .dmg (must run on macOS)
npm run dist:linux   # Linux (see note below)
```

Artifacts land in `release/`, named from the `version` in `package.json`
(`Kerchunk-x.y.z-Setup.exe`, `-Portable.exe`, `-linux-x64.tar.gz`).

**Bump `version` in `package.json` for any substantial change** (also update the
`appVersion` fallback in `src/protocol/node.ts`, which is reported to AllStarLink
as `apprptvers`), and keep these docs in step with the code.

The `dist:*` scripts run through `scripts/dist.mjs`, which disables code-signing
(`CSC_IDENTITY_AUTO_DISCOVERY=false` + cleared `CSC_*` env) so builds don't make
the per-build network call (an RFC-3161 timestamp server) that a firewall blocks.
`npmRebuild` is off (no native modules). Electron/NSIS binaries are cached after
the first build; behind a strict firewall, allow `github.com` for that first
download or pre-seed `%LOCALAPPDATA%\electron-builder\Cache`.

### Linux tarball on Windows

electron-builder can't assemble the AppImage/`.deb` on Windows (`mksquashfs`
isn't available), so `dist:linux` errors out *after* it has already produced
`release/linux-unpacked/`. Package that directory into a tarball instead:

```bash
cd release
cp ../LICENSE linux-unpacked/LICENSE.txt
printf '#!/bin/sh\ncd "$(dirname "$0")" || exit 1\nchmod +x kerchunk chrome_crashpad_handler 2>/dev/null\nexec ./kerchunk --no-sandbox "$@"\n' > linux-unpacked/run.sh
tar czf Kerchunk-<version>-linux-x64.tar.gz \
  --transform 's,^linux-unpacked,Kerchunk-<version>-linux-x64,' linux-unpacked
```

Build the native AppImage/`.deb` on Linux or in CI.

### Branded builds (white-label)

`npm run dist:<brand>` (→ `scripts/dist-brand.mjs <brand>`) builds a separate,
branded Windows installer into `release-<brand>/`. It sets
`KERCHUNK_BRAND=<brand>`, which — via the `__BRAND__` define in
`electron.vite.config.ts` and `src/shared/brand.ts` — swaps the app name
(header, window title, wizard, notifications, tray), logo, tagline, and
**default accent color**, and **seeds the brand's saved nodes** on first run.
Packaging overrides (productName, appId, icon, tray icon, output dir) live in
`electron-builder.<brand>.cjs`, which extends the base `build` config. Both
release workflows (GitHub and Gitea) build every brand on each version tag and
attach the installers alongside the Kerchunk ones.

| Brand | Script | Installer | Accent | Seeded node |
| --- | --- | --- | --- | --- |
| `tara` | `dist:tara` | `TARA Kerchunk-<ver>-Setup.exe` / `-Portable.exe` | TARA navy `#183048` | `610750` TARA TAC (+ `610751`, `610752`) |
| `auxcomm` | `dist:auxcomm` | `Indiana AuxComm-<ver>-Setup.exe` / `-Portable.exe` | navy `#031d63` | `651860` W9SEM Hub (IDHS AuxComm nets, 1st & 3rd Thu 8 PM ET) |

> Brand icons live at `build/icon-<brand>.png` (installer, app and tray icon,
> 512×512) and `src/renderer/src/assets/<brand>-icon.png` (in-app header logo).
> TARA's are the TARA logo (`TNARA-TACS.png`). A brand without its own icon
> files (e.g. `auxcomm`, a name-only brand) keeps the stock Kerchunk icon — just
> leave the icon overrides out of its `electron-builder.<brand>.cjs` and its
> entry out of `BRAND_LOGOS`.

Auto-update is disabled for non-`kerchunk` brands (they share the Kerchunk
release, so self-updating would strip the branding). Each brand also gets its
own settings folder (its productName), so it never shares saved nodes with a
plain Kerchunk install. To add a brand: extend `BRANDS` in `src/shared/brand.ts`
(id, name, tagline, `defaultSavedNodes`, `accent`), add its logo to
`BRAND_LOGOS` in `App.tsx`, add the two icon files, an
`electron-builder.<brand>.cjs`, a `dist:<brand>` script, and a CI step in both
release workflows.

### CI releases (Gitea Actions)

`.gitea/workflows/release.yml` builds and publishes a release on every version
tag push:

```bash
git tag v0.9.6 && git push origin v0.9.6
```

It runs on a Linux runner in the `electronuserland/builder:wine` container, so it
produces the Windows installers (Setup + Portable, via Wine) **and** the native
Linux `.deb` in one job, then attaches them to the Gitea release for that tag.
The release is created by calling the Gitea API directly (only touches your
instance — no external release action), using the runner's automatic
`GITHUB_TOKEN`; if that lacks release-write permission, add a `RELEASE_TOKEN`
secret (a Gitea PAT with repo scope) and reference it in the workflow. macOS
`.dmg` needs a macOS runner and isn't built in CI.

> **Upload size cap:** the public Gitea URL is behind Cloudflare, which rejects
> any request over 100 MB with HTTP 413 (chunked uploads too). Since Electron 45
> every installer is bigger than that (108 to 120 MB), so the workflow uploads
> over a route that skips Cloudflare: the repo Actions variable
> `LOCAL_SERVER_URL` (Gitea > repo Settings > Actions > Variables) holds Gitea's
> address as seen from a job container on the runner host,
> `http://172.18.0.1:3000` on nsc-git01. When it is unset or does not answer, the
> workflow falls back to the public URL and big uploads fail with a 413 that
> names the variable. The Linux **AppImage** was dropped from the Gitea build
> back when the cap applied, and `compression: maximum` dates from then too.
>
> **Rebuilding a tag:** if the runner was down when a tag was pushed (queued runs
> are cancelled after a day), run the workflow by hand from the repo's Actions
> tab, **Release > Run workflow**, with the tag name (e.g. `v0.11.6`). It builds
> that tag's code with the current workflow and replaces the release's assets.

The repo also pushes to a GitHub mirror (`origin` has two push URLs). A parallel
`.github/workflows/release.yml` publishes a **GitHub Release** on the same `v*`
tags, using GitHub-hosted `windows-latest` + `ubuntu-latest` runners. GitHub has
no upload cap, so it ships the Linux **AppImage** too (via `--linux AppImage deb`
on the CLI, overriding the deb-only `package.json` target). Both workflow files
are tag-triggered; the GitHub one is guarded with `if: github.server_url ==
'https://github.com'` so Gitea (which also scans `.github/workflows`) skips it.

> **Testing the packaged Windows exe:** if `ELECTRON_RUN_AS_NODE=1` is set in the
> shell, the built exe launches as a bare Node process and looks broken. Clear it
> first: `Remove-Item Env:ELECTRON_RUN_AS_NODE` (PowerShell).

## Download stats

The README shows live download-count badges (shields.io, GitHub). For per-asset
detail — GitHub's web UI no longer displays it — run:

```bash
npm run downloads                 # GitHub W9MDM/Kerchunk
npm run downloads -- --full       # also list latest.yml / .blockmap assets
npm run downloads -- --json       # machine-readable
node scripts/downloads.mjs --gitea https://git.nsccommunications.com PCARC/kerchunk
```

Both read `download_count` from each release asset via the API, paging through
every release and asset, and split the numbers two ways:

- **installs** — real artifacts (`.exe`, `.deb`, `.AppImage`, `.dmg`, …), also
  rolled up per platform.
- **update-checks** — `latest*.yml`, `builder-debug.yml` and `.blockmap` files.
  Every running copy of the app polls `latest.yml` on launch, so these are
  update pings, not downloads. The shields.io badges in the README lump them in
  with installs, which is why the badge total runs roughly 2× the install count.

What is *not* counted, by any method:

- **Draft releases** are invisible unless you authenticate — set `GH_TOKEN`
  (or `GITEA_TOKEN`). Without a token you also get only 60 API calls/hr.
- **Tags with no published release** (a failed CI publish, or a draft) have no
  assets to count; the script lists these tags explicitly so they aren't silent.
- **"Source code (zip/tar.gz)"** archives and `git clone`s — GitHub does not
  expose counts for these at all.

## Auto-update

The app uses `electron-updater` against **GitHub Releases** (`build.publish` →
github W9MDM/Kerchunk). On launch (packaged only) and from the menu's *Check for
updates*, it reads the release's `latest.yml` / `latest-linux.yml`, and if a
newer version exists shows an in-app changelog dialog and can download + install
it — for the **NSIS** installer and **AppImage** only. Portable `.exe` and `.deb`
lack `app-update.yml`, so the check fails quietly (or, on a manual check, offers
the GitHub releases link). The CI workflows therefore also upload the
`*.yml` + `*.blockmap` update-metadata files to each release.

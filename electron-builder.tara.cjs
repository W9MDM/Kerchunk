// TARA-branded packaging config. Extends the base electron-builder config from
// package.json and overrides product identity + output. Build via `dist:tara`,
// which also sets KERCHUNK_BRAND=tara so the app UI + seeded node are branded.
//
// Brand icon: build/icon-tara.png (the TARA logo).
const base = require('./package.json').build;

// Reuse the Electron that `npm run dev` already unpacked, when there is one
// (offline/firewall-friendly). Since Electron 42 `npm install` no longer
// downloads it, so on a fresh checkout (CI) the folder is absent and
// electron-builder fetches and caches its own, like the base build does.
const useLocalElectron =
  process.platform === 'win32' && require('fs').existsSync('node_modules/electron/dist');

module.exports = {
  ...base,
  productName: 'TARA Kerchunk',
  appId: 'org.tara.kerchunk',
  directories: { ...base.directories, output: 'release-tara' },
  // Tray/window icon is read from resources/icon.png at runtime — ship the brand's.
  extraResources: [
    ...base.extraResources.filter((r) => typeof r === 'string'),
    { from: 'build/icon-tara.png', to: 'icon.png' },
  ],
  win: { ...base.win, icon: 'build/icon-tara.png' },
  nsis: { ...base.nsis, shortcutName: 'TARA Kerchunk' },
  // Bakes name/productName into the packaged app's package.json; artifactName
  // templates use ${productName} → "TARA Kerchunk-<version>-Setup.exe".
  extraMetadata: { name: 'tara-kerchunk', productName: 'TARA Kerchunk' },
  ...(useLocalElectron ? { electronDist: 'node_modules/electron/dist' } : {}),
};

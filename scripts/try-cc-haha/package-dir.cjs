// Run by scripts/try-cc-haha.mjs inside cc-haha's desktop/ folder: packs the
// app into an unpacked folder (build-artifacts/electron/win-unpacked), as
// `electron-builder --win --x64 --dir` would, with two differences:
//
// - signAndEditExecutable: false. No code signing and no stamping of the .exe,
//   so electron-builder does not download its Windows signing tools (whose
//   archive needs symlink rights to unpack). The test build keeps Electron's
//   default icon, which also makes it easy to tell apart from the real app.
// - Nothing is published.
//
// The API is used instead of the command line because `-c.win.…=false` reaches
// electron-builder as the string "false", which it does not treat as false.
const path = require('node:path')

const desktop = process.cwd()
const builder = require(path.join(desktop, 'node_modules', 'electron-builder'))

builder.build({
  projectDir: desktop,
  targets: builder.Platform.WINDOWS.createTarget('dir', builder.Arch.x64),
  publish: 'never',
  config: { win: { signAndEditExecutable: false } },
}).then(
  files => { console.log(`packed: ${files.join(', ') || 'win-unpacked'}`) },
  error => { console.error(error && error.stack ? error.stack : error); process.exit(1) },
)

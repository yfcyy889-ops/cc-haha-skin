// Gather what a GitHub release of cc-haha-skin attaches, with checksums:
//
//   node scripts/release.mjs --version 0.1.0 [--out dist/release]
//
// → dist/release/v0.1.0/
//     cc-haha-skin-themes-v0.1.0/official-*.zip   the official theme packs
//     0001-custom-themes.patch                     the cc-haha prototype patch
//     LICENSE-cc-haha.txt                          cc-haha's licence, which the patch's context lines fall under
//     SHA256SUMS.txt                               `sha256sum -c` format
//     RELEASE-NOTES.md                             the “未发布” part of CHANGELOG.md, ready to paste
//
// It only prepares files. Creating the release and uploading them is done by
// hand on GitHub (Releases → Draft a new release), after a person has decided
// to publish. Nothing here talks to the network.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { freshDir } from './fresh-dir.mjs'
import { makeManagerPackage } from './pack-manager.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

export function parseArgs(argv) {
  const opts = { version: null, out: join(root, 'dist', 'release'), build: true }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--version') opts.version = argv[++i]
    else if (argv[i] === '--out') opts.out = argv[++i]
    else if (argv[i] === '--no-build') opts.build = false
    else throw new Error(`Unknown option: ${argv[i]}`)
  }
  if (!opts.version || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(opts.version)) {
    throw new Error('Give the version to release, e.g. --version 0.1.0')
  }
  return opts
}

/** The section of CHANGELOG.md under “## [未发布]” (or “## [<version>]” when stamped), up to the next “## ”. */
export function unreleasedNotes(changelog, version = '') {
  let start = changelog.indexOf('## [未发布]')
  if (start < 0 && version) start = changelog.indexOf(`## [${version}]`)
  if (start < 0) return ''
  const rest = changelog.slice(start).split('\n').slice(1)
  const end = rest.findIndex(line => /^## /.test(line))
  return (end < 0 ? rest : rest.slice(0, end)).join('\n').trim()
}

const sha256 = data => createHash('sha256').update(data).digest('hex')

export function makeRelease({ version, out, build }, repo = root) {
  if (build) execFileSync(process.execPath, [join(repo, 'scripts', 'build-site.mjs')], { stdio: 'inherit' })
  const dir = join(out, `v${version}`)
  freshDir(dir)
  const themesDir = join(dir, `cc-haha-skin-themes-v${version}`)
  mkdirSync(themesDir)

  const packs = join(repo, 'dist', 'site', 'packs')
  const official = readdirSync(packs).filter(n => n.startsWith('official-') && n.endsWith('.zip')).sort()
  if (!official.length) throw new Error('No official theme packs in dist/site/packs; run the site build first.')
  for (const n of official) copyFileSync(join(packs, n), join(themesDir, n))
  const integration = ['0001-custom-themes.patch', 'LICENSE-cc-haha.txt']
  for (const n of integration) copyFileSync(join(repo, 'integrations', 'cc-haha', n), join(dir, n))

  const manager = makeManagerPackage({ version, out: dir }, repo)
  const files = [...official.map(n => join(themesDir, n)), ...integration.map(n => join(dir, n)), manager.file]
  const sums = files.map(f => `${sha256(readFileSync(f))}  ${relative(dir, f).split(sep).join('/')}`).join('\n') + '\n'
  writeFileSync(join(dir, 'SHA256SUMS.txt'), sums)

  const notes = [
    `# cc-haha-skin v${version}`,
    '',
    unreleasedNotes(readFileSync(join(repo, 'CHANGELOG.md'), 'utf8'), version),
    '',
    '## 附件 / Files',
    '',
    `- \`cc-haha-skin-themes-v${version}/\`：官方主题包（30 套 CC0 1.0 + 5 套仅限个人使用，详见 ASSETS-LICENSE.md）/ official theme packs (30 CC0 1.0 + 5 personal-use; see ASSETS-LICENSE.md)`,
    `- \`cc-haha-skin-manager-v${version}.zip\`：换肤器程序更新包 / manager program update (upload this asset to the Release)`,
    '- `0001-custom-themes.patch`：cc-haha 原生自定义主题的原型补丁 / prototype patch for native custom themes in cc-haha (v0.7.3)',
    '- `LICENSE-cc-haha.txt`：补丁修改的是 cc-haha 源码，适用 cc-haha 的许可（Based on cc-haha: https://github.com/NanmiCoder/cc-haha）/ the patch modifies cc-haha source, which is under this licence',
    '- `SHA256SUMS.txt`：`sha256sum -c SHA256SUMS.txt`',
    '',
    '本项目是社区项目，不是 cc-haha 官方出品。/ A community project, not made by the cc-haha team.',
    '',
  ].join('\n')
  writeFileSync(join(dir, 'RELEASE-NOTES.md'), notes)
  return { dir, files, sums }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const { dir, files } = makeRelease(parseArgs(process.argv.slice(2)))
    console.log(`release files → ${dir} (${files.length} files + SHA256SUMS.txt + RELEASE-NOTES.md)`)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}

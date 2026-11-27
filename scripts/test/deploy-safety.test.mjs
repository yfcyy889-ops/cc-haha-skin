import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  PRODUCTION_LOCK,
  assertAdditiveSql,
  assertExportedSqlHealthy,
  auditMigrationsDir,
  expectedHashFromR2Key,
  extractR2KeysFromSql,
  verifyWranglerConfig,
} from '../lib/deploy-safety.mjs'
import { lexicalMinifyCss, lexicalMinifyJs, minifyCss, minifyJs, minifySiteDir } from '../lib/minify.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

describe('production data-safety guards (scripts/lib/deploy-safety.mjs)', () => {
  it('enforces strictly additive SQL and blocks destructive DDL', () => {
    const safe = `
      -- comment mentioning DROP TABLE users should be ignored
      CREATE TABLE IF NOT EXISTS ai_image_jobs (id TEXT PRIMARY KEY, note TEXT DEFAULT 'DROP TABLE demo');
      ALTER TABLE ai_image_jobs ADD COLUMN asset_type TEXT NOT NULL DEFAULT 'background';
      DELETE FROM oauth_transactions WHERE expires_at < 1000;
    `
    assert.equal(assertAdditiveSql(safe, 'safe.sql').ok, true)

    assert.equal(assertAdditiveSql('DROP TABLE users;', 'bad1.sql').ok, false)
    assert.equal(assertAdditiveSql('TRUNCATE TABLE themes;', 'bad2.sql').ok, false)
    assert.equal(assertAdditiveSql('ALTER TABLE themes DROP COLUMN author_id;', 'bad3.sql').ok, false)
    assert.equal(assertAdditiveSql('DELETE FROM users;', 'bad4.sql').ok, false)
  })

  it('passes audit on all real repository SQL migrations', () => {
    const res = auditMigrationsDir(join(root, 'apps/api/migrations'))
    assert.equal(res.ok, true, res.violations.join('\n'))
    assert.ok(res.checked >= 1)
  })

  it('verifies wrangler.toml locked D1 / R2 / Origin / Cron bindings', () => {
    const valid = [
      `name = "${PRODUCTION_LOCK.worker}"`,
      `database_name = "${PRODUCTION_LOCK.databaseName}"`,
      `database_id = "${PRODUCTION_LOCK.databaseId}"`,
      `bucket_name = "${PRODUCTION_LOCK.bucketName}"`,
      `PUBLIC_ORIGIN = "${PRODUCTION_LOCK.publicOrigin}"`,
      `crons = ["${PRODUCTION_LOCK.cron}"]`,
    ].join('\n')
    assert.equal(verifyWranglerConfig(valid).ok, true)

    const wrongDb = valid.replace(PRODUCTION_LOCK.databaseId, '00000000-0000-0000-0000-000000000000')
    const wrongRes = verifyWranglerConfig(wrongDb)
    assert.equal(wrongRes.ok, false)
    assert.ok(wrongRes.errors.some(e => e.includes('database_id')))

    const noCron = valid.replace(`crons = ["${PRODUCTION_LOCK.cron}"]`, '')
    assert.equal(verifyWranglerConfig(noCron).ok, false)
  })

  it('validates exported D1 SQL backups before accepting them', () => {
    assert.equal(assertExportedSqlHealthy('').ok, false)
    assert.equal(assertExportedSqlHealthy('CREATE TABLE foo (id INT);').ok, false)
    const healthy = [
      'PRAGMA defer_foreign_keys=TRUE;',
      'CREATE TABLE users (id TEXT PRIMARY KEY, login TEXT NOT NULL, created_at TEXT NOT NULL);',
      'CREATE TABLE themes (id TEXT PRIMARY KEY, status TEXT NOT NULL, author_id TEXT NOT NULL);',
      'CREATE TABLE versions (id TEXT PRIMARY KEY, theme_id TEXT NOT NULL, version TEXT NOT NULL);',
      'INSERT INTO themes VALUES ("t-demo", "published", "u-1");',
    ].join('\n')
    assert.equal(assertExportedSqlHealthy(healthy).ok, true)
  })

  it('extracts content-addressed R2 keys cleanly from D1 SQL exports', () => {
    const shaA = 'a'.repeat(64)
    const shaB = 'b'.repeat(64)
    const sql = `
      INSERT INTO "versions" VALUES (1,'t-1','packs/${shaA}.zip','media/${shaB}.webp','{"stickers":[{"url":"media/${shaB}.webp"}]}');
      INSERT INTO "ai_image_jobs" VALUES ('j1','ai/job_12345678.png');
    `
    const keys = extractR2KeysFromSql(sql)
    assert.deepEqual(keys, ['ai/job_12345678.png', `media/${shaB}.webp`, `packs/${shaA}.zip`])
    assert.equal(expectedHashFromR2Key(`packs/${shaA}.zip`), shaA)
    assert.equal(expectedHashFromR2Key(`media/${shaB}.webp`), shaB)
    assert.equal(expectedHashFromR2Key('ai/job_12345678.png'), null)
  })
})

describe('production frontend minifier & zero-sourcemap guard (scripts/lib/minify.mjs)', () => {
  it('strips comments cleanly in lexical fallback without corrupting URLs, regexes or templates', () => {
    const src = `
      // leading comment
      export const URL_RE = /^https:\\/\\/cc-haha-skin\\.com\\/[a-z]+$/i;
      /* multi-line
         comment */
      export function greet(name) {
        const link = "https://cc-haha-skin.com/studio/"; // trailing comment
        const half = 10 / 2;
        return \`hello \${name /* inline */} @ \${link} (\${half})\`;
      }
    `
    const out = lexicalMinifyJs(src)
    assert.ok(!out.includes('leading comment'))
    assert.ok(!out.includes('multi-line'))
    assert.ok(!out.includes('trailing comment'))
    assert.ok(out.includes('https://cc-haha-skin.com/studio/'))
    assert.ok(out.includes('export function greet'))

    const tmp = mkdtempSync(join(tmpdir(), 'cc-haha-min-js-'))
    try {
      const f = join(tmp, 'sample.mjs')
      writeFileSync(f, out, 'utf8')
      execFileSync(process.execPath, ['--check', f])
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('strips CSS comments safely without breaking data URIs', () => {
    const css = `
      /* ornament comment */
      .orn { background-image: url("data:image/svg+xml,%3Csvg%3E/*not-a-comment*/%3C/svg%3E"); color: #111; }
    `
    const lex = lexicalMinifyCss(css)
    assert.ok(!lex.includes('ornament comment'))
    assert.ok(lex.includes('data:image/svg+xml'))

    const prod = minifyCss(css, { repoRoot: root })
    assert.ok(prod.code.includes('data:image/svg+xml'))
    assert.ok(!prod.code.includes('ornament comment'))
  })

  it('minifies a site directory and removes any .map files', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'cc-haha-min-dir-'))
    try {
      writeFileSync(join(tmp, 'app.js'), '// secret comment\nexport function calc(longVariableName) { return longVariableName + 1; }\n', 'utf8')
      writeFileSync(join(tmp, 'app.js.map'), '{"version":3,"sources":["app.js"]}', 'utf8')
      writeFileSync(join(tmp, 'site.css'), '/* banner */\nbody { margin: 0; padding: 0; }\n', 'utf8')

      const stats = minifySiteDir(tmp, { repoRoot: root })
      assert.equal(stats.jsFiles, 1)
      assert.equal(stats.cssFiles, 1)
      assert.equal(stats.removedMaps, 1)
      assert.equal(existsSync(join(tmp, 'app.js.map')), false)

      const builtJs = readFileSync(join(tmp, 'app.js'), 'utf8')
      assert.ok(!builtJs.includes('secret comment'))
      assert.ok(builtJs.includes('export'))

      const prodJs = minifyJs('export const x = 1; // hi', { repoRoot: root })
      assert.ok(prodJs.mode === 'esbuild' || prodJs.mode === 'lexical')
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})

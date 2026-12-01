import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { pruneOldBackups } from '../backup-prod.mjs'
import {
  PRODUCTION_LOCK,
  assertAdditiveSql,
  assertExportedSqlHealthy,
  auditMigrationsDir,
  auditRuntimeSchemas,
  expectedHashFromR2Key,
  extractAuthoritativeR2KeysFromSqlite,
  extractR2KeysFromSql,
  verifySqlDumpWithSqlite,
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
      DELETE FROM sessions WHERE expires_at IS NOT NULL AND expires_at < 1000;
      UPDATE users SET role = 'user' WHERE id = 1;
      UPDATE versions
        SET version_rank = 10000
        WHERE version_rank = 0;
      INSERT INTO metric_daily (work_id, day, views, downloads) VALUES ('w1', '2026-12-01', 1, 0)
        ON CONFLICT(work_id, day) DO UPDATE SET views = views + excluded.views;
    `
    assert.equal(assertAdditiveSql(safe, 'safe.sql').ok, true)

    assert.equal(assertAdditiveSql('DROP TABLE users;', 'bad1.sql').ok, false)
    assert.equal(assertAdditiveSql('TRUNCATE TABLE themes;', 'bad2.sql').ok, false)
    assert.equal(assertAdditiveSql('ALTER TABLE themes DROP COLUMN author_id;', 'bad3.sql').ok, false)
    assert.equal(assertAdditiveSql('DELETE FROM users;', 'bad4.sql').ok, false)
    assert.equal(assertAdditiveSql('DELETE FROM main.users;', 'bad5.sql').ok, false)
    assert.equal(assertAdditiveSql('DELETE FROM "main"."themes" WHERE 1=1;', 'bad6.sql').ok, false)
    assert.equal(assertAdditiveSql('DELETE FROM users WHERE TRUE;', 'bad7.sql').ok, false)
    assert.equal(assertAdditiveSql('DELETE FROM users WHERE (1);', 'bad7b.sql').ok, false)
    assert.equal(assertAdditiveSql('DELETE FROM users WHERE 1;', 'bad7c.sql').ok, false)
    assert.equal(assertAdditiveSql('DELETE FROM users WHERE id IS NOT NULL;', 'bad7d.sql').ok, false)
    assert.equal(assertAdditiveSql('DELETE FROM themes WHERE (themes.id IS NOT NULL);', 'bad7e.sql').ok, false)
    assert.equal(assertAdditiveSql('ALTER TABLE themes RENAME TO themes_old;', 'bad8.sql').ok, false)
    assert.equal(assertAdditiveSql("UPDATE users SET role='user';", 'bad9.sql').ok, false)
    assert.equal(assertAdditiveSql("UPDATE themes\nSET status = 'removed';", 'bad10.sql').ok, false)
    assert.equal(assertAdditiveSql("UPDATE themes SET current_version_id = (SELECT id FROM versions WHERE status='approved');", 'bad11.sql').ok, false)
    assert.equal(assertAdditiveSql('UPDATE users SET "where" = \'home\';', 'bad12.sql').ok, false)
  })

  it('passes audit on all real repository SQL migrations and runtime TS schemas', async () => {
    const res = auditMigrationsDir(join(root, 'apps/api/migrations'))
    assert.equal(res.ok, true, res.violations.join('\n'))
    assert.ok(res.checked >= 2)
    const runtimeRes = await auditRuntimeSchemas(join(root, 'apps/api/src'))
    assert.equal(runtimeRes.ok, true, runtimeRes.violations.join('\n'))
    assert.ok(runtimeRes.checked >= 30)
  })

  it('verifies wrangler.toml locked D1 / R2 / Origin / Cron bindings', () => {
    const valid = [
      `name = "${PRODUCTION_LOCK.worker}"`,
      'binding = "DB"',
      `database_name = "${PRODUCTION_LOCK.databaseName}"`,
      `database_id = "${PRODUCTION_LOCK.databaseId}"`,
      'binding = "PACKS"',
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

    // Commented-out crons and missing DB/PACKS bindings must fail closed.
    const commentedCron = valid.replace(`crons = ["${PRODUCTION_LOCK.cron}"]`, `# crons = ["${PRODUCTION_LOCK.cron}"]`)
    assert.equal(verifyWranglerConfig(commentedCron).ok, false)
    assert.equal(verifyWranglerConfig(valid.replace('binding = "DB"', 'binding = "OTHER"')).ok, false)
    assert.equal(verifyWranglerConfig(valid.replace('binding = "PACKS"', 'binding = "OTHER"')).ok, false)
  })

  it('validates exported D1 SQL backups in SQLite before accepting them', () => {
    assert.equal(assertExportedSqlHealthy('').ok, false)
    assert.equal(assertExportedSqlHealthy('CREATE TABLE foo (id INT);').ok, false)
    const healthy = [
      'PRAGMA defer_foreign_keys=TRUE;',
      'CREATE TABLE users (id TEXT PRIMARY KEY, login TEXT NOT NULL, created_at TEXT NOT NULL);',
      'CREATE TABLE themes (id TEXT PRIMARY KEY, status TEXT NOT NULL, author_id TEXT NOT NULL);',
      'CREATE TABLE versions (id TEXT PRIMARY KEY, theme_id TEXT NOT NULL, version TEXT NOT NULL);',
      "INSERT INTO themes VALUES ('t-demo', 'published', 'u-1');",
    ].join('\n')
    assert.equal(assertExportedSqlHealthy(healthy).ok, true)

    // Truncated / broken SQL fails closed even if >= 256 bytes and CREATE TABLE headers exist.
    const truncated = healthy + '\nINSERT INTO themes VALUES (' + "'unclosed".repeat(20)
    assert.equal(assertExportedSqlHealthy(truncated).ok, false)

    // Row count verification detects missing rows against live D1 counts (strict mode).
    assert.equal(verifySqlDumpWithSqlite(healthy, { users: 0, themes: 1, versions: 0 }, undefined, { strictExactCounts: true }).ok, true)
    const mismatch = verifySqlDumpWithSqlite(healthy, { users: 0, themes: 2, versions: 0 }, undefined, { strictExactCounts: true })
    assert.equal(mismatch.ok, false)
    assert.ok(mismatch.errors.some(e => e.includes('row count mismatch')))

    // Default live-traffic mode tolerates minor T0->T1 deltas with warnings, but fails on 0-row or >=20% suspicious drops.
    const minorDelta = verifySqlDumpWithSqlite(healthy, { users: 0, themes: 2, versions: 0 })
    assert.equal(minorDelta.ok, true)
    assert.equal(minorDelta.warnings.length, 1)
    const emptyLive = verifySqlDumpWithSqlite(healthy, { users: 1, themes: 1, versions: 0 })
    assert.equal(emptyLive.ok, false)
    assert.ok(emptyLive.errors.some(e => e.includes('dump=0')))
    const suspiciousDrop = verifySqlDumpWithSqlite(healthy, { users: 0, themes: 5, versions: 0 })
    assert.equal(suspiciousDrop.ok, false)
    assert.ok(suspiciousDrop.errors.some(e => e.includes('dropped suspiciously')))

    // Tightened small-table drop guard catches severe loss (e.g. live=4, dump=1 -> 75% drop) while still allowing delta=1.
    const smallTableDrop4to1 = verifySqlDumpWithSqlite(healthy, { users: 0, themes: 4, versions: 0 })
    assert.equal(smallTableDrop4to1.ok, false)
    assert.ok(smallTableDrop4to1.errors.some(e => e.includes('dropped suspiciously')))
    const smallTableDrop3to1 = verifySqlDumpWithSqlite(healthy, { users: 0, themes: 3, versions: 0 })
    assert.equal(smallTableDrop3to1.ok, false)
    assert.ok(smallTableDrop3to1.errors.some(e => e.includes('dropped suspiciously')))
    const healthyThree = healthy + "\nINSERT INTO themes VALUES ('t-2', 'published', 'u-1'), ('t-3', 'published', 'u-1');"
    const smallTableDelta1 = verifySqlDumpWithSqlite(healthyThree, { users: 0, themes: 4, versions: 0 })
    assert.equal(smallTableDelta1.ok, true)
    assert.equal(smallTableDelta1.warnings.length, 1)

    // Transient queue tables emit warnings rather than hard-failing when live cron drains rows between export and count.
    const withQueue = healthy + '\nCREATE TABLE blob_gc_deferred (blob_key TEXT PRIMARY KEY);'
    const transientDrain = verifySqlDumpWithSqlite(withQueue, { users: 0, themes: 1, versions: 0, blob_gc_deferred: 2 })
    assert.equal(transientDrain.ok, true)
    assert.equal(transientDrain.warnings.length, 1)

    // Unallowlisted table names in expectedCounts fail closed without SQL interpolation.
    const unallowlisted = verifySqlDumpWithSqlite(healthy, { evil_table: 1 })
    assert.equal(unallowlisted.ok, false)
    assert.ok(unallowlisted.errors.some(e => e.includes('unallowlisted')))
  })

  it('extracts content-addressed and ai-jobs R2 keys cleanly and ignores untrusted comments/bios/pet descriptions', () => {
    const shaA = 'a'.repeat(64)
    const shaB = 'b'.repeat(64)
    const shaC = 'c'.repeat(64)
    const shaPoison = 'f'.repeat(64)
    const sql = `
      CREATE TABLE versions (id INTEGER PRIMARY KEY, theme_id TEXT, pack_key TEXT, picture_key TEXT, summary TEXT);
      CREATE TABLE version_media (version_id INTEGER NOT NULL, media_key TEXT NOT NULL, PRIMARY KEY (version_id, media_key));
      CREATE TABLE ai_image_jobs (id TEXT PRIMARY KEY, image_key TEXT);
      CREATE TABLE content_comments (id TEXT PRIMARY KEY, body TEXT);
      INSERT INTO "versions" VALUES (1,'t-1','packs/${shaA}.zip','media/${shaB}.webp','{"pet":{"key":"media/${shaC}.png","description":"media/${shaPoison}.webp"}}');
      INSERT INTO "version_media" VALUES (1,'media/${shaB}.webp'),(1,'media/${shaC}.png');
      INSERT INTO "ai_image_jobs" VALUES ('j1','ai-jobs/job_12345678.png');
      INSERT INTO "content_comments" VALUES ('c1','DoS attempt packs/${shaPoison}.zip ai/legacy_12345678.png ai-jobs/fake_poison99.png');
    `
    // Regex helper matches ai-jobs/* and never legacy ai/*
    const regexKeys = extractR2KeysFromSql(`packs/${shaA}.zip ai-jobs/job_12345678.png ai/legacy_12345678.png`)
    assert.deepEqual(regexKeys, ['ai-jobs/job_12345678.png', `packs/${shaA}.zip`])
    assert.equal(expectedHashFromR2Key(`packs/${shaA}.zip`), shaA)
    assert.equal(expectedHashFromR2Key(`media/${shaB}.webp`), shaB)
    assert.equal(expectedHashFromR2Key('ai-jobs/job_12345678.png'), null)

    // Authoritative SQLite extractor ignores comment/pet.description poison completely!
    const authKeys = extractAuthoritativeR2KeysFromSqlite(sql)
    assert.deepEqual(authKeys, [
      'ai-jobs/job_12345678.png',
      `media/${shaB}.webp`,
      `media/${shaC}.png`,
      `packs/${shaA}.zip`,
    ])
  })

  it('prunes old backup dumps and matching manifests while preserving keep newest, latest.json, r2/, and protected files', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'cc-haha-backup-prune-'))
    try {
      const stamps = [
        '2026-11-25T03-30-00Z',
        '2026-11-26T03-30-00Z',
        '2026-11-27T03-30-00Z',
        '2026-11-28T03-30-00Z',
        '2026-11-29T03-30-00Z',
        '2026-11-30T03-30-00Z',
      ]
      for (const s of stamps) {
        writeFileSync(join(tmp, `d1-cc-haha-skin-${s}.sql`), `-- dump ${s}\n`, 'utf8')
        writeFileSync(join(tmp, `backup-${s}.manifest.json`), `{"stamp":"${s}"}\n`, 'utf8')
      }
      writeFileSync(join(tmp, 'latest.json'), '{"latest":true}\n', 'utf8')
      writeFileSync(join(tmp, 'schedule.log'), 'log line\n', 'utf8')
      mkdirSync(join(tmp, 'r2', 'packs'), { recursive: true })
      writeFileSync(join(tmp, 'r2', 'packs', 'sample.zip'), 'zipbytes', 'utf8')

      // keepCount=0 keeps everything
      const keepAll = pruneOldBackups(tmp, 0)
      assert.deepEqual(keepAll.removedSql, [])
      assert.deepEqual(keepAll.removedManifests, [])
      assert.equal(keepAll.kept, 6)

      // keepCount=3 prunes 3 oldest dumps + matching manifests, keeping 3 newest + latest.json + r2/ + schedule.log
      const newestSql = join(tmp, `d1-cc-haha-skin-${stamps[5]}.sql`)
      const newestManifest = join(tmp, `backup-${stamps[5]}.manifest.json`)
      const protectedOldSql = join(tmp, `d1-cc-haha-skin-${stamps[0]}.sql`)
      const res = pruneOldBackups(tmp, 3, [newestSql, newestManifest, protectedOldSql])
      assert.deepEqual(res.removedSql.sort(), [
        `d1-cc-haha-skin-${stamps[1]}.sql`,
        `d1-cc-haha-skin-${stamps[2]}.sql`,
      ])
      assert.deepEqual(res.removedManifests.sort(), [
        `backup-${stamps[1]}.manifest.json`,
        `backup-${stamps[2]}.manifest.json`,
      ])
      assert.equal(res.kept, 4) // 3 newest + 1 explicitly protected older dump
      assert.equal(existsSync(protectedOldSql), true)
      assert.equal(existsSync(join(tmp, `backup-${stamps[0]}.manifest.json`)), true)
      for (const s of stamps.slice(3)) {
        assert.equal(existsSync(join(tmp, `d1-cc-haha-skin-${s}.sql`)), true)
        assert.equal(existsSync(join(tmp, `backup-${s}.manifest.json`)), true)
      }
      assert.equal(existsSync(join(tmp, 'latest.json')), true)
      assert.equal(existsSync(join(tmp, 'schedule.log')), true)
      assert.equal(existsSync(join(tmp, 'r2', 'packs', 'sample.zip')), true)

      assert.throws(() => pruneOldBackups(tmp, -1), /Invalid --keep/)
      assert.throws(() => pruneOldBackups(tmp, 1.5), /Invalid --keep/)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('wires snapshot-consistent T0 R2 extraction, expanded core table counts, and atomic manifest writes in backup-prod.mjs', () => {
    const src = readFileSync(join(root, 'scripts/backup-prod.mjs'), 'utf8')
    assert.match(src, /extractR2Keys:\s*true/)
    assert.match(src, /const r2Keys = dumpCheck\.r2Keys \?\? \[\]/)
    assert.doesNotMatch(src, /SELECT pack_key AS k FROM versions/)
    for (const tbl of ['auth_identities', 'version_media', 'content_comments', 'content_collections', 'user_bans', 'audit']) {
      assert.ok(src.includes(`'${tbl}'`), `backup-prod.mjs coreTables must include ${tbl}`)
    }
    assert.match(src, /writeFileAtomic\(manifestFile, manifestJson, \{ mode: 0o600 \}\)/)
    assert.match(src, /writeFileAtomic\(join\(outDir, 'latest\.json'\), manifestJson, \{ mode: 0o600 \}\)/)
    assert.match(src, /chmodSync\(sqlFile, 0o600\)/)
  })
})

describe('production frontend minifier & zero-sourcemap guard (scripts/lib/minify.mjs)', () => {
  it('strips comments cleanly in lexical fallback without corrupting URLs, regexes, ${...} regexes, or multiline templates', () => {
    const src = `
      // leading comment
      export const URL_RE = /^https:\\/\\/cc-haha-skin\\.com\\/[a-z]+$/i;
      /* multi-line
         comment */
      export function greet(name) {
        const link = "https://cc-haha-skin.com/studio/"; // trailing comment
        const half = 10 / 2;
        const cleaned = \`hello \${name.replace(/}/g, '') /* inline */} @ \${link} (\${half})\`;
        const block = \`line1

  indented line2
    deeper line3\`;
        return cleaned + block;
      }
    `
    const out = lexicalMinifyJs(src)
    assert.ok(!out.includes('leading comment'))
    assert.ok(!out.includes('multi-line'))
    assert.ok(!out.includes('trailing comment'))
    assert.ok(out.includes('https://cc-haha-skin.com/studio/'))
    assert.ok(out.includes('name.replace(/}/g, \'\')'))
    assert.ok(out.includes('line1\n\n  indented line2\n    deeper line3'), 'multiline template whitespace and blank lines must be preserved verbatim')

    const tmp = mkdtempSync(join(tmpdir(), 'cc-haha-min-js-'))
    try {
      const f = join(tmp, 'sample.mjs')
      writeFileSync(f, out, 'utf8')
      execFileSync(process.execPath, ['--check', f])
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('strips CSS comments safely without breaking data URIs or fusing adjacent tokens', () => {
    const css = `
      /* ornament comment */
      .orn { margin: 10px/*c*/20px; background-image: url("data:image/svg+xml,%3Csvg%3E/*not-a-comment*/%3C/svg%3E"); color: #111; }
    `
    const lex = lexicalMinifyCss(css)
    assert.ok(!lex.includes('ornament comment'))
    assert.ok(lex.includes('data:image/svg+xml'))
    assert.ok(!lex.includes('10px20px'), 'removing /*c*/ between CSS tokens must not fuse them')
    assert.ok(lex.includes('10px 20px'))

    const prod = minifyCss(css, { repoRoot: root })
    assert.ok(prod.code.includes('data:image/svg+xml'))
    assert.ok(!prod.code.includes('ornament comment'))
    assert.ok(!prod.code.includes('10px20px'))
  })

  it('minifies a site directory, removes .map files, and fails closed when esbuild is missing unless allowFallback is true', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'cc-haha-min-dir-'))
    const noEsbRoot = mkdtempSync(join(tmpdir(), 'cc-haha-no-esb-'))
    try {
      writeFileSync(join(tmp, 'app.js'), '// secret comment\nexport function calc(longVariableName) { return longVariableName + 1; }\n', 'utf8')
      writeFileSync(join(tmp, 'app.js.map'), '{"version":3,"sources":["app.js"]}', 'utf8')
      writeFileSync(join(tmp, 'site.css'), '/* banner */\nbody { margin: 0; padding: 0; }\n', 'utf8')

      // Missing esbuild must fail closed by default.
      assert.throws(() => minifySiteDir(tmp, { repoRoot: noEsbRoot }), /esbuild is required/)
      // Explicitly allowing fallback succeeds in lexical mode.
      const fallbackStats = minifySiteDir(tmp, { repoRoot: noEsbRoot, allowFallback: true })
      assert.equal(fallbackStats.mode, 'lexical')
      assert.equal(fallbackStats.removedMaps, 1)

      // Re-seed files and run against real repoRoot (strict esbuild when available; fallback on clean clones).
      const hasEsbuild = minifyJs('export const x = 1; // hi', { repoRoot: root }).mode === 'esbuild'
      writeFileSync(join(tmp, 'app.js'), '// secret comment\nexport function calc(longVariableName) { return longVariableName + 1; }\n', 'utf8')
      writeFileSync(join(tmp, 'app.js.map'), '{"version":3,"sources":["app.js"]}', 'utf8')
      const stats = minifySiteDir(tmp, { repoRoot: root, allowFallback: !hasEsbuild })
      assert.equal(stats.mode, hasEsbuild ? 'esbuild' : 'lexical')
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
      rmSync(noEsbRoot, { recursive: true, force: true })
    }
  })

  it('prevents top-level TDZ ReferenceErrors by forbidding top-level let/const after top-level await in web & studio modules', () => {
    const violations = []
    for (const dir of ['apps/web/assets', 'apps/web/shared', 'apps/studio/src']) {
      const fullDir = join(root, dir)
      for (const f of readdirSync(fullDir).filter(x => x.endsWith('.js'))) {
        const lines = readFileSync(join(fullDir, f), 'utf8').split(/\r?\n/)
        let awaitLine = -1
        for (let i = 0; i < lines.length; i++) {
          if (/^(await\s|const\s+\w+\s*=\s*await\s|let\s+\w+\s*=\s*await\s)/.test(lines[i])) {
            awaitLine = i + 1
            break
          }
        }
        if (awaitLine > 0) {
          for (let i = awaitLine; i < lines.length; i++) {
            if (/^(const|let)\s+/.test(lines[i])) {
              violations.push(`${dir}/${f}:${i + 1} (${lines[i].trim()}) appears after top-level await at line ${awaitLine}`)
            }
          }
        }
      }
    }
    assert.deepEqual(violations, [], `TDZ hazard detected:\n${violations.join('\n')}`)
  })
})

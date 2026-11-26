// Read-only SQLite conflict checker for the v0.1.7 single-pending-version migration.
// Never opens the database for writing; safe to run on a local backup or temp DB copy.
import { DatabaseSync } from 'node:sqlite'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compareVersions } from '../apps/api/src/checks.ts'

export function checkPendingVersionConflicts(dbPath) {
  const db = new DatabaseSync(dbPath, { readOnly: true })
  try {
    const multiPending = db.prepare(`
      SELECT theme_id, COUNT(*) AS pending_count,
             GROUP_CONCAT(id || ':' || version, ', ') AS pending_versions,
             MAX(id) AS newest_pending_id
      FROM versions
      WHERE status = 'pending'
      GROUP BY theme_id
      HAVING COUNT(*) > 1
      ORDER BY pending_count DESC, theme_id ASC
    `).all()
    const pendingWithCurrent = db.prepare(`
      SELECT v.id AS pending_version_id, v.theme_id, v.version AS pending_version,
             t.current_version_id, cv.version AS current_version
      FROM versions v
      JOIN themes t ON t.id = v.theme_id
      LEFT JOIN versions cv ON cv.id = t.current_version_id
      WHERE v.status = 'pending' AND t.current_version_id IS NOT NULL
      ORDER BY v.theme_id ASC, v.id ASC
    `).all()
    const regressivePending = pendingWithCurrent.filter(row =>
      row.pending_version_id < row.current_version_id ||
      (row.current_version && compareVersions(row.pending_version, row.current_version) <= 0),
    )
    return {
      ok: multiPending.length === 0 && regressivePending.length === 0,
      multiPending,
      regressivePending,
    }
  } finally {
    db.close()
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2]
  if (!target) {
    console.error('Usage: node scripts/check-pending-version-conflicts.mjs <sqlite-file>')
    process.exit(2)
  }
  const report = checkPendingVersionConflicts(resolve(target))
  console.log(JSON.stringify(report, null, 2))
  if (!report.ok) process.exit(1)
}

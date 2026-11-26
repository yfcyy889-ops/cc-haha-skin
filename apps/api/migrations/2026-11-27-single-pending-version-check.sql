-- Read-only pre-migration conflict check for v0.1.7 database constraints.
-- Safe to run against production D1 via `wrangler d1 execute --remote --file=...`
-- ONLY when the operator explicitly approves; executes zero writes.

-- 1. Themes that currently have more than one pending version (must be resolved
--    before creating UNIQUE INDEX versions_one_pending_per_theme).
SELECT
  theme_id,
  COUNT(*) AS pending_count,
  GROUP_CONCAT(id || ':' || version, ', ') AS pending_versions,
  MAX(id) AS newest_pending_id
FROM versions
WHERE status = 'pending'
GROUP BY theme_id
HAVING COUNT(*) > 1
ORDER BY pending_count DESC, theme_id ASC;

-- 2. Pending versions whose row ID is older than the theme's current published version
--    (would previously have regressed themes.current_version_id upon approval).
SELECT
  v.id AS pending_version_id,
  v.theme_id,
  v.version AS pending_version,
  t.current_version_id,
  cv.version AS current_version
FROM versions v
JOIN themes t ON t.id = v.theme_id
LEFT JOIN versions cv ON cv.id = t.current_version_id
WHERE v.status = 'pending'
  AND t.current_version_id IS NOT NULL
  AND v.id < t.current_version_id
ORDER BY v.theme_id ASC, v.id ASC;

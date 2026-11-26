-- Reviewable migration plan for cc-haha-skin v0.1.7 (D1 / SQLite).
-- Prerequisites:
--   1. Run `2026-11-27-single-pending-version-check.sql` (read-only) first.
--   2. If any theme has >1 pending version, manually reject/withdraw older duplicates
--      so each theme has at most 1 row with status='pending'.
--   3. Test against a temporary SQLite/D1 copy BEFORE any production approval.

-- Enforce at most one pending version per theme at the database level.
CREATE UNIQUE INDEX IF NOT EXISTS versions_one_pending_per_theme
  ON versions(theme_id) WHERE status = 'pending';

-- Upgrade review trigger so approving a version can never regress themes.current_version_id.
DROP TRIGGER IF EXISTS version_review_decided;
CREATE TRIGGER version_review_decided AFTER UPDATE OF status ON versions
  WHEN OLD.status = 'pending' AND NEW.status IN ('approved', 'rejected') BEGIN
  UPDATE themes SET current_version_id = CASE
      WHEN current_version_id IS NULL OR NEW.id > current_version_id THEN NEW.id
      ELSE current_version_id
    END,
    status = CASE WHEN status = 'removed' THEN 'removed' ELSE 'listed' END
    WHERE id = NEW.theme_id AND NEW.status = 'approved';
  INSERT INTO audit(at,actor_id,actor_login,action,target,detail) VALUES (
    NEW.reviewed_at,NEW.reviewer_id,(SELECT login FROM users WHERE id = NEW.reviewer_id),
    CASE NEW.status WHEN 'approved' THEN 'approve' ELSE 'reject' END,NEW.theme_id,
    NEW.name || ' ' || NEW.version || CASE NEW.status WHEN 'rejected' THEN ': ' || COALESCE(NEW.review_reason,'') ELSE '' END);
END;

-- Persist confirmed account-deletion progress before remote Firebase deletion (never stores passwords).
CREATE TABLE IF NOT EXISTS account_deletion_jobs (
  user_id INTEGER PRIMARY KEY,
  firebase_uid TEXT,
  status TEXT NOT NULL CHECK(status IN ('confirmed', 'remote-deleted')),
  requested_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Content-hash upload leases and cooled-off deferred GC for shared R2 objects.
CREATE TABLE IF NOT EXISTS blob_upload_leases (
  blob_key TEXT NOT NULL,
  lease_id TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (blob_key, lease_id)
);
CREATE INDEX IF NOT EXISTS blob_upload_leases_expires ON blob_upload_leases(expires_at);

CREATE TABLE IF NOT EXISTS blob_gc_deferred (
  blob_key TEXT PRIMARY KEY,
  reason TEXT NOT NULL,
  deferred_at TEXT NOT NULL,
  not_before TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS blob_gc_deferred_due ON blob_gc_deferred(not_before);

-- Strictly additive migration for cc-haha-skin (D1 / SQLite):
--   1. Structured `version_media` table + index + cleanup/sync triggers (replaces `instr(v.summary)`).
--   2. Monotonic `versions.version_rank` integer column + backfill + non-regressing `version_review_decided` trigger.
--   3. Lightweight `schema_meta` table for single-query cold-start migration gating.
-- Zero DROP TABLE or unguarded DELETE statements.

CREATE TABLE IF NOT EXISTS schema_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version INTEGER NOT NULL
);

-- Structured media key index (replaces full-table `instr(versions.summary, ...)` scans).
CREATE TABLE IF NOT EXISTS version_media (
  version_id INTEGER NOT NULL,
  media_key TEXT NOT NULL,
  PRIMARY KEY (version_id, media_key)
);

CREATE INDEX IF NOT EXISTS version_media_key ON version_media(media_key);
CREATE INDEX IF NOT EXISTS versions_picture_key ON versions(picture_key);
CREATE INDEX IF NOT EXISTS versions_pack_key ON versions(pack_key);

CREATE TRIGGER IF NOT EXISTS version_media_version_deleted AFTER DELETE ON versions BEGIN
  DELETE FROM version_media WHERE version_id = OLD.id;
END;

DROP TRIGGER IF EXISTS version_media_after_insert;
CREATE TRIGGER version_media_after_insert AFTER INSERT ON versions BEGIN
  INSERT OR IGNORE INTO version_media(version_id, media_key)
    SELECT NEW.id, NEW.picture_key
    WHERE NEW.picture_key IS NOT NULL
      AND typeof(NEW.picture_key) = 'text'
      AND length(NEW.picture_key) IN (74, 75)
      AND substr(NEW.picture_key, 1, 6) = 'media/'
      AND substr(NEW.picture_key, 7, 64) NOT GLOB '*[^0-9a-f]*'
      AND substr(NEW.picture_key, 71) IN ('.webp', '.png', '.jpg');
  INSERT OR IGNORE INTO version_media(version_id, media_key)
    SELECT NEW.id, json_extract(s.value, '$.key')
    FROM json_each(CASE WHEN json_valid(NEW.summary) AND json_type(NEW.summary, '$.stickers') = 'array' THEN json_extract(NEW.summary, '$.stickers') ELSE '[]' END) s
    WHERE s.type = 'object'
      AND typeof(json_extract(s.value, '$.key')) = 'text'
      AND length(json_extract(s.value, '$.key')) IN (74, 75)
      AND substr(json_extract(s.value, '$.key'), 1, 6) = 'media/'
      AND substr(json_extract(s.value, '$.key'), 7, 64) NOT GLOB '*[^0-9a-f]*'
      AND substr(json_extract(s.value, '$.key'), 71) IN ('.webp', '.png', '.jpg');
  INSERT OR IGNORE INTO version_media(version_id, media_key)
    SELECT NEW.id, json_extract(NEW.summary, '$.pet.key')
    WHERE json_valid(NEW.summary)
      AND typeof(json_extract(NEW.summary, '$.pet.key')) = 'text'
      AND length(json_extract(NEW.summary, '$.pet.key')) IN (74, 75)
      AND substr(json_extract(NEW.summary, '$.pet.key'), 1, 6) = 'media/'
      AND substr(json_extract(NEW.summary, '$.pet.key'), 7, 64) NOT GLOB '*[^0-9a-f]*'
      AND substr(json_extract(NEW.summary, '$.pet.key'), 71) IN ('.webp', '.png', '.jpg');
  INSERT OR IGNORE INTO version_media(version_id, media_key)
    SELECT NEW.id, json_extract(NEW.summary, '$.frameImage.key')
    WHERE json_valid(NEW.summary)
      AND typeof(json_extract(NEW.summary, '$.frameImage.key')) = 'text'
      AND length(json_extract(NEW.summary, '$.frameImage.key')) IN (74, 75)
      AND substr(json_extract(NEW.summary, '$.frameImage.key'), 1, 6) = 'media/'
      AND substr(json_extract(NEW.summary, '$.frameImage.key'), 7, 64) NOT GLOB '*[^0-9a-f]*'
      AND substr(json_extract(NEW.summary, '$.frameImage.key'), 71) IN ('.webp', '.png', '.jpg');
  INSERT OR IGNORE INTO version_media(version_id, media_key)
    SELECT NEW.id, json_extract(p.value, '$.key')
    FROM json_each(CASE WHEN json_valid(NEW.summary) AND json_type(NEW.summary, '$.particleSprites') = 'object' THEN json_extract(NEW.summary, '$.particleSprites') ELSE '{}' END) p
    WHERE p.type = 'object'
      AND typeof(json_extract(p.value, '$.key')) = 'text'
      AND length(json_extract(p.value, '$.key')) IN (74, 75)
      AND substr(json_extract(p.value, '$.key'), 1, 6) = 'media/'
      AND substr(json_extract(p.value, '$.key'), 7, 64) NOT GLOB '*[^0-9a-f]*'
      AND substr(json_extract(p.value, '$.key'), 71) IN ('.webp', '.png', '.jpg');
  INSERT OR IGNORE INTO version_media(version_id, media_key)
    SELECT NEW.id, CASE WHEN m.type = 'text' THEN m.value WHEN m.type = 'object' THEN json_extract(m.value, '$.key') END
    FROM json_each(CASE WHEN json_valid(NEW.summary) AND json_type(NEW.summary, '$.media') = 'array' THEN json_extract(NEW.summary, '$.media') ELSE '[]' END) m
    WHERE typeof(CASE WHEN m.type = 'text' THEN m.value WHEN m.type = 'object' THEN json_extract(m.value, '$.key') END) = 'text'
      AND length(CASE WHEN m.type = 'text' THEN m.value WHEN m.type = 'object' THEN json_extract(m.value, '$.key') END) IN (74, 75)
      AND substr(CASE WHEN m.type = 'text' THEN m.value WHEN m.type = 'object' THEN json_extract(m.value, '$.key') END, 1, 6) = 'media/'
      AND substr(CASE WHEN m.type = 'text' THEN m.value WHEN m.type = 'object' THEN json_extract(m.value, '$.key') END, 7, 64) NOT GLOB '*[^0-9a-f]*'
      AND substr(CASE WHEN m.type = 'text' THEN m.value WHEN m.type = 'object' THEN json_extract(m.value, '$.key') END, 71) IN ('.webp', '.png', '.jpg');
END;

DROP TRIGGER IF EXISTS version_media_after_update;
CREATE TRIGGER version_media_after_update AFTER UPDATE OF picture_key, summary ON versions BEGIN
  DELETE FROM version_media WHERE version_id = NEW.id;
  INSERT OR IGNORE INTO version_media(version_id, media_key)
    SELECT NEW.id, NEW.picture_key
    WHERE NEW.picture_key IS NOT NULL
      AND typeof(NEW.picture_key) = 'text'
      AND length(NEW.picture_key) IN (74, 75)
      AND substr(NEW.picture_key, 1, 6) = 'media/'
      AND substr(NEW.picture_key, 7, 64) NOT GLOB '*[^0-9a-f]*'
      AND substr(NEW.picture_key, 71) IN ('.webp', '.png', '.jpg');
  INSERT OR IGNORE INTO version_media(version_id, media_key)
    SELECT NEW.id, json_extract(s.value, '$.key')
    FROM json_each(CASE WHEN json_valid(NEW.summary) AND json_type(NEW.summary, '$.stickers') = 'array' THEN json_extract(NEW.summary, '$.stickers') ELSE '[]' END) s
    WHERE s.type = 'object'
      AND typeof(json_extract(s.value, '$.key')) = 'text'
      AND length(json_extract(s.value, '$.key')) IN (74, 75)
      AND substr(json_extract(s.value, '$.key'), 1, 6) = 'media/'
      AND substr(json_extract(s.value, '$.key'), 7, 64) NOT GLOB '*[^0-9a-f]*'
      AND substr(json_extract(s.value, '$.key'), 71) IN ('.webp', '.png', '.jpg');
  INSERT OR IGNORE INTO version_media(version_id, media_key)
    SELECT NEW.id, json_extract(NEW.summary, '$.pet.key')
    WHERE json_valid(NEW.summary)
      AND typeof(json_extract(NEW.summary, '$.pet.key')) = 'text'
      AND length(json_extract(NEW.summary, '$.pet.key')) IN (74, 75)
      AND substr(json_extract(NEW.summary, '$.pet.key'), 1, 6) = 'media/'
      AND substr(json_extract(NEW.summary, '$.pet.key'), 7, 64) NOT GLOB '*[^0-9a-f]*'
      AND substr(json_extract(NEW.summary, '$.pet.key'), 71) IN ('.webp', '.png', '.jpg');
  INSERT OR IGNORE INTO version_media(version_id, media_key)
    SELECT NEW.id, json_extract(NEW.summary, '$.frameImage.key')
    WHERE json_valid(NEW.summary)
      AND typeof(json_extract(NEW.summary, '$.frameImage.key')) = 'text'
      AND length(json_extract(NEW.summary, '$.frameImage.key')) IN (74, 75)
      AND substr(json_extract(NEW.summary, '$.frameImage.key'), 1, 6) = 'media/'
      AND substr(json_extract(NEW.summary, '$.frameImage.key'), 7, 64) NOT GLOB '*[^0-9a-f]*'
      AND substr(json_extract(NEW.summary, '$.frameImage.key'), 71) IN ('.webp', '.png', '.jpg');
  INSERT OR IGNORE INTO version_media(version_id, media_key)
    SELECT NEW.id, json_extract(p.value, '$.key')
    FROM json_each(CASE WHEN json_valid(NEW.summary) AND json_type(NEW.summary, '$.particleSprites') = 'object' THEN json_extract(NEW.summary, '$.particleSprites') ELSE '{}' END) p
    WHERE p.type = 'object'
      AND typeof(json_extract(p.value, '$.key')) = 'text'
      AND length(json_extract(p.value, '$.key')) IN (74, 75)
      AND substr(json_extract(p.value, '$.key'), 1, 6) = 'media/'
      AND substr(json_extract(p.value, '$.key'), 7, 64) NOT GLOB '*[^0-9a-f]*'
      AND substr(json_extract(p.value, '$.key'), 71) IN ('.webp', '.png', '.jpg');
  INSERT OR IGNORE INTO version_media(version_id, media_key)
    SELECT NEW.id, CASE WHEN m.type = 'text' THEN m.value WHEN m.type = 'object' THEN json_extract(m.value, '$.key') END
    FROM json_each(CASE WHEN json_valid(NEW.summary) AND json_type(NEW.summary, '$.media') = 'array' THEN json_extract(NEW.summary, '$.media') ELSE '[]' END) m
    WHERE typeof(CASE WHEN m.type = 'text' THEN m.value WHEN m.type = 'object' THEN json_extract(m.value, '$.key') END) = 'text'
      AND length(CASE WHEN m.type = 'text' THEN m.value WHEN m.type = 'object' THEN json_extract(m.value, '$.key') END) IN (74, 75)
      AND substr(CASE WHEN m.type = 'text' THEN m.value WHEN m.type = 'object' THEN json_extract(m.value, '$.key') END, 1, 6) = 'media/'
      AND substr(CASE WHEN m.type = 'text' THEN m.value WHEN m.type = 'object' THEN json_extract(m.value, '$.key') END, 7, 64) NOT GLOB '*[^0-9a-f]*'
      AND substr(CASE WHEN m.type = 'text' THEN m.value WHEN m.type = 'object' THEN json_extract(m.value, '$.key') END, 71) IN ('.webp', '.png', '.jpg');
END;

-- Backfill `version_media` strictly from structured fields (never scans `pet.description`).
INSERT OR IGNORE INTO version_media (version_id, media_key)
SELECT id, picture_key FROM versions
WHERE picture_key IS NOT NULL
  AND typeof(picture_key) = 'text'
  AND length(picture_key) IN (74, 75)
  AND substr(picture_key, 1, 6) = 'media/'
  AND substr(picture_key, 7, 64) NOT GLOB '*[^0-9a-f]*'
  AND substr(picture_key, 71) IN ('.webp', '.png', '.jpg');

INSERT OR IGNORE INTO version_media (version_id, media_key)
SELECT v.id, json_extract(s.value, '$.key')
FROM versions v, json_each(v.summary, '$.stickers') s
WHERE json_valid(v.summary)
  AND json_type(v.summary, '$.stickers') = 'array'
  AND s.type = 'object'
  AND typeof(json_extract(s.value, '$.key')) = 'text'
  AND length(json_extract(s.value, '$.key')) IN (74, 75)
  AND substr(json_extract(s.value, '$.key'), 1, 6) = 'media/'
  AND substr(json_extract(s.value, '$.key'), 7, 64) NOT GLOB '*[^0-9a-f]*'
  AND substr(json_extract(s.value, '$.key'), 71) IN ('.webp', '.png', '.jpg');

INSERT OR IGNORE INTO version_media (version_id, media_key)
SELECT id, json_extract(summary, '$.pet.key')
FROM versions
WHERE json_valid(summary)
  AND typeof(json_extract(summary, '$.pet.key')) = 'text'
  AND length(json_extract(summary, '$.pet.key')) IN (74, 75)
  AND substr(json_extract(summary, '$.pet.key'), 1, 6) = 'media/'
  AND substr(json_extract(summary, '$.pet.key'), 7, 64) NOT GLOB '*[^0-9a-f]*'
  AND substr(json_extract(summary, '$.pet.key'), 71) IN ('.webp', '.png', '.jpg');

INSERT OR IGNORE INTO version_media (version_id, media_key)
SELECT id, json_extract(summary, '$.frameImage.key')
FROM versions
WHERE json_valid(summary)
  AND typeof(json_extract(summary, '$.frameImage.key')) = 'text'
  AND length(json_extract(summary, '$.frameImage.key')) IN (74, 75)
  AND substr(json_extract(summary, '$.frameImage.key'), 1, 6) = 'media/'
  AND substr(json_extract(summary, '$.frameImage.key'), 7, 64) NOT GLOB '*[^0-9a-f]*'
  AND substr(json_extract(summary, '$.frameImage.key'), 71) IN ('.webp', '.png', '.jpg');

INSERT OR IGNORE INTO version_media (version_id, media_key)
SELECT v.id, json_extract(p.value, '$.key')
FROM versions v, json_each(v.summary, '$.particleSprites') p
WHERE json_valid(v.summary)
  AND json_type(v.summary, '$.particleSprites') = 'object'
  AND p.type = 'object'
  AND typeof(json_extract(p.value, '$.key')) = 'text'
  AND length(json_extract(p.value, '$.key')) IN (74, 75)
  AND substr(json_extract(p.value, '$.key'), 1, 6) = 'media/'
  AND substr(json_extract(p.value, '$.key'), 7, 64) NOT GLOB '*[^0-9a-f]*'
  AND substr(json_extract(p.value, '$.key'), 71) IN ('.webp', '.png', '.jpg');

INSERT OR IGNORE INTO version_media (version_id, media_key)
SELECT v.id, CASE WHEN m.type = 'text' THEN m.value WHEN m.type = 'object' THEN json_extract(m.value, '$.key') END
FROM versions v, json_each(v.summary, '$.media') m
WHERE json_valid(v.summary)
  AND json_type(v.summary, '$.media') = 'array'
  AND typeof(CASE WHEN m.type = 'text' THEN m.value WHEN m.type = 'object' THEN json_extract(m.value, '$.key') END) = 'text'
  AND length(CASE WHEN m.type = 'text' THEN m.value WHEN m.type = 'object' THEN json_extract(m.value, '$.key') END) IN (74, 75)
  AND substr(CASE WHEN m.type = 'text' THEN m.value WHEN m.type = 'object' THEN json_extract(m.value, '$.key') END, 1, 6) = 'media/'
  AND substr(CASE WHEN m.type = 'text' THEN m.value WHEN m.type = 'object' THEN json_extract(m.value, '$.key') END, 7, 64) NOT GLOB '*[^0-9a-f]*'
  AND substr(CASE WHEN m.type = 'text' THEN m.value WHEN m.type = 'object' THEN json_extract(m.value, '$.key') END, 71) IN ('.webp', '.png', '.jpg');

-- Add monotonic integer `version_rank` column (run once on pre-rank databases; `migrate()` checks PRAGMA table_info).
ALTER TABLE versions ADD COLUMN version_rank INTEGER NOT NULL DEFAULT 0;

UPDATE versions SET version_rank =
  MIN(9999, MAX(0, CAST(substr(version, 1, instr(version, '.') - 1) AS INTEGER))) * 100000000
  + MIN(9999, MAX(0, CAST(substr(substr(version, instr(version, '.') + 1), 1, instr(substr(version, instr(version, '.') + 1), '.') - 1) AS INTEGER))) * 10000
  + MIN(9999, MAX(0, CAST(substr(substr(version, instr(version, '.') + 1), instr(substr(version, instr(version, '.') + 1), '.') + 1) AS INTEGER)))
WHERE version_rank = 0
  AND instr(version, '.') > 1
  AND instr(substr(version, instr(version, '.') + 1), '.') > 1;

DROP TRIGGER IF EXISTS versions_fill_rank;
CREATE TRIGGER versions_fill_rank AFTER INSERT ON versions
  WHEN NEW.version_rank = 0 AND instr(NEW.version, '.') > 1
    AND instr(substr(NEW.version, instr(NEW.version, '.') + 1), '.') > 1 BEGIN
  UPDATE versions SET version_rank =
    MIN(9999, MAX(0, CAST(substr(NEW.version, 1, instr(NEW.version, '.') - 1) AS INTEGER))) * 100000000
    + MIN(9999, MAX(0, CAST(substr(substr(NEW.version, instr(NEW.version, '.') + 1), 1, instr(substr(NEW.version, instr(NEW.version, '.') + 1), '.') - 1) AS INTEGER))) * 10000
    + MIN(9999, MAX(0, CAST(substr(substr(NEW.version, instr(NEW.version, '.') + 1), instr(substr(NEW.version, instr(NEW.version, '.') + 1), '.') + 1) AS INTEGER)))
  WHERE id = NEW.id;
END;

DROP TRIGGER IF EXISTS version_review_decided;
CREATE TRIGGER version_review_decided AFTER UPDATE OF status ON versions
  WHEN OLD.status = 'pending' AND NEW.status IN ('approved', 'rejected') BEGIN
  UPDATE themes SET current_version_id = CASE
      WHEN current_version_id IS NULL THEN NEW.id
      WHEN NEW.version_rank > COALESCE((SELECT v.version_rank FROM versions v WHERE v.id = themes.current_version_id), -1) THEN NEW.id
      ELSE current_version_id
    END,
    status = CASE WHEN status = 'removed' THEN 'removed' ELSE 'listed' END
    WHERE id = NEW.theme_id AND NEW.status = 'approved';
  INSERT INTO audit(at,actor_id,actor_login,action,target,detail) VALUES (
    NEW.reviewed_at,NEW.reviewer_id,(SELECT login FROM users WHERE id = NEW.reviewer_id),
    CASE NEW.status WHEN 'approved' THEN 'approve' ELSE 'reject' END,NEW.theme_id,
    NEW.name || ' ' || NEW.version || CASE NEW.status WHEN 'rejected' THEN ': ' || COALESCE(NEW.review_reason,'') ELSE '' END);
END;

-- Intentionally do NOT stamp schema_meta.version here so runtime migrate() always reconciles
-- all additive sub-migrations and columns (e.g. auth_identities, review_settings, sweeping_until).

-- Per-word monotonic revisions, including every existing edit path and membership.
-- Existing entries begin at 0. Tombstones prevent ID reuse / ABA.
CREATE TABLE IF NOT EXISTS crossover_content_revisions (
  word_id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL CHECK(revision >= 1)
);
CREATE TRIGGER crossover_content_words_insert AFTER INSERT ON words BEGIN
  INSERT INTO crossover_content_revisions(word_id,revision) VALUES (NEW.id,1)
    ON CONFLICT(word_id) DO UPDATE SET revision=revision+1;
END;
CREATE TRIGGER crossover_content_words_delete AFTER DELETE ON words BEGIN
  INSERT INTO crossover_content_revisions(word_id,revision) VALUES (OLD.id,1)
    ON CONFLICT(word_id) DO UPDATE SET revision=revision+1;
END;
CREATE TRIGGER crossover_content_words_update AFTER UPDATE ON words BEGIN
  INSERT INTO crossover_content_revisions(word_id,revision) VALUES (NEW.id,1)
    ON CONFLICT(word_id) DO UPDATE SET revision=revision+1;
  INSERT INTO crossover_content_revisions(word_id,revision)
    SELECT OLD.id,1 WHERE OLD.id IS NOT NEW.id
    ON CONFLICT(word_id) DO UPDATE SET revision=revision+1;
END;
CREATE TRIGGER crossover_content_senses_insert AFTER INSERT ON senses BEGIN
  INSERT INTO crossover_content_revisions(word_id,revision) VALUES (NEW.word_id,1)
    ON CONFLICT(word_id) DO UPDATE SET revision=revision+1;
END;
CREATE TRIGGER crossover_content_senses_delete AFTER DELETE ON senses BEGIN
  INSERT INTO crossover_content_revisions(word_id,revision) VALUES (OLD.word_id,1)
    ON CONFLICT(word_id) DO UPDATE SET revision=revision+1;
END;
CREATE TRIGGER crossover_content_senses_update AFTER UPDATE ON senses BEGIN
  INSERT INTO crossover_content_revisions(word_id,revision) VALUES (NEW.word_id,1)
    ON CONFLICT(word_id) DO UPDATE SET revision=revision+1;
  INSERT INTO crossover_content_revisions(word_id,revision)
    SELECT OLD.word_id,1 WHERE OLD.word_id IS NOT NEW.word_id
    ON CONFLICT(word_id) DO UPDATE SET revision=revision+1;
END;
CREATE TRIGGER crossover_content_derivatives_insert AFTER INSERT ON derivatives BEGIN
  INSERT INTO crossover_content_revisions(word_id,revision) VALUES (NEW.word_id,1)
    ON CONFLICT(word_id) DO UPDATE SET revision=revision+1;
END;
CREATE TRIGGER crossover_content_derivatives_delete AFTER DELETE ON derivatives BEGIN
  INSERT INTO crossover_content_revisions(word_id,revision) VALUES (OLD.word_id,1)
    ON CONFLICT(word_id) DO UPDATE SET revision=revision+1;
END;
CREATE TRIGGER crossover_content_derivatives_update AFTER UPDATE ON derivatives BEGIN
  INSERT INTO crossover_content_revisions(word_id,revision) VALUES (NEW.word_id,1)
    ON CONFLICT(word_id) DO UPDATE SET revision=revision+1;
  INSERT INTO crossover_content_revisions(word_id,revision)
    SELECT OLD.word_id,1 WHERE OLD.word_id IS NOT NEW.word_id
    ON CONFLICT(word_id) DO UPDATE SET revision=revision+1;
END;
CREATE TRIGGER crossover_content_examples_insert AFTER INSERT ON examples BEGIN
  INSERT INTO crossover_content_revisions(word_id,revision) VALUES (NEW.word_id,1)
    ON CONFLICT(word_id) DO UPDATE SET revision=revision+1;
END;
CREATE TRIGGER crossover_content_examples_delete AFTER DELETE ON examples BEGIN
  INSERT INTO crossover_content_revisions(word_id,revision) VALUES (OLD.word_id,1)
    ON CONFLICT(word_id) DO UPDATE SET revision=revision+1;
END;
CREATE TRIGGER crossover_content_examples_update AFTER UPDATE ON examples BEGIN
  INSERT INTO crossover_content_revisions(word_id,revision) VALUES (NEW.word_id,1)
    ON CONFLICT(word_id) DO UPDATE SET revision=revision+1;
  INSERT INTO crossover_content_revisions(word_id,revision)
    SELECT OLD.word_id,1 WHERE OLD.word_id IS NOT NEW.word_id
    ON CONFLICT(word_id) DO UPDATE SET revision=revision+1;
END;
CREATE TRIGGER crossover_content_tags_insert AFTER INSERT ON tags BEGIN
  INSERT INTO crossover_content_revisions(word_id,revision) VALUES (NEW.word_id,1)
    ON CONFLICT(word_id) DO UPDATE SET revision=revision+1;
END;
CREATE TRIGGER crossover_content_tags_delete AFTER DELETE ON tags BEGIN
  INSERT INTO crossover_content_revisions(word_id,revision) VALUES (OLD.word_id,1)
    ON CONFLICT(word_id) DO UPDATE SET revision=revision+1;
END;
CREATE TRIGGER crossover_content_tags_update AFTER UPDATE ON tags BEGIN
  INSERT INTO crossover_content_revisions(word_id,revision) VALUES (NEW.word_id,1)
    ON CONFLICT(word_id) DO UPDATE SET revision=revision+1;
  INSERT INTO crossover_content_revisions(word_id,revision)
    SELECT OLD.word_id,1 WHERE OLD.word_id IS NOT NEW.word_id
    ON CONFLICT(word_id) DO UPDATE SET revision=revision+1;
END;
CREATE TRIGGER crossover_content_list_items_insert AFTER INSERT ON list_items BEGIN
  INSERT INTO crossover_content_revisions(word_id,revision) VALUES (NEW.word_id,1)
    ON CONFLICT(word_id) DO UPDATE SET revision=revision+1;
END;
CREATE TRIGGER crossover_content_list_items_delete AFTER DELETE ON list_items BEGIN
  INSERT INTO crossover_content_revisions(word_id,revision) VALUES (OLD.word_id,1)
    ON CONFLICT(word_id) DO UPDATE SET revision=revision+1;
END;
CREATE TRIGGER crossover_content_list_items_update AFTER UPDATE ON list_items BEGIN
  INSERT INTO crossover_content_revisions(word_id,revision) VALUES (NEW.word_id,1)
    ON CONFLICT(word_id) DO UPDATE SET revision=revision+1;
  INSERT INTO crossover_content_revisions(word_id,revision)
    SELECT OLD.word_id,1 WHERE OLD.word_id IS NOT NEW.word_id
    ON CONFLICT(word_id) DO UPDATE SET revision=revision+1;
END;

-- IPA editorial corrections intentionally do not start paid audio generation.
-- A hold is per primary word; stale audio is still hidden by the existing
-- stale_primary_audio_after_word_pronunciation_update trigger. No old audio
-- object is deleted. Only a separately approved future audio action may release.
CREATE TABLE IF NOT EXISTS crossover_audio_holds (
  word_id TEXT PRIMARY KEY REFERENCES words(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT(datetime('now'))
);
DROP TRIGGER IF EXISTS enqueue_primary_audio_after_word_insert;
DROP TRIGGER IF EXISTS refresh_primary_audio_job_after_word_update;
DROP TRIGGER IF EXISTS enqueue_primary_audio_after_crossover_insert;
CREATE TRIGGER enqueue_primary_audio_after_word_insert
AFTER INSERT ON words
WHEN TRIM(COALESCE(NEW.pronunciation, '')) <> ''
 AND NOT EXISTS (SELECT 1 FROM crossover_audio_holds h WHERE h.word_id=NEW.id)
 AND EXISTS (
   SELECT 1 FROM list_items li
   WHERE li.list_id = 'crossover-v3' AND li.word_id = NEW.id
 )
BEGIN
  INSERT OR IGNORE INTO word_audio_jobs (word_id, variant_key)
  VALUES (NEW.id, 'primary');
END;
CREATE TRIGGER refresh_primary_audio_job_after_word_update
AFTER UPDATE OF spelling, pronunciation ON words
WHEN OLD.spelling IS NOT NEW.spelling OR OLD.pronunciation IS NOT NEW.pronunciation
BEGIN
  DELETE FROM word_audio_jobs
  WHERE word_id = NEW.id AND variant_key = 'primary';

  INSERT INTO word_audio_jobs (word_id, variant_key)
  SELECT NEW.id, 'primary'
  WHERE TRIM(COALESCE(NEW.pronunciation, '')) <> ''
    AND NOT EXISTS (SELECT 1 FROM crossover_audio_holds h WHERE h.word_id=NEW.id)
    AND EXISTS (
      SELECT 1 FROM list_items li
      WHERE li.list_id = 'crossover-v3' AND li.word_id = NEW.id
    );
END;
CREATE TRIGGER enqueue_primary_audio_after_crossover_insert
AFTER INSERT ON list_items
WHEN NEW.list_id = 'crossover-v3'
BEGIN
  INSERT OR IGNORE INTO word_audio_jobs (word_id, variant_key)
  SELECT w.id, 'primary'
  FROM words w
  WHERE w.id = NEW.word_id
    AND TRIM(COALESCE(w.pronunciation, '')) <> ''
    AND NOT EXISTS (SELECT 1 FROM crossover_audio_holds h WHERE h.word_id=w.id)
    AND NOT EXISTS (
      SELECT 1 FROM word_audio a
      WHERE a.word_id = w.id
        AND a.variant_key = 'primary'
        AND a.is_stale = 0
    );
END;

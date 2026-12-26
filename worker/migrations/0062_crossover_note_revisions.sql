-- Monotonic revision for the shared word master's memo only. Existing entries
-- start at 0; any later memo change (editor, MCP or import) invalidates previews.
-- Keep tombstones so reusing a deleted ID cannot revive an old preview.
CREATE TABLE IF NOT EXISTS crossover_note_revisions (
  word_id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL CHECK(revision >= 1)
);
CREATE TRIGGER crossover_note_revision_insert AFTER INSERT ON words BEGIN
  INSERT INTO crossover_note_revisions(word_id, revision) VALUES (NEW.id, 1)
    ON CONFLICT(word_id) DO UPDATE SET revision = revision + 1;
END;
CREATE TRIGGER crossover_note_revision_update AFTER UPDATE OF notes ON words
WHEN OLD.notes IS NOT NEW.notes BEGIN
  INSERT INTO crossover_note_revisions(word_id, revision) VALUES (NEW.id, 1)
    ON CONFLICT(word_id) DO UPDATE SET revision = revision + 1;
END;
CREATE TRIGGER crossover_note_revision_delete AFTER DELETE ON words BEGIN
  INSERT INTO crossover_note_revisions(word_id, revision) VALUES (OLD.id, 1)
    ON CONFLICT(word_id) DO UPDATE SET revision = revision + 1;
END;

-- Notebook membership version covers all editing entry points. Restrict to
-- current Crossover, not other lists or the shared word master.
CREATE TABLE IF NOT EXISTS crossover_membership_revision (
  id INTEGER PRIMARY KEY CHECK(id=1),
  revision INTEGER NOT NULL CHECK(revision>=0)
);
INSERT OR IGNORE INTO crossover_membership_revision(id,revision) VALUES (1,0);
CREATE TRIGGER crossover_membership_insert AFTER INSERT ON list_items
WHEN NEW.list_id='crossover-v3' BEGIN
  UPDATE crossover_membership_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_membership_update AFTER UPDATE ON list_items
WHEN OLD.list_id='crossover-v3' OR NEW.list_id='crossover-v3' BEGIN
  UPDATE crossover_membership_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_membership_delete AFTER DELETE ON list_items
WHEN OLD.list_id='crossover-v3' BEGIN
  UPDATE crossover_membership_revision SET revision=revision+1 WHERE id=1;
END;

-- D1 batch transactions fail together on a violated CHECK. Use a transient
-- guard row to recheck membership revision and all dependency predicates.
CREATE TABLE IF NOT EXISTS crossover_audit_guard (
  id TEXT PRIMARY KEY,
  valid INTEGER NOT NULL CHECK(valid=1)
);

-- Scoped replacement reviews use a separate content revision so a newly
-- introduced memo/phrase/derivative/idiom reference invalidates the preview.
-- Word-master tags also contribute to the preview's direct coverage evidence.
CREATE TABLE IF NOT EXISTS crossover_reference_revision (
  id INTEGER PRIMARY KEY CHECK(id=1),
  revision INTEGER NOT NULL CHECK(revision>=0)
);
INSERT OR IGNORE INTO crossover_reference_revision(id,revision) VALUES (1,0);
CREATE TRIGGER crossover_ref_words_insert AFTER INSERT ON words BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_words_update AFTER UPDATE ON words BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_words_delete AFTER DELETE ON words BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_senses_insert AFTER INSERT ON senses BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_senses_update AFTER UPDATE ON senses BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_senses_delete AFTER DELETE ON senses BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_examples_insert AFTER INSERT ON examples BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_examples_update AFTER UPDATE ON examples BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_examples_delete AFTER DELETE ON examples BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_derivatives_insert AFTER INSERT ON derivatives BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_derivatives_update AFTER UPDATE ON derivatives BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_derivatives_delete AFTER DELETE ON derivatives BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_tags_insert AFTER INSERT ON tags BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_tags_update AFTER UPDATE ON tags BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_tags_delete AFTER DELETE ON tags BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_idioms_insert AFTER INSERT ON idioms BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_idioms_update AFTER UPDATE ON idioms BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_idioms_delete AFTER DELETE ON idioms BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_idiom_senses_insert AFTER INSERT ON idiom_senses BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_idiom_senses_update AFTER UPDATE ON idiom_senses BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_idiom_senses_delete AFTER DELETE ON idiom_senses BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_idiom_word_refs_insert AFTER INSERT ON idiom_word_refs BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_idiom_word_refs_update AFTER UPDATE ON idiom_word_refs BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_idiom_word_refs_delete AFTER DELETE ON idiom_word_refs BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_idiom_sections_insert AFTER INSERT ON idiom_sections BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_idiom_sections_update AFTER UPDATE ON idiom_sections BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER crossover_ref_idiom_sections_delete AFTER DELETE ON idiom_sections BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;

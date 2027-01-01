-- A structural selection never merges or deletes the original idiom records.
CREATE TABLE crossover_idiom_relations (
  list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE CHECK(list_id='crossover-v3'),
  source_id TEXT NOT NULL REFERENCES idioms(id) ON DELETE RESTRICT,
  target_id TEXT NOT NULL REFERENCES idioms(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK(kind IN ('synonym','alternate','antonym')),
  note TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL CHECK(sort_order>=1),
  PRIMARY KEY(list_id,source_id,target_id,kind),
  CHECK(source_id<>target_id)
);
CREATE INDEX crossover_idiom_relations_target ON crossover_idiom_relations(list_id,target_id);
CREATE TABLE crossover_idiom_reorganization_history (
  id TEXT PRIMARY KEY,
  list_id TEXT NOT NULL CHECK(list_id='crossover-v3'),
  plan_hash TEXT NOT NULL UNIQUE,
  preview_hash TEXT NOT NULL,
  expected_revision INTEGER NOT NULL,
  shared_revision INTEGER NOT NULL,
  applied_revision INTEGER NOT NULL,
  actor TEXT NOT NULL,
  plan_json TEXT NOT NULL CHECK(json_valid(plan_json)),
  before_json TEXT NOT NULL CHECK(json_valid(before_json)),
  content_hash TEXT NOT NULL,
  applied_at TEXT NOT NULL,
  rolled_back_revision INTEGER,
  rolled_back_by TEXT,
  rolled_back_at TEXT
);
CREATE TRIGGER crossover_idiom_relation_insert_guard BEFORE INSERT ON crossover_idiom_relations BEGIN
  SELECT RAISE(ABORT,'Idiom relation endpoints must belong to the same notebook')
  WHERE NOT EXISTS(SELECT 1 FROM idioms WHERE id=NEW.source_id AND list_id=NEW.list_id)
     OR NOT EXISTS(SELECT 1 FROM idioms WHERE id=NEW.target_id AND list_id=NEW.list_id);
END;
CREATE TRIGGER crossover_idiom_relation_update_guard BEFORE UPDATE ON crossover_idiom_relations BEGIN
  SELECT RAISE(ABORT,'Idiom relation endpoints must belong to the same notebook')
  WHERE NOT EXISTS(SELECT 1 FROM idioms WHERE id=NEW.source_id AND list_id=NEW.list_id)
     OR NOT EXISTS(SELECT 1 FROM idioms WHERE id=NEW.target_id AND list_id=NEW.list_id);
END;
CREATE TRIGGER crossover_idiom_relation_insert AFTER INSERT ON crossover_idiom_relations BEGIN
  UPDATE idiom_mcp_revision SET revision=revision+1 WHERE id=1;
  INSERT INTO viewer_snapshot_dirty(list_id,kind,section_key,revision)
  SELECT NEW.list_id,'idiom-index','',lower(hex(randomblob(16))) WHERE 1
  ON CONFLICT(list_id,kind,section_key) DO UPDATE SET revision=excluded.revision;
  INSERT INTO viewer_snapshot_dirty(list_id,kind,section_key,revision)
  SELECT DISTINCT i.list_id,'idiom-section',i.section_key,lower(hex(randomblob(16))) FROM idioms i WHERE i.id IN(NEW.source_id,NEW.target_id)
  ON CONFLICT(list_id,kind,section_key) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER crossover_idiom_relation_delete AFTER DELETE ON crossover_idiom_relations BEGIN
  UPDATE idiom_mcp_revision SET revision=revision+1 WHERE id=1;
  INSERT INTO viewer_snapshot_dirty(list_id,kind,section_key,revision)
  SELECT OLD.list_id,'idiom-index','',lower(hex(randomblob(16))) WHERE 1
  ON CONFLICT(list_id,kind,section_key) DO UPDATE SET revision=excluded.revision;
  INSERT INTO viewer_snapshot_dirty(list_id,kind,section_key,revision)
  SELECT DISTINCT i.list_id,'idiom-section',i.section_key,lower(hex(randomblob(16))) FROM idioms i WHERE i.id IN(OLD.source_id,OLD.target_id)
  ON CONFLICT(list_id,kind,section_key) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER crossover_idiom_relation_update AFTER UPDATE ON crossover_idiom_relations BEGIN
  UPDATE idiom_mcp_revision SET revision=revision+1 WHERE id=1;
  INSERT INTO viewer_snapshot_dirty(list_id,kind,section_key,revision)
  SELECT NEW.list_id,'idiom-index','',lower(hex(randomblob(16))) WHERE 1
  ON CONFLICT(list_id,kind,section_key) DO UPDATE SET revision=excluded.revision;
  INSERT INTO viewer_snapshot_dirty(list_id,kind,section_key,revision)
  SELECT DISTINCT i.list_id,'idiom-section',i.section_key,lower(hex(randomblob(16))) FROM idioms i WHERE i.id IN(OLD.source_id,OLD.target_id,NEW.source_id,NEW.target_id)
  ON CONFLICT(list_id,kind,section_key) DO UPDATE SET revision=excluded.revision;
END;
-- Relation labels are derived from existing source text. If that source later
-- changes, also refresh its related entry's section snapshot.
CREATE TRIGGER crossover_idiom_relation_phrase_changed AFTER UPDATE OF phrase,hidden,section_key ON idioms BEGIN
  INSERT INTO viewer_snapshot_dirty(list_id,kind,section_key,revision)
  SELECT DISTINCT i.list_id,'idiom-section',i.section_key,lower(hex(randomblob(16)))
  FROM crossover_idiom_relations r JOIN idioms i ON i.id IN(r.source_id,r.target_id)
  WHERE NEW.id IN(r.source_id,r.target_id)
  ON CONFLICT(list_id,kind,section_key) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER crossover_idiom_relation_sense_insert AFTER INSERT ON idiom_senses BEGIN
  INSERT INTO viewer_snapshot_dirty(list_id,kind,section_key,revision)
  SELECT DISTINCT i.list_id,'idiom-section',i.section_key,lower(hex(randomblob(16)))
  FROM crossover_idiom_relations r JOIN idioms i ON i.id IN(r.source_id,r.target_id)
  WHERE NEW.idiom_id IN(r.source_id,r.target_id)
  ON CONFLICT(list_id,kind,section_key) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER crossover_idiom_relation_sense_update AFTER UPDATE ON idiom_senses BEGIN
  INSERT INTO viewer_snapshot_dirty(list_id,kind,section_key,revision)
  SELECT DISTINCT i.list_id,'idiom-section',i.section_key,lower(hex(randomblob(16)))
  FROM crossover_idiom_relations r JOIN idioms i ON i.id IN(r.source_id,r.target_id)
  WHERE OLD.idiom_id IN(r.source_id,r.target_id) OR NEW.idiom_id IN(r.source_id,r.target_id)
  ON CONFLICT(list_id,kind,section_key) DO UPDATE SET revision=excluded.revision;
END;
CREATE TRIGGER crossover_idiom_relation_sense_delete BEFORE DELETE ON idiom_senses BEGIN
  INSERT INTO viewer_snapshot_dirty(list_id,kind,section_key,revision)
  SELECT DISTINCT i.list_id,'idiom-section',i.section_key,lower(hex(randomblob(16)))
  FROM crossover_idiom_relations r JOIN idioms i ON i.id IN(r.source_id,r.target_id)
  WHERE OLD.idiom_id IN(r.source_id,r.target_id)
  ON CONFLICT(list_id,kind,section_key) DO UPDATE SET revision=excluded.revision;
END;

-- A phrase-review now resolves links using each affected notebook's actual
-- membership and hierarchy. Invalidate any preview when those inputs change.
-- Only revision metadata changes; existing words, idioms and memberships are untouched.
CREATE TRIGGER IF NOT EXISTS crossover_ref_list_items_insert AFTER INSERT ON list_items BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS crossover_ref_list_items_update AFTER UPDATE ON list_items BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS crossover_ref_list_items_delete AFTER DELETE ON list_items BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS crossover_ref_chapters_insert AFTER INSERT ON chapters BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS crossover_ref_chapters_update AFTER UPDATE ON chapters BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS crossover_ref_chapters_delete AFTER DELETE ON chapters BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS crossover_ref_sections_insert AFTER INSERT ON sections BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS crossover_ref_sections_update AFTER UPDATE ON sections BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS crossover_ref_sections_delete AFTER DELETE ON sections BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS crossover_ref_section_labels_insert AFTER INSERT ON section_labels BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS crossover_ref_section_labels_update AFTER UPDATE ON section_labels BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS crossover_ref_section_labels_delete AFTER DELETE ON section_labels BEGIN
  UPDATE crossover_reference_revision SET revision=revision+1 WHERE id=1;
END;

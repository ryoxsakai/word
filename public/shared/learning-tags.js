export const CEFR_LEVELS = Object.freeze(["A1", "A2", "B1", "B2", "C1", "C2"]);

const CEFR_LEVEL_SET = new Set(CEFR_LEVELS);

export function normalizeCefrLevel(value) {
  const level = String(value || "").trim().toUpperCase();
  return CEFR_LEVEL_SET.has(level) ? level : "";
}

// Oxford 5000の公式値を優先し、未収録語だけ暫定CEFRで補う。
export function effectiveCefrLevel(tags = {}) {
  return normalizeCefrLevel(tags.oxford5000) || normalizeCefrLevel(tags.cefr_provisional);
}

export function cefrLevelClass(level) {
  const normalized = normalizeCefrLevel(level);
  return normalized ? `cefr-${normalized.toLowerCase()}` : "";
}

// Confirmed membership in the Works EX series, not an inference from CEFR.
export const EIKEN_EX_GRADES = Object.freeze(["準2級", "2級", "準1級"]);
export function eikenExGrade(tags = {}) {
  const grade = String(tags?.eiken || "").trim();
  return EIKEN_EX_GRADES.includes(grade) ? grade : "";
}
export const EIKEN_LEARNING_GRADES = Object.freeze([...EIKEN_EX_GRADES, "1級"]);
export function eikenEstimateGrade(tags = {}) {
  const grade = String(tags?.eiken_estimate || "").trim();
  return EIKEN_LEARNING_GRADES.includes(grade) ? grade : "";
}
export function effectiveEikenLearningGrade(tags = {}) {
  return eikenExGrade(tags) || eikenEstimateGrade(tags);
}
export function eikenExBadgeLabel(grade) {
  return EIKEN_LEARNING_GRADES.includes(grade) ? "英" + grade.replace("準","凖").replace("級","") : "";
}
export function matchLearningLevel(tags, selection) {
  if (!selection || selection === "all") return true;
  if (selection.startsWith("ex:")) {
    const level = EIKEN_EX_GRADES.indexOf(eikenExGrade(tags));
    const maximum = EIKEN_EX_GRADES.indexOf(selection.slice(3));
    return level >= 0 && maximum >= 0 && level <= maximum;
  }
  if (selection.startsWith("learn:")) {
    const level = EIKEN_LEARNING_GRADES.indexOf(effectiveEikenLearningGrade(tags));
    const maximum = EIKEN_LEARNING_GRADES.indexOf(selection.slice(6));
    return level >= 0 && maximum >= 0 && level <= maximum;
  }
  const level = CEFR_LEVELS.indexOf(effectiveCefrLevel(tags));
  const maximum = CEFR_LEVELS.indexOf(selection);
  return level >= 0 && maximum >= 0 && level <= maximum;
}

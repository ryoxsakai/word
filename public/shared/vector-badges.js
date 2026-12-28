import { BADGE_GLYPHS } from './vector-badge-glyphs.js';

// Render badge shapes and glyph outlines, not SVG <text>. The label remains on
// the wrapper for assistive technology and editor event delegation.
const NS = 'http://www.w3.org/2000/svg';
const NOTE_LABELS = Object.freeze({ 派生語:'派', 不規則:'活', 語源:'源', 類義語:'類', 同義語:'類', 対義語:'対', 関連語:'関', メモ:'メ' });
const ATTR = 'data-vector-badge-version';
const round = n => Number(n.toFixed(3));
function node(doc, name, attrs = {}) {
  const el = doc.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
}
function layout(label) {
  let pen = 0, xMin = Infinity, yMin = Infinity, xMax = -Infinity, yMax = -Infinity;
  const paths = [];
  for (const ch of label) {
    const glyph = BADGE_GLYPHS[ch];
    if (!glyph) return null; // Never silently erase a future/custom label.
    const [advance, box, d] = glyph;
    if (box) {
      xMin = Math.min(xMin, pen + box[0]); yMin = Math.min(yMin, box[1]);
      xMax = Math.max(xMax, pen + box[2]); yMax = Math.max(yMax, box[3]);
      paths.push({ d, pen });
    }
    pen += advance;
  }
  return paths.length ? { paths, xMin, yMin, xMax, yMax } : null;
}
export function badgeSvg(label, { square = false, outline = false, memo = false, dashed = false, doc = document } = {}) {
  const glyphs = outline || memo ? null : layout(label);
  if (!outline && !memo && !glyphs) return null;
  const width = square ? 24 : /^AWL(?: |$)/.test(label)
    ? Math.max(42, Math.ceil(glyphs.xMax - glyphs.xMin + 12))
    : Math.max(24, [...label].length * 16 + 10);
  const svg = node(doc, 'svg', { viewBox: `0 0 ${width} 24`, 'aria-hidden': 'true', focusable: 'false' });
  svg.style.width = `${width / 16}em`; svg.style.height = '1.5em';
  if (memo) {
    svg.append(node(doc, 'path', { d: 'M6 4L19 12 6 20Z', fill: 'currentColor' }));
    return svg;
  }
  const rect = node(doc, 'rect', { x: 1, y: 1, width: width - 2, height: 22, rx: outline ? 0 : 3,
    fill: outline ? 'none' : 'currentColor', stroke: 'currentColor', 'stroke-width': 1.2 });
  if (!outline) rect.setAttribute('fill-opacity', '.1');
  if (dashed) rect.setAttribute('stroke-dasharray', '2 2');
  svg.append(rect);
  if (!outline) {
    const { paths, xMin, yMin, xMax, yMax } = glyphs;
    // Optical centre by the actual ink bounds; guarantee at least 4 viewBox
    // units horizontally and vertically between outlines and the border.
    const scale = Math.min(1, (width - 8) / (xMax - xMin), 16 / (yMax - yMin));
    const offsetX = width / 2 - scale * (xMin + xMax) / 2;
    const offsetY = 12 - scale * (yMin + yMax) / 2;
    const g = node(doc, 'g', { fill: 'currentColor', 'data-badge-outlines': '', transform: `translate(${round(offsetX)} ${round(offsetY)}) scale(${round(scale)})` });
    for (const { d, pen } of paths) g.append(node(doc, 'path', { d, transform: `translate(${round(pen)} 0)` }));
    svg.append(g);
  }
  return svg;
}

export function vectorizeBadges(root) {
  if (!root) return;
  root.querySelectorAll(`.pos-badge:not([${ATTR}]), .notes-label:not([${ATTR}]), .learning-badge:not([${ATTR}]), .caution-badge:not([${ATTR}])`).forEach(badge => {
    const full = badge.getAttribute('aria-label') || badge.textContent.trim();
    if (!full) return;
    const note = badge.classList.contains('notes-label');
    const label = note ? NOTE_LABELS[full] || full : full;
    const square = [...label].length === 1;
    const svg = badgeSvg(label, { square, memo: note && full === 'メモ', dashed: badge.classList.contains('edit-empty-badge'), doc: badge.ownerDocument });
    if (!svg) {
      // Old cached SVGs may contain unsupported text; restore the full label.
      if (badge.classList.contains('vector-badge')) {
        badge.replaceChildren(badge.ownerDocument.createTextNode(full));
        badge.classList.remove('vector-badge', 'vector-note-badge');
      }
      badge.classList.add('vector-badge-fallback');
      badge.setAttribute(ATTR, 'fallback');
      return;
    }
    badge.setAttribute('aria-label', full);
    badge.setAttribute('role', 'img');
    if (!badge.title) badge.title = full;
    badge.setAttribute(ATTR, '2');
    badge.classList.add('vector-badge');
    badge.classList.toggle('vector-note-badge', note && square);
    badge.replaceChildren(svg);
  });
  // Also normalize old snapshots and editor updates' phrase markers.
  root.querySelectorAll('.entry').forEach(entry => {
    entry.querySelectorAll('.example-line > .bullet.hollow').forEach((bullet, index) => {
      bullet.classList.toggle('phrase-first', index === 0);
      if (!bullet.querySelector('svg')) bullet.replaceChildren(badgeSvg('', { square: true, outline: true, doc: bullet.ownerDocument }));
    });
  });
}

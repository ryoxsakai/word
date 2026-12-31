(() => {
  const params = new URLSearchParams(location.search);
  const threeColumns = params.get('columns') === '3';
  if (!params.has('testPrint')) {
    const select = document.getElementById('printPartSelect');
    function addTestOption() {
      if (!select) return;
      if (!select.querySelector('[value="test"]')) {
        select.append(new Option('テスト用・2カラム（Chapter 1・Section 1〜3）', 'test'));
        select.value = 'test';
      }
      if (!select.querySelector('[value="test3"]')) {
        select.append(new Option('テスト用・3カラム（Chapter 1・Section 1〜3）', 'test3'));
      }
    }
    addTestOption();
    if (select) new MutationObserver(addTestOption).observe(select, {childList: true});
    document.getElementById('printBookBtn')?.addEventListener('click', (event) => {
      if (!['test', 'test3'].includes(select.value)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const url = new URL(location.href);
      url.search = new URLSearchParams({mode: 'print', testPrint: '1', pageSize: document.getElementById('printPageSize').value});
      if (select.value === 'test3') url.searchParams.set('columns', '3');
      window.open(url, '_blank', 'noopener');
    }, true);
    return;
  }

  document.title = `crossover - Chapter 1 Section 1-22 - ${threeColumns ? '3' : '2'} columns`;
  document.documentElement.dataset.theme = 'light';
  document.body.className = 'layout-test';
  document.body.classList.toggle('layout-three', threeColumns);
  document.body.dataset.printPagination = 'test';
  document.body.dataset.printPart = 'chapter';
  document.body.style.setProperty('--print-font-size', '10pt');
  document.body.style.setProperty('--print-line-height', '1.5');
  const list = document.getElementById('wordList');
  for (const node of [...document.body.children]) {
    if (node !== list && !['SCRIPT', 'STYLE'].includes(node.tagName)) node.remove();
  }
  list.classList.add('is-active');
  list.setAttribute('aria-hidden', 'false');
  const sections = [...list.querySelectorAll('.section-group')];
  if (sections.length !== 22 || list.querySelectorAll('.entry').length !== 440) throw new Error('Unexpected Chapter 1 scope');
  const manifest = [];
  for (const entry of list.querySelectorAll('.entry')) {
    const body = entry.querySelector('.entry-body');
    const card = entry.querySelector('.entry-card');
    const head = entry.querySelector('.entry-head');
    const notes = entry.querySelector('.entry-notes');
    const picture = entry.querySelector('.entry-illustration');
    const number = entry.querySelector('.entry-no');
    const left = document.createElement('div');
    left.className = 'test-main';
    const right = document.createElement('div');
    right.className = 'test-detail';
    const badges = document.createElement('div');
    badges.className = 'test-badges';
    head.querySelectorAll('.learning-badge, .caution-badge').forEach(node => badges.append(node));
    head.append(badges);
    left.append(number, head);
    if (picture) right.append(picture);
    if (notes) right.append(notes);
    for (const node of [...card.children]) left.append(node);
    for (const node of [...body.children]) {
      if (!node.classList.contains('entry-content')) left.append(node);
    }
    // Preserve head-first ordering after moving all optional source blocks.
    left.insertBefore(head, number.nextSibling);
    if (threeColumns) {
      entry.dataset.parity = Number(entry.dataset.no) % 2 ? 'odd' : 'even';
      number.dataset.digits = String(number.textContent.trim().length);
      const middle = document.createElement('div');
      middle.className = 'test-phrases';
      left.querySelectorAll('.example-list').forEach(node => middle.append(node));
      entry.replaceChildren(left, middle, right);
    } else {
      entry.replaceChildren(left, right);
    }
    manifest.push({id: entry.dataset.wordId, no: entry.dataset.no, examples: entry.querySelectorAll('.example-line').length, notes: entry.querySelectorAll('.notes-block').length});
  }
  list.querySelectorAll('.speak-btn, .copy-link-btn, .section-loading, .section-load-error').forEach(node => node.remove());
  list.querySelectorAll('.blank-toggle').forEach(node => node.replaceWith(document.createTextNode(node.textContent)));
  list.querySelectorAll('.memo-badge').forEach(node => {
    const marker = document.createElement('span');
    marker.className = 'memo-marker';
    marker.textContent = '▶︎';
    marker.setAttribute('aria-label', 'メモ');
    node.replaceWith(marker);
  });
  if (threeColumns) {
    list.querySelectorAll('.section-entries').forEach(section => {
      section.querySelector('.entry')?.classList.add('test-section-first');
    });
    list.querySelectorAll('.test-phrases .example-line > .bullet').forEach(bullet => {
      bullet.textContent = '';
      bullet.classList.add('phrase-square');
      bullet.setAttribute('aria-hidden', 'true');
    });
    const shortLabels = {'派生語': '派', '類義語': '類', '対義語': '対', '関連語': '関', '不規則': '活', '語源': '源'};
    list.querySelectorAll('.notes-label-text').forEach(node => {
      const original = node.textContent.trim();
      if (shortLabels[original]) {
        node.textContent = shortLabels[original];
        node.parentElement.setAttribute('aria-label', original);
        node.parentElement.title = original;
      }
      node.classList.add('badge-ink');
    });
    list.querySelectorAll('.learning-badge,.caution-badge,.pos-badge').forEach(badge => {
      for (const node of [...badge.childNodes]) {
        if (node.nodeType !== Node.TEXT_NODE || !node.textContent.trim()) continue;
        const ink = document.createElement('span');
        ink.className = 'badge-ink';
        ink.textContent = node.textContent.trim();
        node.replaceWith(ink);
      }
    });
  }
  // SVG keeps borders and glyphs in one coordinate system during PDF printing.
  const measureContext = document.createElement('canvas').getContext('2d');
  window.centerBadgeInk = () => {
    if (!threeColumns) return;
    list.querySelectorAll('.test-main .sense-line').forEach(row => {
      const badge = row.querySelector(':scope > .pos-badge');
      const meaning = row.querySelector('.sense-meaning');
      if (!badge || !meaning) return;
      badge.style.transform = 'none';
      const style = getComputedStyle(meaning);
      measureContext.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const metrics = measureContext.measureText(meaning.textContent);
      const baseline = document.createElement('span');
      baseline.className = 'badge-baseline';
      meaning.prepend(baseline);
      const glyphCenter = baseline.getBoundingClientRect().top + (metrics.actualBoundingBoxDescent - metrics.actualBoundingBoxAscent) / 2;
      const box = badge.getBoundingClientRect();
      baseline.remove();
      badge.style.transform = `translateY(${glyphCenter - box.top - box.height / 2}px)`;
    });
    list.querySelectorAll('.derivative-pos').forEach(badge => {
      const style = getComputedStyle(badge.parentElement);
      measureContext.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const metrics = measureContext.measureText('国');
      badge.style.verticalAlign = `${(metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent - badge.getBoundingClientRect().height) / 2}px`;
    });
    list.querySelectorAll('.badge-ink').forEach(ink => {
      const badge = ink.parentElement;
      badge.classList.remove('badge-vector');
      badge.querySelector('.badge-art')?.remove();
      ink.style.transform = 'none';
      const style = getComputedStyle(ink);
      const badgeStyle = getComputedStyle(badge);
      const {width, height} = badge.getBoundingClientRect();
      const createSVG = (tag, attributes) => {
        const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
        for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
        return node;
      };
      const svg = createSVG('svg', {class: 'badge-art', viewBox: `0 0 ${width} ${height}`, 'aria-hidden': 'true'});
      const stroke = parseFloat(badgeStyle.borderTopWidth) * (badge.closest('.test-badges') ? 0.8 : 1);
      const radius = Math.min(parseFloat(badgeStyle.borderTopLeftRadius), height / 2);
      svg.append(createSVG('rect', {x: stroke / 2, y: stroke / 2, width: width - stroke, height: height - stroke, rx: Math.max(0, radius - stroke / 2), fill: badgeStyle.backgroundColor, stroke: badgeStyle.borderTopColor, 'stroke-width': stroke}));
      const items = [];
      const icon = badge.querySelector('i');
      if (icon) {
        const iconStyle = getComputedStyle(icon, '::before');
        const content = iconStyle.content.replace(/^["']|["']$/g, '');
        if (content && content !== 'none') items.push({text: content, style: iconStyle});
      }
      items.push({text: ink.textContent, style});
      for (const item of items) {
        measureContext.font = `${item.style.fontWeight} ${item.style.fontSize} ${item.style.fontFamily}`;
        item.metrics = measureContext.measureText(item.text);
        item.width = item.metrics.actualBoundingBoxLeft + item.metrics.actualBoundingBoxRight;
      }
      const gap = items.length > 1 ? parseFloat(badgeStyle.columnGap) || 0 : 0;
      let x = (width - items.reduce((sum, item) => sum + item.width, 0) - gap * (items.length - 1)) / 2;
      for (const item of items) {
        const metrics = item.metrics;
        const opticalY = badge.matches('.pos-badge') && item.text === '名' ? -0.03 * parseFloat(item.style.fontSize) : 0;
        const text = createSVG('text', {x: x + metrics.actualBoundingBoxLeft, y: height / 2 + (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2 + opticalY, fill: badgeStyle.color, 'font-family': item.style.fontFamily, 'font-size': item.style.fontSize, 'font-weight': item.style.fontWeight});
        text.textContent = item.text;
        svg.append(text);
        x += item.width + gap;
      }
      badge.append(svg);
      badge.classList.add('badge-vector');
    });
  };
  window.addEventListener('beforeprint', window.centerBadgeInk);
  window.addEventListener('afterprint', window.centerBadgeInk);
  window.addEventListener('resize', window.centerBadgeInk);
  const toolbar = document.createElement('nav');
  toolbar.className = 'test-toolbar';
  toolbar.innerHTML = '<a href="/?mode=print">印刷設定に戻る</a><strong>テスト用 · Chapter 1 / Section 1–3</strong><button type="button" title="印刷"><i class="fa-solid fa-print" aria-hidden="true"></i> 印刷</button>';
  const layoutSelect = document.createElement('select');
  layoutSelect.setAttribute('aria-label', 'カラム構成');
  layoutSelect.append(new Option('2カラム · 40 / 60', '2'), new Option('3カラム · 30 / 30 / 40', '3'));
  layoutSelect.value = threeColumns ? '3' : '2';
  layoutSelect.addEventListener('change', () => {
    const url = new URL(location.href);
    url.searchParams.set('columns', layoutSelect.value);
    location.assign(url);
  });
  toolbar.insertBefore(layoutSelect, toolbar.querySelector('button'));
  toolbar.querySelector('button').addEventListener('click', () => window.print());
  document.body.prepend(toolbar);
  const pageStyle = document.createElement('style');
  pageStyle.textContent = `@page {
    size: ${params.get('pageSize') === 'b5' ? '182mm 257mm' : 'A4'};
    margin: 12mm 12mm 14mm;
    @top-left {
      content: "Chapter 1 文法学習の重要語彙";
      width: 80%; color: #123b63; font-family: "Roboto Condensed", "M PLUS 2", sans-serif;
      font-size: 7.5pt; font-weight: 700; vertical-align: bottom; text-align: left;
      padding-bottom: 1.5mm; margin-bottom: 2mm; border-bottom: 0.7mm solid #123b63;
    }
    @top-right {
      content: "Section 1–22";
      width: 20%; color: #123b63; font-family: "Roboto Condensed", "M PLUS 2", sans-serif;
      font-size: 7.5pt; font-weight: 700; vertical-align: bottom; text-align: right;
      padding-bottom: 1.5mm; margin-bottom: 2mm; border-bottom: 0.7mm solid #123b63;
    }
    @bottom-center { content: ""; width: 100%; margin-top: 4mm; border-top: 0.7mm solid #123b63; }
  }`;
  document.head.append(pageStyle);
  window.testManifest = manifest;
  const images = [...list.querySelectorAll('img[data-illustration-src]')];
  const queue = [...images];
  window.testReady = Promise.all(Array.from({length: 6}, async () => {
    while (queue.length) {
      const img = queue.shift();
      const url = new URL(img.dataset.illustrationSrc);
      img.loading = 'eager';
      img.src = url.pathname + url.search;
      try { await img.decode(); img.closest('figure').classList.remove('is-loading'); }
      catch { img.dataset.loadFailed = 'true'; }
    }
  })).then(async () => {
    await document.fonts.ready;
    window.centerBadgeInk();
    window.testLoaded = true;
    document.body.dataset.ready = 'true';
  });
})();

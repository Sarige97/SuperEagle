// The library and canvas resolve the same word IDs. A tag only filters the view.
let libraryTag = null, libraryQuery = '', libraryScroll = 0;
let compactLibrary = false;
const untagged = Symbol('untagged');
const normalizeTag = name => name.trim().normalize('NFC').toLowerCase();
function libraryCategories() {
  const counts = new Map();
  for (const w of data.words) {
    for (const tag of new Set(w.tags.length ? w.tags : [untagged])) {
      counts.set(tag, (counts.get(tag) || 0) + 1);
    }
  }
  return [...counts].sort(([a, n], [b, m]) =>
    a === untagged ? 1 : b === untagged ? -1 : m - n);
}
function libraryMatches(query, tag = null) {
  const key = normalizeTag(query);
  const rank = w => {
    const name = normalizeTag(w.name);
    if (name === key) return 0;
    if (name.startsWith(key)) return 1;
    if (name.includes(key)) return 2;
    if (w.tags.some(t => normalizeTag(t).includes(key))) return 3;
    return normalizeTag(w.note).includes(key) ? 4 : -1;
  };
  const buckets = [[], [], [], [], []];
  for (const w of data.words) {
    if (tag === untagged ? w.tags.length : tag !== null && !w.tags.includes(tag)) continue;
    const priority = key ? rank(w) : 0;
    if (priority >= 0) buckets[priority].push(w);
  }
  return buckets.flat();
}
function openTag(name) {
  closeDrawers();
  libraryTag = name || null;
  libraryQuery = '';
  libraryScroll = 0;
  lib.scrollTop = 0;
  library(true);
}
function syncLibraryNav() {
  $('libTab').classList.toggle('active', !lib.hidden && libraryTag === null);
  syncNav(!lib.hidden && typeof libraryTag === 'string' ? libraryTag : '');
}
function library(open) {
  const wasOpen = !lib.hidden;
  if (wasOpen) libraryScroll = lib.scrollTop;
  lib.hidden = !open;
  $('canvasTab').classList.toggle('active', !open);
  $('results').replaceChildren();
  if (open || wasOpen) q.value = open ? libraryQuery : '';
  q.placeholder = open ? '在词库中搜索…' : '搜索关键词、标签或笔记…';
  q.setAttribute('aria-label', q.placeholder);
  librarySearchState();
  library.observer?.disconnect();
  if (!open) { syncLibraryNav(); return; }
  const categories = libraryCategories();
  if (!categories.some(([tag]) => tag === libraryTag)) libraryTag = null;
  syncLibraryNav();
  const filters = [[null, data.words.length], ...categories];
  const label = t => t === null ? '全部' : t === untagged ? '无标签' : t;
  lib.innerHTML = `
    <div class="lib-top row">
      <h1>我的词库</h1>
      <span class="hint grow">${data.words.length} 个关键词 · ${data.edges.length} 条关联</span>
      <div class="lib-modes row">
        <button class="icon" data-list="0" aria-label="网格视图" title="网格视图">${icon('grid')}</button>
        <button class="icon" data-list="1" aria-label="列表视图" title="列表视图">
          <svg viewBox="0 0 24 24"><path d="M3 5h2M9 5h12M3 12h2M9 12h12M3 19h2M9 19h12"/></svg>
        </button>
      </div>
    </div>
    <div class="lib-filters row">
      <div class="lib-strip row" role="group" aria-label="按标签筛选">
        ${filters.map(([tag, total], i) =>
          `<button data-filter="${i}" aria-pressed="${libraryTag === tag}">
             <span class="cut">${esc(label(tag))}</span><small>${total}</small>
           </button>`).join('')}
      </div>
      <button class="lib-expand icon" title="展开所有标签" aria-expanded="false" aria-label="展开所有标签">${icon('grid')}</button>
    </div>
    <div id="libMatches"></div>`;
  const strip = lib.querySelector('.lib-strip'), expand = lib.querySelector('.lib-expand');
  const modes = lib.querySelectorAll('[data-list]');
  function setMode(list) {
    compactLibrary = list;
    lib.classList.toggle('lib-compact', list);
    modes.forEach(b => b.setAttribute('aria-pressed', Boolean(+b.dataset.list) === list));
  }
  modes.forEach(b => b.onclick = () => setMode(Boolean(+b.dataset.list)));
  setMode(compactLibrary);
  function measureStrip() {
    if (lib.hidden || !strip.isConnected || strip.classList.contains('expanded')) return;
    expand.hidden = true;
    expand.hidden = strip.scrollWidth <= strip.clientWidth + 1;
    const active = strip.querySelector('[aria-pressed=true]');
    if (active) strip.scrollLeft = active.offsetLeft - (strip.clientWidth - active.offsetWidth) / 2;
  }
  function toggleStrip() {
    const expanded = strip.classList.toggle('expanded');
    expand.innerHTML = icon(expanded ? 'x' : 'grid');
    expand.title = expanded ? '收起标签' : '展开所有标签';
    expand.setAttribute('aria-label', expand.title);
    expand.setAttribute('aria-expanded', expanded);
    measureStrip();
  }
  expand.onclick = toggleStrip;
  strip.onclick = e => {
    const button = e.target.closest('button');
    if (!button) return;
    const name = filters[+button.dataset.filter][0];
    libraryTag = name === libraryTag ? null : name;
    for (const el of strip.children)
      el.setAttribute('aria-pressed', filters[+el.dataset.filter][0] === libraryTag);
    if (strip.classList.contains('expanded')) toggleStrip();
    else measureStrip();
    syncLibraryNav();
    renderLibraryGrid();
    lib.scrollTop = 0;
  };
  library.observer = new ResizeObserver(measureStrip);
  library.observer.observe(lib);
  measureStrip();
  renderLibraryGrid();
  lib.scrollTop = libraryScroll;
}
function renderLibraryGrid() {
  const words = libraryMatches(libraryQuery, libraryTag);
  const counts = new Map();
  for (const [a,b] of data.edges) {
    counts.set(a, (counts.get(a) || 0) + 1);
    counts.set(b, (counts.get(b) || 0) + 1);
  }
  const filtered = libraryTag !== null || libraryQuery.trim();
  const container = $('libMatches');
  container.innerHTML = `
    ${filtered ? `<div class="row lib-summary"><span class="hint" role="status">找到 ${words.length} 个关键词</span><button class="minor" data-reset>清除筛选 ${icon('x')}</button></div>` : ''}
    ${!words.length ? `<div class="lib-empty"><h2>没有匹配的词条</h2>
      <p>试试其他标签或搜索词。</p>
      <button class="primary" data-create>${icon('plus')}新建关键词</button></div>` :
      '<div class="grid">' + words.map(w => `
        <article class="card${current === w.id ? ' selected' : ''}" data-id="${w.id}">
          <button class="lib-open" title="查看「${esc(w.name)}」详情，双击在画布打开">
            <span class="lib-cover">${thumb(w.id)}</span>
            <span class="row"><strong class="cut grow">${esc(w.name)}</strong><small>${counts.get(w.id) || 0} 关联</small></span>
            <span class="lib-note cut">${esc(w.note.slice(0, 100))}</span>
          </button>
          <div class="lib-tags">${w.tags.slice(0, 2).map((tag, i) =>
            `<button class="tag cut" data-tag="${i}" title="${esc(tag)}">${esc(tag)}</button>`).join('')}
            ${w.tags.length > 2 ? '<button class="minor" data-edit title="编辑全部标签">+' + (w.tags.length - 2) + '</button>' : ''}
            ${!w.tags.length ? '<button class="minor" data-edit>添加标签</button>' : ''}
          </div>
          <button class="icon lib-edit" data-edit title="编辑关键词" aria-label="编辑「${esc(w.name)}」">${icon('edit')}</button>
        </article>`).join('') + '</div>'}`;
  container.onclick = e => {
    if (e.target.closest('[data-reset]')) { openTag(null); return; }
    if (e.target.closest('[data-create]')) { edit(null, libraryQuery.trim()); return; }
    const entry = e.target.closest('.card[data-id]');
    if (!entry) return;
    const id = +entry.dataset.id, tag = e.target.closest('[data-tag]');
    if (tag) { openTag(word(id).tags[+tag.dataset.tag]); return; }
    if (e.target.closest('[data-edit]')) { edit(id); return; }
    if (e.detail > 1) return;
    container.querySelector('.card.selected')?.classList.remove('selected');
    entry.classList.add('selected');
    selectInLibrary(id);
  };
  container.ondblclick = e => {
    const entry = e.target.closest('.card[data-id]');
    if (entry && !e.target.closest('[data-tag],[data-edit]')) go(+entry.dataset.id, true, true);
  };
}

// On the canvas the search box opens quick navigation. In the library it filters
// the grid in place so that browsing by tag and by text can be combined.
const libraryClear = document.createElement('button');
libraryClear.className = 'icon lib-clear';
libraryClear.ariaLabel = libraryClear.title = '清空搜索';
libraryClear.innerHTML = icon('x');
q.after(libraryClear);
function librarySearchState() {
  const shortcut = q.parentElement.querySelector('kbd');
  if (shortcut) shortcut.hidden = !!q.value;
  libraryClear.hidden = !q.value;
}
libraryClear.onclick = () => { q.value = ''; q.focus(); search(); };
librarySearchState();
let quickIndex = -1;
function search() {
  const results = $('results');
  quickIndex = -1;
  librarySearchState();
  if (!lib.hidden) {
    libraryQuery = q.value;
    renderLibraryGrid();
    lib.scrollTop = 0;
    return;
  }
  const found = libraryMatches(q.value);
  results.innerHTML = found.slice(0, 16).map(w => row(w.id,
    [...w.tags, edges(w.id).length + ' 个关联'].join(' · '), 'go('+w.id+', !compact(), true)')).join('');
  if (found.length > 16) {
    const more = document.createElement('button');
    more.className = 'item lib-more';
    more.textContent = '在词库中查看全部 ' + found.length + ' 个结果';
    more.onclick = () => {
      libraryQuery = q.value;
      libraryTag = null;
      libraryScroll = 0;
      library(true);
    };
    results.append(more);
  }
  if (!found.length) {
    results.innerHTML = '<button class="item">' + icon('plus') + '新建这个词</button>';
    results.firstElementChild.onclick = () => edit(null, q.value.trim());
  }
}
q.oninput = search;
q.onfocus = () => { if (lib.hidden) search(); };
document.addEventListener('pointerdown', e => {
  if (!e.target.closest('.search')) $('results').replaceChildren();
});
document.addEventListener('keydown', e => {
  if (modal.open || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return;
  const results = $('results');
  if (e.key === '/' && !e.target.matches('input,textarea,select,[contenteditable]')) {
    e.preventDefault();
    q.focus();
    return;
  }
  if (e.key === 'Escape') {
    if (e.target === q || results.childElementCount) {
      if (q.value) { q.value = ''; search(); }
      results.replaceChildren();
      q.blur();
    } else if (compact()) showPanel(false);
    return;
  }
  if (e.target !== q) return;
  if (e.key === 'Enter') {
    e.preventDefault();
    if (!lib.hidden) lib.querySelector('.lib-open, [data-create]')?.click();
    else results.children[Math.max(quickIndex, 0)]?.click();
  }
  if (results.childElementCount && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault();
    const items = results.children;
    items[quickIndex]?.classList.remove('quick-active');
    const delta = e.key === 'ArrowUp' ? -1 : 1;
    quickIndex = quickIndex < 0 ? (delta < 0 ? items.length - 1 : 0)
      : (quickIndex + delta + items.length) % items.length;
    items[quickIndex].classList.add('quick-active');
    items[quickIndex].scrollIntoView({block: 'nearest'});
  }
});

// Tag changes stay local to the editor until the user saves.
let editingTags, availableTags;
function edit(id = null, name = '') {
  const w = word(id), isNew = !w;
  editingTags = w ? [...w.tags] : !lib.hidden && typeof libraryTag === 'string' ? [libraryTag] : [];
  availableTags = libraryCategories().map(([tag]) => tag).filter(t => t !== untagged);
  $('results').replaceChildren();
  dialog(isNew ? '新建关键词' : '编辑关键词', `
    <label>关键词<input id="name" maxlength="40" placeholder="例如，斑马" value="${esc(w?.name ?? name.slice(0, 40))}"></label>
    <label for="tagInput">分类标签</label>
    <div class="tag-field">
      <div id="selectedTags"></div>
      <input id="tagInput" placeholder="输入后按回车，多个用逗号隔开" autocomplete="off">
    </div>
    <div id="knownTags" aria-label="已有标签"></div>
    <label>笔记<textarea id="note" rows="4" placeholder="记下这个词带来的灵感…">${esc(w?.note)}</textarea></label>
    ${isNew ? `<label class="row"><input type="checkbox" style="width:auto;margin:0" id="with">同时关联「<span class="cut">${itemName(current)}</span>」</label><input id="relation" hidden placeholder="联想原因（选填）" maxlength="40">` : ''}
    ${actions('commitWord(' + id + ')', isNew ? '创建' : '保存', w && data.words.length > 1 ?
      '<button class="danger" onclick="removeWord(' + id + ')">删除词条</button>' : '')}`);
  if (isNew) $('with').onchange = () => $('relation').hidden = !$('with').checked;
  const input = $('tagInput');
  input.oninput = () => { input.setCustomValidity(''); renderKnownTags(); };
  input.onkeydown = e => {
    if (e.isComposing || e.keyCode === 229) return;
    if (['Enter', ',', '，', '、'].includes(e.key)) {
      e.preventDefault();
      collectTags();
    } else if (e.key === 'Backspace' && !input.value) {
      editingTags.pop();
      renderEditingTags();
    }
  };
  $('selectedTags').onclick = e => {
    const chip = e.target.closest('button');
    if (!chip) return;
    editingTags.splice(+chip.dataset.index, 1);
    renderEditingTags();
    input.focus();
  };
  $('knownTags').onclick = e => {
    const chip = e.target.closest('button');
    if (!chip) return;
    editingTags.push(availableTags[+chip.dataset.index]);
    input.value = '';
    input.setCustomValidity('');
    renderEditingTags();
  };
  renderEditingTags();
  $('name').focus();
}
function renderKnownTags() {
  const filter = normalizeTag($('tagInput').value);
  $('knownTags').innerHTML = availableTags.map((tag, i) =>
    editingTags.includes(tag) || !normalizeTag(tag).includes(filter) ? '' :
      `<button class="tag" data-index="${i}">${icon('plus')}<span class="cut">${esc(tag)}</span></button>`
  ).join('');
}
function renderEditingTags() {
  $('selectedTags').innerHTML = editingTags.map((tag, i) =>
    `<button class="tag" data-index="${i}" aria-label="移除标签 ${esc(tag)}">
       <span class="cut">${esc(tag)}</span>${icon('x')}</button>`
  ).join('');
  renderKnownTags();
}
function collectTags() {
  const input = $('tagInput');
  const tags = input.value.split(/[,，、\n]/).map(s => s.trim()).filter(Boolean);
  if (tags.some(tag => tag.length > 24)) {
    input.setCustomValidity('单个标签不能超过 24 个字符。');
    input.reportValidity();
    return false;
  }
  for (const raw of tags) {
    const tag = [...availableTags, ...editingTags].find(t => normalizeTag(t) === normalizeTag(raw)) || raw;
    if (!editingTags.includes(tag)) editingTags.push(tag);
  }
  input.value = '';
  renderEditingTags();
  return true;
}
function commitWord(id) {
  const name = $('name').value.trim(), note = $('note').value;
  if (!name || data.words.some(w => w.name === name && w.id !== id))
    return check($('name'), name ? '已有同名词，请换个名字。' : '请填写关键词');
  if (!collectTags()) return;
  const tags = [...editingTags], isNew = id === null;
  if (isNew) {
    id = data.seq++;
    data.words.push({id, name, tags, note, pics: [], refs: []});
    if ($('with').checked) data.edges.push([current, id, $('relation').value.trim() || autoReason(current,id)]);
  } else Object.assign(word(id), {name, tags, note});
  modal.close();
  save();
  if (lib.hidden || isNew) go(id, true, isNew && !edge(current, id));
  else { render(); toast('词条已更新'); }
  if(isNew&&getLanguageSettings().auto)openLinkAssistant();
}

// 线索追踪：跨章节记录一条线在各地点的变化；只读写 api.book.threads。
const TYPES = ['剧情钩子', '情感钩子', '人物关系', '伏笔', '支线'];
const STATES = ['种下', '推进', '转向', '部分兑现', '已收束'];
const NEW = '__new__';
const tx = (v) => (v == null ? '' : String(v));
const listOf = (book) => (Array.isArray(book.threads) ? book.threads : []);
const writeList = (book) => (Array.isArray(book.threads) ? book.threads : (book.threads = []));
const eventsOf = (t) => (Array.isArray(t.events) ? t.events : []);
const writeEvents = (t) => (Array.isArray(t.events) ? t.events : (t.events = []));
const statusOf = (t) => { const es = eventsOf(t); return es.length ? tx(es[es.length - 1].status) : ''; };
const titleOf = (t) => tx(t.title).trim() || '未命名线索';
const badge = (cls, label) => h('span', { class: `tw-badge ${cls}`, text: label });

// 轻量 DOM 构造器：子节点只作为文本节点/元素追加；用户内容始终走 textContent、value 或文本节点。
function h(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  if (props.class) n.className = props.class;
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) n.append(kid);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class' || value == null) continue;
    if (key === 'on') { for (const [ev, fn] of Object.entries(value)) if (typeof fn === 'function') n.addEventListener(ev, fn); }
    else if (key === 'text') n.textContent = value;
    else if (key in n) n[key] = value; else n.setAttribute(key, value === true ? '' : value);
  }
  return n;
}
const opt = (value, label) => h('option', { value, text: label });
const btn = (label, cls, onClick, title = '') => h('button', { class: cls, text: label, type: 'button', title, on: { click: onClick } });
const field = (label, control, cls = 'tw-field') => h('label', { class: cls }, h('span', { class: 'tw-label', text: label }), control);
const errorLine = () => h('p', { class: 'tw-error', hidden: true, role: 'alert' });
const clearOnInput = (form, error) => form.addEventListener('input', () => { error.hidden = true; });
const fail = (error, message, control) => { error.textContent = message; error.hidden = false; control.focus(); };
const emptyState = (title, desc, actionLabel, action) => h('div', { class: 'tw-empty' }, h('h3', { text: title }), h('p', { text: desc }), actionLabel ? btn(actionLabel, 'tw-btn tw-primary', action) : null);
function selectOf(values, current = '', placeholder) {
  const s = h('select', { class: 'tw-select' }, placeholder !== undefined ? h('option', { value: '', text: placeholder, disabled: true }) : null,
    values.map((v) => opt(v, v)), current && !values.includes(current) ? opt(current, `${current}（未知）`) : null);
  s.value = current || ''; return s;
}
function catalog(book) {
  const entries = [];
  for (const level of Array.isArray(book.levels) ? book.levels : []) {
    if (!level) continue;
    for (const [index, item] of (Array.isArray(level.items) ? level.items : []).entries())
      if (item && item.id != null) entries.push({ item, level, index, pos: entries.length });
  }
  return { entries, map: new Map(entries.map((e) => [String(e.item.id), e])) };
}
const labelOf = (e) => `${tx(e.level.name).trim() || '未命名层级'} · ${tx(e.item.title).trim() || `第 ${e.index + 1} 条`}`;
function nodeSelect(cat, selectedId) {
  const s = h('select', { class: 'tw-select' }, h('option', { value: '', text: '选择发生节点', disabled: true }));
  let group = null, groupLevel = null;
  for (const e of cat.entries) {
    if (e.level !== groupLevel) { groupLevel = e.level; group = h('optgroup', { label: tx(e.level.name).trim() || '未命名层级' }); s.append(group); }
    group.append(opt(String(e.item.id), tx(e.item.title).trim() || `第 ${e.index + 1} 条`));
  }
  s.value = selectedId == null ? '' : String(selectedId); return s;
}
function nextNode(events, cat) {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const e = cat.map.get(String(events[i] && events[i].itemId)); if (e) return cat.entries[e.pos + 1] ? cat.entries[e.pos + 1].item.id : null;
  }
  return cat.entries.length === 1 ? cat.entries[0].item.id : null;
}

export function openThreads(api, itemId = '', threadId = '') {
  const book = api.book, box = api.dialog('线索追踪'), cat = catalog(book);
  document.getElementById('dialog')?.classList.add('thread-window');
  const root = h('div', { class: 'tw' }); box.append(root);
  let statusFilter = 'all', typeFilter = 'all', creating = false;
  const paintStatus = (thread) => {
    const b = root.querySelector('.tw-cur-badge'); if (!b) return;
    const current = statusOf(thread); b.textContent = current || '暂无记录';
    b.className = `tw-badge tw-cur-badge ${current === '已收束' ? 'tw-state tw-done' : 'tw-state'}`; };
  const filter = (label, choices, value, set) => {
    const s = h('select', { class: 'tw-select' }, choices.map(([v, caption]) => opt(v, caption)));
    s.value = value; s.addEventListener('change', () => { set(s.value); renderOverview(); });
    return field(label, s, 'tw-inline'); };
  function renderOverview() {
    const all = listOf(book);
    const visible = all.filter((t) => (statusFilter === 'all' || statusOf(t) !== '已收束') && (typeFilter === 'all' || t.type === typeFilter));
    const bar = h('div', { class: 'tw-bar' },
      h('div', { class: 'tw-filters' },
        filter('状态', [['all', '全部状态'], ['open', '未兑现']], statusFilter, (v) => { statusFilter = v; }),
        filter('类型', [['all', '全部类型'], ...TYPES.map((t) => [t, t])], typeFilter, (v) => { typeFilter = v; })),
      btn('+ 新建线索', 'tw-btn tw-primary', () => { if (creating) { root.querySelector('.tw-create input')?.focus(); return; } creating = true; renderOverview(); }));
    const parts = [bar]; if (creating) parts.push(createPanel());
    if (!all.length) { if (!creating) parts.push(emptyState('还没有线索', '从任一节点点「+线索」记录这一场的变化，或先新建一条线索。', '新建线索', () => { creating = true; renderOverview(); })); }
    else if (!visible.length) parts.push(emptyState('没有符合筛选的线索', '换个条件，或清除筛选查看全部线索。', '清除筛选', () => { statusFilter = 'all'; typeFilter = 'all'; renderOverview(); }));
    else parts.push(h('div', { class: 'tw-list' }, visible.map((t) => threadCard(t))));
    root.replaceChildren(...parts); }
  function threadCard(thread) {
    const events = eventsOf(thread), last = events[events.length - 1], current = statusOf(thread), open = () => renderDetail(thread.id, events.length === 0), entry = last && cat.map.get(String(last.itemId));
    return h('article', { class: 'tw-card' },
      h('div', { class: 'tw-card-head' }, btn(titleOf(thread), 'tw-title-btn', open, '查看这条线索'),
        badge('tw-type', tx(thread.type) || '未分类'), badge(current === '已收束' ? 'tw-state tw-done' : 'tw-state', current || '暂无记录')),
      h('p', { class: last ? 'tw-snippet' : 'tw-snippet tw-muted' }, last ? [h('span', { class: 'tw-node-inline', text: entry ? labelOf(entry) : '原节点已移除' }), ` ${tx(last.text)}`] : '还没有节点记录。'),
      h('div', { class: 'tw-card-foot' }, h('span', { class: 'tw-meta', text: `${events.length} 次记录` }), btn('查看与记录', 'tw-btn tw-subtle tw-mini', open))); }
  function createPanel() {
    const title = h('input', { class: 'tw-input', type: 'text', placeholder: '给这条线索起个名字', autocomplete: 'off' });
    const type = selectOf(TYPES, '', '选择类型'), error = errorLine();
    const submit = h('button', { class: 'tw-btn tw-primary', type: 'submit', text: '创建线索' });
    const form = h('form', { class: 'tw-panel tw-create' },
      h('div', { class: 'tw-grid2' }, field('线索标题', title), field('线索类型', type)),
      h('p', { class: 'tw-hint', text: '创建后进入详情，再把它记到具体节点。' }), error,
      h('div', { class: 'tw-actions' }, btn('取消', 'tw-btn tw-subtle', () => { creating = false; renderOverview(); }), submit));
    clearOnInput(form, error);
    form.addEventListener('submit', (event) => {
      event.preventDefault(); const name = title.value.trim();
      if (!name) return fail(error, '请填写线索标题', title);
      if (!TYPES.includes(type.value)) return fail(error, '请选择线索类型', type);
      const thread = { id: crypto.randomUUID(), title: name, type: type.value, events: [] };
      writeList(book).push(thread); creating = false; api.touch(); api.refresh(); api.toast('已新建线索'); renderDetail(thread.id, true);
    });
    return form; }
  function askRemoveThread(thread, deleteBtn) {
    if (root.querySelector('.tw-thread-confirm')) return;
    const box = h('div', { class: 'tw-confirm tw-thread-confirm' });
    const cancel = btn('取消', 'tw-btn tw-subtle tw-mini', () => { box.remove(); deleteBtn.disabled = false; deleteBtn.focus(); });
    const confirm = btn('确认移除', 'tw-btn tw-danger tw-mini', () => {
      const list = writeList(book), index = list.findIndex((item) => item && String(item.id) === String(thread.id));
      if (index >= 0) list.splice(index, 1);
      api.touch(); api.refresh(); api.toast('已移除线索'); renderOverview();
    });
    box.append(h('span', { class: 'tw-confirm-text', text: `移除「${titleOf(thread)}」及全部记录？` }), cancel, confirm);
    root.querySelector('.tw-head')?.after(box); deleteBtn.disabled = true; cancel.focus(); }
  function renderDetail(id, adding = false) {
    const thread = listOf(book).find((item) => item && String(item.id) === String(id));
    if (!thread) { renderOverview(); return; }
    const events = eventsOf(thread), current = statusOf(thread);
    const deleteBtn = btn('移除线索', 'tw-btn tw-danger', () => askRemoveThread(thread, deleteBtn));
    const titleInput = h('input', { class: 'tw-input tw-title-input', type: 'text', value: tx(thread.title), placeholder: '线索标题', autocomplete: 'off' });
    titleInput.addEventListener('input', () => { if (titleInput.value.trim()) { thread.title = titleInput.value; api.touch(); } });
    titleInput.addEventListener('change', () => {
      const clean = titleInput.value.trim();
      if (clean) { thread.title = clean; titleInput.value = clean; } else titleInput.value = tx(thread.title);
      api.touch(); api.refresh();
    });
    const typeSelect = selectOf(TYPES, tx(thread.type), '选择类型');
    typeSelect.addEventListener('change', () => { if (TYPES.includes(typeSelect.value)) { thread.type = typeSelect.value; api.touch(); api.refresh(); } });
    const currentBadge = badge(current === '已收束' ? 'tw-state tw-done tw-cur-badge' : 'tw-state tw-cur-badge', current || '暂无记录');
    const head = h('div', { class: 'tw-head' }, field('线索标题', titleInput),
      h('div', { class: 'tw-meta-row' }, field('类型', typeSelect, 'tw-inline'),
        h('span', { class: 'tw-current' }, h('span', { class: 'tw-label', text: '当前状态' }), currentBadge)));
    const toggle = btn(adding ? '收起' : '+ 补充节点', adding ? 'tw-btn tw-subtle' : 'tw-btn tw-primary', () => renderDetail(thread.id, !adding));
    const parts = [
      h('div', { class: 'tw-bar' }, btn('← 全部线索', 'tw-btn tw-subtle', renderOverview), h('span', { class: 'tw-grow' }), deleteBtn), head,
      h('div', { class: 'tw-section' }, h('h3', { text: '变化记录' }), h('span', { class: 'tw-hint tw-grow', text: '按剧情顺序排列，最后一条为当前状态' }), toggle)];
    if (adding) parts.push(addEventPanel(thread));
    if (events.length) parts.push(h('div', { class: 'tw-events' }, events.map((change, index) => eventRow(thread, change, index, events.length, adding))));
    else if (!adding) parts.push(emptyState('还没有记录', '点「+ 补充节点」，记下这一处节点带来的变化。'));
    root.replaceChildren(...parts); }
  function addEventPanel(thread) {
    if (!cat.entries.length) return h('form', { class: 'tw-panel' }, h('h3', { class: 'tw-panel-title', text: '补充一处变化' }),
      h('p', { class: 'tw-hint', text: '还没有大纲条目。请先在大纲里添加节点，再回来记录。' }),
      h('div', { class: 'tw-actions' }, btn('收起', 'tw-btn tw-subtle', () => renderDetail(thread.id, false))));
    const nodeSel = nodeSelect(cat, nextNode(eventsOf(thread), cat)), status = selectOf(STATES, '种下'), error = errorLine();
    const change = h('textarea', { class: 'tw-area', rows: 2, placeholder: '简短记下推进、转向或兑现了什么' });
    const submit = h('button', { class: 'tw-btn tw-primary', type: 'submit', text: '保存记录' });
    const form = h('form', { class: 'tw-panel' }, h('h3', { class: 'tw-panel-title', text: '补充一处变化' }),
      h('div', { class: 'tw-grid2' }, field('发生节点', nodeSel), field('变化状态', status)), field('这一场改变了什么', change), error,
      h('div', { class: 'tw-actions' }, btn('取消', 'tw-btn tw-subtle', () => renderDetail(thread.id, false)), submit));
    clearOnInput(form, error);
    form.addEventListener('submit', (event) => {
      event.preventDefault(); const entry = cat.map.get(nodeSel.value), value = change.value.trim();
      if (!entry) return fail(error, '请选择发生的节点', nodeSel);
      if (!STATES.includes(status.value)) return fail(error, '请选择变化状态', status);
      if (!value) return fail(error, '请填写这一场改变了什么', change);
      writeEvents(thread).push({ id: crypto.randomUUID(), itemId: entry.item.id, status: status.value, text: value });
      api.touch(); api.refresh(); api.toast('已补充记录'); renderDetail(thread.id, false);
    });
    return form; }
  function moveEvent(thread, change, dir, adding) {
    const es = eventsOf(thread), i = es.indexOf(change), j = i + dir;
    if (i < 0 || j < 0 || j >= es.length) return;
    [es[i], es[j]] = [es[j], es[i]]; api.touch(); api.refresh(); renderDetail(thread.id, adding); }
  function askRemoveEvent(thread, change, row, foot, adding) {
    if (row.querySelector('.tw-confirm')) return;
    const events = eventsOf(thread), box = h('div', { class: 'tw-confirm' });
    const cancel = btn('取消', 'tw-btn tw-subtle tw-mini', () => { box.remove(); foot.hidden = false; });
    const confirm = btn('确认移除', 'tw-btn tw-danger tw-mini', () => {
      const i = events.indexOf(change); if (i >= 0) events.splice(i, 1);
      api.touch(); api.refresh(); api.toast('已移除这次记录'); renderDetail(thread.id, adding);
    });
    box.append(h('span', { class: 'tw-confirm-text', text: '移除这次记录？原节点和大纲不会受影响。' }), cancel, confirm);
    foot.hidden = true; row.append(box); cancel.focus(); }
  function eventRow(thread, change, index, total, adding) {
    const entry = cat.map.get(String(change.itemId));
    const status = selectOf(STATES, tx(change.status)); status.setAttribute('aria-label', `第 ${index + 1} 次记录的状态`);
    const area = h('textarea', { class: 'tw-area', rows: 2, value: tx(change.text), placeholder: '这一场改变了什么', 'aria-label': `第 ${index + 1} 次记录的变化` });
    area.addEventListener('input', () => { if (area.value.trim()) { change.text = area.value; api.touch(); } });
    area.addEventListener('change', () => {
      const value = area.value.trim(); if (value) { change.text = value; area.value = value; } else area.value = tx(change.text);
      api.touch(); api.refresh();
    });
    status.addEventListener('change', () => { if (STATES.includes(status.value)) { change.status = status.value; api.touch(); api.refresh(); paintStatus(thread); } });
    const row = h('article', { class: 'tw-event' });
    const up = btn('上移', 'tw-btn tw-subtle tw-mini', () => moveEvent(thread, change, -1, adding), '向前调整顺序');
    const down = btn('下移', 'tw-btn tw-subtle tw-mini', () => moveEvent(thread, change, 1, adding), '向后调整顺序');
    up.disabled = index === 0; down.disabled = index === total - 1;
    const foot = h('div', { class: 'tw-ev-foot' }, h('div', { class: 'tw-actions' }, up, down,
      entry ? btn('定位', 'tw-btn tw-subtle tw-mini', () => api.jump(entry.item.id), '在原稿中定位并继续修改') : null,
      btn('移除', 'tw-btn tw-danger tw-mini', () => askRemoveEvent(thread, change, row, foot, adding), '移除这次记录')));
    row.append(h('div', { class: 'tw-ev-head' }, h('span', { class: 'tw-step', text: String(index + 1) }),
      h('span', { class: entry ? 'tw-node-name' : 'tw-missing', text: entry ? labelOf(entry) : '原节点已移除' }), field('状态', status, 'tw-inline tw-ev-state')), area, foot);
    return row; }
  function renderQuick(entry) {
    const target = h('select', { class: 'tw-select' }, opt(NEW, '+ 新建线索'),
      listOf(book).map((t) => opt(String(t.id), `${titleOf(t)}（${tx(t.type) || '未分类'} · ${statusOf(t) || '暂无记录'}）`)));
    const status = selectOf(STATES, '种下'), error = errorLine();
    const title = h('input', { class: 'tw-input', type: 'text', placeholder: '给这条线索起个名字', autocomplete: 'off' });
    const type = selectOf(TYPES, '', '选择类型'), newRow = h('div', { class: 'tw-grid2' }, field('线索标题', title), field('线索类型', type));
    const syncTarget = () => { newRow.hidden = target.value !== NEW; }; target.addEventListener('change', syncTarget); syncTarget();
    const change = h('textarea', { class: 'tw-area', rows: 2, placeholder: '简短记下推进、转向或兑现了什么' });
    const submit = h('button', { class: 'tw-btn tw-primary', type: 'submit', text: '保存记录' });
    const form = h('form', { class: 'tw-panel' }, h('h3', { class: 'tw-panel-title', text: '记入线索' }),
      h('div', { class: 'tw-grid2' }, field('关联线索', target), field('变化状态', status)), newRow, field('这一场改变了什么', change), error,
      h('div', { class: 'tw-actions' }, btn('取消', 'tw-btn tw-subtle', () => api.close()), submit));
    clearOnInput(form, error);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = change.value.trim(), targetId = target.value; let thread = null;
      if (targetId === NEW) {
        const name = title.value.trim();
        if (!name) return fail(error, '请填写线索标题', title);
        if (!TYPES.includes(type.value)) return fail(error, '请选择线索类型', type);
      } else {
        thread = listOf(book).find((t) => t && String(t.id) === targetId);
        if (!thread) return fail(error, '这条线索已不存在，请重新选择', target);
      }
      if (!STATES.includes(status.value)) return fail(error, '请选择变化状态', status);
      if (!value) return fail(error, '请填写这一场改变了什么', change);
      const record = { id: crypto.randomUUID(), itemId: entry.item.id, status: status.value, text: value };
      if (thread) writeEvents(thread).push(record);
      else { thread = { id: crypto.randomUUID(), title: title.value.trim(), type: type.value, events: [record] }; writeList(book).push(thread); }
      api.touch(); api.refresh(); api.toast('已保存这一场变化'); renderDetail(thread.id, false);
    });
    root.replaceChildren(h('div', { class: 'tw-bar' }, btn('← 全部线索', 'tw-btn tw-subtle', renderOverview)),
      h('div', { class: 'tw-node-card' }, h('span', { class: 'tw-kicker', text: '当前节点' }), h('strong', { class: 'tw-node-title', text: labelOf(entry) })), form); }
  function start() {
    const thread = threadId ? listOf(book).find((t) => t && String(t.id) === String(threadId)) : null;
    const entry = itemId !== '' && itemId != null ? cat.map.get(String(itemId)) : null;
    if (thread) { renderDetail(thread.id, eventsOf(thread).length === 0); return; }
    if (threadId) api.toast('未找到这条线索');
    if (entry) { renderQuick(entry); return; }
    if (itemId !== '' && itemId != null) api.toast('未找到这个节点');
    renderOverview(); }
  start();
}

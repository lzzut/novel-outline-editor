// 本地中文大纲编辑核心：无依赖、无网络，只渲染传入的 root。

const BASE_STATUSES = ['自拟', '待定', '已定', '已写', '写到这里'];
const UNDO_TIMEOUT_MS = 12000;

let mountSeq = 0;

function textOf(value) {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  return String(value);
}

function levelsOf(book) {
  return book && Array.isArray(book.levels) ? book.levels : [];
}

function focusIndexFor(book) {
  const levels = levelsOf(book);
  if (levels.length === 0) return -1;
  const focus = book && Number.isInteger(book.focus) ? book.focus : 0;
  return Math.min(Math.max(focus, 0), levels.length - 1);
}

function ensureItems(level) {
  if (!Array.isArray(level.items)) level.items = [];
  return level.items;
}

function makeButton(className, label) {
  const button = document.createElement('button');
  button.type = 'button';
  if (className) button.className = className;
  button.textContent = label;
  return button;
}

function makeActionButton(action, label) {
  const button = makeButton('', label);
  button.dataset.action = action;
  return button;
}

function makeOption(value, label) {
  const option = document.createElement('option');
  option.value = value;
  option.textContent = label;
  return option;
}

function itemLabel(item, index) {
  const title = textOf(item && item.title).trim();
  return title ? `「${title}」` : `第 ${index + 1} 条`;
}

function collectStatuses(book) {
  const statuses = [];
  const seen = new Set();
  const add = (value) => {
    if (typeof value !== 'string' || seen.has(value)) return;
    seen.add(value);
    statuses.push(value);
  };

  for (const level of levelsOf(book)) {
    const items = level && Array.isArray(level.items) ? level.items : [];
    for (const item of items) add(textOf(item && item.status));
  }
  for (const status of BASE_STATUSES) add(status);
  return statuses;
}

function makeTitleEditable(heading) {
  heading.setAttribute('contenteditable', 'plaintext-only');
  if (heading.contentEditable !== 'plaintext-only') {
    heading.setAttribute('contenteditable', 'true');
  }
  heading.setAttribute('spellcheck', 'false');
  heading.setAttribute('data-placeholder', '本页标题');
  heading.title = '本页标题，可直接编辑';
}

function scrollElementIntoView(element, block) {
  if (element && typeof element.scrollIntoView === 'function') {
    element.scrollIntoView({ block, inline: 'nearest' });
  }
}

function autoGrow(textarea) {
  if (!(textarea instanceof HTMLTextAreaElement)) return;

  const previousHeight = textarea.style.height;
  textarea.style.height = 'auto';

  const style = window.getComputedStyle(textarea);
  const px = (value) => {
    const n = Number.parseFloat(value);
    return Number.isFinite(n) ? n : 0;
  };

  const scrollHeight = textarea.scrollHeight;
  if (!textarea.isConnected || scrollHeight <= 0) {
    textarea.style.height = previousHeight;
    return;
  }

  let nextHeight = scrollHeight;
  if (style.boxSizing === 'border-box') {
    nextHeight += px(style.borderTopWidth) + px(style.borderBottomWidth);
  } else {
    nextHeight -= px(style.paddingTop) + px(style.paddingBottom);
  }
  textarea.style.height = `${Math.max(0, nextHeight)}px`;
}

function insertPlainTextAtCaret(host, rawText) {
  const text = rawText.replace(/\s*\r?\n\s*/g, ' ').trim();
  if (!text) return false;

  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || !host.contains(selection.anchorNode)) {
    host.textContent = textOf(host.textContent) + text;
    return true;
  }

  const range = selection.getRangeAt(0);
  range.deleteContents();
  const node = document.createTextNode(text);
  range.insertNode(node);
  range.setStartAfter(node);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
  return true;
}

export function mountEditor(root, api) {
  if (!(root instanceof HTMLElement)) {
    throw new TypeError('mountEditor(root, api): root 必须是 HTMLElement');
  }

  const mountId = ++mountSeq;
  let openMenuEl = null;
  let openMoreEl = null;
  let pendingUndo = null;
  let undoTimer = null;

  // ---------- 当前数据定位 ----------

  function currentContext() {
    const book = api.book;
    const levels = levelsOf(book);
    const index = focusIndexFor(book);
    if (index < 0) return null;
    const level = levels[index];
    if (!level) return null;
    return { book, levels, index, level };
  }

  function findItem(itemId) {
    for (const level of levelsOf(api.book)) {
      const items = level && Array.isArray(level.items) ? level.items : [];
      const match = items.find(
        (item) => item && item.id !== null && item.id !== undefined && String(item.id) === String(itemId)
      );
      if (match) return match;
    }
    return null;
  }

  // ---------- 焦点与 undo ----------

  function findEntryElement(itemId) {
    const list = root.querySelector('.outline-list');
    if (!list) return null;
    for (const child of list.children) {
      if (child.classList.contains('entry') && child.dataset.itemId === String(itemId)) {
        return child;
      }
    }
    return null;
  }

  function focusEntryControl(itemId, selector, scrollBlock = null) {
    const entry = findEntryElement(itemId);
    if (!entry) return;
    const control = entry.querySelector(selector);
    if (!(control instanceof HTMLElement)) return;
    control.focus({ preventScroll: true });
    if (scrollBlock) scrollElementIntoView(entry, scrollBlock);
  }

  function toast(message) {
    if (typeof api.toast === 'function') api.toast(message);
  }

  function removeUndoBar() {
    const bar = root.querySelector('.editor-undo');
    if (bar) bar.remove();
  }

  function clearPendingUndo() {
    if (undoTimer !== null) {
      clearTimeout(undoTimer);
      undoTimer = null;
    }
    pendingUndo = null;
  }

  function scheduleUndoDismiss() {
    if (undoTimer !== null) clearTimeout(undoTimer);
    const snapshot = pendingUndo;
    undoTimer = setTimeout(() => {
      undoTimer = null;
      if (pendingUndo !== snapshot) return;
      pendingUndo = null;
      removeUndoBar();
    }, UNDO_TIMEOUT_MS);
  }

  function resizeAllTextareas() {
    root.querySelectorAll('textarea.summary, textarea.entry-body').forEach((el) => autoGrow(el));
  }

  // ---------- 菜单开关 ----------

  function hideMenuConfirm(menu) {
    const confirm = menu.querySelector('.menu-confirm');
    if (!confirm) return;
    confirm.hidden = true;
    confirm.style.display = 'none';
  }

  function closeMenu({ restoreFocus = false } = {}) {
    const menu = openMenuEl;
    const more = openMoreEl;
    openMenuEl = null;
    openMoreEl = null;

    if (menu) {
      hideMenuConfirm(menu);
      menu.hidden = true;
      menu.style.display = 'none';
    }
    if (more && more.isConnected) {
      more.setAttribute('aria-expanded', 'false');
      if (restoreFocus) more.focus({ preventScroll: true });
    }
  }

  function openEntryMenu(entry, more) {
    const menu = entry.querySelector('.entry-menu');
    if (!menu) return;

    if (openMenuEl === menu) {
      closeMenu({ restoreFocus: true });
      return;
    }

    closeMenu();
    hideMenuConfirm(menu);
    menu.hidden = false;
    menu.style.display = '';
    more.setAttribute('aria-expanded', 'true');
    openMenuEl = menu;
    openMoreEl = more;
  }

  function showMenuConfirm(menu, item, index) {
    const confirm = menu.querySelector('.menu-confirm');
    if (!confirm) return;

    const text = confirm.querySelector('.menu-confirm-text');
    if (text) text.textContent = `确定删除${itemLabel(item, index)}？`;

    confirm.hidden = false;
    confirm.style.display = '';

    const cancel = confirm.querySelector('[data-action="cancel-delete"]');
    if (cancel instanceof HTMLElement) cancel.focus({ preventScroll: true });
    scrollElementIntoView(confirm, 'nearest');
  }

  // ---------- 增删改 ----------

  function createItem() {
    return {
      id: crypto.randomUUID(),
      title: '',
      status: '待定',
      text: ''
    };
  }

  function insertNewItem(level, at) {
    const items = ensureItems(level);
    const item = createItem();
    const index = Number.isInteger(at) ? Math.max(0, Math.min(at, items.length)) : items.length;
    items.splice(index, 0, item);
    api.touch();
    render();
    focusEntryControl(item.id, 'input.entry-title', 'center');
  }

  function addItem() {
    const context = currentContext();
    if (!context) return;
    const items = ensureItems(context.level);
    insertNewItem(context.level, items.length);
  }

  function moveItemWithinLevel(level, itemId, direction) {
    const items = ensureItems(level);
    const index = items.findIndex((item) => item && String(item.id) === String(itemId));
    if (index < 0) return;
    const target = index + direction;
    if (target < 0 || target >= items.length) return;

    const [moved] = items.splice(index, 1);
    items.splice(target, 0, moved);
    api.touch();
    render();
    focusEntryControl(itemId, 'button.more', 'nearest');
  }

  function moveItemToLevel(level, itemIndex, targetLevel) {
    const items = ensureItems(level);
    const [moved] = items.splice(itemIndex, 1);
    if (!moved) return;
    ensureItems(targetLevel).push(moved);
    api.touch();
    render();
    toast(`已移到「${textOf(targetLevel.name) || '未命名层级'}」`);
    const addButton = root.querySelector('.editor-header .add-item');
    if (addButton instanceof HTMLElement) addButton.focus({ preventScroll: true });
  }

  function deleteItem(book, level, item, index) {
    const items = ensureItems(level);
    const adjacent = items[index + 1] || items[index - 1] || null;
    const label = itemLabel(item, index);

    items.splice(index, 1);
    pendingUndo = {
      bookId: book && book.id,
      levelId: level.id,
      index,
      item: { ...item },
      label
    };
    scheduleUndoDismiss();
    api.touch();
    render();

    if (adjacent && adjacent.id !== null && adjacent.id !== undefined) {
      focusEntryControl(adjacent.id, 'button.more', 'nearest');
    } else {
      const addButton = root.querySelector('.editor-header .add-item');
      if (addButton instanceof HTMLElement) addButton.focus({ preventScroll: true });
    }
  }

  function undoLastDelete() {
    const snapshot = pendingUndo;
    if (!snapshot) return;

    const book = api.book;
    const levels = levelsOf(book);
    if (snapshot.bookId !== (book && book.id)) {
      clearPendingUndo();
      removeUndoBar();
      return;
    }

    const targetLevelIndex = levels.findIndex((level) => level && level.id === snapshot.levelId);
    if (targetLevelIndex < 0) {
      toast('无法撤销：原来的层级已不存在');
      clearPendingUndo();
      removeUndoBar();
      return;
    }

    const restoredId = textOf(snapshot.item && snapshot.item.id);
    if (restoredId && findItem(restoredId)) {
      toast('这一条已经回到列表里了');
      clearPendingUndo();
      removeUndoBar();
      return;
    }

    const targetLevel = levels[targetLevelIndex];
    const items = ensureItems(targetLevel);
    const at = Math.max(0, Math.min(snapshot.index, items.length));
    items.splice(at, 0, { ...snapshot.item });

    clearPendingUndo();
    if (focusIndexFor(book) === targetLevelIndex) {
      api.touch();
      render();
    } else {
      selectLevel(targetLevelIndex);
    }
    focusEntryControl(restoredId, 'input.entry-title', 'center');
    toast('已撤销删除');
  }

  // ---------- 菜单动作 ----------

  function handleMenuAction(action, entry, menu) {
    const context = currentContext();
    if (!context) {
      closeMenu();
      return;
    }

    const itemId = entry.dataset.itemId || '';
    const items = Array.isArray(context.level.items) ? context.level.items : [];
    const index = items.findIndex((item) => item && String(item.id) === itemId);
    if (index < 0) {
      closeMenu();
      return;
    }
    const item = items[index];

    switch (action) {
      case 'insert-above':
        insertNewItem(context.level, index);
        break;
      case 'insert-below':
        insertNewItem(context.level, index + 1);
        break;
      case 'move-up':
        moveItemWithinLevel(context.level, itemId, -1);
        break;
      case 'move-down':
        moveItemWithinLevel(context.level, itemId, 1);
        break;
      case 'move-level': {
        const targetSelect = menu.querySelector('select.move-target');
        if (
          !(targetSelect instanceof HTMLSelectElement) ||
          targetSelect.disabled ||
          targetSelect.value === ''
        ) {
          break;
        }
        const targetIndex = Number(targetSelect.value);
        if (
          !Number.isInteger(targetIndex) ||
          targetIndex < 0 ||
          targetIndex >= context.levels.length ||
          targetIndex === context.index
        ) {
          break;
        }
        const targetLevel = context.levels[targetIndex];
        if (!targetLevel || targetLevel === context.level) break;
        moveItemToLevel(context.level, index, targetLevel);
        break;
      }
      case 'delete':
        showMenuConfirm(menu, item, index);
        break;
      case 'cancel-delete': {
        hideMenuConfirm(menu);
        const deleteButton = menu.querySelector('[data-action="delete"]');
        if (deleteButton instanceof HTMLElement) deleteButton.focus({ preventScroll: true });
        break;
      }
      case 'confirm-delete':
        deleteItem(context.book, context.level, item, index);
        break;
      default:
        break;
    }
  }

  // ---------- 渲染 ----------

  function renderHeader(level) {
    const header = document.createElement('header');
    header.className = 'editor-header';

    const heading = document.createElement('h1');
    if (level) {
      heading.textContent = textOf(level.name);
      makeTitleEditable(heading);
    } else {
      heading.textContent = '还没有大纲层级';
    }

    const addButton = makeButton('add-item', '＋ 新建段落');
    addButton.title = '在当前页末尾新建段落';
    addButton.disabled = !level;

    header.append(heading, addButton);
    return header;
  }

  function renderSummary(level) {
    const summary = document.createElement('textarea');
    summary.className = 'summary';
    summary.rows = 1;
    summary.placeholder = '本页概要，想到哪儿写到哪儿…';
    summary.setAttribute('aria-label', '本页概要');
    summary.title = '本页概要';
    summary.value = level ? textOf(level.summary) : '';
    summary.disabled = !level;
    return summary;
  }

  function renderEntry(levels, levelIndex, item, index, count, statuses) {
    const number = index + 1;
    const status = textOf(item.status);
    const menuId = `editor-${mountId}-menu-${index}`;

    const article = document.createElement('article');
    article.className = 'entry';
    article.tabIndex = -1;
    article.dataset.itemId = textOf(item.id);
    article.dataset.status = status;

    const head = document.createElement('div');
    head.className = 'entry-head';

    const indexEl = document.createElement('span');
    indexEl.className = 'index';
    indexEl.textContent = String(number).padStart(2, '0');
    indexEl.setAttribute('aria-hidden', 'true');

    const titleInput = document.createElement('input');
    titleInput.type = 'text';
    titleInput.className = 'entry-title';
    titleInput.value = textOf(item.title);
    titleInput.placeholder = '段落标题';
    titleInput.autocomplete = 'off';
    titleInput.setAttribute('aria-label', `第 ${number} 条标题`);
    titleInput.title = `第 ${number} 条标题`;

    const statusSelect = document.createElement('select');
    statusSelect.className = 'status';
    statusSelect.setAttribute('aria-label', `第 ${number} 条状态`);
    statusSelect.title = `切换第 ${number} 条状态`;
    for (const optionStatus of statuses) {
      statusSelect.append(makeOption(optionStatus, optionStatus === '' ? '未设置' : optionStatus));
    }
    statusSelect.value = status;

    const moreButton = makeButton('more', '⋯');
    moreButton.setAttribute('aria-label', `第 ${number} 条更多操作`);
    moreButton.title = `第 ${number} 条更多操作`;
    moreButton.setAttribute('aria-haspopup', 'true');
    moreButton.setAttribute('aria-expanded', 'false');
    moreButton.setAttribute('aria-controls', menuId);

    head.append(indexEl, titleInput, statusSelect, moreButton);

    const menu = document.createElement('div');
    menu.className = 'entry-menu';
    menu.id = menuId;
    menu.setAttribute('role', 'group');
    menu.setAttribute('aria-label', `第 ${number} 条操作`);
    menu.hidden = true;
    menu.style.display = 'none';

    const insertAbove = makeActionButton('insert-above', '在上方插入');
    insertAbove.title = '在这一条上方插入新段落';
    const insertBelow = makeActionButton('insert-below', '在下方插入');
    insertBelow.title = '在这一条下方插入新段落';
    const moveUp = makeActionButton('move-up', '上移');
    moveUp.title = '上移这一条';
    moveUp.disabled = index <= 0;
    const moveDown = makeActionButton('move-down', '下移');
    moveDown.title = '下移这一条';
    moveDown.disabled = index >= count - 1;

    const moveWrap = document.createElement('div');
    moveWrap.className = 'menu-move';
    const moveLabel = document.createElement('label');
    moveLabel.className = 'menu-move-label';
    moveLabel.append(document.createTextNode('移到 '));
    const targetSelect = document.createElement('select');
    targetSelect.className = 'move-target';
    targetSelect.setAttribute('aria-label', '移动到其他层级');
    targetSelect.title = '选择要移动到的层级';
    let targetCount = 0;
    for (let i = 0; i < levels.length; i += 1) {
      if (i === levelIndex) continue;
      targetSelect.append(makeOption(String(i), textOf(levels[i] && levels[i].name) || '未命名层级'));
      targetCount += 1;
    }
    if (targetCount === 0) {
      targetSelect.append(makeOption('', '没有其它层级'));
      targetSelect.disabled = true;
    }
    moveLabel.append(targetSelect);
    const moveButton = makeActionButton('move-level', '移动');
    moveButton.title = targetCount > 0 ? '移动到所选层级' : '当前没有其它层级可移动';
    moveButton.disabled = targetCount === 0;
    moveWrap.append(moveLabel, moveButton);

    const deleteButton = makeActionButton('delete', '删除…');
    deleteButton.classList.add('danger');
    deleteButton.title = '删除这一条（会先确认）';

    const confirm = document.createElement('div');
    confirm.className = 'menu-confirm';
    confirm.hidden = true;
    confirm.style.display = 'none';

    const confirmText = document.createElement('p');
    confirmText.className = 'menu-confirm-text';
    confirmText.textContent = `确定删除${itemLabel(item, index)}？`;
    const cancelDelete = makeActionButton('cancel-delete', '取消');
    cancelDelete.title = '取消删除';
    const confirmDelete = makeActionButton('confirm-delete', '确认删除');
    confirmDelete.classList.add('danger');
    confirmDelete.title = '确认删除这一条';
    confirm.append(confirmText, cancelDelete, confirmDelete);

    menu.append(insertAbove, insertBelow, moveUp, moveDown, moveWrap, deleteButton, confirm);

    const body = document.createElement('textarea');
    body.className = 'entry-body';
    body.rows = 1;
    body.value = textOf(item.text);
    body.placeholder = '在这里直接写内容…';
    body.setAttribute('aria-label', `第 ${number} 条内容`);
    body.title = `第 ${number} 条内容`;

    article.append(head, menu, body);
    return article;
  }

  function renderList(levels, levelIndex, level, statuses) {
    const list = document.createElement('div');
    list.className = 'outline-list';
    if (!level) return list;

    const items = Array.isArray(level.items) ? level.items : [];
    items.forEach((item, index) => {
      if (!item) return;
      list.append(renderEntry(levels, levelIndex, item, index, items.length, statuses));
    });
    return list;
  }

  function renderBottom(level) {
    const bottom = document.createElement('footer');
    bottom.className = 'editor-bottom';

    const hint = document.createElement('p');
    hint.className = 'editor-hint';
    hint.textContent = '写到这里就可以先停，不必一次写完。';

    const appendButton = makeButton('append', '＋ 新建段落');
    appendButton.title = '在当前页末尾新建段落';
    appendButton.disabled = !level;

    bottom.append(hint, appendButton);
    return bottom;
  }

  function renderUndoBar(snapshot) {
    const bar = document.createElement('div');
    bar.className = 'editor-undo';

    const text = document.createElement('span');
    text.className = 'editor-undo-text';
    text.setAttribute('role', 'status');
    text.textContent = `已删除${snapshot.label}`;

    const undoButton = makeButton('undo-delete', '撤销');
    undoButton.title = '撤销刚才的删除';

    bar.append(text, undoButton);
    return bar;
  }

  function render() {
    openMenuEl = null;
    openMoreEl = null;

    const book = api.book;
    if (pendingUndo && pendingUndo.bookId !== (book && book.id)) {
      clearPendingUndo();
    }

    const levels = levelsOf(book);
    const levelIndex = focusIndexFor(book);
    const level = levelIndex >= 0 ? levels[levelIndex] : null;
    const statuses = collectStatuses(book);

    const nodes = [
      renderHeader(level),
      renderSummary(level),
      renderList(levels, levelIndex, level, statuses),
      renderBottom(level)
    ];
    if (pendingUndo) nodes.push(renderUndoBar(pendingUndo));

    root.replaceChildren(...nodes);
    api.planner.decorate();
    resizeAllTextareas();
  }

  // ---------- 对外控制器 ----------

  function selectLevel(i) {
    const book = api.book;
    const levels = levelsOf(book);
    const index = Number(i);
    if (!Number.isInteger(index) || index < 0 || index >= levels.length) return;

    book.focus = index;
    api.touch();
    render();
    if (typeof api.onNavigate === 'function') api.onNavigate();
  }

  // ---------- 事件 ----------

  function handleRootInput(event) {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;

    if (target.matches('h1[contenteditable]')) {
      const context = currentContext();
      if (!context) return;
      context.level.name = textOf(target.textContent);
      api.touch();
      return;
    }

    if (target.matches('textarea.summary')) {
      const context = currentContext();
      if (!context) return;
      context.level.summary = target.value;
      autoGrow(target);
      api.touch();
      return;
    }

    const entry = target.closest('article.entry');
    if (!entry) return;
    const itemId = entry.dataset.itemId || '';

    if (target.matches('input.entry-title')) {
      const item = findItem(itemId);
      if (!item) return;
      item.title = target.value;
      api.touch();
    } else if (target.matches('textarea.entry-body')) {
      const item = findItem(itemId);
      if (!item) return;
      item.text = target.value;
      autoGrow(target);
      api.touch();
    }
  }

  function handleRootChange(event) {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.matches('select.status')) return;

    const entry = target.closest('article.entry');
    if (!entry) return;
    const item = findItem(entry.dataset.itemId || '');
    if (!item) return;

    item.status = target.value;
    entry.dataset.status = target.value;
    api.touch();
    scrollElementIntoView(entry, 'nearest');
  }

  function handleRootClick(event) {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    if (target.closest('button.add-item, button.append')) {
      addItem();
      return;
    }
    if (target.closest('button.undo-delete')) {
      undoLastDelete();
      return;
    }

    const moreButton = target.closest('button.more');
    if (moreButton) {
      const entry = moreButton.closest('article.entry');
      if (entry) openEntryMenu(entry, moreButton);
      return;
    }

    const actionButton = target.closest('.entry-menu button[data-action]');
    if (actionButton) {
      const menu = actionButton.closest('.entry-menu');
      const entry = actionButton.closest('article.entry');
      const action = actionButton.dataset.action;
      if (menu && entry && action) handleMenuAction(action, entry, menu);
    }
  }

  function handleRootKeyDown(event) {
    if (event.isComposing || event.keyCode === 229) return;
    const target = event.target;
    if (event.key === 'Enter' && target instanceof Element && target.matches('h1[contenteditable]')) {
      event.preventDefault();
    }
  }

  function handleRootPaste(event) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const heading = target.closest('h1[contenteditable]');
    if (!heading) return;

    const rawText = event.clipboardData ? event.clipboardData.getData('text/plain') : null;
    if (typeof rawText !== 'string') return;
    event.preventDefault();
    if (insertPlainTextAtCaret(heading, rawText)) {
      heading.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  function handleRootFocusOut(event) {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.matches('h1[contenteditable]')) return;
    if (target.children.length > 0) target.textContent = textOf(target.textContent);
  }

  function handleDocumentClick(event) {
    if (!openMenuEl) return;
    const target = event.target;
    if (
      target instanceof Node &&
      (openMenuEl.contains(target) || (openMoreEl && openMoreEl.contains(target)))
    ) {
      return;
    }
    closeMenu();
  }

  function handleDocumentKeyDown(event) {
    if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return;
    if (openMenuEl) closeMenu({ restoreFocus: true });
  }

  root.addEventListener('input', handleRootInput);
  root.addEventListener('change', handleRootChange);
  root.addEventListener('click', handleRootClick);
  root.addEventListener('keydown', handleRootKeyDown);
  root.addEventListener('paste', handleRootPaste);
  root.addEventListener('focusout', handleRootFocusOut);
  document.addEventListener('click', handleDocumentClick);
  document.addEventListener('keydown', handleDocumentKeyDown);

  render();

  return { render, selectLevel, addItem };
}

const BUTTON_SIZE = 32;
const VIEWPORT_MARGIN = 8;
const FLOAT_GAP = 6;
const RESIZE_HANDLE_SIZE = 18;
const MIRROR_STYLE_PROPERTIES = [
  'direction',
  'textAlign',
  'textIndent',
  'textTransform',
  'textRendering',
  'lineBreak',
  'hyphens',
  'fontStyle',
  'fontVariant',
  'fontWeight',
  'fontStretch',
  'fontSize',
  'fontSizeAdjust',
  'fontOpticalSizing',
  'lineHeight',
  'fontFamily',
  'letterSpacing',
  'wordSpacing',
  'tabSize',
  'whiteSpace',
  'overflowWrap',
  'wordBreak',
  'fontKerning',
  'fontFeatureSettings',
  'fontVariationSettings'
];

function pixels(value) {
  const number = Number.parseFloat(value);
  return Number.isFinite(number) ? number : 0;
}

function clamp(value, minimum, maximum) {
  if (maximum < minimum) return minimum;
  return Math.min(Math.max(value, minimum), maximum);
}

function isTextControl(element) {
  if (element instanceof HTMLTextAreaElement) return true;
  return element instanceof HTMLInputElement && ['text', 'search', 'url', 'tel'].includes(element.type);
}

function copyRect(rect) {
  return {left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom};
}

function intersects(first, second) {
  return (
    first.left < second.right &&
    first.right > second.left &&
    first.top < second.bottom &&
    first.bottom > second.top
  );
}

export function installSelection({root, resolve, onOpen, blocked}) {
  if (!(root instanceof HTMLElement)) {
    throw new TypeError('root 必须是 HTMLElement');
  }
  if (typeof resolve !== 'function' || typeof onOpen !== 'function') {
    throw new TypeError('resolve 与 onOpen 必须是函数');
  }

  const button = document.createElement('button');
  button.id = 'selection-ai';
  button.className = 'selection-ai';
  button.type = 'button';
  button.setAttribute('aria-label', '问问助手');
  button.title = '问问助手';
  button.tabIndex = -1;
  button.hidden = true;
  button.style.position = 'fixed';
  button.style.width = '32px';
  button.style.height = '32px';
  button.style.boxSizing = 'border-box';
  button.style.left = '0px';
  button.style.top = '0px';
  button.style.display = 'none';
  document.body.append(button);

  let frameId = 0;
  let pointerActive = false;
  let activePointerId = null;
  let dragControl = null;
  let lastPointer = null;
  let pointerStart = null;
  let pointerDragged = false;
  let ignoreNextClick = false;
  let composing = false;
  let dismissed = null;
  let shown = null;
  let mirror = null;
  let mirrorText = null;
  let mirrorValue = null;
  const selectionRange = document.createRange();
  const caretRange = document.createRange();

  function isBlocked() {
    return typeof blocked === 'function' && Boolean(blocked());
  }

  function sameSelection(snapshot, raw) {
    return (
      Boolean(snapshot) &&
      snapshot.control === raw.control &&
      snapshot.start === raw.start &&
      snapshot.end === raw.end &&
      snapshot.value === raw.value
    );
  }

  function readRawSelection() {
    const control = document.activeElement;
    if (!isTextControl(control) || !root.contains(control)) return null;
    let start;
    let end;
    try {
      start = control.selectionStart;
      end = control.selectionEnd;
    } catch {
      return null;
    }
    if (typeof start !== 'number' || typeof end !== 'number' || start >= end) return null;
    const value = control.value;
    if (start < 0 || end > value.length) return null;
    return {control, start, end, value};
  }

  function cancelFrame() {
    if (!frameId) return;
    cancelAnimationFrame(frameId);
    frameId = 0;
  }

  function scheduleRefresh() {
    if (frameId) return;
    frameId = requestAnimationFrame(() => {
      frameId = 0;
      update();
    });
  }

  function hideButton() {
    if (!button.hidden) button.hidden = true;
    if (button.style.display !== 'none') button.style.display = 'none';
    shown = null;
  }

  function showButton(position) {
    button.style.left = `${position.left}px`;
    button.style.top = `${position.top}px`;
    if (button.hidden) {
      button.hidden = false;
      button.style.display = '';
    }
  }

  function getViewport() {
    const width = Math.min(
      window.innerWidth,
      document.documentElement.clientWidth || window.innerWidth
    );
    const height = Math.min(
      window.innerHeight,
      document.documentElement.clientHeight || window.innerHeight
    );
    return {width, height};
  }

  function ensureMirror() {
    if (mirror) return;
    mirror = document.createElement('div');
    mirror.setAttribute('aria-hidden', 'true');
    mirror.style.position = 'fixed';
    mirror.style.top = '0';
    mirror.style.left = '-100000px';
    mirror.style.visibility = 'hidden';
    mirror.style.pointerEvents = 'none';
    mirror.style.zIndex = '-1';
    mirror.style.margin = '0';
    mirror.style.border = '0';
    mirror.style.padding = '0';
    mirror.style.boxSizing = 'content-box';
    mirror.style.overflow = 'visible';
    mirror.style.display = 'block';
    mirror.style.width = '0';
    mirror.style.height = 'auto';
    mirror.style.minHeight = '0';
    mirror.style.maxHeight = 'none';
    mirrorText = document.createTextNode('');
    mirror.append(mirrorText);
    document.body.append(mirror);
  }

  function applyMirrorStyles(control, style, contentWidth) {
    for (const property of MIRROR_STYLE_PROPERTIES) {
      const value = style[property];
      if (typeof value === 'string') mirror.style[property] = value;
    }
    const textarea = control instanceof HTMLTextAreaElement;
    if (!textarea || (control.getAttribute('wrap') || '').toLowerCase() === 'off') {
      mirror.style.whiteSpace = 'pre';
    }
    mirror.style.width = `${contentWidth}px`;
  }

  function measureMirrorContent(control, value, start, end, style, contentWidth) {
    ensureMirror();
    applyMirrorStyles(control, style, contentWidth);
    if (mirrorValue !== value) {
      mirrorText.data = value;
      mirrorValue = value;
    }
    const mirrorRect = mirror.getBoundingClientRect();
    if (!(mirrorRect.height > 0)) return null;

    selectionRange.setStart(mirrorText, start);
    selectionRange.setEnd(mirrorText, end);
    const selectedRects = [];
    const selectedList = selectionRange.getClientRects();
    for (let index = 0; index < selectedList.length; index += 1) {
      const item = selectedList[index];
      if (!(item.width > 0 && item.height > 0)) continue;
      if (![item.left, item.top, item.right, item.bottom].every(Number.isFinite)) continue;
      selectedRects.push({
        left: item.left - mirrorRect.left,
        top: item.top - mirrorRect.top,
        right: item.right - mirrorRect.left,
        bottom: item.bottom - mirrorRect.top
      });
    }

    let selectionBox = null;
    if (selectedRects.length) {
      selectionBox = copyRect(selectedRects[0]);
      for (let index = 1; index < selectedRects.length; index += 1) {
        const item = selectedRects[index];
        if (item.left < selectionBox.left) selectionBox.left = item.left;
        if (item.top < selectionBox.top) selectionBox.top = item.top;
        if (item.right > selectionBox.right) selectionBox.right = item.right;
        if (item.bottom > selectionBox.bottom) selectionBox.bottom = item.bottom;
      }
    } else {
      const bounds = selectionRange.getBoundingClientRect();
      if (
        bounds.height > 0 &&
        [bounds.left, bounds.top, bounds.right, bounds.bottom].every(Number.isFinite)
      ) {
        selectionBox = {
          left: bounds.left - mirrorRect.left,
          top: bounds.top - mirrorRect.top,
          right: bounds.right - mirrorRect.left,
          bottom: bounds.bottom - mirrorRect.top
        };
      }
    }

    caretRange.setStart(mirrorText, end);
    caretRange.collapse(true);
    let caretBox = null;
    const caretList = caretRange.getClientRects();
    for (let index = 0; index < caretList.length; index += 1) {
      const item = caretList[index];
      if (!(item.height > 0)) continue;
      if (![item.left, item.top, item.right, item.bottom].every(Number.isFinite)) continue;
      caretBox = {
        left: item.left - mirrorRect.left,
        top: item.top - mirrorRect.top,
        right: item.right - mirrorRect.left,
        bottom: item.bottom - mirrorRect.top
      };
    }
    if (!caretBox) {
      const bounds = caretRange.getBoundingClientRect();
      if (
        bounds.height > 0 &&
        [bounds.left, bounds.top, bounds.right, bounds.bottom].every(Number.isFinite)
      ) {
        caretBox = {
          left: bounds.left - mirrorRect.left,
          top: bounds.top - mirrorRect.top,
          right: bounds.right - mirrorRect.left,
          bottom: bounds.bottom - mirrorRect.top
        };
      }
    }

    const lastSelected = selectedRects.length ? selectedRects[selectedRects.length - 1] : null;
    let tail = null;
    if (caretBox) {
      tail = {x: caretBox.left, top: caretBox.top, bottom: caretBox.bottom};
    } else if (lastSelected) {
      tail = {x: lastSelected.right, top: lastSelected.top, bottom: lastSelected.bottom};
    }
    if (!selectionBox && caretBox) {
      selectionBox = {
        left: caretBox.left,
        top: caretBox.top,
        right: caretBox.left,
        bottom: caretBox.bottom
      };
    }
    if (!selectionBox || !tail) return null;
    if (
      ![selectionBox.left, selectionBox.top, selectionBox.right, selectionBox.bottom].every(
        Number.isFinite
      )
    ) {
      return null;
    }
    return {
      selectionBox,
      tailX: tail.x,
      tailTop: tail.top,
      tailBottom: tail.bottom,
      mirrorHeight: mirrorRect.height,
      mirrorScrollWidth: mirror.scrollWidth
    };
  }

  function inputScrollLeft(content, contentWidth) {
    const maxScroll = Math.max(0, content.mirrorScrollWidth - contentWidth);
    return clamp(content.tailX - contentWidth, 0, maxScroll);
  }

  function measureBox(control, style, rect) {
    const borderLeft = pixels(style.borderLeftWidth);
    const borderRight = pixels(style.borderRightWidth);
    const borderTop = pixels(style.borderTopWidth);
    const borderBottom = pixels(style.borderBottomWidth);
    const paddingLeft = pixels(style.paddingLeft);
    const paddingRight = pixels(style.paddingRight);
    const paddingTop = pixels(style.paddingTop);
    const paddingBottom = pixels(style.paddingBottom);
    const textarea = control instanceof HTMLTextAreaElement;
    const scrollbarWidth = textarea
      ? Math.max(0, control.offsetWidth - control.clientWidth - borderLeft - borderRight)
      : 0;
    const scrollbarHeight = textarea
      ? Math.max(0, control.offsetHeight - control.clientHeight - borderTop - borderBottom)
      : 0;
    const clip = {
      left: rect.left + borderLeft,
      top: rect.top + borderTop,
      right: rect.right - borderRight - scrollbarWidth,
      bottom: rect.bottom - borderBottom - scrollbarHeight
    };
    const contentWidth = Math.max(
      0,
      clip.right - clip.left - paddingLeft - paddingRight
    );
    const contentHeight = Math.max(
      0,
      clip.bottom - clip.top - paddingTop - paddingBottom
    );
    return {
      borderLeft,
      borderRight,
      borderTop,
      borderBottom,
      paddingLeft,
      paddingRight,
      paddingTop,
      paddingBottom,
      scrollbarWidth,
      scrollbarHeight,
      clip,
      contentWidth,
      contentHeight,
      textarea
    };
  }

  function resizeHandleRect(control, style, rect) {
    if (!(control instanceof HTMLTextAreaElement)) return null;
    if (!style.resize || style.resize === 'none') return null;
    return {
      left: rect.right - RESIZE_HANDLE_SIZE,
      top: rect.bottom - RESIZE_HANDLE_SIZE,
      right: rect.right,
      bottom: rect.bottom
    };
  }

  function buildGeometry(control, style, rect, metrics, content, scrollX, scrollY) {
    const viewport = getViewport();
    const originX = rect.left + metrics.borderLeft + metrics.paddingLeft - scrollX;
    let originY = rect.top + metrics.borderTop + metrics.paddingTop - scrollY;
    if (!metrics.textarea) {
      originY += (metrics.contentHeight - content.mirrorHeight) / 2;
    }
    const selectionRect = {
      left: originX + content.selectionBox.left,
      top: originY + content.selectionBox.top,
      right: originX + content.selectionBox.right,
      bottom: originY + content.selectionBox.bottom
    };
    const tail = {
      x: originX + content.tailX,
      top: originY + content.tailTop,
      bottom: originY + content.tailBottom
    };
    if (
      ![
        selectionRect.left,
        selectionRect.top,
        selectionRect.right,
        selectionRect.bottom,
        tail.x,
        tail.top,
        tail.bottom
      ].every(Number.isFinite)
    ) {
      return null;
    }

    const clip = metrics.clip;
    const visibleControl = {
      left: Math.max(clip.left, 0),
      top: Math.max(clip.top, 0),
      right: Math.min(clip.right, viewport.width),
      bottom: Math.min(clip.bottom, viewport.height)
    };
    const controlVisible =
      visibleControl.right > visibleControl.left && visibleControl.bottom > visibleControl.top;
    const tailVisible =
      controlVisible &&
      tail.x >= clip.left - 0.5 &&
      tail.x <= clip.right + 0.5 &&
      tail.x >= -0.5 &&
      tail.x <= viewport.width + 0.5 &&
      tail.bottom > Math.max(clip.top, 0) &&
      tail.top < Math.min(clip.bottom, viewport.height);

    const left = Math.max(selectionRect.left, clip.left, 0);
    const top = Math.max(selectionRect.top, clip.top, 0);
    const right = Math.min(selectionRect.right, clip.right, viewport.width);
    const bottom = Math.min(selectionRect.bottom, clip.bottom, viewport.height);
    let visibleRect;
    if (right >= left && bottom >= top) {
      visibleRect = {left, top, right, bottom};
    } else {
      const pointX = clamp(tail.x, visibleControl.left, visibleControl.right);
      const pointTop = clamp(tail.top, visibleControl.top, visibleControl.bottom);
      const pointBottom = clamp(tail.bottom, pointTop, visibleControl.bottom);
      visibleRect = {left: pointX, top: pointTop, right: pointX, bottom: pointBottom};
    }

    return {
      selectionRect,
      visibleRect,
      tail,
      tailVisible,
      viewport,
      handleRect: resizeHandleRect(control, style, rect)
    };
  }

  function fallbackGeometry(control, style, rect, metrics) {
    const viewport = getViewport();
    const clip = metrics.clip;
    const visibleControl = {
      left: Math.max(clip.left, 0),
      top: Math.max(clip.top, 0),
      right: Math.min(clip.right, viewport.width),
      bottom: Math.min(clip.bottom, viewport.height)
    };
    if (!(visibleControl.right > visibleControl.left && visibleControl.bottom > visibleControl.top)) {
      return null;
    }
    const lineHeight = pixels(style.lineHeight) || pixels(style.fontSize) * 1.5 || 20;
    let anchorX = visibleControl.right - metrics.paddingRight;
    let anchorY = visibleControl.bottom - metrics.paddingBottom;
    if (lastPointer && Number.isFinite(lastPointer.x) && Number.isFinite(lastPointer.y)) {
      anchorX = lastPointer.x;
      anchorY = lastPointer.y;
    }
    anchorX = clamp(anchorX, visibleControl.left, visibleControl.right);
    anchorY = clamp(anchorY, visibleControl.top, visibleControl.bottom);
    const top = clamp(
      anchorY - lineHeight / 2,
      visibleControl.top,
      Math.max(visibleControl.top, visibleControl.bottom - lineHeight)
    );
    const bottom = Math.min(visibleControl.bottom, top + lineHeight);
    const right = Math.min(visibleControl.right, anchorX + 1);
    const selectionRect = {left: anchorX, top, right, bottom};
    const tailVisible =
      anchorX >= -0.5 &&
      anchorX <= viewport.width + 0.5 &&
      bottom > 0 &&
      top < viewport.height;
    return {
      selectionRect,
      visibleRect: copyRect(selectionRect),
      tail: {x: anchorX, top, bottom},
      tailVisible,
      viewport,
      handleRect: resizeHandleRect(control, style, rect)
    };
  }

  function measureSelection(control, value, start, end) {
    if (!control.isConnected) return null;
    const style = window.getComputedStyle(control);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.visibility === 'collapse'
    ) {
      return null;
    }
    const rect = control.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) return null;
    const metrics = measureBox(control, style, rect);
    if (!(metrics.contentWidth > 0) || !(metrics.contentHeight > 0)) return null;
    let content = null;
    try {
      content = measureMirrorContent(
        control,
        value,
        start,
        end,
        style,
        metrics.contentWidth
      );
    } catch {
      content = null;
    }
    if (content) {
      let scrollX = 0;
      let scrollY = 0;
      if (metrics.textarea) {
        scrollX = Number.isFinite(control.scrollLeft) ? control.scrollLeft : 0;
        scrollY = Number.isFinite(control.scrollTop) ? control.scrollTop : 0;
      } else {
        scrollX = inputScrollLeft(content, metrics.contentWidth);
      }
      const geometry = buildGeometry(control, style, rect, metrics, content, scrollX, scrollY);
      if (geometry) return geometry;
    }
    return fallbackGeometry(control, style, rect, metrics);
  }

  function placeButton(geometry) {
    const viewport = geometry.viewport;
    const selection = geometry.visibleRect;
    const tail = geometry.tail;
    const handle = geometry.handleRect;
    const maxLeft = Math.max(0, viewport.width - BUTTON_SIZE - VIEWPORT_MARGIN);
    const minLeft = Math.min(VIEWPORT_MARGIN, maxLeft);
    const maxTop = Math.max(0, viewport.height - BUTTON_SIZE - VIEWPORT_MARGIN);
    const minTop = Math.min(VIEWPORT_MARGIN, maxTop);
    const tailCenterY = (tail.top + tail.bottom) / 2;
    const alignedLeft = clamp(tail.x - BUTTON_SIZE / 2, minLeft, maxLeft);
    const sideTop = clamp(tailCenterY - BUTTON_SIZE / 2, minTop, maxTop);
    const belowTop = Math.max(selection.bottom, tail.bottom) + FLOAT_GAP;
    const aboveTop = Math.min(selection.top, tail.top) - FLOAT_GAP - BUTTON_SIZE;
    let textBelow = false;
    if (
      mirror &&
      mirror.isConnected &&
      mirrorText &&
      caretRange.startContainer === mirrorText
    ) {
      const mirrorRect = mirror.getBoundingClientRect();
      if (mirrorRect.height > 0) {
        let caretBottom = -Infinity;
        const caretRects = caretRange.getClientRects();
        for (let index = 0; index < caretRects.length; index += 1) {
          const item = caretRects[index];
          if (!(item.height > 0) || !Number.isFinite(item.bottom)) continue;
          if (item.bottom > caretBottom) caretBottom = item.bottom;
        }
        if (!Number.isFinite(caretBottom)) {
          const caretRect = caretRange.getBoundingClientRect();
          if (caretRect.height > 0 && Number.isFinite(caretRect.bottom)) {
            caretBottom = caretRect.bottom;
          }
        }
        textBelow = Number.isFinite(caretBottom) && caretBottom < mirrorRect.bottom - 1;
      }
    }
    const fits = (left, top) => {
      if (!Number.isFinite(left) || !Number.isFinite(top)) return false;
      if (
        left < minLeft - 0.01 ||
        left > maxLeft + 0.01 ||
        top < minTop - 0.01 ||
        top > maxTop + 0.01
      ) {
        return false;
      }
      if (
        left < -0.01 ||
        top < -0.01 ||
        left + BUTTON_SIZE > viewport.width + 0.01 ||
        top + BUTTON_SIZE > viewport.height + 0.01
      ) {
        return false;
      }
      const buttonRect = {
        left,
        top,
        right: left + BUTTON_SIZE,
        bottom: top + BUTTON_SIZE
      };
      if (intersects(buttonRect, selection)) return false;
      if (handle && intersects(buttonRect, handle)) return false;
      return true;
    };
    const vertical = textBelow
      ? [
          [alignedLeft, aboveTop],
          [alignedLeft, belowTop]
        ]
      : [
          [alignedLeft, belowTop],
          [alignedLeft, aboveTop]
        ];
    const positions = [
      ...vertical,
      [selection.right + FLOAT_GAP, sideTop],
      [selection.left - FLOAT_GAP - BUTTON_SIZE, sideTop]
    ];
    for (const [left, top] of positions) {
      if (fits(left, top)) {
        return {
          left: Math.round(left),
          top: Math.round(top)
        };
      }
    }

    const belowRoom = viewport.height - VIEWPORT_MARGIN - (belowTop + BUTTON_SIZE);
    const aboveRoom = aboveTop - VIEWPORT_MARGIN;
    const fallbackTop = belowRoom >= aboveRoom ? belowTop : aboveTop;
    return {
      left: Math.round(clamp(alignedLeft, minLeft, maxLeft)),
      top: Math.round(clamp(fallbackTop, minTop, maxTop))
    };
  }

  function update() {
    if (pointerActive || composing) {
      hideButton();
      return;
    }
    const raw = readRawSelection();
    if (!raw) {
      const active = document.activeElement;
      if (isTextControl(active) && root.contains(active)) dismissed = null;
      hideButton();
      return;
    }
    if (sameSelection(dismissed, raw)) {
      hideButton();
      return;
    }
    dismissed = null;
    if (isBlocked()) {
      hideButton();
      return;
    }
    const target = resolve(raw.control);
    if (target === null || target === undefined) {
      hideButton();
      return;
    }
    const geometry = measureSelection(raw.control, raw.value, raw.start, raw.end);
    if (!geometry || !geometry.tailVisible) {
      hideButton();
      return;
    }
    const position = placeButton(geometry);
    shown = {
      control: raw.control,
      start: raw.start,
      end: raw.end,
      value: raw.value,
      geometry
    };
    showButton(position);
  }

  function openSelection(raw, target, geometry) {
    const payload = {
      control: raw.control,
      target,
      start: raw.start,
      end: raw.end,
      excerpt: raw.value.slice(raw.start, raw.end),
      rect: copyRect(geometry.visibleRect)
    };
    dismissed = {
      control: raw.control,
      start: raw.start,
      end: raw.end,
      value: raw.value
    };
    cancelFrame();
    try {
      onOpen(payload);
    } finally {
      dismissed = {
        control: raw.control,
        start: raw.start,
        end: raw.end,
        value: raw.value
      };
      cancelFrame();
      hideButton();
    }
  }

  function handleButtonClick(event) {
    event.preventDefault();
    ignoreNextClick = false;
    if (button.hidden) return;
    let raw = readRawSelection();
    if (!raw && document.activeElement === button && shown && shown.control.isConnected) {
      const control = shown.control;
      let start;
      let end;
      try {
        start = control.selectionStart;
        end = control.selectionEnd;
      } catch {
        start = null;
        end = null;
      }
      if (
        start === shown.start &&
        end === shown.end &&
        start < end &&
        control.value === shown.value
      ) {
        raw = {control, start, end, value: shown.value};
      }
    }
    if (!raw) {
      hideButton();
      return;
    }
    if (isBlocked()) {
      hideButton();
      return;
    }
    const target = resolve(raw.control);
    if (target === null || target === undefined) {
      hideButton();
      return;
    }
    const measured = measureSelection(raw.control, raw.value, raw.start, raw.end);
    const geometry = measured || (sameSelection(shown, raw) ? shown.geometry : null);
    if (!geometry || !geometry.tailVisible) {
      hideButton();
      return;
    }
    openSelection(raw, target, geometry);
  }

  function isButtonEvent(event) {
    const target = event.target;
    return target instanceof Node && (target === button || button.contains(target));
  }

  function controlForEvent(event) {
    if (
      typeof event.clientX === 'number' &&
      typeof event.clientY === 'number' &&
      typeof document.elementFromPoint === 'function'
    ) {
      const hit = document.elementFromPoint(event.clientX, event.clientY);
      if (isTextControl(hit)) return hit;
    }
    return isTextControl(event.target) ? event.target : null;
  }

  function handlePointerDown(event) {
    if (isButtonEvent(event)) return;
    ignoreNextClick = false;
    pointerDragged = false;
    pointerStart = null;
    if (Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
      lastPointer = {x: event.clientX, y: event.clientY};
      pointerStart = lastPointer;
    }
    if (typeof event.button === 'number' && event.button !== 0) {
      dismissed = readRawSelection();
      cancelFrame();
      hideButton();
      return;
    }
    pointerActive = true;
    activePointerId = event.pointerId;
    dragControl = controlForEvent(event);
    dismissed = readRawSelection();
    cancelFrame();
    hideButton();
  }

  function handlePointerMove(event) {
    if (!pointerActive || event.pointerId !== activePointerId) return;
    if (Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
      lastPointer = {x: event.clientX, y: event.clientY};
      if (pointerStart) {
        const offsetX = event.clientX - pointerStart.x;
        const offsetY = event.clientY - pointerStart.y;
        if (offsetX * offsetX + offsetY * offsetY > 16) pointerDragged = true;
      }
    }
  }

  function handlePointerUp(event) {
    if (!pointerActive || event.pointerId !== activePointerId) return;
    if (Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
      lastPointer = {x: event.clientX, y: event.clientY};
      if (pointerStart) {
        const offsetX = event.clientX - pointerStart.x;
        const offsetY = event.clientY - pointerStart.y;
        if (offsetX * offsetX + offsetY * offsetY > 16) pointerDragged = true;
      }
    }
    ignoreNextClick = pointerDragged;
    pointerStart = null;
    pointerDragged = false;
    pointerActive = false;
    activePointerId = null;
    const startControl = dragControl;
    dragControl = null;
    const releaseControl = controlForEvent(event);
    if (startControl && releaseControl && releaseControl !== startControl) {
      dismissed = readRawSelection();
      cancelFrame();
      hideButton();
      return;
    }
    scheduleRefresh();
  }

  function handlePointerCancel(event) {
    if (!pointerActive || event.pointerId !== activePointerId) return;
    pointerStart = null;
    pointerDragged = false;
    ignoreNextClick = false;
    pointerActive = false;
    activePointerId = null;
    dragControl = null;
    hideButton();
    scheduleRefresh();
  }

  function handleDocumentClick(event) {
    if (isButtonEvent(event)) return;
    if (ignoreNextClick) {
      ignoreNextClick = false;
      return;
    }
    const target = event.target;
    const active = document.activeElement;
    if (isTextControl(target) && target === active && root.contains(target)) return;
    const raw = readRawSelection();
    if (!raw) {
      hideButton();
      return;
    }
    dismissed = raw;
    cancelFrame();
    hideButton();
  }

  function handleSelect(event) {
    if (!isTextControl(event.target)) return;
    if (!readRawSelection()) {
      dismissed = null;
      cancelFrame();
      hideButton();
      return;
    }
    scheduleRefresh();
  }

  function handleSelectionChange() {
    const active = document.activeElement;
    if (isTextControl(active) && root.contains(active)) {
      if (!readRawSelection()) {
        dismissed = null;
        cancelFrame();
        hideButton();
        return;
      }
      scheduleRefresh();
    } else if (!button.hidden) {
      cancelFrame();
      hideButton();
    }
  }

  function handleFocusIn(event) {
    if (event.target === button) return;
    scheduleRefresh();
  }

  function handleFocusOut(event) {
    const target = event.target;
    if (!isTextControl(target) || !root.contains(target)) return;
    const next = event.relatedTarget;
    if (next instanceof Node && (next === button || button.contains(next))) return;
    composing = false;
    cancelFrame();
    hideButton();
  }

  function handleInput() {
    dismissed = readRawSelection();
    cancelFrame();
    hideButton();
  }

  function handleCompositionStart() {
    composing = true;
    dismissed = readRawSelection();
    cancelFrame();
    hideButton();
  }

  function handleCompositionEnd() {
    composing = false;
    dismissed = readRawSelection();
    cancelFrame();
    hideButton();
  }

  function handleKeyDown(event) {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape' || event.key === 'Esc') {
      dismissed = readRawSelection();
      cancelFrame();
      hideButton();
      return;
    }
    if (!event.altKey || event.ctrlKey || event.metaKey || event.key !== 'Enter') return;
    const raw = readRawSelection();
    if (!raw) return;
    if (isBlocked()) {
      hideButton();
      return;
    }
    const target = resolve(raw.control);
    if (target === null || target === undefined) return;
    const geometry = measureSelection(raw.control, raw.value, raw.start, raw.end);
    if (!geometry || !geometry.tailVisible) return;
    event.preventDefault();
    if (event.repeat) return;
    openSelection(raw, target, geometry);
  }

  function handleKeyUp(event) {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape' || event.key === 'Esc') return;
    scheduleRefresh();
  }

  function hide() {
    dismissed = readRawSelection();
    cancelFrame();
    hideButton();
  }

  function refresh() {
    cancelFrame();
    dismissed = null;
    update();
  }

  const preventFocusLoss = (event) => event.preventDefault();
  button.addEventListener('pointerdown', preventFocusLoss);
  button.addEventListener('mousedown', preventFocusLoss);
  button.addEventListener('click', handleButtonClick);

  root.addEventListener('select', handleSelect, true);
  root.addEventListener('input', handleInput, true);
  root.addEventListener('compositionstart', handleCompositionStart, true);
  root.addEventListener('compositionend', handleCompositionEnd, true);
  document.addEventListener('selectionchange', handleSelectionChange);
  document.addEventListener('pointerdown', handlePointerDown, {capture: true, passive: true});
  document.addEventListener('pointermove', handlePointerMove, {capture: true, passive: true});
  document.addEventListener('pointerup', handlePointerUp, {capture: true, passive: true});
  document.addEventListener('pointercancel', handlePointerCancel, {capture: true, passive: true});
  document.addEventListener('click', handleDocumentClick, true);
  document.addEventListener('keydown', handleKeyDown, true);
  document.addEventListener('keyup', handleKeyUp, true);
  document.addEventListener('focusin', handleFocusIn, true);
  document.addEventListener('focusout', handleFocusOut, true);
  document.addEventListener('scroll', scheduleRefresh, {capture: true, passive: true});
  window.addEventListener('scroll', scheduleRefresh, {passive: true});
  window.addEventListener('resize', scheduleRefresh, {passive: true});
  window.addEventListener('blur', () => {
    pointerActive = false;
    activePointerId = null;
    dragControl = null;
  });

  return {hide, refresh};
}

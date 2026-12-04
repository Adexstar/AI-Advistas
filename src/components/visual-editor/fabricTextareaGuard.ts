/**
 * Fabric's hidden IText textarea is positioned in canvas pixels and appended
 * where `position: absolute` resolves against the document. The artboard is a
 * full-size canvas (for example 1080px) shrunk with CSS `transform: scale()`.
 * `clientWidth` ignores that transform, so Fabric parks the caret proxy far to
 * the right of the visible artboard. iOS Safari then zooms into any focused
 * field under 16px and scrolls it into view on every caret move, which pans
 * the editor off-screen.
 *
 * The proxy only exists to capture keystrokes. It stays invisible, at least
 * 16px, and clamped to the canvas viewport so the browser never has to pan.
 */

export const IOS_INPUT_FONT_PX = 16;

export type RectLike = { left: number; top: number; width: number; height: number };

export type FabricTextareaPlacementInput = {
  /** Fabric's `style.left` / `style.top`: document coordinates, caret not scaled by CSS transform. */
  fabricLeft: number;
  fabricTop: number;
  scrollX: number;
  scrollY: number;
  /** `getBoundingClientRect()` of the canvas element. Includes ancestor CSS scale. */
  canvasRect: RectLike;
  /** Layout size (`clientWidth` / `clientHeight`). Unaffected by CSS transform. */
  canvasLayoutWidth: number;
  canvasLayoutHeight: number;
  /** `getBoundingClientRect()` of the viewport host the textarea is positioned against. */
  containerRect: RectLike;
  containerWidth: number;
  containerHeight: number;
  /** Bottom of the visible visual viewport, in viewport coordinates (keyboard). */
  visibleBottom?: number;
};

export type FabricTextareaPlacement = {
  left: number;
  top: number;
  fontSize: number;
  /** Visual caret before clamping, in viewport coordinates. */
  caretViewportX: number;
  caretViewportY: number;
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function placeFabricHiddenTextarea(input: FabricTextareaPlacementInput): FabricTextareaPlacement {
  const layoutW = input.canvasLayoutWidth > 0 ? input.canvasLayoutWidth : input.canvasRect.width;
  const layoutH = input.canvasLayoutHeight > 0 ? input.canvasLayoutHeight : input.canvasRect.height;
  const scaleX = layoutW > 0 && input.canvasRect.width > 0 ? input.canvasRect.width / layoutW : 1;
  const scaleY = layoutH > 0 && input.canvasRect.height > 0 ? input.canvasRect.height / layoutH : 1;

  // Fabric: document = transformed origin (getBoundingClientRect + scroll) + caret in canvas pixels.
  const caretX = input.fabricLeft - (input.canvasRect.left + input.scrollX);
  const caretY = input.fabricTop - (input.canvasRect.top + input.scrollY);
  const caretViewportX = input.canvasRect.left + caretX * scaleX;
  const caretViewportY = input.canvasRect.top + caretY * scaleY;

  const box = IOS_INPUT_FONT_PX;
  const maxLeft = Math.max(0, input.containerWidth - box);
  const maxTop = Math.max(0, input.containerHeight - box);
  let left = clamp(caretViewportX - input.containerRect.left, 0, maxLeft);
  let top = clamp(caretViewportY - input.containerRect.top, 0, maxTop);

  if (typeof input.visibleBottom === 'number') {
    const limit = input.visibleBottom - input.containerRect.top - box;
    if (top > limit) top = clamp(limit, 0, maxTop);
  }

  return {
    left: Math.round(left),
    top: Math.round(top),
    fontSize: IOS_INPUT_FONT_PX,
    caretViewportX,
    caretViewportY,
  };
}

/** How many pixels of the canvas viewport the on-screen keyboard covers. */
export function keyboardOcclusion(args: {
  containerBottom: number;
  visualTop: number;
  visualHeight: number;
}): number {
  const visibleBottom = args.visualTop + args.visualHeight;
  return Math.max(0, Math.round(args.containerBottom - visibleBottom));
}

/** Scroll offset that keeps the edited caret inside the visible band above the keyboard. */
export function scrollToKeepCaretVisible(args: {
  caretViewportY: number;
  scrollTop: number;
  visibleTop: number;
  visibleHeight: number;
  margin?: number;
}): number {
  const margin = args.margin ?? 24;
  const bandTop = args.visibleTop + margin;
  const bandBottom = args.visibleTop + args.visibleHeight - margin;
  if (args.caretViewportY > bandBottom) return args.scrollTop + (args.caretViewportY - bandBottom);
  if (args.caretViewportY < bandTop) return Math.max(0, args.scrollTop - (bandTop - args.caretViewportY));
  return args.scrollTop;
}

const TEXT_TYPES = new Set(['text', 'i-text', 'textbox']);

export function isFabricText(obj: { type?: string } | null | undefined): boolean {
  return !!obj && TEXT_TYPES.has(String(obj.type));
}

type TextareaLike = HTMLTextAreaElement & {
  __advistaFocus?: boolean;
};

function keepFocusFromScrolling(textarea: TextareaLike) {
  if (textarea.__advistaFocus) return;
  textarea.__advistaFocus = true;
  const raw = textarea.focus.bind(textarea);
  textarea.focus = (options?: FocusOptions) => raw({ ...options, preventScroll: true });
}

export function applyHiddenTextareaStyles(textarea: HTMLTextAreaElement, placement: FabricTextareaPlacement) {
  const left = `${placement.left}px`;
  const top = `${placement.top}px`;
  textarea.dataset.appliedLeft = left;
  textarea.dataset.appliedTop = top;
  textarea.style.position = 'absolute';
  textarea.style.left = left;
  textarea.style.top = top;
  textarea.style.fontSize = `${placement.fontSize}px`;
  textarea.style.lineHeight = '16px';
  textarea.style.padding = '0';
  textarea.style.margin = '0';
  textarea.style.width = `${IOS_INPUT_FONT_PX}px`;
  textarea.style.height = `${IOS_INPUT_FONT_PX}px`;
  textarea.style.minWidth = '0';
  textarea.style.minHeight = '0';
  textarea.style.opacity = '0';
  textarea.style.color = 'transparent';
  textarea.style.background = 'transparent';
  textarea.style.border = '0';
  textarea.style.outline = 'none';
  textarea.style.resize = 'none';
  textarea.style.transform = 'none';
  textarea.style.zIndex = '1';
  textarea.style.pointerEvents = 'auto';
  textarea.style.caretColor = 'transparent';
  textarea.setAttribute('aria-hidden', 'true');
  keepFocusFromScrolling(textarea);
}

export type SettleOptions = {
  /** When false, only move the textarea. Used from the scroll listener to avoid a loop. */
  adjustScroll?: boolean;
  scrollX?: number;
  scrollY?: number;
  visibleBottom?: number;
  visibleTop?: number;
  visibleHeight?: number;
};

type GuardedText = {
  type?: string;
  isEditing?: boolean;
  hiddenTextarea?: HTMLTextAreaElement | null;
  hiddenTextareaContainer?: HTMLElement | null;
  canvas?: { getElement?: () => HTMLCanvasElement };
  initHiddenTextarea: () => void;
  updateTextareaPosition: () => void;
  __advistaTextareaGuard?: boolean;
};

function readFabricPoint(textarea: HTMLTextAreaElement, axis: 'left' | 'top'): number {
  const raw = axis === 'left' ? textarea.style.left : textarea.style.top;
  const applied = axis === 'left' ? textarea.dataset.appliedLeft : textarea.dataset.appliedTop;
  const stamped = axis === 'left' ? textarea.dataset.fabricDocLeft : textarea.dataset.fabricDocTop;
  if (applied && raw === applied && stamped != null && stamped !== '') return parseFloat(stamped) || 0;
  return parseFloat(raw) || 0;
}

function viewportBand(options: SettleOptions) {
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  const visibleTop = options.visibleTop ?? (vv && vv.height > 0 ? vv.offsetTop : 0);
  const visibleHeight = options.visibleHeight ?? (vv && vv.height > 0 ? vv.height : 0);
  const visibleBottom = options.visibleBottom ?? (visibleHeight > 0 ? visibleTop + visibleHeight : undefined);
  return { visibleTop, visibleHeight, visibleBottom };
}

/** Move Fabric's textarea onto the scaled caret and keep it inside the viewport host. */
export function settleFabricTextarea(
  obj: GuardedText,
  host: HTMLElement,
  scrollEl?: HTMLElement | null,
  options: SettleOptions = {},
) {
  const textarea = obj.hiddenTextarea;
  const canvasEl = obj.canvas?.getElement?.();
  if (!textarea || !canvasEl || !host.isConnected) return;

  const fabricLeft = readFabricPoint(textarea, 'left');
  const fabricTop = readFabricPoint(textarea, 'top');
  textarea.dataset.fabricDocLeft = String(fabricLeft);
  textarea.dataset.fabricDocTop = String(fabricTop);

  const canvasRect = canvasEl.getBoundingClientRect();
  const hostRect = host.getBoundingClientRect();
  const band = viewportBand(options);
  const placement = placeFabricHiddenTextarea({
    fabricLeft,
    fabricTop,
    scrollX: options.scrollX ?? window.scrollX ?? 0,
    scrollY: options.scrollY ?? window.scrollY ?? 0,
    canvasRect,
    canvasLayoutWidth: canvasEl.clientWidth,
    canvasLayoutHeight: canvasEl.clientHeight,
    containerRect: hostRect,
    containerWidth: host.clientWidth || hostRect.width,
    containerHeight: host.clientHeight || hostRect.height,
    visibleBottom: band.visibleBottom,
  });
  applyHiddenTextareaStyles(textarea, placement);

  if (options.adjustScroll === false || !scrollEl || !band.visibleHeight) return;
  const next = scrollToKeepCaretVisible({
    caretViewportY: placement.caretViewportY,
    scrollTop: scrollEl.scrollTop,
    visibleTop: band.visibleTop,
    visibleHeight: band.visibleHeight,
  });
  if (Math.abs(next - scrollEl.scrollTop) > 1) scrollEl.scrollTop = next;
}

/** Point every text object on this canvas at the viewport host before editing starts. */
export function attachFabricTextareaGuard(
  obj: GuardedText,
  host: HTMLElement,
  getScrollElement?: () => HTMLElement | null,
  onEditStart?: () => void,
) {
  if (!isFabricText(obj)) return;
  obj.hiddenTextareaContainer = host;
  if (obj.__advistaTextareaGuard) return;
  obj.__advistaTextareaGuard = true;
  const settle = () => settleFabricTextarea(obj, host, getScrollElement?.() ?? null);
  const origInit = obj.initHiddenTextarea.bind(obj);
  const origUpdate = obj.updateTextareaPosition.bind(obj);
  obj.initHiddenTextarea = () => {
    // Arm the scroll lock before Fabric appends and focuses the textarea.
    onEditStart?.();
    obj.hiddenTextareaContainer = host;
    origInit();
    settle();
  };
  obj.updateTextareaPosition = () => {
    origUpdate();
    settle();
  };
}

export type ScrollLockState = { editing: boolean; left: number; user: boolean };

/**
 * While text is editing, ignore horizontal pans the browser applies to reveal
 * the hidden textarea. Touch, pointer, and wheel pans from the user still stick.
 */
const PAN_ARM_PX = 8;

export function bindCanvasScrollGuard(el: HTMLElement, state: ScrollLockState): () => void {
  let pointing = false;
  let originX = 0;
  let wheelTimer = 0;
  const markPointer = (event: PointerEvent) => {
    pointing = true;
    originX = event.clientX;
    // A tap that focuses the hidden textarea is not a pan. Arm only after real movement.
    state.user = false;
  };
  const armPointer = (event: PointerEvent) => {
    if (!pointing) return;
    if (Math.abs(event.clientX - originX) >= PAN_ARM_PX) state.user = true;
  };
  const clearPointer = () => {
    pointing = false;
    if (!wheelTimer) state.user = false;
  };
  const markWheel = () => {
    state.user = true;
    window.clearTimeout(wheelTimer);
    wheelTimer = window.setTimeout(() => {
      wheelTimer = 0;
      if (!pointing) state.user = false;
    }, 250);
  };
  const onScroll = () => {
    if (!state.editing || state.user) {
      state.left = el.scrollLeft;
      return;
    }
    if (el.scrollLeft !== state.left) el.scrollLeft = state.left;
  };
  el.addEventListener('pointerdown', markPointer);
  el.addEventListener('pointermove', armPointer);
  el.addEventListener('wheel', markWheel, { passive: true });
  el.addEventListener('scroll', onScroll);
  window.addEventListener('pointerup', clearPointer);
  window.addEventListener('pointercancel', clearPointer);
  return () => {
    window.clearTimeout(wheelTimer);
    el.removeEventListener('pointerdown', markPointer);
    el.removeEventListener('pointermove', armPointer);
    el.removeEventListener('wheel', markWheel);
    el.removeEventListener('scroll', onScroll);
    window.removeEventListener('pointerup', clearPointer);
    window.removeEventListener('pointercancel', clearPointer);
  };
}

/** Lock document panning for the life of the editor and paint the page studio-dark. */
export function lockEditorPageScroll(): () => void {
  const root = document.documentElement;
  root.classList.add('visual-editor-scroll-lock');
  const pin = () => {
    if (root.scrollLeft !== 0) root.scrollLeft = 0;
    if (document.body.scrollLeft !== 0) document.body.scrollLeft = 0;
    if ((window.scrollX || 0) !== 0) window.scrollTo(0, window.scrollY || 0);
  };
  document.addEventListener('scroll', pin, true);
  pin();
  return () => {
    root.classList.remove('visual-editor-scroll-lock');
    document.removeEventListener('scroll', pin, true);
  };
}

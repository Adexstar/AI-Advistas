import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  IOS_INPUT_FONT_PX,
  attachFabricTextareaGuard,
  bindCanvasScrollGuard,
  keyboardOcclusion,
  lockEditorPageScroll,
  placeFabricHiddenTextarea,
  scrollToKeepCaretVisible,
  settleFabricTextarea,
} from './fabricTextareaGuard';

const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() { return {}; } });

describe('placeFabricHiddenTextarea', () => {
  it('puts a scaled caret back inside an iPhone viewport', () => {
    // 1080 artboard at ~33% zoom. Fabric reports the caret 540 canvas-pixels
    // from the visual origin, which lands past a 390px screen.
    const placed = placeFabricHiddenTextarea({
      fabricLeft: 17 + 540,
      fabricTop: 80 + 200,
      scrollX: 0,
      scrollY: 0,
      canvasRect: { left: 17, top: 80, width: 356, height: 445 },
      canvasLayoutWidth: 1080,
      canvasLayoutHeight: 1350,
      containerRect: { left: 0, top: 40, width: 390, height: 700 },
      containerWidth: 390,
      containerHeight: 700,
    });
    const scale = 356 / 1080;
    expect(placed.fontSize).toBe(IOS_INPUT_FONT_PX);
    expect(placed.caretViewportX).toBeCloseTo(17 + 540 * scale, 4);
    expect(placed.left).toBe(Math.round(placed.caretViewportX));
    expect(placed.left).toBeGreaterThanOrEqual(0);
    expect(placed.left).toBeLessThanOrEqual(390 - IOS_INPUT_FONT_PX);
    expect(placed.top).toBeGreaterThanOrEqual(0);
    expect(placed.top).toBeLessThanOrEqual(700 - IOS_INPUT_FONT_PX);
  });

  it('keeps an unscaled caret on the same visual point', () => {
    const placed = placeFabricHiddenTextarea({
      fabricLeft: 300,
      fabricTop: 180,
      scrollX: 0,
      scrollY: 0,
      canvasRect: { left: 100, top: 40, width: 1080, height: 1350 },
      canvasLayoutWidth: 1080,
      canvasLayoutHeight: 1350,
      containerRect: { left: 80, top: 20, width: 1200, height: 1600 },
      containerWidth: 1200,
      containerHeight: 1600,
    });
    expect(placed.caretViewportX).toBeCloseTo(300, 4);
    expect(placed.caretViewportY).toBeCloseTo(180, 4);
    expect(placed.left).toBe(220);
    expect(placed.top).toBe(160);
  });

  it('subtracts window scroll that Fabric baked into the document offset', () => {
    const placed = placeFabricHiddenTextarea({
      fabricLeft: 40 + 100 + 80,
      fabricTop: 20 + 50,
      scrollX: 40,
      scrollY: 0,
      canvasRect: { left: 100, top: 50, width: 200, height: 200 },
      canvasLayoutWidth: 400,
      canvasLayoutHeight: 400,
      containerRect: { left: 0, top: 0, width: 390, height: 800 },
      containerWidth: 390,
      containerHeight: 800,
    });
    // caret canvas X = 80, visual scale 0.5 → viewport X = 100 + 40
    expect(placed.caretViewportX).toBeCloseTo(140, 4);
    expect(placed.left).toBe(140);
  });

  it('clamps a caret that would sit outside the viewport and above the keyboard', () => {
    const placed = placeFabricHiddenTextarea({
      fabricLeft: 900,
      fabricTop: 800,
      scrollX: 0,
      scrollY: 0,
      canvasRect: { left: 0, top: 0, width: 100, height: 100 },
      canvasLayoutWidth: 1000,
      canvasLayoutHeight: 1000,
      containerRect: { left: 0, top: 0, width: 80, height: 200 },
      containerWidth: 80,
      containerHeight: 200,
      visibleBottom: 48,
    });
    expect(placed.left).toBe(80 - IOS_INPUT_FONT_PX);
    expect(placed.top).toBeLessThanOrEqual(48 - IOS_INPUT_FONT_PX);
    expect(placed.top).toBeGreaterThanOrEqual(0);
  });
});

describe('keyboard caret', () => {
  it('measures how much of the canvas the keyboard covers', () => {
    expect(keyboardOcclusion({ containerBottom: 800, visualTop: 0, visualHeight: 500 })).toBe(300);
    expect(keyboardOcclusion({ containerBottom: 400, visualTop: 0, visualHeight: 700 })).toBe(0);
  });

  it('scrolls the caret up into the band above the keyboard and not past the top', () => {
    expect(scrollToKeepCaretVisible({
      caretViewportY: 720,
      scrollTop: 0,
      visibleTop: 0,
      visibleHeight: 500,
      margin: 24,
    })).toBe(720 - (500 - 24));
    expect(scrollToKeepCaretVisible({
      caretViewportY: 10,
      scrollTop: 40,
      visibleTop: 0,
      visibleHeight: 500,
      margin: 24,
    })).toBe(26);
    expect(scrollToKeepCaretVisible({
      caretViewportY: 200,
      scrollTop: 12,
      visibleTop: 0,
      visibleHeight: 500,
    })).toBe(12);
  });
});

describe('settleFabricTextarea', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    document.documentElement.classList.remove('visual-editor-scroll-lock');
  });

  it('rewrites Fabric coordinates before focus and does not drift on the next update', () => {
    const host = document.createElement('div');
    const canvasEl = document.createElement('canvas');
    document.body.append(host, canvasEl);
    canvasEl.getBoundingClientRect = () => box(17, 80, 356, 445);
    host.getBoundingClientRect = () => box(0, 40, 390, 700);
    Object.defineProperty(canvasEl, 'clientWidth', { value: 1080 });
    Object.defineProperty(canvasEl, 'clientHeight', { value: 1350 });
    Object.defineProperty(host, 'clientWidth', { value: 390 });
    Object.defineProperty(host, 'clientHeight', { value: 700 });

    const textarea = document.createElement('textarea');
    const focus = textarea.focus.bind(textarea);
    let focused: FocusOptions | undefined;
    textarea.focus = (options?: FocusOptions) => { focused = options; focus(options); };

    const obj = {
      type: 'textbox',
      hiddenTextarea: null as HTMLTextAreaElement | null,
      hiddenTextareaContainer: null as HTMLElement | null,
      canvas: { getElement: () => canvasEl },
      initHiddenTextarea(this: { hiddenTextarea: HTMLTextAreaElement | null }) {
        textarea.style.cssText = 'position:absolute;top:280px;left:557px;z-index:-999;opacity:0;width:1px;height:1px;font-size:1px;padding-top:48px;';
        host.appendChild(textarea);
        this.hiddenTextarea = textarea;
      },
      updateTextareaPosition() {
        textarea.style.left = '700px';
        textarea.style.top = '300px';
      },
    };

    attachFabricTextareaGuard(obj, host);
    expect(obj.hiddenTextareaContainer).toBe(host);
    obj.initHiddenTextarea();
    textarea.focus();

    expect(textarea.style.fontSize).toBe('16px');
    expect(textarea.style.paddingTop).toBe('0px');
    expect(parseFloat(textarea.style.left)).toBeLessThan(390);
    expect(parseFloat(textarea.style.left)).toBeGreaterThan(0);
    expect(focused).toMatchObject({ preventScroll: true });
    expect(textarea.parentElement).toBe(host);

    obj.updateTextareaPosition();
    expect(parseFloat(textarea.style.left)).not.toBe(700);
    expect(parseFloat(textarea.style.fontSize)).toBeGreaterThanOrEqual(16);

    // A selection that does not move the caret must not treat our rewrite as Fabric's document point.
    const settledLeft = textarea.style.left;
    settleFabricTextarea(obj, host);
    expect(textarea.style.left).toBe(settledLeft);
  });
});

describe('scroll guards', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    document.documentElement.classList.remove('visual-editor-scroll-lock');
  });

  it('resets a browser horizontal pan while editing and keeps a user pan', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    let left = 0;
    Object.defineProperty(el, 'scrollLeft', {
      configurable: true,
      get: () => left,
      set: (value: number) => { left = value; },
    });
    const state = { editing: true, left: 0, user: false };
    const stop = bindCanvasScrollGuard(el, state);

    left = 240;
    el.dispatchEvent(new Event('scroll'));
    expect(left).toBe(0);

    // A tap (no movement) is not a pan — the keyboard's scroll-into-view must not stick.
    el.dispatchEvent(new PointerEvent('pointerdown', { clientX: 40, bubbles: true }));
    left = 240;
    el.dispatchEvent(new Event('scroll'));
    expect(left).toBe(0);

    el.dispatchEvent(new PointerEvent('pointermove', { clientX: 70, bubbles: true }));
    left = 80;
    el.dispatchEvent(new Event('scroll'));
    expect(left).toBe(80);
    expect(state.left).toBe(80);

    window.dispatchEvent(new Event('pointerup'));
    left = 30;
    el.dispatchEvent(new Event('scroll'));
    expect(left).toBe(80);

    state.editing = false;
    left = 15;
    el.dispatchEvent(new Event('scroll'));
    expect(left).toBe(15);
    stop();
  });

  it('locks document scroll while the editor is mounted and restores it after', () => {
    const release = lockEditorPageScroll();
    expect(document.documentElement.classList.contains('visual-editor-scroll-lock')).toBe(true);
    release();
    expect(document.documentElement.classList.contains('visual-editor-scroll-lock')).toBe(false);
  });

  it('does not disable pinch-zoom in the viewport meta', () => {
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
    const meta = html.match(/name="viewport"[^>]*>/)?.[0] ?? '';
    expect(meta).toMatch(/width=device-width/);
    expect(meta).not.toMatch(/user-scalable\s*=\s*no/i);
    expect(meta).not.toMatch(/maximum-scale\s*=\s*1\b/);
  });
});

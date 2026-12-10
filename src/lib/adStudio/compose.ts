// Builds the real design for an approved plan, off screen, using the same
// Fabric objects, clip data and serialisation the editor uses. Photo formats
// become one page per image. Video formats become stills and text layers on
// the timeline, the same output as Studio Video.

import { Canvas, FabricImage, Gradient, Rect, Shadow, Textbox } from 'fabric';
import { scaleImageToCover } from '@/components/visual-editor/canvasImagePlacement';
import { ensureObjectClip, writeClip } from '@/components/visual-editor/placeMedia';
import { paintTimelineFrame } from '@/components/visual-editor/playback';
import { contrastScrimGradient } from '@/services/templates/contrastScrim';
import { formatById, sizeFor } from './formats';
import { edgeScrims, overlayLayout, sceneLinePlacement, sceneWindows, type OverlayLine } from './layout';
import { sceneStarts, totalSeconds, type Scene, type StudioPlan } from './plan';

/** Same list the editor serialises with, so a saved design reopens unchanged. */
export const SERIALIZED_PROPS = ['id', 'name', 'mediaFit', 'variableKey', 'brandReplaceable', 'aiReplaceable', 'brandCompliant', 'perPixelTargetFind', 'advistaClip', 'advistaBaseOpacity', 'advistaKind', 'advistaFrame', 'advistaId', 'advistaName'];

export interface BrandContext {
  name: string;
  primary: string;
  secondary: string;
  accent: string;
  logoUrl: string | null;
  fontFamily?: string | null;
}

export interface ComposeInput {
  plan: StudioPlan;
  brand: BrandContext | null;
}

export interface Composed {
  width: number;
  height: number;
  pages: Record<string, unknown>[];
  previews: string[];
  notes: string[];
}

type Obj = Record<string, any>;

const DARK = '#0f0f14';
const PILL = 'rgba(12,12,16,0.88)';

const isHex = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{3,8}$/i.test(value.trim());
const accentOf = (brand: BrandContext | null) => (brand && isHex(brand.accent) ? brand.accent : brand && isHex(brand.primary) ? brand.primary : '#6E56F5');
const secondaryOf = (brand: BrandContext | null) => (brand && isHex(brand.secondary) ? brand.secondary : '#3b2a8f');
/** The app's own loaded face. Used whenever a brand font is missing or cannot load. */
const DEFAULT_FONT = 'Figtree';

let resolvedFont = DEFAULT_FONT;
const fontOf = (_brand: BrandContext | null) => resolvedFont;

/** `document.fonts.check` is true for unknown families, so measure against two fallbacks instead. */
function isDrawable(family: string): boolean {
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return false;
  const sample = 'mmmmmmmmmwwwwiiiilll 0123456789';
  const width = (font: string) => {
    context.font = `700 40px ${font}`;
    return context.measureText(sample).width;
  };
  return width(`"${family}", monospace`) !== width('monospace') || width(`"${family}", serif`) !== width('serif');
}

/**
 * Picks a font that is really available to the canvas. An unloaded family would
 * silently draw in the browser's serif default.
 */
async function resolveFont(brand: BrandContext | null): Promise<void> {
  const wanted = [brand?.fontFamily?.trim(), DEFAULT_FONT].filter(Boolean) as string[];
  resolvedFont = DEFAULT_FONT;
  if (typeof document === 'undefined' || !document.fonts) return;
  for (const family of wanted) {
    try {
      await document.fonts.load(`700 24px "${family}"`);
      if (isDrawable(family)) {
        resolvedFont = family;
        return;
      }
    } catch {
      /* try the next one */
    }
  }
}

async function loadImage(url: string): Promise<FabricImage | null> {
  try {
    return await FabricImage.fromURL(url, { crossOrigin: 'anonymous' });
  } catch {
    return null;
  }
}

function name(object: Obj, label: string) {
  object.name = label;
  object.advistaName = label;
  return object;
}

function placeholderFill(width: number, height: number, brand: BrandContext | null) {
  return new Gradient({
    type: 'linear',
    coords: { x1: 0, y1: 0, x2: width, y2: height },
    colorStops: [
      { offset: 0, color: accentOf(brand) },
      { offset: 1, color: secondaryOf(brand) },
    ],
  });
}

function topWash() {
  return new Gradient({
    type: 'linear',
    gradientUnits: 'percentage',
    coords: { x1: 0, y1: 0, x2: 0, y2: 1 },
    colorStops: [
      { offset: 0, color: 'rgba(0,0,0,0.62)' },
      { offset: 0.55, color: 'rgba(0,0,0,0.2)' },
      { offset: 1, color: 'rgba(0,0,0,0)' },
    ],
  });
}

/** Product photo covering the whole artboard. A missing file becomes a brand-colour block. */
async function addFullBleed(canvas: Canvas, url: string | undefined, frame: { width: number; height: number }, brand: BrandContext | null, withImages: boolean) {
  const region = { left: 0, top: 0, width: frame.width, height: frame.height };
  const image = withImages && url ? await loadImage(url) : null;
  if (!image) {
    const block = new Rect({ ...region, fill: placeholderFill(frame.width, frame.height, brand), selectable: true });
    canvas.add(name(block as Obj, 'Image area') as Rect);
    return null;
  }
  scaleImageToCover(image as Obj as never, region);
  image.set({ mediaFit: 'cover', objectCaching: false } as Obj);
  canvas.add(name(image as Obj, 'Product image') as FabricImage);
  return image;
}

function addEdgeScrims(canvas: Canvas, frame: { width: number; height: number }) {
  for (const scrim of edgeScrims(frame)) {
    const rect = new Rect({
      left: 0,
      top: scrim.top,
      width: frame.width,
      height: scrim.height,
      fill: scrim.edge === 'top' ? topWash() : contrastScrimGradient(),
      selectable: false,
      evented: false,
      objectCaching: false,
    });
    canvas.add(name(rect as Obj, scrim.name) as Rect);
  }
}

async function addLogo(canvas: Canvas, brand: BrandContext | null, size: number, left: number, top: number, withImages: boolean) {
  if (!withImages || !brand?.logoUrl) return;
  const logo = await loadImage(brand.logoUrl);
  if (!logo) return;
  const scale = Math.min(size / Math.max(1, Number(logo.width) || 1), size / Math.max(1, Number(logo.height) || 1));
  logo.set({ left, top, scaleX: scale, scaleY: scale, objectCaching: false });
  canvas.add(name(logo as Obj, 'Logo') as FabricImage);
}

function addOverlayLine(canvas: Canvas, item: OverlayLine, font: string, clip?: { start: number; duration: number }) {
  if (item.pill) {
    const button = new Rect({
      left: item.pill.left,
      top: item.pill.top,
      width: item.pill.width,
      height: item.pill.height,
      rx: item.pill.height / 2,
      ry: item.pill.height / 2,
      fill: PILL,
      objectCaching: false,
    });
    if (clip) stampClip(button as Obj, 'shape', clip);
    canvas.add(name(button as Obj, 'Button') as Rect);
  }
  const text = new Textbox(item.text, {
    left: item.left,
    top: item.top,
    width: item.width,
    fontFamily: font,
    fontSize: item.fontSize,
    fontWeight: item.fontWeight,
    fill: item.fill,
    textAlign: item.textAlign,
    lineHeight: 1.08,
    objectCaching: false,
    shadow: new Shadow({ color: 'rgba(0,0,0,0.55)', blur: 16, offsetX: 0, offsetY: 2 }),
  });
  const label = item.backing === 'pill' ? 'Button text' : item.role === 'support' ? 'Supporting line' : item.role === 'label' ? 'Label' : 'Headline';
  if (clip) stampClip(text as Obj, 'text', clip);
  else (text as Obj).advistaKind = 'text';
  const named = name(text as Obj, label);
  named.advistaName = item.text;
  canvas.add(named as Textbox);
}

function stampClip(object: Obj, kind: 'image' | 'text' | 'shape', clip: { start: number; duration: number }) {
  const base = ensureObjectClip(object);
  writeClip(object, {
    ...base,
    kind,
    trackId: kind === 'text' || kind === 'shape' ? 'text' : 'media-1',
    start: clip.start,
    duration: clip.duration,
    sourceDuration: 600,
    animateIn: 'none',
    animateOut: 'none',
  });
  object.advistaKind = kind;
  object.advistaBaseOpacity = 1;
  object.objectCaching = false;
}

interface PageCopy {
  label?: string;
  headline: string;
  support?: string;
  cta?: string;
  imageUrl?: string;
}

async function buildPage(width: number, height: number, copy: PageCopy, brand: BrandContext | null, withImages: boolean) {
  const canvas = new Canvas(document.createElement('canvas'), { width, height, backgroundColor: DARK, renderOnAddRemove: false });
  const font = fontOf(brand);
  const frame = { width, height };
  await addFullBleed(canvas, copy.imageUrl, frame, brand, withImages);
  addEdgeScrims(canvas, frame);
  await addLogo(canvas, brand, Math.round(Math.min(width, height) * 0.09), Math.round(width * 0.06), Math.round(height * 0.045), withImages);
  for (const item of overlayLayout(frame, copy).lines) addOverlayLine(canvas, item, font);
  canvas.discardActiveObject();
  canvas.renderAll();
  return canvas;
}

function exportPage(canvas: Canvas, multiplier: number) {
  // `toJSON` ignores its argument in this Fabric version, so custom props (the timeline clips) would be lost.
  const json = (canvas as Obj).toObject(SERIALIZED_PROPS) as Record<string, unknown>;
  const preview = canvas.toDataURL({ format: 'jpeg', quality: 0.85, multiplier });
  return { json, preview };
}

function productOf(plan: StudioPlan) {
  return plan.title.split(' — ')[0] || 'Your product';
}

function photoPages(plan: StudioPlan): PageCopy[] {
  const scenes = plan.scenes;
  if (plan.formatId === 'carousel') {
    return scenes.map((scene, index) => {
      const closing = scene.type === 'Call to action' && index === scenes.length - 1;
      return closing
        ? { label: scene.type, headline: productOf(plan), cta: scene.text || 'Shop now', imageUrl: scene.imageUrl }
        : { label: scene.type, headline: scene.text || scene.type, imageUrl: scene.imageUrl };
    });
  }
  const hook = scenes.find((scene) => scene.type === 'Hook') ?? scenes[0];
  const closing = [...scenes].reverse().find((scene) => scene.type === 'Call to action');
  const middle = scenes.filter((scene) => scene !== hook && scene !== closing && scene.text.trim());
  return [{
    headline: hook?.text || productOf(plan),
    support: middle.slice(0, 2).map((scene) => scene.text.trim()).join(' · ') || undefined,
    cta: closing?.text || 'Shop now',
    imageUrl: scenes.find((scene) => scene.imageUrl)?.imageUrl,
  }];
}

async function composePhoto(input: ComposeInput, size: { width: number; height: number }, withImages: boolean, multiplier: number): Promise<Composed> {
  const pages: Record<string, unknown>[] = [];
  const previews: string[] = [];
  for (const copy of photoPages(input.plan)) {
    const canvas = await buildPage(size.width, size.height, copy, input.brand, withImages);
    const { json, preview } = exportPage(canvas, multiplier);
    pages.push(json);
    previews.push(preview);
    canvas.dispose();
  }
  return { width: size.width, height: size.height, pages, previews, notes: [] };
}

async function composeVideo(input: ComposeInput, size: { width: number; height: number }, withImages: boolean, multiplier: number): Promise<Composed> {
  const { plan, brand } = input;
  const canvas = new Canvas(document.createElement('canvas'), { width: size.width, height: size.height, backgroundColor: DARK, renderOnAddRemove: false });
  const windows = sceneWindows(plan.scenes);
  const total = totalSeconds(plan.scenes);
  const frame = { width: size.width, height: size.height };

  for (let index = 0; index < plan.scenes.length; index += 1) {
    const scene: Scene = plan.scenes[index];
    const window = windows[index] ?? { start: sceneStarts(plan.scenes)[index] ?? 0, duration: scene.duration };
    if (!withImages || !scene.imageUrl) continue;
    const image = await loadImage(scene.imageUrl);
    if (!image) continue;
    scaleImageToCover(image as Obj as never, { left: 0, top: 0, width: size.width, height: size.height });
    image.set({ mediaFit: 'cover', objectCaching: false } as Obj);
    stampClip(image as Obj, 'image', window);
    name(image as Obj, `${scene.type} image`);
    canvas.add(image);
  }

  addEdgeScrims(canvas, frame);
  await addLogo(canvas, brand, Math.round(Math.min(size.width, size.height) * 0.09), Math.round(size.width * 0.06), Math.round(size.height * 0.045), withImages);
  const logo = canvas.getObjects().find((object: Obj) => object.name === 'Logo') as Obj | undefined;
  if (logo) stampClip(logo, 'image', { start: 0, duration: Math.max(1, total) });

  const font = fontOf(brand);
  plan.scenes.forEach((scene, index) => {
    const placed = sceneLinePlacement(frame, scene);
    if (!placed) return;
    const window = windows[index] ?? { start: 0, duration: scene.duration };
    addOverlayLine(canvas, placed, font, window);
  });

  // Open on the first frame. Later scenes stay in the file, hidden until their time.
  paintTimelineFrame(canvas, 0);
  canvas.discardActiveObject();
  canvas.renderAll();
  const { json } = exportPage(canvas, multiplier);
  canvas.dispose();

  // A still of the opening scene is the thumbnail. Exporting the timeline canvas
  // itself would stack every scene's text on one frame.
  const hook = plan.scenes.find((scene) => scene.type === 'Hook') ?? plan.scenes[0];
  const poster = await buildPage(size.width, size.height, {
    headline: hook?.text || productOf(plan),
    imageUrl: hook?.imageUrl || plan.scenes.find((scene) => scene.imageUrl)?.imageUrl,
  }, brand, withImages);
  const { preview } = exportPage(poster, multiplier);
  poster.dispose();
  return { width: size.width, height: size.height, pages: [json], previews: [preview], notes: [] };
}

/**
 * Builds the pages for a plan. If a picture cannot be read onto the canvas
 * (for example the file blocks cross-origin use), it builds again without
 * pictures and says so, instead of failing the whole ad.
 */
export async function composeAd(input: ComposeInput, multiplier = 0.45): Promise<Composed> {
  const format = formatById(input.plan.formatId);
  const size = sizeFor(format, input.plan.ratio);
  await resolveFont(input.brand);
  const run = (withImages: boolean) => (format.kind === 'video'
    ? composeVideo(input, size, withImages, multiplier)
    : composePhoto(input, size, withImages, multiplier));
  try {
    return await run(true);
  } catch (error) {
    const result = await run(false);
    const reason = error instanceof Error ? error.message : 'A picture could not be used.';
    return { ...result, notes: [`Pictures were left out because one could not be read (${reason}). Add them again in the editor.`] };
  }
}

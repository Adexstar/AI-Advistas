// Pure geometry for an Ad Studio frame: cover-crop math lives next to the
// editor helper, and this module places copy in the top and bottom safe zones
// and keeps scene windows contiguous through the last instant of the timeline.

import { sceneStarts, totalSeconds, type Scene } from './plan';

export interface FrameSize {
  width: number;
  height: number;
}

export interface PillBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type OverlayRole = 'label' | 'headline' | 'support' | 'cta' | 'scene';

export interface OverlayLine {
  role: OverlayRole;
  text: string;
  left: number;
  top: number;
  width: number;
  fontSize: number;
  fontWeight: '700' | '800';
  fill: '#ffffff';
  textAlign: 'center';
  backing: 'scrim' | 'pill';
  pill: PillBox | null;
}

export interface EdgeScrim {
  name: 'Top wash' | 'Contrast scrim';
  edge: 'top' | 'bottom';
  top: number;
  height: number;
}

const round = (value: number) => Math.round(value);
const round1 = (value: number) => Math.round(value * 10) / 10;

/** Dark bands behind type. The middle of the frame stays clear for the product. */
export function edgeScrims(frame: FrameSize): EdgeScrim[] {
  const band = round(frame.height * 0.4);
  return [
    { name: 'Top wash', edge: 'top', top: 0, height: band },
    { name: 'Contrast scrim', edge: 'bottom', top: frame.height - band, height: band },
  ];
}

export interface OverlayCopy {
  label?: string;
  headline: string;
  support?: string;
  cta?: string;
}

/**
 * Headline and label sit in the top safe zone. Support and the call to action
 * sit in the bottom safe zone, over the scrims, never across the middle.
 */
export function overlayLayout(frame: FrameSize, copy: OverlayCopy): { scrims: EdgeScrim[]; lines: OverlayLine[] } {
  const { width, height } = frame;
  const left = round(width * 0.08);
  const boxWidth = Math.max(40, width - left * 2);
  const headlineSize = Math.max(32, round(width * 0.064));
  const lines: OverlayLine[] = [];
  let top = round(height * 0.11);

  if (copy.label?.trim()) {
    const fontSize = Math.max(13, round(headlineSize * 0.4));
    lines.push(line('label', copy.label.trim().toUpperCase(), left, top, boxWidth, fontSize, '700', 'scrim', null));
    top += round(fontSize * 1.85);
  }

  if (copy.headline.trim()) {
    lines.push(line('headline', copy.headline.trim(), left, top, boxWidth, headlineSize, '800', 'scrim', null));
  }

  const ctaSize = Math.max(16, round(headlineSize * 0.5));
  const supportSize = Math.max(16, round(headlineSize * 0.48));
  let bottom = height - round(height * 0.075);

  if (copy.cta?.trim()) {
    const pill = pillFor(copy.cta.trim(), width, boxWidth, ctaSize, bottom);
    lines.push(line('cta', copy.cta.trim(), pill.left, pill.top + round((pill.height - ctaSize) / 2), pill.width, ctaSize, '700', 'pill', pill));
    bottom = pill.top - round(supportSize * 0.85);
  }

  if (copy.support?.trim()) {
    const supportTop = Math.max(round(height * 0.62), bottom - round(supportSize * 2.6));
    lines.push(line('support', copy.support.trim(), left, supportTop, boxWidth, supportSize, '700', 'scrim', null));
  }

  return { scrims: edgeScrims(frame), lines };
}

/** One scene line: hooks open at the top, everything else closes at the bottom. */
export function sceneLinePlacement(frame: FrameSize, scene: Pick<Scene, 'type' | 'text'>): OverlayLine | null {
  const text = scene.text.trim();
  if (!text) return null;
  const { width, height } = frame;
  const left = round(width * 0.08);
  const boxWidth = Math.max(40, width - left * 2);
  const hook = scene.type === 'Hook';
  const cta = scene.type === 'Call to action';
  if (hook) {
    const fontSize = Math.max(32, round(width * 0.064));
    return line('scene', text, left, round(height * 0.12), boxWidth, fontSize, '800', 'scrim', null);
  }
  if (cta) {
    const fontSize = Math.max(20, round(width * 0.046));
    const bottom = height - round(height * 0.075);
    const pill = pillFor(text, width, boxWidth, fontSize, bottom);
    return line('scene', text, pill.left, pill.top + round((pill.height - fontSize) / 2), pill.width, fontSize, '700', 'pill', pill);
  }
  const fontSize = Math.max(24, round(width * 0.05));
  return line('scene', text, left, round(height * 0.76), boxWidth, fontSize, '700', 'scrim', null);
}

function pillFor(text: string, frameWidth: number, boxWidth: number, fontSize: number, bottom: number): PillBox {
  const height = round(fontSize * 2.35);
  const width = Math.min(boxWidth, Math.max(round(frameWidth * 0.42), round(text.length * fontSize * 0.58 + frameWidth * 0.06)));
  return {
    left: round((frameWidth - width) / 2),
    top: bottom - height,
    width,
    height,
  };
}

function line(
  role: OverlayRole,
  text: string,
  left: number,
  top: number,
  width: number,
  fontSize: number,
  fontWeight: '700' | '800',
  backing: 'scrim' | 'pill',
  pill: PillBox | null,
): OverlayLine {
  return { role, text, left, top, width, fontSize, fontWeight, fill: '#ffffff', textAlign: 'center', backing, pill };
}

/** True when copy sits in the top or bottom safe zone, not across the middle of the photo. */
export function inSafeZone(frame: FrameSize, item: { top: number }): boolean {
  return item.top < frame.height * 0.36 || item.top > frame.height * 0.58;
}

export interface SceneWindow {
  start: number;
  duration: number;
}

/**
 * Each scene runs until the next one starts, and the last scene reaches the
 * full timeline. Rounding cannot open a gap that blanks the frame.
 */
export function sceneWindows(scenes: Pick<Scene, 'duration'>[]): SceneWindow[] {
  const starts = sceneStarts(scenes as Scene[]);
  const total = totalSeconds(scenes as Scene[]);
  return scenes.map((scene, index) => {
    const start = starts[index] ?? 0;
    const next = index + 1 < scenes.length ? starts[index + 1] ?? total : total;
    const duration = round1(Math.max(scene.duration, next - start, 0.1));
    return { start, duration };
  });
}

import { describe, expect, it } from 'vitest';
import { coverScale } from '@/components/visual-editor/canvasImagePlacement';
import { resolveBaseOpacity } from '@/components/visual-editor/playback';
import { clipVisible, defaultClip } from '@/components/visual-editor/videoTimeline';
import { fallbackPlan, type PlanInput } from './plan';
import { edgeScrims, inSafeZone, overlayLayout, sceneLinePlacement, sceneWindows } from './layout';

const story = (patch: Partial<PlanInput> = {}): PlanInput => ({
  prompt: 'Create a clean luxury skincare Instagram ad for Solis Vitamin C Serum (cold-pressed Vitamin C)',
  formatId: 'story',
  ratio: '9:16',
  length: 5,
  style: null,
  imageUrls: [],
  ...patch,
});

describe('cover fill', () => {
  it('cover-crops a square photo onto a 9:16 frame with no empty bars', () => {
    const frame = { width: 1080, height: 1920 };
    const placed = coverScale(1080, 1080, frame.width, frame.height);
    expect(placed.scale).toBeCloseTo(1920 / 1080);
    expect(placed.top).toBeCloseTo(0);
    expect(placed.left).toBeLessThan(0);
    expect(placed.left + placed.drawnWidth).toBeGreaterThanOrEqual(frame.width - 0.5);
    expect(placed.top + placed.drawnHeight).toBeGreaterThanOrEqual(frame.height - 0.5);
  });

  it('cover-crops a landscape photo onto a 9:16 frame', () => {
    const frame = { width: 1080, height: 1920 };
    const placed = coverScale(1600, 900, frame.width, frame.height);
    expect(placed.drawnWidth).toBeGreaterThanOrEqual(frame.width);
    expect(placed.drawnHeight).toBeGreaterThanOrEqual(frame.height);
    expect(placed.top).toBeCloseTo(0);
    expect(placed.left).toBeLessThan(0);
  });
});

describe('safe-zone type', () => {
  const frame = { width: 1080, height: 1920 };

  it('puts the headline at the top and the call to action at the bottom, in white', () => {
    const { scrims, lines } = overlayLayout(frame, {
      label: 'New',
      headline: 'Meet Solis Vitamin C Serum',
      support: 'Cold-pressed vitamin C',
      cta: 'Shop now',
    });
    expect(scrims.map((scrim) => scrim.edge)).toEqual(['top', 'bottom']);
    expect(scrims[0].top).toBe(0);
    expect(scrims[1].top + scrims[1].height).toBe(frame.height);
    for (const item of lines) {
      expect(item.fill).toBe('#ffffff');
      expect(item.fontWeight === '700' || item.fontWeight === '800').toBe(true);
      expect(inSafeZone(frame, item)).toBe(true);
    }
    const headline = lines.find((item) => item.role === 'headline');
    const cta = lines.find((item) => item.role === 'cta');
    expect(headline && headline.top).toBeLessThan(frame.height * 0.3);
    expect(cta?.backing).toBe('pill');
    expect(cta && cta.top).toBeGreaterThan(frame.height * 0.7);
  });

  it('places hook copy up top and later scene lines along the bottom', () => {
    const hook = sceneLinePlacement(frame, { type: 'Hook', text: 'Meet Solis Vitamin C Serum' });
    const body = sceneLinePlacement(frame, { type: 'Benefit', text: 'Brightens in the morning' });
    const cta = sceneLinePlacement(frame, { type: 'Call to action', text: 'Shop now' });
    expect(hook && hook.top).toBeLessThan(frame.height * 0.3);
    expect(body && body.top).toBeGreaterThan(frame.height * 0.7);
    expect(cta?.pill).not.toBeNull();
    expect([hook, body, cta].every((item) => item && inSafeZone(frame, item) && item.fill === '#ffffff')).toBe(true);
    expect(edgeScrims(frame)).toHaveLength(2);
  });
});

describe('timeline windows', () => {
  it('keeps a product image visible from 0.0s through the full 5.0s', () => {
    const plan = fallbackPlan(story());
    expect(plan.scenes.reduce((sum, scene) => sum + scene.duration, 0)).toBeCloseTo(5);
    const windows = sceneWindows(plan.scenes);
    const clips = windows.map((window, index) => defaultClip({
      id: `image-${index}`,
      kind: 'image',
      start: window.start,
      duration: window.duration,
      sourceDuration: 600,
    }));
    for (let step = 0; step <= 50; step += 1) {
      const time = step / 10;
      expect(clips.some((clip) => clipVisible(clip, time)), `no image at ${time.toFixed(1)}s`).toBe(true);
    }
    expect(clipVisible(clips[0], 0)).toBe(true);
    expect(clipVisible(clips[clips.length - 1], 5)).toBe(true);
    expect(clips.some((clip) => clipVisible(clip, 5.2))).toBe(false);
  });

  it('does not keep a hidden clip at zero opacity once the playhead returns', () => {
    expect(resolveBaseOpacity(undefined, 0)).toBe(1);
    expect(resolveBaseOpacity(0, 0)).toBe(1);
    expect(resolveBaseOpacity(0.4, 0)).toBe(0.4);
    expect(resolveBaseOpacity(undefined, 0.4)).toBe(0.4);
  });
});

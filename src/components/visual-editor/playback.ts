import type { Canvas as FabricCanvas } from 'fabric';
import {
  animationFactor,
  audibleVolume,
  clipVisible,
  type TimelineClip,
} from './videoTimeline';

type ClipObject = {
  advistaClip?: TimelineClip;
  advistaAudio?: HTMLMediaElement;
  advistaMedia?: HTMLMediaElement;
  advistaBaseOpacity?: number;
  visible?: boolean;
  opacity?: number;
  objectCaching?: boolean;
  dirty?: boolean;
  getElement?: () => HTMLElement | undefined;
  set?: (props: Record<string, unknown>) => void;
};

export function mediaElement(object: ClipObject | null | undefined): HTMLMediaElement | null {
  if (!object) return null;
  if (object.advistaAudio) return object.advistaAudio;
  if (object.advistaMedia) return object.advistaMedia;
  const element = object.getElement?.();
  if (element instanceof HTMLVideoElement || element instanceof HTMLAudioElement) return element;
  return null;
}

/**
 * A playhead hide sets opacity to 0. That must not become the layer's real
 * opacity, or the clip stays black when the playhead is back over it.
 */
export function resolveBaseOpacity(stored: unknown, current: unknown): number {
  if (typeof stored === 'number' && stored > 0) return stored;
  if (typeof current === 'number' && current > 0) return current;
  return 1;
}

const seek = (element: HTMLMediaElement, time: number) => {
  if (!Number.isFinite(time)) return;
  let target = time;
  const mediaDuration = element.duration;
  // Seeking past the file paints a black frame while the clip is still on the timeline.
  if (Number.isFinite(mediaDuration) && mediaDuration > 0.05 && mediaDuration !== Number.POSITIVE_INFINITY) {
    target = Math.min(target, Math.max(0, mediaDuration - 0.04));
  }
  // A video left at 0 often has no decoded picture until the clock moves.
  if (element instanceof HTMLVideoElement && target <= 0.001 && element.readyState >= 1) target = 0.001;
  const parkedAtZero = element.currentTime === 0 && target > 0;
  if (!parkedAtZero && Math.abs(element.currentTime - target) < 0.12) return;
  try {
    element.currentTime = target;
  } catch {
    /* The element may not have metadata yet. The next frame tries again. */
  }
};

/** Show, hide, seek and play every clip so the artboard matches the playhead. */
export function syncMedia(canvas: FabricCanvas | null, time: number, playing: boolean) {
  if (!canvas) return;
  for (const object of canvas.getObjects() as ClipObject[]) {
    const clip = object.advistaClip;
    if (!clip) continue;
    const visible = clipVisible(clip, time);
    const element = mediaElement(object);
    const local = Math.max(0, time - clip.start);
    if (element) {
      seek(element, clip.trimIn + local);
      element.volume = audibleVolume(clip, local);
      if (playing && visible) {
        if (element.paused) void element.play().catch(() => { element.muted = true; void element.play().catch(() => undefined); });
      } else if (!element.paused) {
        element.pause();
      }
    }
    if (object.advistaAudio) continue;
    const base = resolveBaseOpacity(object.advistaBaseOpacity, object.opacity);
    object.advistaBaseOpacity = base;
    const opacity = visible ? base * animationFactor(clip, local) : 0;
    // A cached bitmap built while the layer was hidden comes back blank.
    object.objectCaching = false;
    object.dirty = true;
    object.set?.({ opacity, visible });
    object.visible = visible;
  }
  canvas.requestRenderAll();
}

/** Paint one timeline instant immediately, including the opening frame. */
export function paintTimelineFrame(canvas: FabricCanvas | null, time: number) {
  syncMedia(canvas, time, false);
  canvas?.renderAll();
}

/** Repaint once each image or video actually has pixels. */
export function bindAssetRepaint(canvas: FabricCanvas | null, paint: () => void) {
  if (!canvas) return () => undefined;
  const stops: Array<() => void> = [];
  for (const object of canvas.getObjects() as ClipObject[]) {
    const element = object.getElement?.() ?? mediaElement(object);
    if (element instanceof HTMLImageElement && (!element.complete || element.naturalWidth === 0)) {
      const onLoad = () => paint();
      element.addEventListener('load', onLoad);
      element.addEventListener('error', onLoad);
      stops.push(() => {
        element.removeEventListener('load', onLoad);
        element.removeEventListener('error', onLoad);
      });
    }
    if (element instanceof HTMLVideoElement && element.readyState < 2) {
      const onLoad = () => paint();
      element.addEventListener('loadeddata', onLoad);
      stops.push(() => element.removeEventListener('loadeddata', onLoad));
    }
  }
  return () => stops.forEach((stop) => stop());
}

export async function primeMedia(canvas: FabricCanvas | null) {
  if (!canvas) return;
  for (const object of canvas.getObjects() as ClipObject[]) {
    const element = mediaElement(object);
    if (!element) continue;
    element.muted = false;
    try {
      await element.play();
      element.pause();
    } catch {
      element.muted = true;
    }
  }
}

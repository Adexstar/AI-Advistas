// Building an approved plan: scene pictures (when a key exists), the film for
// video formats (when a key exists), the design itself, and its saved record.
// Anything that cannot run says what is missing instead of pretending.

import { attemptKeys, invokeGeneration } from '@/services/billing/invokeGeneration';
import { MESSAGES, chargeablePhotos, legalVideoChoice, planSlug, type Resolution, type Tier } from '@/services/billing/lockedPlan';
import { CreativeService, creativeDocument, withDesignMeta } from '@/services/creative/CreativeService';
import { blankPlan, planToPrompt } from '@/components/visual-editor/studio/adVideoPlan';
import { composeAd, type BrandContext } from './compose';
import { formatById, sizeFor } from './formats';
import { deriveProduct, findOffer, totalSeconds, variationsOf, type StudioPlan } from './plan';
import type { ProviderMap } from './providers';
import type { RenderJob, StudioResult, StudioSession, StudioVariation } from './sessions';

export interface BuildContext {
  userId: string;
  session: StudioSession;
  plan: StudioPlan;
  brand: BrandContext | null;
  providers: ProviderMap;
  billingPlan?: string;
  onProgress: (percent: number, label: string) => void;
  /** Called as soon as the draft design exists so the session can point at it. */
  onDesign?: (designId: string) => void;
  /** False once the person leaves the building screen. Polling then stops without a failure. */
  stillWatching?: () => boolean;
  /** Persist the open job while the poll is still running, so a refresh can resume it. */
  onJobs?: (jobs: RenderJob[]) => void;
}

const httpUrl = (url: string | null | undefined) => (typeof url === 'string' && /^https?:\/\//.test(url) ? url : '');

/**
 * Photos the film request sends. Two or more uploaded http photos are a reference
 * job. Otherwise one photo is sent: an upload, or the first scene picture.
 * Further scene pictures are not added to that request.
 */
export function selectFilmPhotos(uploads: string[], sceneImages: string[]) {
  const listed = uploads.filter((url) => httpUrl(url));
  const scenePhoto = sceneImages.map((url) => httpUrl(url)).find(Boolean) || '';
  if (listed.length >= 2) return chargeablePhotos({ references: listed });
  return chargeablePhotos({ firstFrame: scenePhoto || listed[0] });
}

/** The review price. With no photo yet, a scene picture will be generated and sent as the one photo. */
export function reviewFilmImageCount(uploads: string[], sceneImages: string[], scenesWillBePictured: boolean): number {
  const selected = selectFilmPhotos(uploads, sceneImages);
  if (selected.imageCount > 0) return selected.imageCount;
  return scenesWillBePictured ? 1 : 0;
}

export interface BuildOutput {
  plan: StudioPlan;
  /** Null while a picture or the video is still rendering. The design stays a draft. */
  result: StudioResult | null;
  pending: boolean;
  renderJobs: RenderJob[];
}

function contentFor(session: StudioSession, plan: StudioPlan, status: 'draft' | 'finished', extra: Record<string, unknown> = {}) {
  const format = formatById(plan.formatId);
  return withDesignMeta(
    { adStudio: { sessionId: session.id, formatId: plan.formatId, ratio: plan.ratio }, ...extra },
    {
      designType: format.kind,
      designStatus: status,
      durationSec: format.kind === 'video' ? totalSeconds(plan.scenes) : null,
    },
  );
}

function requestIdOf(data: Record<string, unknown> | null): string {
  if (!data) return '';
  if (typeof data.requestId === 'string' && data.requestId) return data.requestId;
  if (typeof data.taskUUID === 'string' && data.taskUUID) return data.taskUUID;
  return '';
}

function jobFor(session: StudioSession, kind: RenderJob['kind'], sceneId?: string): RenderJob | undefined {
  return (session.renderJobs ?? []).find((job) => job.kind === kind && job.sceneId === sceneId);
}

/** A known job id is a status poll. Otherwise the same scope and idempotency key are sent again. */
function generationBody(job: RenderJob | undefined, fresh: Record<string, unknown>, idempotencyKey: string, scopeKey: string): Record<string, unknown> {
  if (job?.requestId) return { requestId: job.requestId };
  return { ...fresh, idempotencyKey: job?.idempotencyKey || idempotencyKey, scopeKey: job?.scopeKey || scopeKey };
}

async function generateSceneImages(ctx: BuildContext, plan: StudioPlan, notes: string[], jobs: RenderJob[]): Promise<{ plan: StudioPlan; pending: boolean }> {
  const missing = plan.scenes.filter((scene) => !scene.imageUrl);
  if (!missing.length) return { plan, pending: false };
  if (ctx.providers.known && !ctx.providers.image) {
    const videoStillPossible = formatById(plan.formatId).kind === 'video' && ctx.providers.video;
    if (!videoStillPossible) throw new Error(MESSAGES.notConfigured);
    notes.push('Scene pictures need a configured generation key. Add a product photo or set the key.');
    return { plan, pending: false };
  }
  const size = sizeFor(formatById(plan.formatId), plan.ratio);
  const product = deriveProduct(ctx.session.prompt, ctx.brand?.name);
  const attempt = ctx.session.creditAttempt || 1;
  let done = 0;
  let firstError = '';
  const scenes = [];
  for (const scene of plan.scenes) {
    if (scene.imageUrl) {
      scenes.push(scene);
      continue;
    }
    const minted = attemptKeys(`ad-studio:${ctx.session.id}:image:${scene.id}`, `a${attempt}`);
    const scopeKey = minted.scopeKey;
    const idempotencyKey = minted.idempotencyKey;
    const existing = jobFor(ctx.session, 'image', scene.id);
    const fresh = {
      prompt: scene.visual,
      product,
      width: size.width,
      height: size.height,
      count: 1,
    };
    const { data, error, pending } = await invokeGeneration('generate-ad-image', generationBody(existing, fresh, idempotencyKey, scopeKey), {
      continueWhile: ctx.stillWatching,
      onPending: (latest) => {
        ctx.onProgress(8 + Math.round((done / missing.length) * 42), 'Still rendering…');
        ctx.onJobs?.([{
          kind: 'image',
          sceneId: scene.id,
          scopeKey: existing?.scopeKey || scopeKey,
          idempotencyKey: existing?.idempotencyKey || idempotencyKey,
          requestId: requestIdOf(latest) || existing?.requestId,
        }]);
      },
    });
    done += 1;
    ctx.onProgress(8 + Math.round((done / missing.length) * 42), pending ? 'Still rendering…' : `Making scene ${done} of ${missing.length}…`);
    if (pending) {
      notes.push('A scene picture is still rendering. This check did not start another one.');
      jobs.push({
        kind: 'image',
        sceneId: scene.id,
        scopeKey: existing?.scopeKey || scopeKey,
        idempotencyKey: existing?.idempotencyKey || idempotencyKey,
        requestId: requestIdOf(data) || existing?.requestId,
      });
      scenes.push(scene, ...plan.scenes.slice(scenes.length + 1));
      return { plan: { ...plan, scenes }, pending: true };
    }
    if (error || typeof data?.imageUrl !== 'string') {
      if (!firstError) firstError = error || (typeof data?.error === 'string' ? data.error : 'No picture was returned.');
      if (/not configured/i.test(firstError)) {
        const videoStillPossible = formatById(plan.formatId).kind === 'video' && (!ctx.providers.known || ctx.providers.video);
        if (!videoStillPossible) throw new Error(firstError);
        scenes.push(scene, ...plan.scenes.slice(scenes.length + 1));
        break;
      }
      scenes.push(scene);
      // A plan limit will not clear by retrying the other scenes.
      if (/limit reached|not enough credits/i.test(firstError)) {
        scenes.push(...plan.scenes.slice(scenes.length));
        break;
      }
      continue;
    }
    scenes.push({ ...scene, imageUrl: data.imageUrl as string });
  }
  if (firstError) notes.push(`Some scene pictures were not made: ${firstError}`);
  return { plan: { ...plan, scenes }, pending: false };
}

async function renderFilm(ctx: BuildContext, plan: StudioPlan, notes: string[], jobs: RenderJob[]): Promise<{ videoUrl?: string; pending: boolean }> {
  if (formatById(plan.formatId).kind !== 'video') return { pending: false };
  if (ctx.providers.known && !ctx.providers.video) {
    throw new Error(MESSAGES.notConfigured);
  }
  const listed = ctx.session.files.filter((file) => file.kind === 'image' || file.kind === 'logo').map((file) => file.url);
  const photos = selectFilmPhotos(listed, plan.scenes.map((scene) => scene.imageUrl || ''));
  if (photos.imageCount === 0) {
    notes.push('Add a photo. Text alone cannot generate a video. The scenes and text are on the timeline.');
    return { pending: false };
  }
  ctx.onProgress(56, 'Rendering the video…');
  const aspect = (['9:16', '1:1', '16:9'].includes(plan.ratio) ? plan.ratio : '9:16') as '9:16' | '1:1' | '16:9';
  const billing = planSlug(ctx.billingPlan || 'free', true);
  const choice = legalVideoChoice(billing, {
    tier: (ctx.session.quality || 'good') as Tier,
    resolution: (ctx.session.resolution || '480p') as Resolution,
    duration: ctx.session.length,
    imageCount: photos.imageCount,
    videoCount: 0,
  });
  const adPlan = blankPlan({
    name: plan.title,
    productName: deriveProduct(ctx.session.prompt, ctx.brand?.name),
    aspect,
    duration: choice.duration as 5 | 8 | 10 | 12 | 15,
    quality: choice.tier,
    resolution: choice.resolution,
    shots: plan.scenes.map((scene) => ({
      id: scene.id, duration: scene.duration, camera: 'Steady', action: scene.visual,
      onScreenText: scene.text, transition: 'cut' as const, frameUrl: scene.imageUrl || '', from: 'model' as const,
    })),
  });
  const attempt = ctx.session.creditAttempt || 1;
  const minted = attemptKeys(`ad-studio:${ctx.session.id}:video`, `a${attempt}`);
  const scopeKey = minted.scopeKey;
  const idempotencyKey = minted.idempotencyKey;
  const existing = jobFor(ctx.session, 'video');
  try {
    const filmJob = (): RenderJob => ({
      kind: 'video',
      scopeKey: existing?.scopeKey || scopeKey,
      idempotencyKey: existing?.idempotencyKey || idempotencyKey,
      requestId: existing?.requestId,
    });
    const { data, error, pending } = await invokeGeneration('generate-ad-video', generationBody(existing, {
      prompt: planToPrompt(adPlan),
      product: adPlan.productName,
      duration: choice.duration,
      tier: choice.tier,
      resolution: choice.resolution,
      aspectRatio: aspect,
      ...(photos.imageCount >= 2 ? { references: photos.references } : { firstFrame: photos.first }),
    }, idempotencyKey, scopeKey), {
      continueWhile: ctx.stillWatching,
      onPending: (latest) => {
        ctx.onProgress(64, 'Still rendering…');
        const requestId = requestIdOf(latest) || existing?.requestId;
        ctx.onJobs?.([{ ...filmJob(), requestId }]);
      },
    });
    if (pending) {
      notes.push('The video is still rendering. This check did not start another one.');
      jobs.push({
        kind: 'video',
        scopeKey: existing?.scopeKey || scopeKey,
        idempotencyKey: existing?.idempotencyKey || idempotencyKey,
        requestId: requestIdOf(data) || existing?.requestId,
      });
      ctx.onProgress(64, 'Still rendering…');
      return { pending: true };
    }
    if (error || typeof data?.videoUrl !== 'string') {
      throw new Error(error || (typeof data?.error === 'string' ? data.error : 'The video was not created.'));
    }
    ctx.onProgress(84, 'Video ready');
    return { videoUrl: data.videoUrl, pending: false };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The video was not created.';
    if (/not configured/i.test(message)) throw (error instanceof Error ? error : new Error(message));
    notes.push(`${message.replace(/[.\s]+$/, '')}. The scenes and text are on the timeline.`);
    return { pending: false };
  }
}

export async function buildAd(ctx: BuildContext): Promise<BuildOutput> {
  const notes: string[] = [];
  const { userId, session } = ctx;
  let plan = ctx.plan;

  ctx.onProgress(3, 'Setting up your design…');
  const draft = await CreativeService.save(userId, {
    name: plan.title,
    status: 'draft',
    content: contentFor(session, plan, 'draft'),
  }, session.designId);
  ctx.onDesign?.(draft.id);

  const jobs: RenderJob[] = [];
  const images = await generateSceneImages(ctx, plan, notes, jobs);
  plan = images.plan;
  if (images.pending) {
    ctx.onProgress(64, 'Still rendering…');
    return { plan, result: null, pending: true, renderJobs: jobs };
  }
  const film = await renderFilm(ctx, plan, notes, jobs);
  if (film.pending) {
    return { plan, result: null, pending: true, renderJobs: jobs };
  }
  const videoUrl = film.videoUrl;

  if (session.files.some((file) => file.kind === 'video') && formatById(plan.formatId).kind === 'video') {
    notes.push('Your attached video is in Uploads in the editor. Drag it onto the timeline.');
  }

  ctx.onProgress(88, 'Putting the design together…');
  const composed = await composeAd({ plan, brand: ctx.brand });
  notes.push(...composed.notes);

  ctx.onProgress(95, 'Saving…');
  const saved = await CreativeService.save(userId, {
    name: plan.title,
    status: 'finished',
    canvas_data: creativeDocument(composed.pages[0], composed.width, composed.height, composed.pages.length > 1 ? composed.pages : []),
    content: contentFor(session, plan, 'finished', videoUrl ? { videoUrl } : {}),
    preview_url: composed.previews[0],
  }, draft.id);

  ctx.onProgress(100, 'Done');
  return {
    plan,
    pending: false,
    renderJobs: [],
    result: { designId: saved.id, previewUrl: composed.previews[0], notes, videoUrl, builtAt: new Date().toISOString() },
  };
}

/** 2–3 versions with a different opening line and call to action. Each is its own design. */
export async function buildVariations(ctx: BuildContext, count = 3): Promise<StudioVariation[]> {
  const product = deriveProduct(ctx.session.prompt, ctx.brand?.name);
  const offer = findOffer(ctx.session.prompt);
  const versions = variationsOf(ctx.plan, product, offer, count);
  const out: StudioVariation[] = [];
  for (let index = 0; index < versions.length; index += 1) {
    const version = versions[index];
    ctx.onProgress(Math.round((index / versions.length) * 100), `Making ${version.label}…`);
    const composed = await composeAd({ plan: version.plan, brand: ctx.brand });
    const saved = await CreativeService.save(ctx.userId, {
      name: `${ctx.plan.title} · ${version.label}`,
      status: 'finished',
      canvas_data: creativeDocument(composed.pages[0], composed.width, composed.height, composed.pages.length > 1 ? composed.pages : []),
      content: contentFor(ctx.session, version.plan, 'finished', { variantOf: ctx.session.designId, variantLabel: version.label }),
      preview_url: composed.previews[0],
    });
    out.push({ label: version.label, designId: saved.id, previewUrl: composed.previews[0] });
  }
  ctx.onProgress(100, 'Done');
  return out;
}

/** Full-size pictures for Download. One per page. */
export async function renderForDownload(plan: StudioPlan, brand: BrandContext | null): Promise<string[]> {
  const composed = await composeAd({ plan, brand }, 1);
  return composed.previews;
}

function clickDownload(href: string, filename: string) {
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/** Saves a picture or video. A remote file is fetched first so the browser does not open it. */
export async function downloadDataUrl(dataUrl: string, filename: string) {
  if (dataUrl.startsWith('data:') || dataUrl.startsWith('blob:')) {
    clickDownload(dataUrl, filename);
    return;
  }
  const response = await fetch(dataUrl);
  if (!response.ok) throw new Error('The file could not be downloaded.');
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    clickDownload(objectUrl, filename);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  }
}

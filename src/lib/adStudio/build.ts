// Building an approved plan: scene pictures (when a key exists), the film for
// video formats (when a key exists), the design itself, and its saved record.
// Anything that cannot run says what is missing instead of pretending.

import { invokeGeneration } from '@/services/billing/invokeGeneration';
import { legalVideoChoice, planSlug, type Resolution, type Tier } from '@/services/billing/lockedPlan';
import { CreativeService, creativeDocument, withDesignMeta } from '@/services/creative/CreativeService';
import { blankPlan, planToPrompt } from '@/components/visual-editor/studio/adVideoPlan';
import { composeAd, type BrandContext } from './compose';
import { formatById, sizeFor } from './formats';
import { deriveProduct, findOffer, totalSeconds, variationsOf, type StudioPlan } from './plan';
import type { ProviderMap } from './providers';
import type { StudioResult, StudioSession, StudioVariation } from './sessions';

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
}

export interface BuildOutput {
  plan: StudioPlan;
  result: StudioResult;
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

async function generateSceneImages(ctx: BuildContext, plan: StudioPlan, notes: string[]): Promise<StudioPlan> {
  const missing = plan.scenes.filter((scene) => !scene.imageUrl);
  if (!missing.length) return plan;
  if (ctx.providers.known && !ctx.providers.image) {
    notes.push(`Scene pictures need a configured generation key. Add a product photo or set the key. Scenes without a picture use a brand-colour block.`);
    return plan;
  }
  const size = sizeFor(formatById(plan.formatId), plan.ratio);
  const product = deriveProduct(ctx.session.prompt, ctx.brand?.name);
  const attempt = ctx.session.creditAttempt || 1;
  let done = 0;
  let firstError = '';
  let stillRendering = false;
  const scenes = [];
  for (const scene of plan.scenes) {
    if (scene.imageUrl) {
      scenes.push(scene);
      continue;
    }
    const { data, error, pending } = await invokeGeneration('generate-ad-image', {
      prompt: scene.visual,
      product,
      width: size.width,
      height: size.height,
      count: 1,
      idempotencyKey: `ad-studio:${ctx.session.id}:image:${scene.id}:a${attempt}`,
      scopeKey: `ad-studio:${ctx.session.id}:image:${scene.id}`,
    }, { onPending: () => ctx.onProgress(8 + Math.round((done / missing.length) * 42), 'Still rendering…') });
    done += 1;
    ctx.onProgress(8 + Math.round((done / missing.length) * 42), pending ? 'Still rendering…' : `Making scene ${done} of ${missing.length}…`);
    if (pending) {
      stillRendering = true;
      scenes.push(scene);
      continue;
    }
    if (error || typeof data?.imageUrl !== 'string') {
      if (!firstError) firstError = error || (typeof data?.error === 'string' ? data.error : 'No picture was returned.');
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
  if (stillRendering) notes.push('A scene picture is still rendering. This check did not start another one.');
  if (firstError) notes.push(`Some scene pictures were not made: ${firstError}`);
  return { ...plan, scenes };
}

async function renderFilm(ctx: BuildContext, plan: StudioPlan, notes: string[]): Promise<string | undefined> {
  if (formatById(plan.formatId).kind !== 'video') return undefined;
  if (ctx.providers.known && !ctx.providers.video) {
    notes.push('Video generation is not configured. The scenes and text are on the timeline, ready for footage.');
    return undefined;
  }
  const photos = ctx.session.files.filter((file) => (file.kind === 'image' || file.kind === 'logo') && file.url.startsWith('http')).map((file) => file.url).slice(0, 4);
  const scenePhoto = plan.scenes.find((scene) => scene.imageUrl?.startsWith('http'))?.imageUrl || '';
  const images = photos.length >= 2 ? photos : scenePhoto ? [scenePhoto] : photos;
  if (!images.length) {
    notes.push('Add a photo. Text alone cannot generate a video. The scenes and text are on the timeline.');
    return undefined;
  }
  ctx.onProgress(56, 'Rendering the video…');
  const aspect = (['9:16', '1:1', '16:9'].includes(plan.ratio) ? plan.ratio : '9:16') as '9:16' | '1:1' | '16:9';
  const billing = planSlug(ctx.billingPlan || 'free', true);
  const choice = legalVideoChoice(billing, {
    tier: (ctx.session.quality || 'good') as Tier,
    resolution: (ctx.session.resolution || '480p') as Resolution,
    duration: ctx.session.length,
    imageCount: images.length,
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
  try {
    const { data, error, pending } = await invokeGeneration('generate-ad-video', {
      prompt: planToPrompt(adPlan),
      product: adPlan.productName,
      duration: choice.duration,
      tier: choice.tier,
      resolution: choice.resolution,
      ...(images.length >= 2 ? { references: images } : { firstFrame: images[0] }),
      idempotencyKey: `ad-studio:${ctx.session.id}:video:a${attempt}`,
      scopeKey: `ad-studio:${ctx.session.id}:video`,
    }, { onPending: () => ctx.onProgress(64, 'Still rendering…') });
    if (pending) {
      notes.push('The video is still rendering. This check did not start another one.');
      return undefined;
    }
    if (error || typeof data?.videoUrl !== 'string') {
      throw new Error(error || (typeof data?.error === 'string' ? data.error : 'The video was not created.'));
    }
    ctx.onProgress(84, 'Video ready');
    return data.videoUrl;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The video was not created.';
    notes.push(`${message.replace(/[.\s]+$/, '')}. The scenes and text are on the timeline.`);
    return undefined;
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

  plan = await generateSceneImages(ctx, plan, notes);
  const videoUrl = await renderFilm(ctx, plan, notes);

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

export function downloadDataUrl(dataUrl: string, filename: string) {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

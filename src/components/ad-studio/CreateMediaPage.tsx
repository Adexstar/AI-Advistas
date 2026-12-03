import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Check, ChevronDown, Clock, Image as ImageIcon, Images, Loader2, Lock, Plus, RectangleHorizontal, Sparkles, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { usePlan } from '@/hooks/usePlan';
import { toast } from '@/hooks/use-toast';
import { isMobileBrowser } from '@/lib/mobileBrowser';
import { stylesKey } from '@/components/ad-studio/StyleSheet';
import { ADVISTA_STYLES, styleById, type AdStyle } from '@/lib/adStudio/styles';
import { StyleStore } from '@/lib/adStudio/styleStore';
import { ACCEPT, checkFile, uploadAttachment } from '@/lib/adStudio/uploads';
import { downloadDataUrl } from '@/lib/adStudio/build';
import { useProviders } from '@/lib/adStudio/providers';
import {
  generationDone, generationKey, generationRequestId, invokeGeneration, keepWatching, rememberedJob, rememberJob,
} from '@/services/billing/invokeGeneration';
import { BestLockNote, ProBadge, bestTierLocked, fallbackTier } from '@/components/billing/BestQualityLock';
import { MESSAGES, planSlug, type Resolution, type Tier } from '@/services/billing/lockedPlan';
import {
  IMAGE_COUNT, IMAGE_RATIOS, IMAGE_SCOPE, IMAGE_SIZE_DETAIL, RESOLUTION_DETAIL, VIDEO_RATIOS, VIDEO_SCOPE, VIDEO_SIZE_DETAIL,
  canGenerate, choiceMode, imageRequest, lengthsFor, mediaHold, mediaResult, quoteCreateImage, quoteCreateVideo, quoteError,
  resolutionAllowed, tierCaption, tierLockMessage, videoRequest,
  type ImageRatio, type MediaMode, type VideoRatio,
} from '@/lib/adStudio/createMedia';

interface Props {
  userId: string;
  onClose: () => void;
}

interface LocalFile {
  id: string;
  kind: 'image' | 'video';
  name: string;
  url: string;
  uploading?: boolean;
}

type SheetName = 'style' | 'count' | 'image-size' | 'quality' | 'length' | 'resolution' | 'video-size' | 'add' | null;

const TIERS: Tier[] = ['good', 'better', 'best'];
const RESOLUTIONS: Resolution[] = ['480p', '720p'];

function messageOf(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

/**
 * Credit months follow the ledger key `YYYY-MM` in UTC.
 * That boundary is 00:00 UTC, which is 1:00 AM WAT. The label is the calendar
 * date of that boundary, not a fixed day.
 */
export function creditResetLabel(now = new Date()): string {
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const label = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(reset);
  return `Resets ${label}`;
}

/** True when this task's cost fits in the credits still left this month. */
export function creditsFit(cost: number, used: number, allowance: number): boolean {
  return cost <= Math.max(0, allowance - used);
}

export function creditsMeterText(input: { used: number | null; allowance: number | null; uses: number | null }): string {
  const parts: string[] = [];
  if (input.used != null && input.allowance != null) parts.push(`${input.used} of ${input.allowance} credits used`);
  if (input.uses != null) parts.push(`This uses ${input.uses}`);
  return parts.join(' · ');
}

export const CreateMediaPage: React.FC<Props> = ({ userId, onClose }) => {
  const { currentPlan, creditBalance } = usePlan();
  const plan = planSlug(currentPlan, true);
  const providers = useProviders();
  const saved = useQuery({ queryKey: stylesKey(userId), enabled: !!userId, queryFn: () => StyleStore.list(userId) });
  const styles = [...ADVISTA_STYLES, ...(saved.data ?? [])];

  const [mode, setMode] = useState<MediaMode>('image');
  const [imagePrompt, setImagePrompt] = useState('');
  const [videoPrompt, setVideoPrompt] = useState('');
  const [styleId, setStyleId] = useState<string | null>(null);
  const [count, setCount] = useState<(typeof IMAGE_COUNT)[number]>(1);
  const [imageRatio, setImageRatio] = useState<ImageRatio>('4:5');
  const [videoRatio, setVideoRatio] = useState<VideoRatio>('9:16');
  const [tier, setTier] = useState<Tier>('good');
  const [resolution, setResolution] = useState<Resolution>('480p');
  const [duration, setDuration] = useState(5);
  const [files, setFiles] = useState<LocalFile[]>([]);
  const [sheet, setSheet] = useState<SheetName>(null);
  const [bestNote, setBestNote] = useState(false);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ mode: MediaMode; urls: string[] } | null>(null);
  const [downloading, setDownloading] = useState(false);
  const mounted = useRef(true);
  const photoRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);

  const style = styleById(styleId, styles);
  const photos = files.filter((file) => file.kind === 'image');
  const clip = files.find((file) => file.kind === 'video') ?? null;
  const uploading = files.some((file) => file.uploading);
  const hold = mediaHold(photos.map((file) => file.url), clip?.url);
  const modeForLengths = choiceMode(hold);
  const imageQuote = quoteCreateImage(plan, imageRatio, count);
  const videoQuote = quoteCreateVideo(plan, tier, resolution, duration, hold);
  const quote = mode === 'image' ? imageQuote : videoQuote;
  const falReady = providers.data?.known ? providers.data.raw.fal === true : null;
  const prompt = mode === 'image' ? imagePrompt : videoPrompt;
  const spent = creditBalance?.spentMonth;
  const allowance = creditBalance?.monthlyAllowance;
  const meter = typeof spent === 'number' && Number.isFinite(spent) && typeof allowance === 'number' && Number.isFinite(allowance)
    ? { used: spent, allowance, percent: allowance > 0 ? Math.min(100, (spent / allowance) * 100) : 0 }
    : null;
  const overBudget = quote.ok && meter !== null && !creditsFit(quote.credits, meter.used, meter.allowance);
  const ready = canGenerate({ prompt, uploading, quoteOk: quote.ok, falReady, busy }) && !overBudget;
  const showing = result?.mode === mode && !busy ? result : null;
  const showResolution = tier !== 'best';
  const meterText = creditsMeterText({
    used: meter?.used ?? null,
    allowance: meter?.allowance ?? null,
    uses: quote.ok ? quote.credits : null,
  });

  useEffect(() => {
    mounted.current = true;
    if (rememberedJob(IMAGE_SCOPE)) void run('image', { requestId: rememberedJob(IMAGE_SCOPE) });
    else if (rememberedJob(VIDEO_SCOPE)) void run('video', { requestId: rememberedJob(VIDEO_SCOPE) });
    return () => { mounted.current = false; };
    // Resume once, for a job that was still rendering when this page closed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!sheet) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setSheet(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheet]);

  useEffect(() => {
    const next = fallbackTier(plan, tier);
    if (next !== tier) setTier(next);
  }, [plan, tier]);

  const running = useRef(false);

  const run = async (nextMode: MediaMode, body: Record<string, unknown>) => {
    if (running.current) return;
    running.current = true;
    const scope = nextMode === 'image' ? IMAGE_SCOPE : VIDEO_SCOPE;
    const name = nextMode === 'image' ? 'generate-ad-image' : 'generate-ad-video';
    setMode(nextMode);
    setBusy(true);
    setError('');
    setPhase('Creating…');
    setResult(null);
    try {
      const outcome = await invokeGeneration(name, body, keepWatching(scope, () => mounted.current, () => {
        if (mounted.current) setPhase('Still rendering…');
      }));
      const id = generationRequestId(outcome.data);
      if (id) rememberJob(scope, id);
      if (!mounted.current) return;
      if (outcome.pending) {
        running.current = false;
        setBusy(false);
        setPhase('Still rendering…');
        return;
      }
      running.current = false;
      generationDone(scope);
      setBusy(false);
      setPhase('');
      if (outcome.error) {
        setError(outcome.error);
        return;
      }
      const urls = mediaResult(nextMode, outcome.data);
      if (!urls.length) {
        setError(nextMode === 'image' ? 'No image was returned.' : 'No video was returned.');
        return;
      }
      setResult({ mode: nextMode, urls });
    } catch (failure) {
      running.current = false;
      if (!mounted.current) return;
      generationDone(scope);
      setBusy(false);
      setPhase('');
      setError(messageOf(failure, 'Generation failed'));
    }
  };

  const generate = () => {
    if (!ready) return;
    const scope = mode === 'image' ? IMAGE_SCOPE : VIDEO_SCOPE;
    const existing = rememberedJob(scope);
    if (existing) {
      void run(mode, { requestId: existing });
      return;
    }
    const fresh = mode === 'image'
      ? imageRequest({ prompt: imagePrompt, style, ratio: imageRatio, quantity: count })
      : videoRequest({ prompt: videoPrompt, style: null, ratio: videoRatio, tier, resolution, duration, hold });
    void run(mode, { ...fresh, idempotencyKey: generationKey(scope), scopeKey: scope });
  };

  const addFiles = async (kind: 'image' | 'video', picked: File[]) => {
    setSheet(null);
    if (!userId) {
      toast({ title: 'Sign in to add a file', variant: 'destructive' });
      return;
    }
    let imageSlots = photos.length;
    for (const file of picked) {
      if (kind === 'image' && imageSlots >= 4) {
        toast({ title: 'Up to 4 photos', description: 'Remove one to add another.', variant: 'destructive' });
        break;
      }
      const problem = checkFile(file, kind);
      if (problem) {
        toast({ title: file.name, description: problem, variant: 'destructive' });
        continue;
      }
      if (kind === 'image') imageSlots += 1;
      const id = crypto.randomUUID();
      const local = URL.createObjectURL(file);
      setFiles((current) => {
        const withoutVideo = kind === 'video' ? current.filter((item) => item.kind !== 'video') : current;
        return [...withoutVideo, { id, kind, name: file.name, url: local, uploading: true }];
      });
      try {
        const attached = await uploadAttachment(userId, file, kind);
        if (!mounted.current) return;
        setFiles((current) => current.map((item) => (item.id === id ? { ...item, url: attached.url, uploading: false } : item)));
      } catch (failure) {
        if (mounted.current) {
          setFiles((current) => current.filter((item) => item.id !== id));
          toast({ title: `${file.name} was not uploaded`, description: messageOf(failure, 'Try again.'), variant: 'destructive' });
        }
      } finally {
        URL.revokeObjectURL(local);
      }
    }
  };

  const download = async () => {
    if (!showing) return;
    setDownloading(true);
    try {
      for (let index = 0; index < showing.urls.length; index += 1) {
        const url = showing.urls[index];
        const match = url.match(/\.(png|jpe?g|webp|mp4|webm|mov)(?:$|\?)/i);
        const ext = showing.mode === 'video' ? (match?.[1]?.toLowerCase() || 'mp4') : (match?.[1]?.toLowerCase().replace('jpeg', 'jpg') || 'png');
        const name = showing.urls.length > 1 ? `advista-${index + 1}.${ext}` : `advista.${ext}`;
        await downloadDataUrl(url, name);
      }
    } catch (failure) {
      toast({ title: 'Download failed', description: messageOf(failure, 'Try again.'), variant: 'destructive' });
    } finally {
      setDownloading(false);
    }
  };

  const uploadOnly = uploading && !hold.videoUrl && hold.photos.imageCount === 0;
  const denied = quoteError(quote);
  const note = uploadOnly ? '' : denied || (falReady === false ? MESSAGES.notConfigured : '');
  const tierName = tier.charAt(0).toUpperCase() + tier.slice(1);

  return (
    <div data-testid="create-media-page" className="create-media-surface relative flex min-h-full flex-1 flex-col px-4 pb-5 pt-3 sm:px-5">
      <div className="mx-auto flex w-full max-w-[440px] flex-1 flex-col">
        <div className="flex items-center justify-between">
          <h1 className="text-[28px] font-semibold tracking-tight text-[#16161d]">Create</h1>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid h-10 w-10 place-items-center rounded-full border border-black/5 bg-white text-neutral-700 shadow-[0_4px_16px_-10px_rgba(20,20,40,0.45)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 rounded-full bg-white/55 p-1 shadow-[0_8px_24px_-18px_rgba(40,30,80,0.45)]" role="tablist" aria-label="Create">
          {(['image', 'video'] as const).map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={mode === item}
              onClick={() => setMode(item)}
              className={cn(
                'h-11 rounded-full text-[15px] font-medium transition',
                mode === item ? 'bg-white text-neutral-950 shadow-[0_4px_14px_-8px_rgba(30,20,60,0.45)]' : 'text-neutral-500',
              )}
            >
              {item === 'image' ? 'Image' : 'Video'}
            </button>
          ))}
        </div>

        {showing ? (
          <ResultView
            mode={showing.mode}
            urls={showing.urls}
            downloading={downloading}
            onDownload={download}
            onAnother={() => { setResult(null); setError(''); }}
          />
        ) : (
          <>
            {mode === 'video' && (
              <button
                type="button"
                aria-label="Quality"
                onClick={() => setSheet('quality')}
                className="mt-4 flex w-full items-center gap-3 rounded-[22px] bg-white px-3 py-3 text-left shadow-[0_12px_36px_-22px_rgba(50,40,90,0.55)]"
              >
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#6d4aff] text-white">
                  <Sparkles className="h-5 w-5" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[16px] font-semibold text-neutral-950">{tierName}</span>
                  <span className="mt-0.5 block text-[13px] leading-snug text-neutral-500">{tierCaption(plan, tier, modeForLengths)}</span>
                </span>
                <ChevronDown className="h-5 w-5 shrink-0 text-neutral-400" aria-hidden />
              </button>
            )}

            <div className={cn('rounded-[24px] bg-white px-4 py-4 shadow-[0_14px_40px_-24px_rgba(50,40,90,0.5)]', mode === 'video' ? 'mt-3' : 'mt-4')}>
              <textarea
                value={prompt}
                rows={3}
                aria-label={mode === 'image' ? 'Describe an image' : 'Describe the video'}
                placeholder={mode === 'image' ? 'Describe an image…' : 'Describe the video…'}
                onChange={(event) => (mode === 'image' ? setImagePrompt(event.target.value) : setVideoPrompt(event.target.value))}
                className="block min-h-[84px] w-full resize-none bg-transparent text-[16px] leading-relaxed text-neutral-900 outline-none placeholder:text-neutral-400"
              />
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              {mode === 'video' ? (
                <>
                  <button
                    type="button"
                    aria-label="Add a photo or a video"
                    onClick={() => setSheet('add')}
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-neutral-700 shadow-[0_6px_16px_-10px_rgba(30,20,60,0.5)]"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                  <Chip label={`${duration}s`} ariaLabel="Length" icon={<Clock className="h-3.5 w-3.5" aria-hidden />} onClick={() => setSheet('length')} />
                  {showResolution && (
                    <Chip label={resolution} ariaLabel="Resolution" icon={<RectangleHorizontal className="h-3.5 w-3.5" aria-hidden />} onClick={() => setSheet('resolution')} />
                  )}
                  <Chip label={videoRatio} ariaLabel="Video size" icon={<RatioIcon ratio={videoRatio} />} onClick={() => setSheet('video-size')} />
                </>
              ) : (
                <>
                  <Chip label={style ? style.name : 'Style'} ariaLabel="Style" icon={<Sparkles className="h-3.5 w-3.5" aria-hidden />} highlighted={!!style} onClick={() => setSheet('style')} />
                  <Chip label={String(count)} ariaLabel="Number of images" icon={<ImageIcon className="h-3.5 w-3.5" aria-hidden />} onClick={() => setSheet('count')} />
                  <Chip label={imageRatio} ariaLabel="Size" icon={<RatioIcon ratio={imageRatio} />} onClick={() => setSheet('image-size')} />
                </>
              )}
            </div>

            {mode === 'video' && (
              <section className="mt-5" aria-label="References">
                <h2 className="text-[15px] font-semibold text-[#1c1c22]">References</h2>
                <ul className="mt-3 flex flex-wrap gap-3">
                  {photos.map((file) => <Thumb key={file.id} file={file} onRemove={() => setFiles((current) => current.filter((item) => item.id !== file.id))} />)}
                  {clip && <Thumb file={clip} onRemove={() => setFiles((current) => current.filter((item) => item.id !== clip.id))} />}
                  {photos.length < 4 && (
                    <li>
                      <button
                        type="button"
                        aria-label="Add another reference"
                        onClick={() => setSheet('add')}
                        className="grid h-[72px] w-[72px] place-items-center rounded-2xl border border-dashed border-neutral-300 bg-white/40 text-neutral-400"
                      >
                        <Plus className="h-5 w-5" />
                      </button>
                    </li>
                  )}
                </ul>
              </section>
            )}

            <div className="mt-auto pt-8">
              <button
                type="button"
                aria-label="Generate"
                aria-busy={busy}
                disabled={!ready}
                onClick={generate}
                className={cn(
                  'flex h-14 w-full items-center justify-center gap-2 rounded-full text-[17px] font-semibold transition',
                  ready
                    ? 'bg-gradient-to-r from-[#7c5cff] to-[#6246f5] text-white shadow-[0_14px_30px_-12px_rgba(98,70,245,0.9)]'
                    : 'bg-[#e7e7ec] text-[#b0b0b8]',
                )}
              >
                {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Sparkles className="h-5 w-5" aria-hidden />}
                Generate
              </button>

              {meter && (
                <div
                  className="mt-4 h-[3px] overflow-hidden rounded-full bg-[#e4e4ea]"
                  role="meter"
                  aria-label="Credits used"
                  aria-valuemin={0}
                  aria-valuemax={meter.allowance}
                  aria-valuenow={Math.min(meter.used, meter.allowance)}
                  data-testid="credit-meter"
                  data-state={overBudget ? 'blocked' : 'available'}
                >
                  <div
                    className={cn('h-full rounded-full', overBudget ? 'bg-[#ff3b5c]' : 'bg-[#6d4aff]')}
                    style={{ width: overBudget ? '100%' : meter.used > 0 ? `max(${meter.percent}%, 4px)` : '0%' }}
                  />
                </div>
              )}

              <div className={cn('flex items-start justify-between gap-3 text-[12px] leading-snug text-neutral-500', meter ? 'mt-2' : 'mt-3')}>
                <p data-testid="media-credits">{meterText}</p>
                <p className="shrink-0 text-right">{creditResetLabel()}</p>
              </div>

              {note && <p data-testid="media-note" className="mt-3 text-[15px] leading-snug text-neutral-800">{note}</p>}
              {overBudget && (
                <div data-testid="credit-shortfall" className="mt-3 rounded-[22px] bg-white px-4 py-4 text-center shadow-[0_12px_32px_-22px_rgba(40,30,80,0.5)]">
                  <p className="text-[15px] leading-snug text-neutral-800">This task needs more credits than you have left.</p>
                  <Link to="/billing" className="mt-2 inline-flex items-center justify-center gap-1.5 text-[16px] font-semibold text-[#5c45f5]">
                    <Sparkles className="h-4 w-4" aria-hidden />
                    Get more
                  </Link>
                </div>
              )}
              {phase && <p className="mt-2 text-[14px] text-neutral-600" role="status">{phase}</p>}
              {error && <p className="mt-2 text-[14px] text-red-700" role="alert">{error}</p>}
            </div>
          </>
        )}
      </div>

      {mode === 'video' && (
        <>
          <input ref={photoRef} type="file" accept={ACCEPT.image} multiple className="hidden" aria-hidden tabIndex={-1} data-testid="media-photo" onChange={(event) => { const picked = Array.from(event.target.files ?? []); event.target.value = ''; if (picked.length) void addFiles('image', picked); }} />
          <input ref={videoRef} type="file" accept={ACCEPT.video} className="hidden" aria-hidden tabIndex={-1} data-testid="media-video" onChange={(event) => { const picked = Array.from(event.target.files ?? []); event.target.value = ''; if (picked.length) void addFiles('video', picked); }} />
        </>
      )}

      {sheet === 'add' && (
        <FloatMenu onClose={() => setSheet(null)}>
          <MenuRow label="Add a photo" disabled={photos.length >= 4} onClick={() => photoRef.current?.click()} />
          <MenuRow label="Add a video" onClick={() => videoRef.current?.click()} />
        </FloatMenu>
      )}
      {sheet === 'count' && (
        <FloatMenu onClose={() => setSheet(null)}>
          {IMAGE_COUNT.map((value) => (
            <MenuRow
              key={value}
              label={`${value} ${value === 1 ? 'image' : 'images'}`}
              selected={count === value}
              onClick={() => { setCount(value); setSheet(null); }}
            />
          ))}
        </FloatMenu>
      )}

      <OptionSheet title="Style" open={sheet === 'style'} onClose={() => setSheet(null)}>
        <div className="grid grid-cols-4 gap-3">
          <StyleTile name="None" selected={!style} onClick={() => { setStyleId(null); setSheet(null); }} />
          {styles.map((item) => (
            <StyleTile
              key={item.id}
              name={item.name}
              tint={item.tint}
              selected={style?.id === item.id}
              onClick={() => { setStyleId(item.id); setSheet(null); }}
            />
          ))}
        </div>
      </OptionSheet>

      <OptionSheet title="Size" open={sheet === 'image-size'} onClose={() => setSheet(null)}>
        {IMAGE_RATIOS.map((ratio) => (
          <OptionRow
            key={ratio}
            title={ratio}
            detail={IMAGE_SIZE_DETAIL[ratio]}
            selected={imageRatio === ratio}
            icon={<RatioMark ratio={ratio} />}
            onClick={() => { setImageRatio(ratio); setSheet(null); }}
          />
        ))}
      </OptionSheet>

      <OptionSheet title="Quality" open={sheet === 'quality'} onClose={() => { setBestNote(false); setSheet(null); }}>
        {TIERS.map((item) => {
          const bestLocked = item === 'best' && bestTierLocked(plan);
          const locked = bestLocked ? null : tierLockMessage(plan, item);
          return (
            <OptionRow
              key={item}
              title={item.charAt(0).toUpperCase() + item.slice(1)}
              detail={locked ?? tierCaption(plan, item, modeForLengths)}
              selected={!bestLocked && tier === item}
              disabled={!!locked}
              dimmed={bestLocked}
              badge={bestLocked ? <ProBadge tone="light" /> : undefined}
              icon={<span className={cn('grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-white', locked || bestLocked ? 'bg-[#ddd4fb] text-[#6d5bd6]' : item === 'better' ? 'bg-[#5b45e0]' : 'bg-[#6d4aff]')}>{locked || bestLocked ? <Lock className="h-4 w-4" /> : null}</span>}
              onClick={() => {
                if (bestLocked) { setBestNote(true); return; }
                setBestNote(false);
                setTier(item);
                setSheet(null);
              }}
            />
          );
        })}
        {bestNote && <BestLockNote tone="light" />}
      </OptionSheet>

      <OptionSheet title="Length" open={sheet === 'length'} onClose={() => setSheet(null)}>
        {lengthsFor(plan, tier, modeForLengths).map((seconds) => (
          <OptionRow
            key={seconds}
            title={`${seconds}s`}
            selected={duration === seconds}
            onClick={() => { setDuration(seconds); setSheet(null); }}
          />
        ))}
      </OptionSheet>

      <OptionSheet title="Resolution" open={sheet === 'resolution'} onClose={() => setSheet(null)}>
        {RESOLUTIONS.map((item) => {
          const locked = !resolutionAllowed(plan, item);
          return (
            <OptionRow
              key={item}
              title={item}
              detail={locked ? MESSAGES.resolution : RESOLUTION_DETAIL[item]}
              selected={resolution === item}
              disabled={locked}
              onClick={() => { setResolution(item); setSheet(null); }}
            />
          );
        })}
      </OptionSheet>

      <OptionSheet title="Size" open={sheet === 'video-size'} onClose={() => setSheet(null)}>
        {VIDEO_RATIOS.map((ratio) => (
          <OptionRow
            key={ratio}
            title={ratio}
            detail={VIDEO_SIZE_DETAIL[ratio]}
            selected={videoRatio === ratio}
            icon={<RatioMark ratio={ratio} />}
            onClick={() => { setVideoRatio(ratio); setSheet(null); }}
          />
        ))}
      </OptionSheet>
    </div>
  );
};

function Chip({ label, ariaLabel, onClick, icon, highlighted = false }: { label: string; ariaLabel: string; onClick: () => void; icon?: React.ReactNode; highlighted?: boolean }) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={onClick}
      className={cn(
        'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium shadow-[0_6px_16px_-12px_rgba(30,20,60,0.55)]',
        highlighted ? 'bg-[#efeaff] text-[#5c3ee0]' : 'bg-white text-neutral-800',
      )}
    >
      {icon}
      <span className="max-w-[120px] truncate">{label}</span>
    </button>
  );
}

function Thumb({ file, onRemove }: { file: LocalFile; onRemove: () => void }) {
  return (
    <li className="relative h-[72px] w-[72px] shrink-0 overflow-hidden rounded-2xl bg-[#f3ecdf]">
      {file.kind === 'video' ? (
        <video src={file.url} muted className="h-full w-full object-cover" aria-label={file.name} />
      ) : (
        <img src={file.url} alt={file.name} className="h-full w-full object-cover" />
      )}
      {file.uploading && (
        <span className="absolute inset-0 grid place-items-center bg-white/70" role="status" aria-label={`Uploading ${file.name}`}>
          <Loader2 className="h-4 w-4 animate-spin text-neutral-700" />
        </span>
      )}
      <button type="button" aria-label={`Remove ${file.name}`} onClick={onRemove} className="absolute left-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-black/70 text-white">
        <X className="h-3 w-3" />
      </button>
    </li>
  );
}

function ResultView({ mode, urls, downloading, onDownload, onAnother }: { mode: MediaMode; urls: string[]; downloading: boolean; onDownload: () => void; onAnother: () => void }) {
  return (
    <div className="mt-4">
      <div className={cn('overflow-hidden rounded-[28px] bg-white shadow-[0_18px_50px_-28px_rgba(60,40,120,0.55)]', urls.length > 1 && 'grid grid-cols-2 gap-1 p-1')}>
        {urls.map((url) => (
          mode === 'video' ? (
            <video key={url} src={url} controls playsInline className="aspect-[9/16] w-full bg-black object-contain" aria-label="Generated video" />
          ) : (
            <img key={url} src={url} alt="Generated image" className="w-full object-cover" />
          )
        ))}
      </div>
      <div className="mt-4 flex gap-2">
        <button type="button" onClick={onDownload} disabled={downloading} className="inline-flex h-11 flex-1 items-center justify-center rounded-full bg-[#5c45f5] text-[15px] font-semibold text-white disabled:opacity-60">
          {downloading ? 'Downloading…' : 'Download'}
        </button>
        <button type="button" onClick={onAnother} className="inline-flex h-11 flex-1 items-center justify-center rounded-full bg-white text-[15px] font-semibold text-neutral-900 shadow-sm">
          Make another
        </button>
      </div>
    </div>
  );
}

function navBottom(): string {
  return isMobileBrowser() ? 'calc(4.75rem + env(safe-area-inset-bottom, 0px))' : '0px';
}

function FloatMenu({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  return createPortal(
    <div className="fixed inset-x-0 top-0 z-30" style={{ bottom: navBottom() }}>
      <button type="button" aria-label="Close menu" className="absolute inset-0 bg-black/25" onClick={onClose} />
      <div className="absolute left-1/2 top-[42%] w-[min(240px,calc(100%-3rem))] -translate-x-1/2 -translate-y-1/2 rounded-[22px] bg-white p-1.5 shadow-[0_24px_60px_-24px_rgba(20,20,40,0.55)]">
        {children}
      </div>
    </div>,
    document.body,
  );
}

function MenuRow({ label, selected = false, disabled = false, onClick }: { label: string; selected?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex w-full items-center justify-between rounded-2xl px-3.5 py-3 text-left text-[16px] text-neutral-900',
        selected && 'bg-[#f3eefe]',
        disabled && 'text-neutral-400',
      )}
    >
      {label}
      {selected && <Check className="h-4 w-4 text-[#5c45f5]" />}
    </button>
  );
}

function OptionSheet({ title, open, onClose, children }: { title: string; open: boolean; onClose: () => void; children: React.ReactNode }) {
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-x-0 top-0 z-30 flex flex-col justify-end" style={{ bottom: navBottom() }} role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="Close" className="absolute inset-0 bg-[#1a1a22]/35" onClick={onClose} />
      <div className="relative max-h-[78%] overflow-y-auto rounded-t-[28px] bg-white px-4 pb-6 pt-3 shadow-[0_-12px_40px_-24px_rgba(20,20,40,0.4)]">
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-neutral-200" />
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-[20px] font-semibold text-neutral-950">{title}</h2>
          <button type="button" aria-label={`Close ${title}`} onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full text-neutral-500">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex flex-col">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

function OptionRow({ title, detail, selected, disabled, dimmed, badge, icon, onClick }: {
  title: string;
  detail?: string;
  selected: boolean;
  disabled?: boolean;
  dimmed?: boolean;
  badge?: React.ReactNode;
  icon?: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-disabled={dimmed || disabled || undefined}
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-3 rounded-2xl px-2 py-3 text-left',
        selected && 'bg-[#f4efff]',
        (disabled || dimmed) && 'opacity-60',
      )}
    >
      {icon}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className={cn('block text-[17px] font-medium', dimmed ? 'text-neutral-400' : 'text-neutral-950')}>{title}</span>
          {badge}
        </span>
        {detail && <span className="mt-0.5 block text-[13px] leading-snug text-neutral-500">{detail}</span>}
      </span>
      {selected && <Check className="h-5 w-5 shrink-0 text-[#5c45f5]" />}
      {disabled && !selected && <Lock className="h-4 w-4 shrink-0 text-neutral-400" />}
    </button>
  );
}

function RatioIcon({ ratio }: { ratio: string }) {
  const [w, h] = ratio.split(':').map(Number);
  const box = 14;
  const width = w >= h ? box : Math.max(8, Math.round((box * w) / h));
  const height = h >= w ? box : Math.max(8, Math.round((box * h) / w));
  return <span className="inline-block rounded-[3px] border border-current" style={{ width, height }} aria-hidden />;
}

function RatioMark({ ratio }: { ratio: string }) {
  const [w, h] = ratio.split(':').map(Number);
  const box = 22;
  const width = w >= h ? box : Math.round((box * w) / h);
  const height = h >= w ? box : Math.round((box * h) / w);
  return (
    <span className="grid h-11 w-11 shrink-0 place-items-center">
      <span className="rounded-[5px] border-[1.5px] border-neutral-400" style={{ width, height }} />
    </span>
  );
}

function StyleTile({ name, tint, selected, onClick }: { name: string; tint?: [string, string]; selected: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={selected} className="min-w-0 text-center">
      <span
        className={cn('block aspect-square w-full rounded-[22px] border', selected ? 'border-[#5c45f5] shadow-[0_0_0_1px_#5c45f5]' : 'border-black/5')}
        style={{ background: tint ? `linear-gradient(160deg, ${tint[0]}, ${tint[1]})` : 'linear-gradient(180deg, #ffffff, #f4f4f6)' }}
      />
      <span className={cn('mt-1.5 line-clamp-2 min-h-[2.2em] text-[11px] font-medium leading-tight', selected ? 'text-[#5c45f5]' : 'text-neutral-600')}>{name}</span>
    </button>
  );
}

export function CreateMediaButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="create-image-or-video"
      className="flex h-12 w-full items-center justify-center gap-2.5 rounded-2xl border border-white/10 bg-[#17171e] text-[15px] font-medium text-white transition hover:border-white/25"
    >
      <Images className="h-4 w-4 text-[#c4b5fd]" />
      Create image or video
    </button>
  );
}

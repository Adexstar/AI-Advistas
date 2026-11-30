import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Check, ChevronDown, Images, Loader2, Lock, Plus, X } from 'lucide-react';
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
import { MESSAGES, planSlug, type Resolution, type Tier } from '@/services/billing/lockedPlan';
import {
  IMAGE_COUNT, IMAGE_RATIOS, IMAGE_SCOPE, IMAGE_SIZE_DETAIL, RESOLUTION_DETAIL, VIDEO_RATIOS, VIDEO_SCOPE, VIDEO_SIZE_DETAIL,
  canGenerate, choiceMode, creditsLine, imageRequest, lengthsFor, mediaHold, mediaResult, quoteCreateImage, quoteCreateVideo, quoteError,
  resolutionAllowed, tierCaption, tierLockMessage, videoRequest, videoSummary,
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

export const CreateMediaPage: React.FC<Props> = ({ userId, onClose }) => {
  const { currentPlan } = usePlan();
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
  const ready = canGenerate({ prompt, uploading, quoteOk: quote.ok, falReady, busy });
  const showing = result?.mode === mode && !busy ? result : null;
  const showResolution = tier !== 'best';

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

  return (
    <div data-testid="create-media-page" className="create-media-surface relative min-h-full px-3 pb-8 pt-3 sm:px-4">
      <button
        type="button"
        onClick={onClose}
        aria-label="Close"
        className="absolute right-4 top-3 z-10 grid h-10 w-10 place-items-center rounded-full bg-white text-neutral-700 shadow-[0_4px_16px_-8px_rgba(20,20,40,0.45)]"
      >
        <X className="h-5 w-5" />
      </button>

      <div className="mx-auto w-full max-w-[420px] pt-8">
        <h1 className="text-center text-[34px] font-semibold leading-[1.12] tracking-tight text-[#16161d]">
          Create an image
          <br />
          <span className="text-[#5b45f5]">or a video.</span>
        </h1>

        <div className="mt-6 grid grid-cols-2 rounded-full bg-white/70 p-1 shadow-[0_8px_24px_-18px_rgba(40,30,80,0.45)]" role="tablist" aria-label="Create">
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
            <div className="mt-4 rounded-[28px] bg-white px-3 pb-3.5 pt-4 shadow-[0_18px_50px_-28px_rgba(60,40,120,0.55)] sm:px-4">
              <textarea
                value={prompt}
                rows={3}
                aria-label={mode === 'image' ? 'Describe an image' : 'Describe the video'}
                placeholder={mode === 'image' ? 'Describe an image…' : 'Describe the video…'}
                onChange={(event) => (mode === 'image' ? setImagePrompt(event.target.value) : setVideoPrompt(event.target.value))}
                className="block min-h-[88px] w-full resize-none bg-transparent text-[16px] leading-relaxed text-neutral-900 outline-none placeholder:text-neutral-400"
              />
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {mode === 'video' && (
                  <button
                    type="button"
                    aria-label="Add a photo or a video"
                    onClick={() => setSheet('add')}
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-neutral-200 text-neutral-700"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                )}
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                  {mode === 'image' ? (
                    <>
                      <Chip label={style ? style.name : 'Style'} ariaLabel="Style" highlighted={!!style} onClick={() => setSheet('style')} />
                      <Chip label={String(count)} ariaLabel="Number of images" onClick={() => setSheet('count')} />
                      <Chip label={imageRatio} ariaLabel="Size" onClick={() => setSheet('image-size')} />
                    </>
                  ) : (
                    <>
                      <Chip label={tier.charAt(0).toUpperCase() + tier.slice(1)} ariaLabel="Quality" highlighted chevron onClick={() => setSheet('quality')} />
                      <Chip label={`${duration}s`} ariaLabel="Length" onClick={() => setSheet('length')} />
                      {showResolution && <Chip label={resolution} ariaLabel="Resolution" onClick={() => setSheet('resolution')} />}
                      <Chip label={videoRatio} ariaLabel="Video size" onClick={() => setSheet('video-size')} />
                    </>
                  )}
                </div>
                <button
                  type="button"
                  aria-label="Generate"
                  aria-busy={busy}
                  disabled={!ready}
                  onClick={generate}
                  className={cn(
                    'ml-auto grid h-11 w-11 shrink-0 place-items-center rounded-full transition',
                    ready ? 'bg-[#5c45f5] text-white shadow-[0_10px_22px_-10px_rgba(92,69,245,0.95)]' : 'bg-neutral-200 text-neutral-400',
                  )}
                >
                  {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <ArrowRight className="h-5 w-5" />}
                </button>
              </div>
              {mode === 'video' && (photos.length > 0 || clip) && (
                <ul className="mt-3 flex gap-2" aria-label="References">
                  {photos.map((file) => <Thumb key={file.id} file={file} onRemove={() => setFiles((current) => current.filter((item) => item.id !== file.id))} />)}
                  {clip && <Thumb file={clip} onRemove={() => setFiles((current) => current.filter((item) => item.id !== clip.id))} />}
                  {photos.length < 4 && (
                    <li>
                      <button
                        type="button"
                        aria-label="Add another reference"
                        onClick={() => setSheet('add')}
                        className="grid h-14 w-14 place-items-center rounded-2xl border border-dashed border-neutral-300 text-neutral-400"
                      >
                        <Plus className="h-5 w-5" />
                      </button>
                    </li>
                  )}
                </ul>
              )}
            </div>

            <div className="mt-4 px-1">
              {note ? (
                <p data-testid="media-note" className="text-[15px] leading-snug text-neutral-800">{note}</p>
              ) : quote.ok && !uploadOnly ? (
                <>
                  <p data-testid="media-credits" className="text-[16px] font-semibold text-neutral-950">{creditsLine(quote.credits)}</p>
                  {mode === 'video' && videoQuote.ok && (
                    <p data-testid="media-summary" className="mt-0.5 text-[13px] text-neutral-500">{videoSummary(tier, duration, resolution, hold)}</p>
                  )}
                </>
              ) : null}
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

      <OptionSheet title="Quality" open={sheet === 'quality'} onClose={() => setSheet(null)}>
        {TIERS.map((item) => {
          const locked = tierLockMessage(plan, item);
          return (
            <OptionRow
              key={item}
              title={item.charAt(0).toUpperCase() + item.slice(1)}
              detail={locked ?? tierCaption(plan, item, modeForLengths)}
              selected={tier === item}
              disabled={!!locked}
              icon={<span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#6d4aff] text-white">{locked ? <Lock className="h-4 w-4" /> : null}</span>}
              onClick={() => { setTier(item); setSheet(null); }}
            />
          );
        })}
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

function Chip({ label, ariaLabel, onClick, highlighted = false, chevron = false }: { label: string; ariaLabel: string; onClick: () => void; highlighted?: boolean; chevron?: boolean }) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={onClick}
      className={cn(
        'inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-[13px] font-medium',
        highlighted ? 'bg-[#efeaff] text-[#5c3ee0]' : 'bg-[#f3f3f6] text-neutral-800',
      )}
    >
      <span className="max-w-[88px] truncate">{label}</span>
      {chevron && <ChevronDown className="h-3.5 w-3.5" />}
    </button>
  );
}

function Thumb({ file, onRemove }: { file: LocalFile; onRemove: () => void }) {
  return (
    <li className="relative h-14 w-14 shrink-0 overflow-hidden rounded-2xl bg-neutral-100">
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
      <button type="button" aria-label={`Remove ${file.name}`} onClick={onRemove} className="absolute right-0.5 top-0.5 grid h-5 w-5 place-items-center rounded-full bg-black/70 text-white">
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

function OptionRow({ title, detail, selected, disabled, icon, onClick }: {
  title: string;
  detail?: string;
  selected: boolean;
  disabled?: boolean;
  icon?: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-3 rounded-2xl px-2 py-3 text-left',
        selected && 'bg-[#f4efff]',
        disabled && 'opacity-50',
      )}
    >
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block text-[17px] font-medium text-neutral-950">{title}</span>
        {detail && <span className="mt-0.5 block text-[13px] leading-snug text-neutral-500">{detail}</span>}
      </span>
      {selected && <Check className="h-5 w-5 shrink-0 text-[#5c45f5]" />}
      {disabled && !selected && <Lock className="h-4 w-4 shrink-0 text-neutral-400" />}
    </button>
  );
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

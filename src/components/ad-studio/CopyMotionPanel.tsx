import { Link } from 'react-router-dom';
import { Check, Crown, Video } from 'lucide-react';
import { BestLockNote, ProBadge, bestTierLocked } from '@/components/billing/BestQualityLock';
import {
  MOTION_DISCLOSURE, MOTION_STARTER, MOTION_STARTER_CAP, MOTION_STYLES, MOTION_TIP,
  type MotionClip, type MotionStill, type VideoStyle,
} from '@/lib/adStudio/motion';
import { cn } from '@/lib/utils';
import type { CharacterOrientation, PlanSlug, Tier } from '@/services/billing/lockedPlan';

export function VideoStyleToggle({
  value,
  onChange,
}: {
  value: VideoStyle;
  onChange: (value: VideoStyle) => void;
}) {
  return (
    <div className="mt-3 grid grid-cols-3 rounded-xl border border-white/[0.08] bg-white/[0.04] p-1" role="tablist" aria-label="Video style">
      {([
        ['standard', 'Standard'],
        ['motion', 'Copy motion'],
        ['talking', 'Talking'],
      ] as const).map(([id, label]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={value === id}
          onClick={() => onChange(id)}
          className={cn(
            'h-8 rounded-[9px] px-1 text-[11.5px] font-medium transition sm:text-[13px]',
            value === id ? 'bg-[#7d5cff]/25 text-white' : 'text-white/55 hover:text-white/90',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function CopyMotionPanel({
  plan,
  tier,
  onTier,
  orientation,
  onOrientation,
  keepSound,
  onKeepSound,
  reference,
  still,
  onPickVideo,
  onClearVideo,
  onPickImage,
  onClearImage,
  onOpenLibrary,
  lengthMessage,
  showBestNote,
  onBestNote,
}: {
  plan: PlanSlug;
  tier: Tier;
  onTier: (tier: Tier) => void;
  orientation: CharacterOrientation;
  onOrientation: (orientation: CharacterOrientation) => void;
  keepSound: boolean;
  onKeepSound: (value: boolean) => void;
  reference: MotionClip | null;
  still: MotionStill | null;
  onPickVideo: (file: File) => void;
  onClearVideo: () => void;
  onPickImage: (file: File) => void;
  onClearImage: () => void;
  onOpenLibrary: () => void;
  lengthMessage: string | null;
  showBestNote: boolean;
  onBestNote: (open: boolean) => void;
}) {
  if (plan === 'free') {
    return (
      <section aria-label="Copy motion" className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-4">
        <h2 className="text-[14px] font-semibold text-white">Copy motion</h2>
        <p className="mt-1 text-[13px] leading-snug text-white/60">{MOTION_STARTER}</p>
        <Link to="/billing" className="mt-3 inline-flex text-[13px] font-semibold text-[#c4b5fd] underline underline-offset-2">
          Upgrade
        </Link>
      </section>
    );
  }

  const bestLocked = bestTierLocked(plan);

  return (
    <section aria-label="Copy motion" className="mt-4 space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-3 sm:p-4">
      <div>
        <h2 className="text-[14px] font-semibold text-white">Copy motion</h2>
        <p className="mt-1 text-[12.5px] leading-snug text-white/60">{MOTION_TIP}</p>
        {plan === 'starter' && <p className="mt-1 text-[12.5px] leading-snug text-white/55">{MOTION_STARTER_CAP}</p>}
      </div>

      <div>
        <p className="mb-1.5 text-[12px] font-medium text-white/70">Quality</p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Copy motion quality">
          {(['better', 'best'] as const).map((item) => {
            const locked = item === 'best' && bestLocked;
            const on = !locked && tier === item;
            return (
              <button
                key={item}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  if (locked) {
                    onBestNote(true);
                    return;
                  }
                  onBestNote(false);
                  onTier(item);
                }}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium',
                  on ? 'border-[#8b5cf6] bg-[#7d5cff]/20 text-white' : 'border-white/10 bg-white/[0.04] text-white/80',
                )}
              >
                {item === 'better' ? 'Better' : 'Best'}
                {locked && <ProBadge />}
                {locked && <Crown className="h-3.5 w-3.5 text-amber-400" aria-hidden />}
              </button>
            );
          })}
        </div>
        {showBestNote && bestLocked && <BestLockNote />}
      </div>

      <div>
        <p className="mb-1.5 text-[12px] font-medium text-white/70">Motion style</p>
        <div className="grid gap-1.5 sm:grid-cols-2" role="radiogroup" aria-label="Motion style">
          {MOTION_STYLES.map((item) => {
            const on = orientation === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => onOrientation(item.id)}
                className={cn(
                  'flex min-h-10 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-[13px]',
                  on ? 'border-[#8b5cf6] bg-[#7d5cff]/15 text-white' : 'border-white/10 text-white/75 hover:border-white/25',
                )}
              >
                <span>{item.label}</span>
                {on && <Check className="h-3.5 w-3.5 shrink-0 text-[#c4b5fd]" aria-hidden />}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <p className="mb-1.5 text-[12px] font-medium text-white/70">Character image</p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex h-9 cursor-pointer items-center rounded-xl border border-white/15 bg-white/[0.06] px-3 text-[13px] font-medium text-white hover:bg-white/[0.1]">
              Upload image
              <input
                aria-label="Character image"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.currentTarget.value = '';
                  if (file) onPickImage(file);
                }}
              />
            </label>
            {still && (
              <span className="inline-flex max-w-full items-center gap-1 text-[12px] text-white/70">
                <span className="truncate">{still.name}</span>
                <button type="button" aria-label="Remove character image" onClick={onClearImage} className="text-white/50 hover:text-white">
                  ×
                </button>
              </span>
            )}
          </div>
          <p className="mt-1 text-[11.5px] leading-snug text-white/45">Saved character, approved still, or an upload.</p>
        </div>

        <div>
          <p className="mb-1.5 text-[12px] font-medium text-white/70">Reference video</p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 text-[13px] font-medium text-white hover:bg-white/[0.1]">
              <Video className="h-3.5 w-3.5 text-[#c4b5fd]" aria-hidden />
              Upload video
              <input
                aria-label="Reference video"
                type="file"
                accept="video/mp4,video/quicktime,video/webm"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.currentTarget.value = '';
                  if (file) onPickVideo(file);
                }}
              />
            </label>
            <button
              type="button"
              onClick={onOpenLibrary}
              className="inline-flex h-9 items-center rounded-xl border border-white/15 px-3 text-[13px] font-medium text-white/85 hover:bg-white/[0.06]"
            >
              Library
            </button>
          </div>
          {reference && (
            <p className="mt-1.5 flex items-center gap-2 text-[12px] text-white/70">
              <span className="truncate">{reference.name}</span>
              <span className="shrink-0 text-white/45">{reference.seconds}s</span>
              <button type="button" aria-label="Remove reference video" onClick={onClearVideo} className="text-white/50 hover:text-white">
                ×
              </button>
            </p>
          )}
        </div>
      </div>

      {lengthMessage && <p role="alert" className="text-[12.5px] leading-snug text-rose-300">{lengthMessage}</p>}

      <button
        type="button"
        role="switch"
        aria-checked={keepSound}
        onClick={() => onKeepSound(!keepSound)}
        className="flex w-full items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-left"
      >
        <span>
          <span className="block text-[13px] font-medium text-white">Keep original sound</span>
          <span className="block text-[11.5px] text-white/45">Use the audio from the reference video.</span>
        </span>
        <span className={cn('relative h-6 w-10 shrink-0 rounded-full transition', keepSound ? 'bg-[#7d5cff]' : 'bg-white/15')} aria-hidden>
          <span className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-white transition', keepSound ? 'left-[18px]' : 'left-0.5')} />
        </span>
      </button>

      <p className="text-[12px] leading-snug text-white/50">{MOTION_DISCLOSURE}</p>
    </section>
  );
}

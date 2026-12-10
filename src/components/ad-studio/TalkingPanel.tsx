import { Link } from 'react-router-dom';
import { Crown, Mic } from 'lucide-react';
import { BestLockNote, ProBadge, bestTierLocked } from '@/components/billing/BestQualityLock';
import {
  DEFAULT_STOCK_VOICE, STOCK_VOICES, TALKING_DISCLOSURE, TALKING_STARTER_CAP, TALKING_TIP,
  type TalkingClip, type TalkingSource, type TalkingStill,
} from '@/lib/adStudio/talking';
import { cn } from '@/lib/utils';
import { MAX_TALKING_NOTE_CHARS, MESSAGES, estimateTalkingSeconds, maxTalkingChars, maxTalkingSeconds, type PlanSlug, type Tier } from '@/services/billing/lockedPlan';

export function TalkingPanel({
  plan,
  tier,
  onTier,
  source,
  onSource,
  script,
  onScript,
  voiceId,
  onVoice,
  audio,
  onPickAudio,
  onClearAudio,
  note,
  onNote,
  characterName,
  still,
  onPickPortrait,
  onClearPortrait,
  consent,
  onConsent,
  lengthMessage,
  showBestNote,
  onBestNote,
}: {
  plan: PlanSlug;
  tier: Tier;
  onTier: (tier: Tier) => void;
  source: TalkingSource;
  onSource: (source: TalkingSource) => void;
  script: string;
  onScript: (value: string) => void;
  voiceId: string;
  onVoice: (value: string) => void;
  audio: TalkingClip | null;
  onPickAudio: (file: File) => void;
  onClearAudio: () => void;
  note: string;
  onNote: (value: string) => void;
  characterName: string;
  still: TalkingStill | null;
  onPickPortrait: (file: File) => void;
  onClearPortrait: () => void;
  consent: boolean;
  onConsent: (value: boolean) => void;
  lengthMessage: string | null;
  showBestNote: boolean;
  onBestNote: (open: boolean) => void;
}) {
  if (plan === 'free') {
    return (
      <section aria-label="Talking" className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-4">
        <h2 className="text-[14px] font-semibold text-white">Talking</h2>
        <p className="mt-1 text-[13px] leading-snug text-white/60">{MESSAGES.talkingPlan}</p>
        <Link to="/billing" className="mt-3 inline-flex text-[13px] font-semibold text-[#c4b5fd] underline underline-offset-2">
          Upgrade
        </Link>
      </section>
    );
  }

  const bestLocked = bestTierLocked(plan);
  const maxChars = maxTalkingChars(plan);
  const chars = script.trim().length;
  const seconds = source === 'script' ? estimateTalkingSeconds(script) : (audio?.seconds ?? 0);
  const overScript = source === 'script' && chars > maxChars;
  const cap = maxTalkingSeconds(plan, tier === 'best' && plan === 'pro' ? 'best' : 'better');

  return (
    <section aria-label="Talking" className="mt-4 space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-3 sm:p-4">
      <div>
        <h2 className="text-[14px] font-semibold text-white">Talking</h2>
        <p className="mt-1 text-[12.5px] leading-snug text-white/60">{TALKING_TIP}</p>
        <p className="mt-1 text-[12.5px] leading-snug text-white/55">
          {plan === 'starter' ? TALKING_STARTER_CAP : `Talking videos can run up to ${cap} seconds.`}
        </p>
      </div>

      <div>
        <p className="mb-1.5 text-[12px] font-medium text-white/70">Quality</p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Talking quality">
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
        <p className="mb-1.5 text-[12px] font-medium text-white/70">Character portrait</p>
        {characterName ? (
          <p className="text-[13px] text-white/80">Using {characterName}&apos;s portrait.</p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex h-9 cursor-pointer items-center rounded-xl border border-white/15 bg-white/[0.06] px-3 text-[13px] font-medium text-white hover:bg-white/[0.1]">
              Upload portrait
              <input
                aria-label="Portrait photo"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.currentTarget.value = '';
                  if (file) onPickPortrait(file);
                }}
              />
            </label>
            {still && (
              <span className="inline-flex max-w-full items-center gap-1 text-[12px] text-white/70">
                <span className="truncate">{still.name}</span>
                <button type="button" aria-label="Remove portrait" onClick={onClearPortrait} className="text-white/50 hover:text-white">
                  ×
                </button>
              </span>
            )}
          </div>
        )}
        {!characterName && (
          <label className="mt-2 flex items-start gap-2 text-[12.5px] leading-snug text-white/70">
            <input
              type="checkbox"
              className="mt-0.5"
              aria-label="Portrait consent"
              checked={consent}
              onChange={(event) => onConsent(event.target.checked)}
            />
            <span>This photo is me, or the person agreed to appear.</span>
          </label>
        )}
      </div>

      <div>
        <p className="mb-1.5 text-[12px] font-medium text-white/70">Audio source</p>
        <div className="grid grid-cols-2 rounded-xl border border-white/[0.08] bg-white/[0.04] p-1" role="tablist" aria-label="Audio source">
          {([
            ['script', 'Write script'],
            ['audio', 'Upload audio'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={source === id}
              onClick={() => onSource(id)}
              className={cn(
                'h-8 rounded-[9px] text-[13px] font-medium transition',
                source === id ? 'bg-[#7d5cff]/25 text-white' : 'text-white/55 hover:text-white/90',
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {source === 'script' ? (
          <div className="mt-3">
            <label className="mb-1.5 block text-[12px] font-medium text-white/70" htmlFor="talking-script">Script</label>
            <textarea
              id="talking-script"
              aria-label="Script"
              value={script}
              rows={4}
              onChange={(event) => onScript(event.target.value)}
              placeholder="What should they say?"
              className="block min-h-[96px] w-full resize-y rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-[14px] leading-relaxed text-white outline-none placeholder:text-white/35 focus:border-[#8b5cf6]"
            />
            <p className={cn('mt-1.5 text-[12px] leading-snug', overScript ? 'text-rose-300' : 'text-white/50')} data-testid="talking-script-count">
              {chars} / {maxChars} characters · about {seconds} {seconds === 1 ? 'second' : 'seconds'}
            </p>
            <label className="mb-1.5 mt-3 block text-[12px] font-medium text-white/70" htmlFor="talking-voice">Stock voice</label>
            <select
              id="talking-voice"
              aria-label="Stock voice"
              value={voiceId || DEFAULT_STOCK_VOICE}
              onChange={(event) => onVoice(event.target.value)}
              className="h-9 w-full rounded-xl border border-white/10 bg-[#15151e] px-3 text-[13px] text-white outline-none"
            >
              {STOCK_VOICES.map((voice) => (
                <option key={voice.id} value={voice.id}>{voice.label}</option>
              ))}
            </select>
          </div>
        ) : (
          <div className="mt-3">
            <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 text-[13px] font-medium text-white hover:bg-white/[0.1]">
              <Mic className="h-3.5 w-3.5 text-[#c4b5fd]" aria-hidden />
              Upload audio
              <input
                aria-label="Audio file"
                type="file"
                accept="audio/mpeg,audio/wav,audio/mp4,audio/x-m4a,.mp3,.wav,.m4a"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.currentTarget.value = '';
                  if (file) onPickAudio(file);
                }}
              />
            </label>
            <p className="mt-1 text-[11.5px] leading-snug text-white/45">MP3, WAV, or M4A. Up to {cap} seconds and 15 MB.</p>
            {audio && (
              <p className="mt-1.5 flex items-center gap-2 text-[12px] text-white/70">
                <span className="truncate">{audio.name}</span>
                <span className="shrink-0 text-white/45">{audio.seconds}s</span>
                <button type="button" aria-label="Remove audio" onClick={onClearAudio} className="text-white/50 hover:text-white">
                  ×
                </button>
              </p>
            )}
          </div>
        )}
      </div>

      {lengthMessage && <p role="alert" className="text-[12.5px] leading-snug text-rose-300">{lengthMessage}</p>}

      <div>
        <label className="mb-1.5 block text-[12px] font-medium text-white/70" htmlFor="talking-note">Delivery note</label>
        <input
          id="talking-note"
          aria-label="Delivery note"
          value={note}
          onChange={(event) => onNote(event.target.value)}
          placeholder="Warm natural smile, slight head movement"
          maxLength={MAX_TALKING_NOTE_CHARS}
          className="h-10 w-full rounded-xl border border-white/10 bg-black/20 px-3 text-[13px] text-white outline-none placeholder:text-white/35 focus:border-[#8b5cf6]"
        />
        <p className="mt-1 text-[11.5px] leading-snug text-white/45">Optional. Expression and delivery only.</p>
      </div>

      <p className="text-[12px] leading-snug text-white/50">{TALKING_DISCLOSURE}</p>
    </section>
  );
}

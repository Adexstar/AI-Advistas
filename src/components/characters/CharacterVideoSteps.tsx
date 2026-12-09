import { Check, Loader2 } from 'lucide-react';
import { actionCreditsLabel } from '@/lib/characters/videoFlow';
import type { CharacterFrame } from '@/hooks/useCharacterFrames';
import { cn } from '@/lib/utils';

export function CharacterVideoSteps({
  frames,
  previewUrl,
  approvedUrl,
  stillCredits,
  previewBusy,
  previewDisabled,
  onUseFrame,
  onGeneratePreview,
}: {
  frames: CharacterFrame[];
  previewUrl: string;
  approvedUrl: string;
  stillCredits: number | null;
  previewBusy: boolean;
  previewDisabled: boolean;
  onUseFrame: (frame: CharacterFrame) => void;
  onGeneratePreview: () => void;
}) {
  const previewSelected = !!previewUrl && approvedUrl === previewUrl;

  return (
    <section aria-label="Preview before video" className="mt-4 space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
      <div>
        <h2 className="text-[13px] font-semibold text-white">Step 1 — First frame</h2>
        <p className="mt-1 text-[12.5px] leading-snug text-white/60">
          Use a saved portrait or still, or generate a preview and check it before you spend video credits.
        </p>
      </div>

      {frames.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {frames.map((frame) => {
            const selected = approvedUrl === frame.url;
            return (
              <li key={frame.id}>
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onUseFrame(frame)}
                  className={cn(
                    'w-[88px] overflow-hidden rounded-xl border text-left',
                    selected ? 'border-[#8b5cf6]' : 'border-white/10 hover:border-white/25',
                  )}
                >
                  <img src={frame.url} alt="" className="h-[72px] w-full object-cover" />
                  <span className="flex items-center gap-1 px-1.5 py-1 text-[11px] text-white/80">
                    {selected && <Check className="h-3 w-3 shrink-0 text-[#c4b5fd]" />}
                    <span className="truncate">{frame.label}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <button
        type="button"
        onClick={onGeneratePreview}
        disabled={previewDisabled || previewBusy}
        className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-3 text-[13px] font-semibold text-white transition hover:bg-white/[0.1] disabled:cursor-not-allowed disabled:opacity-50"
      >
        {previewBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        {actionCreditsLabel('Generate preview', stillCredits, previewBusy)}
      </button>

      {previewUrl && (
        <div className="overflow-hidden rounded-xl border border-white/10 bg-black/20">
          <img src={previewUrl} alt="First frame preview" className="max-h-64 w-full object-contain" />
          <div className="flex items-center justify-between gap-2 px-3 py-2">
            <p className="text-[12px] text-white/60">Check this frame, then adjust the scene if you want a different one.</p>
            <button
              type="button"
              aria-pressed={previewSelected}
              onClick={() => onUseFrame({ id: 'preview', label: 'Preview still', url: previewUrl })}
              className={cn(
                'inline-flex h-8 shrink-0 items-center rounded-lg px-3 text-[12.5px] font-semibold',
                previewSelected ? 'bg-[#7d5cff]/30 text-white' : 'bg-[#6E56F5] text-white',
              )}
            >
              {previewSelected ? 'Frame selected' : 'Use this frame'}
            </button>
          </div>
        </div>
      )}

      <div>
        <h2 className="text-[13px] font-semibold text-white">Step 2 — Animate</h2>
        <p className="mt-1 text-[12.5px] leading-snug text-white/60">
          {approvedUrl
            ? 'This frame is the start of the video. On Best, the saved portrait keeps the character consistent.'
            : 'Approve a first frame, then generate the video. The button shows the video credit cost.'}
        </p>
      </div>
    </section>
  );
}

import { usePlan } from '@/hooks/usePlan';
import {
  durationChoices, legalVideoChoice, planSlug, quoteVideo, resolutionsFor, tiersFor,
  type Resolution, type Tier,
} from '@/services/billing/lockedPlan';

interface Props {
  tier: Tier;
  resolution: Resolution;
  duration: number;
  imageCount: number;
  videoCount?: number;
  onTier: (tier: Tier) => void;
  onResolution: (resolution: Resolution) => void;
  onDuration: (duration: number) => void;
}

const TIERS: Tier[] = ['good', 'better', 'best'];

export function QualityChoice({ tier, resolution, duration, imageCount, videoCount = 0, onTier, onResolution, onDuration }: Props) {
  const { currentPlan } = usePlan();
  const plan = planSlug(currentPlan, true);
  const choice = legalVideoChoice(plan, { tier, resolution, duration, imageCount: videoCount > 0 ? 0 : imageCount, videoCount });
  const quoted = quoteVideo({
    plan,
    tier: choice.tier,
    resolution: choice.resolution,
    duration: choice.duration,
    imageCount: videoCount > 0 ? 0 : Math.max(imageCount, 1),
    videoCount,
    referenceVideoCount: 0,
  });
  const credits = quoted.ok ? quoted.credits : null;
  const lengths = durationChoices(plan, choice.tier, choice.mode);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {TIERS.map((item) => {
          const locked = !tiersFor(plan).includes(item);
          return (
            <button
              key={item}
              type="button"
              disabled={locked}
              onClick={() => onTier(item)}
              className={`h-7 rounded-full px-2.5 text-[11px] font-semibold capitalize ${choice.tier === item ? 'bg-[#6E56F5] text-white' : 'bg-[#2D2D2D] text-[#DDDDDD]'} disabled:opacity-40`}
            >
              {item}{locked ? ' · locked' : ''}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {resolutionsFor(plan).map((item) => (
          <button key={item} type="button" onClick={() => onResolution(item)} className={`h-7 rounded-full px-2.5 text-[11px] font-semibold ${choice.resolution === item ? 'bg-[#6E56F5] text-white' : 'bg-[#2D2D2D] text-[#DDDDDD]'}`}>{item}</button>
        ))}
        {lengths.map((seconds) => (
          <button key={seconds} type="button" onClick={() => onDuration(seconds)} className={`h-7 rounded-full px-2.5 text-[11px] font-semibold ${choice.duration === seconds ? 'bg-[#6E56F5] text-white' : 'bg-[#2D2D2D] text-[#DDDDDD]'}`}>{seconds}s</button>
        ))}
      </div>
      <p className="text-[12px] text-white/70">{credits === null ? 'That choice is not available on this plan.' : `${credits} ${credits === 1 ? 'credit' : 'credits'}`}</p>
    </div>
  );
}

export function videoCredits(planName: string, active: boolean, tier: Tier, resolution: Resolution, duration: number, imageCount: number, videoCount = 0): number | null {
  const plan = planSlug(planName, active);
  const choice = legalVideoChoice(plan, { tier, resolution, duration, imageCount: videoCount > 0 ? 0 : imageCount, videoCount });
  const quoted = quoteVideo({
    plan,
    tier: choice.tier,
    resolution: choice.resolution,
    duration: choice.duration,
    imageCount: videoCount > 0 ? 0 : Math.max(imageCount, 1),
    videoCount,
    referenceVideoCount: 0,
  });
  return quoted.ok ? quoted.credits : null;
}

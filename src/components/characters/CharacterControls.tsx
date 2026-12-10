import { X } from 'lucide-react';
import { BestLockNote, ProBadge, bestTierLocked } from '@/components/billing/BestQualityLock';
import { AI_PERSON_DISCLOSURE, type CharacterKind } from '@/lib/characters/guard';
import { UGC_LOOKS, UGC_LOOK_LABELS, type UgcLook } from '@/lib/characters/looks';
import { creditsLine } from '@/lib/adStudio/createMedia';
import { cn } from '@/lib/utils';
import { tiersFor, type PlanSlug, type Tier } from '@/services/billing/lockedPlan';

export interface CharacterOption {
  id: string;
  name: string;
  kind: CharacterKind;
  brandLabel?: string | null;
}

const TIER_LABEL: Record<Tier, string> = { good: 'Good', better: 'Better', best: 'Best' };

export function CharacterControls({
  characters,
  characterId,
  onCharacterId,
  plan,
  tier,
  onTier,
  look,
  onLook,
  productName,
  onProductFile,
  onClearProduct,
  credits,
  creditsText,
  tierLabel,
  showBestNote,
  onBestNote,
  /** Copy motion only needs the saved character. Still controls stay on the standard video flow. */
  pickerOnly,
}: {
  characters: CharacterOption[];
  characterId: string;
  onCharacterId: (id: string) => void;
  plan: PlanSlug;
  tier: Tier;
  onTier: (tier: Tier) => void;
  look: UgcLook | '';
  onLook: (look: UgcLook | '') => void;
  productName: string;
  onProductFile: (file: File | null) => void;
  onClearProduct: () => void;
  credits: number | null;
  /** Replaces the default credit line. Image mode leaves this empty. */
  creditsText?: string | null;
  tierLabel?: string;
  showBestNote: boolean;
  onBestNote: (open: boolean) => void;
  pickerOnly?: boolean;
}) {
  const selected = characters.find((item) => item.id === characterId) ?? null;
  const allowed = tiersFor(plan);

  return (
    <div className="mb-3 space-y-3">
      <label className="block text-[12px] font-medium text-white/70">
        Character
        <select
          aria-label="Character"
          value={characterId}
          onChange={(event) => onCharacterId(event.target.value)}
          className="mt-1 h-9 w-full rounded-xl border border-white/10 bg-[#1c1c28] px-3 text-sm text-white outline-none"
        >
          <option value="">None</option>
          {characters.map((item) => (
            <option key={item.id} value={item.id}>
              {item.brandLabel ? `${item.name} · ${item.brandLabel}` : item.name}
            </option>
          ))}
        </select>
      </label>

      {selected && !pickerOnly && (
        <>
          {tierLabel && <p className="text-[12px] font-medium text-white/70">{tierLabel}</p>}
          <div className="flex flex-wrap gap-1.5" aria-label={tierLabel || 'Character tier'}>
            {(['good', 'better', 'best'] as Tier[]).map((item) => {
              const locked = !allowed.includes(item);
              return (
                <button
                  key={item}
                  type="button"
                  aria-pressed={tier === item}
                  disabled={locked && item !== 'best'}
                  onClick={() => {
                    if (item === 'best' && bestTierLocked(plan)) {
                      onBestNote(true);
                      return;
                    }
                    if (locked) return;
                    onBestNote(false);
                    onTier(item);
                  }}
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium',
                    tier === item ? 'border-[#8b5cf6] bg-[#7d5cff]/20 text-white' : 'border-white/10 bg-white/[0.04] text-white/80',
                    locked && item !== 'best' && 'cursor-not-allowed opacity-50',
                  )}
                >
                  {TIER_LABEL[item]}
                  {item === 'best' && bestTierLocked(plan) && <ProBadge />}
                </button>
              );
            })}
          </div>
          {showBestNote && <BestLockNote />}

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex h-8 cursor-pointer items-center rounded-full border border-white/10 bg-white/[0.04] px-3 text-[12.5px] text-white/80">
              Product photo
              <input
                aria-label="Product photo"
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0] ?? null;
                  event.currentTarget.value = '';
                  onProductFile(file);
                }}
              />
            </label>
            {productName && (
              <span className="inline-flex items-center gap-1 text-[12px] text-white/70">
                {productName}
                <button type="button" aria-label="Remove product photo" onClick={onClearProduct} className="grid h-5 w-5 place-items-center rounded-full bg-white/10">
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5" aria-label="UGC look">
            {UGC_LOOKS.map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={look === item}
                onClick={() => onLook(look === item ? '' : item)}
                className={cn(
                  'inline-flex h-7 items-center rounded-full border px-2.5 text-[12px]',
                  look === item ? 'border-[#8b5cf6] bg-[#7d5cff]/20 text-white' : 'border-white/10 text-white/70',
                )}
              >
                {UGC_LOOK_LABELS[item]}
              </button>
            ))}
          </div>

          {creditsText ? <p className="text-[12.5px] text-white/70">{creditsText}</p> : credits != null && <p className="text-[12.5px] text-white/70">{creditsLine(credits)}</p>}
          {selected.kind === 'person' && <p className="text-[12px] leading-snug text-white/55">{AI_PERSON_DISCLOSURE}</p>}
        </>
      )}
    </div>
  );
}

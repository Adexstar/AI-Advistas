import { Link } from 'react-router-dom';
import { Archive, ImageIcon, Plus, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { characterMotionUrl, characterPhotoUrl, characterTalkingUrl, characterVideoUrl } from '@/lib/characters/routes';
import type { CharacterKind } from '@/lib/characters/guard';
import { atCharacterLimit, CHARACTER_LIMITS, storageUpgradeLabel, type PlanSlug } from '@/services/billing/lockedPlan';

export interface CharacterCardModel {
  id: string;
  name: string;
  brandLabel: string | null;
  kind: CharacterKind;
  portraitUrl: string | null;
}

const KIND_LABEL: Record<CharacterKind, string> = {
  person: 'Person',
  mascot: 'Mascot',
  product: 'Product',
};

export function CharactersTab({
  characters,
  plan,
  onCreate,
  onArchive,
}: {
  characters: CharacterCardModel[];
  plan: PlanSlug;
  onCreate: () => void;
  onArchive: (id: string) => void;
}) {
  const limit = CHARACTER_LIMITS[plan];
  const atLimit = atCharacterLimit(characters.length, plan);
  const upgrade = storageUpgradeLabel(plan);

  return (
    <section aria-label="Characters" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{characters.length} of {limit}</span>
            {' '}active characters
          </p>
          {atLimit && upgrade && (
            <p className="mt-1 text-sm text-muted-foreground">
              <Link to="/billing" className="font-medium text-primary hover:underline">{upgrade}</Link>
              {' '}to add more characters.
            </p>
          )}
          {atLimit && !upgrade && (
            <p className="mt-1 text-sm text-muted-foreground">Pro includes {limit} active characters. Archive one to add another.</p>
          )}
        </div>
        <Button type="button" onClick={onCreate} disabled={atLimit} className="bg-primary text-primary-foreground hover:bg-primary/90">
          <Plus className="mr-2 h-4 w-4" />
          Create Character
        </Button>
      </div>

      {characters.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card px-6 py-12 text-center">
          <UserRound className="mx-auto h-8 w-8 text-primary" />
          <p className="mt-3 text-sm text-muted-foreground">No characters yet. Create a brand face, mascot, or product hero.</p>
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {characters.map((character) => (
            <li key={character.id} className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-sm">
              <div className="flex gap-3 p-3">
                <div className="h-20 w-16 shrink-0 overflow-hidden rounded-xl bg-muted">
                  {character.portraitUrl ? (
                    <img src={character.portraitUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <div className="grid h-full w-full place-items-center text-muted-foreground"><ImageIcon className="h-4 w-4" /></div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-foreground">{character.name}</p>
                  {character.brandLabel && <p className="truncate text-sm text-muted-foreground">{character.brandLabel}</p>}
                  <p className="mt-1 text-xs uppercase tracking-wide text-primary">{KIND_LABEL[character.kind]}</p>
                </div>
              </div>
              <div className="flex items-start justify-between gap-2 border-t border-border/60 px-3 py-2">
                <div className="flex min-w-0 flex-col gap-1">
                  <Link to={characterPhotoUrl(character.id)} className="text-sm font-medium text-primary hover:underline">
                    Create photo with character
                  </Link>
                  <Link to={characterVideoUrl(character.id)} className="text-sm font-medium text-primary hover:underline">
                    Video with character
                  </Link>
                  <Link to={characterMotionUrl(character.id)} className="text-sm font-medium text-primary hover:underline">
                    Copy motion
                  </Link>
                  <Link to={characterTalkingUrl(character.id)} className="text-sm font-medium text-primary hover:underline">
                    Make it talk
                  </Link>
                </div>
                <button
                  type="button"
                  aria-label={`Archive ${character.name}`}
                  onClick={() => onArchive(character.id)}
                  className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <Archive className="h-4 w-4" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

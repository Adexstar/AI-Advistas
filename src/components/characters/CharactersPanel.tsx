import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { usePlan } from '@/hooks/usePlan';
import { useCharacters } from '@/hooks/useCharacters';
import { useMediaAssets } from '@/hooks/useMediaLibrary';
import { CharactersTab } from '@/components/characters/CharactersTab';
import { CreateCharacterDialog } from '@/components/characters/CreateCharacterDialog';
import { archiveCharacter } from '@/services/characters/api';
import { planSlug } from '@/services/billing/lockedPlan';
import { Button } from '@/components/ui/button';

export function CharactersPanel() {
  const { user } = useAuth();
  const { currentPlan } = usePlan();
  const plan = planSlug(currentPlan, true);
  const characters = useCharacters(!!user);
  const assets = useMediaAssets();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');

  const library = (assets.data ?? [])
    .filter((asset) => asset.type === 'image' && asset.file_path)
    .map((asset) => ({ id: asset.id, name: asset.name, path: asset.file_path as string }));

  const archive = async (id: string) => {
    setError('');
    try {
      await archiveCharacter(id);
      await queryClient.invalidateQueries({ queryKey: ['characters'] });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn't archive this character.");
    }
  };

  if (characters.isLoading) {
    return <p className="text-sm text-muted-foreground">Loading characters…</p>;
  }
  if (characters.isError) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">Couldn&apos;t load characters.</p>
        <Button type="button" variant="outline" onClick={() => void characters.refetch()}>Retry</Button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      <CharactersTab
        plan={plan}
        characters={(characters.data ?? []).map((item) => ({
          id: item.id,
          name: item.name,
          brandLabel: item.brandLabel,
          kind: item.kind,
          portraitUrl: item.portraitUrl,
        }))}
        onCreate={() => setOpen(true)}
        onArchive={(id) => void archive(id)}
      />
      {user && (
        <CreateCharacterDialog
          open={open}
          onOpenChange={setOpen}
          userId={user.id}
          plan={plan}
          library={library}
        />
      )}
    </div>
  );
}

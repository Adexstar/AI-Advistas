import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { BestLockNote, ProBadge, bestTierLocked, fallbackTier } from '@/components/billing/BestQualityLock';
import { creditsLine } from '@/lib/adStudio/createMedia';
import { uploadAttachment } from '@/lib/adStudio/uploads';
import { AI_PERSON_DISCLOSURE, CONSENT_MESSAGE, publicFigureFields, type CharacterKind, type ConsentSource } from '@/lib/characters/guard';
import { characterSheetRequest } from '@/lib/characters/request';
import { generationAttempt, invokeGeneration } from '@/services/billing/invokeGeneration';
import { removeCharacterFiles, saveCharacter } from '@/services/characters/api';
import { quoteCharacterImage, tiersFor, type PlanSlug, type Tier } from '@/services/billing/lockedPlan';
import { cn } from '@/lib/utils';
import { randomUUID } from '@/lib/randomId';

type Source = 'describe' | 'upload' | 'library';

interface LibraryPhoto {
  id: string;
  name: string;
  path: string;
}

interface Preview {
  characterId: string;
  portraitPath: string;
  sheetPath: string;
  referencePaths: string[];
  portraitUrl: string;
  sheetUrl: string;
}

const KINDS: CharacterKind[] = ['person', 'mascot', 'product'];
const KIND_LABEL: Record<CharacterKind, string> = { person: 'Person', mascot: 'Mascot', product: 'Product' };

export function CreateCharacterDialog({
  open,
  onOpenChange,
  userId,
  plan,
  library,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string;
  plan: PlanSlug;
  library: LibraryPhoto[];
}) {
  const queryClient = useQueryClient();
  const [source, setSource] = useState<Source>('describe');
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [kind, setKind] = useState<CharacterKind>('person');
  const [notes, setNotes] = useState('');
  const [prompt, setPrompt] = useState('');
  const [tier, setTier] = useState<Tier>('good');
  const [bestNote, setBestNote] = useState(false);
  const [paths, setPaths] = useState<string[]>([]);
  const [libraryId, setLibraryId] = useState('');
  const [consent, setConsent] = useState(false);
  const [who, setWho] = useState<ConsentSource | ''>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);

  const activeTier = fallbackTier(plan, tier);
  const quote = quoteCharacterImage({ plan, tier: activeTier, references: false });
  const needsConsent = kind === 'person' && source !== 'describe';
  const selectedLibrary = library.find((item) => item.id === libraryId)?.path ?? '';
  const imagePaths = source === 'library' ? (selectedLibrary ? [selectedLibrary] : []) : source === 'upload' ? paths : [];

  const canGenerate = useMemo(() => {
    if (!name.trim() || busy || !quote.ok) return false;
    if (source === 'describe' && !prompt.trim()) return false;
    if (source !== 'describe' && imagePaths.length === 0) return false;
    if (needsConsent && (!consent || (who !== 'uploaded_self' && who !== 'uploaded_consented'))) return false;
    return true;
  }, [name, busy, quote.ok, source, prompt, imagePaths.length, needsConsent, consent, who]);

  const reset = () => {
    setPreview(null);
    setError('');
    setBusy(false);
  };

  const close = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const onUpload = async (file: File | null) => {
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      const stored = await uploadAttachment(userId, file, 'image', plan);
      setPaths((current) => [...current, stored.path].slice(0, 4));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The photo could not be uploaded.');
    } finally {
      setBusy(false);
    }
  };

  const generate = async () => {
    if (!canGenerate) return;
    const figure = publicFigureFields([name, prompt, notes]);
    if (figure) {
      setError(figure);
      return;
    }
    setBusy(true);
    setError('');
    const characterId = randomUUID();
    const confirmedAt = new Date().toISOString();
    const consentBody = source === 'describe'
      ? { confirmed: true, source: 'generated', confirmed_at: confirmedAt }
      : needsConsent
        ? { confirmed: true, source: who, confirmed_at: confirmedAt }
        : { confirmed: false, source: 'generated' };
    const attempt = generationAttempt(`character-sheet:${characterId}`);
    const body = {
      ...characterSheetRequest({
        characterId,
        name,
        kind,
        prompt,
        tier: activeTier,
        identityNotes: notes,
        imagePaths,
        consent: consentBody,
      }),
      idempotencyKey: attempt.idempotencyKey,
      scopeKey: attempt.scopeKey,
    };
    try {
      const outcome = await invokeGeneration('generate-character', body);
      if (outcome.error) {
        setError(outcome.error);
        return;
      }
      const data = outcome.data ?? {};
      const portraitPath = typeof data.portraitPath === 'string' ? data.portraitPath : '';
      const sheetPath = typeof data.sheetPath === 'string' ? data.sheetPath : '';
      const referencePaths = Array.isArray(data.referencePaths) ? data.referencePaths.filter((item): item is string => typeof item === 'string') : [];
      const previews = data.previews && typeof data.previews === 'object' ? data.previews as Record<string, unknown> : {};
      if (!portraitPath || !sheetPath) {
        setError('The photos could not be saved. Try again.');
        return;
      }
      setPreview({
        characterId,
        portraitPath,
        sheetPath,
        referencePaths,
        portraitUrl: typeof previews.portrait === 'string' ? previews.portrait : '',
        sheetUrl: typeof previews.sheet === 'string' ? previews.sheet : '',
      });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Character generation failed.');
    } finally {
      setBusy(false);
    }
  };

  const approve = async () => {
    if (!preview) return;
    setBusy(true);
    setError('');
    try {
      const confirmedAt = new Date().toISOString();
      await saveCharacter({
        id: preview.characterId,
        name,
        brandLabel: brand,
        kind,
        portraitPath: preview.portraitPath,
        referencePaths: preview.referencePaths,
        identityNotes: notes,
        consent: source === 'describe'
          ? { confirmed: true, source: 'generated', confirmed_at: confirmedAt }
          : needsConsent
            ? { confirmed: true, source: who as ConsentSource, confirmed_at: confirmedAt }
            : { confirmed: true, source: 'generated', confirmed_at: confirmedAt },
      });
      await queryClient.invalidateQueries({ queryKey: ['characters'] });
      close(false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn't save this character.");
      setBusy(false);
    }
  };

  const discard = async () => {
    if (!preview) return;
    setBusy(true);
    await removeCharacterFiles([preview.portraitPath, preview.sheetPath, ...preview.referencePaths]);
    setPreview(null);
    setBusy(false);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{preview ? 'Approve character' : 'Create Character'}</DialogTitle>
          <DialogDescription>
            {preview ? 'Approve the preview to save this character.' : 'Create a brand face, mascot, or product hero, then approve the preview.'}
          </DialogDescription>
        </DialogHeader>

        {preview ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              {preview.portraitUrl && <img src={preview.portraitUrl} alt="Portrait preview" className="aspect-square w-full rounded-xl object-cover" />}
              {preview.sheetUrl && <img src={preview.sheetUrl} alt="Character sheet preview" className="aspect-video w-full rounded-xl object-cover" />}
            </div>
            <p className="text-sm text-muted-foreground">{name} is ready to save. Nothing is added to your library until you approve.</p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {([
                ['describe', 'Describe a brand face'],
                ['upload', 'Upload photos'],
                ['library', 'Media Library'],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={source === value}
                  onClick={() => setSource(value)}
                  className={cn(
                    'rounded-xl border px-3 py-2 text-left text-sm',
                    source === value ? 'border-primary bg-primary/10 text-primary' : 'border-border text-foreground',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            <label className="block text-sm">
              Name
              <Input aria-label="Character name" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} className="mt-1" />
            </label>
            <label className="block text-sm">
              Brand or client
              <Input aria-label="Brand or client" value={brand} maxLength={120} onChange={(event) => setBrand(event.target.value)} className="mt-1" placeholder="Optional" />
            </label>
            <div className="flex flex-wrap gap-2" aria-label="Character type">
              {KINDS.map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={kind === item}
                  onClick={() => setKind(item)}
                  className={cn('rounded-full border px-3 py-1.5 text-sm', kind === item ? 'border-primary bg-primary/10 text-primary' : 'border-border')}
                >
                  {KIND_LABEL[item]}
                </button>
              ))}
            </div>
            <label className="block text-sm">
              Identity notes
              <textarea
                aria-label="Identity notes"
                value={notes}
                maxLength={800}
                onChange={(event) => setNotes(event.target.value)}
                className="mt-1 min-h-[72px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-sm">
              {source === 'describe' ? 'Description' : 'Extra direction'}
              <textarea
                aria-label="Character description"
                value={prompt}
                maxLength={2000}
                onChange={(event) => setPrompt(event.target.value)}
                className="mt-1 min-h-[88px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </label>

            {source === 'upload' && (
              <label className="block text-sm">
                Photos
                <input aria-label="Upload character photos" type="file" accept="image/*" className="mt-1 block w-full text-sm" onChange={(event) => void onUpload(event.target.files?.[0] ?? null)} />
              </label>
            )}
            {source === 'library' && (
              <label className="block text-sm">
                Library photo
                <select aria-label="Library photo" value={libraryId} onChange={(event) => setLibraryId(event.target.value)} className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                  <option value="">Choose a photo</option>
                  {library.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
            )}

            {needsConsent && (
              <fieldset className="space-y-2 rounded-xl border border-border p-3">
                <legend className="px-1 text-sm font-medium">Consent</legend>
                <label className="flex items-start gap-2 text-sm">
                  <input aria-label="Consent" type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} className="mt-1" />
                  <span>This photo is me, or the person agreed to appear.</span>
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="radio" name="consent-source" checked={who === 'uploaded_self'} onChange={() => setWho('uploaded_self')} />
                  This is me
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="radio" name="consent-source" checked={who === 'uploaded_consented'} onChange={() => setWho('uploaded_consented')} />
                  They agreed
                </label>
                {!consent && <p className="text-xs text-muted-foreground">{CONSENT_MESSAGE}</p>}
              </fieldset>
            )}

            {kind === 'person' && <p className="text-xs text-muted-foreground">{AI_PERSON_DISCLOSURE}</p>}

            <div className="flex flex-wrap gap-2" aria-label="Character tier">
              {(['good', 'better', 'best'] as Tier[]).map((item) => {
                const locked = !tiersFor(plan).includes(item);
                return (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={activeTier === item}
                    onClick={() => {
                      if (item === 'best' && bestTierLocked(plan)) {
                        setBestNote(true);
                        return;
                      }
                      if (locked) return;
                      setBestNote(false);
                      setTier(item);
                    }}
                    className={cn('inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-sm', activeTier === item ? 'border-primary bg-primary/10 text-primary' : 'border-border')}
                  >
                    {item === 'good' ? 'Good' : item === 'better' ? 'Better' : 'Best'}
                    {item === 'best' && bestTierLocked(plan) && <ProBadge tone="light" />}
                  </button>
                );
              })}
            </div>
            {bestNote && <BestLockNote tone="light" />}
            {quote.ok && <p className="text-sm text-muted-foreground">{creditsLine(quote.credits)}</p>}
          </div>
        )}

        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}

        <DialogFooter>
          {preview ? (
            <>
              <Button type="button" variant="outline" onClick={() => void discard()} disabled={busy}>Discard</Button>
              <Button type="button" onClick={() => void approve()} disabled={busy}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Approve and save
              </Button>
            </>
          ) : (
            <Button type="button" onClick={() => void generate()} disabled={!canGenerate}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Generate character
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

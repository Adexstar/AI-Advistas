import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUp, Download, Image as ImageIcon, Loader2, Plus, SlidersHorizontal, Sparkles, Video, X } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { usePlan } from '@/hooks/usePlan';
import { toast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { randomUUID } from '@/lib/randomId';
import { useProviders } from '@/lib/adStudio/providers';
import { ACCEPT, checkFile, isStorageFullMessage, uploadAttachment } from '@/lib/adStudio/uploads';
import { creditMeter, creditResetLabel, creditShortfallText, creditsFit, creditsMeterText, dailyCreditsText, dailyResetLabel } from '@/components/ad-studio/CreateMediaPage';
import { CharacterControls } from '@/components/characters/CharacterControls';
import { CharacterVideoSteps } from '@/components/characters/CharacterVideoSteps';
import { AdStudioLibraryDrawer } from '@/components/ad-studio/AdStudioLibraryDrawer';
import { CopyMotionPanel, VideoStyleToggle } from '@/components/ad-studio/CopyMotionPanel';
import { TalkingPanel } from '@/components/ad-studio/TalkingPanel';
import { planLibraryUse } from '@/components/ad-studio/libraryAssets';
import type { MediaAsset } from '@/hooks/useMediaLibrary';
import { useCharacters } from '@/hooks/useCharacters';
import { useCharacterFrames } from '@/hooks/useCharacterFrames';
import { characterPreviewUrls, characterStillRequest } from '@/lib/characters/request';
import { framesForVideo, previewCreditsLabel, withCharacterId } from '@/lib/characters/videoFlow';
import {
  canSendMotion, motionLengthMessage, motionSizeProblem, motionTier, motionVideoRequest, quoteMotionClip, readVideoDuration, secondsFromLibraryAsset,
  type MotionClip, type MotionStill, type VideoStyle,
} from '@/lib/adStudio/motion';
import {
  DEFAULT_STOCK_VOICE, canSendTalking, quoteTalking, readAudioDuration, talkingAudioFileProblem, talkingLengthMessage, talkingScriptMessage, talkingTier, talkingVideoRequest,
  type TalkingClip, type TalkingSource, type TalkingStill,
} from '@/lib/adStudio/talking';
import type { UgcLook } from '@/lib/characters/looks';
import { pixelsFor } from '@/lib/adStudio/createMedia';
import { quoteCharacterImage } from '@/services/billing/lockedPlan';
import { generationAttempt, generationDone, invokeGeneration, keepWatching, resumeBody } from '@/services/billing/invokeGeneration';
import { BestLockNote, ProBadge, bestTierLocked, fallbackTier } from '@/components/billing/BestQualityLock';
import { StorageFullNotice } from '@/components/billing/StorageFullNotice';
import { creditsReturnedOf, isStorageFullPayload } from '@/services/billing/storageQuota';
import { MESSAGES, planSlug, roundMotionSeconds, shouldRefreshCredits, type CharacterOrientation, type Resolution, type Tier } from '@/services/billing/lockedPlan';
import {
  COMPOSER_ASPECTS, COMPOSER_DURATIONS, QUALITY_COPY, QUALITY_TIERS, STUDIO_ARTWORK_HINT, STUDIO_TEXT_ACTION, VIDEO_HINT,
  attachmentKind, canSendStudio, chipsFor, composerAspect, dockBlockReason, durationAvailable, generateLabel,
  initialVideoSettings, legalVideoSettings, quoteCredits, quoteMessageOf, quoteStudio, referenceHold, resolutionChoices,
  sessionEmptyCopy, studioImageBody, studioVideoBody, withReference,
  type ComposerAspect, type StudioMode, type StudioReference, type VideoSettings,
} from './studioComposer';
import { SessionThumb } from './SessionThumb';

const DRAFT_KEY = 'advista.studio.draft';

interface ResultItem {
  id: string;
  kind: 'image' | 'video';
  url: string;
  prompt: string;
}

export const AIStudioDock: React.FC<{
  canvasWidth: number;
  canvasHeight: number;
  compact?: boolean;
  header?: boolean;
  padded?: boolean;
  selectedUrl?: string | null;
  initialCharacterId?: string | null;
  initialMode?: StudioMode;
  initialMotion?: boolean;
  initialTalking?: boolean;
  onAddImage: (url: string) => void;
  onAddVideo: (url: string) => void;
  onClose?: () => void;
  onOpenText?: () => void;
}> = ({
  canvasWidth,
  canvasHeight,
  compact = false,
  header = true,
  padded = true,
  selectedUrl,
  initialCharacterId,
  initialMode,
  initialMotion = false,
  initialTalking = false,
  onAddImage,
  onAddVideo,
  onClose,
  onOpenText,
}) => {
  const { user } = useAuth();
  const { currentPlan, creditBalance, refresh } = usePlan();
  const plan = planSlug(currentPlan, true);
  const providers = useProviders();
  const [mode, setMode] = useState<StudioMode>(initialMotion || initialTalking ? 'video' : 'image');
  const [videoStyle, setVideoStyle] = useState<VideoStyle>(initialTalking ? 'talking' : initialMotion ? 'motion' : 'standard');
  const [orientation, setOrientation] = useState<CharacterOrientation>('image');
  const [keepSound, setKeepSound] = useState(true);
  const [motionReference, setMotionReference] = useState<MotionClip | null>(null);
  const [motionImage, setMotionImage] = useState<MotionStill | null>(null);
  const [motionUploading, setMotionUploading] = useState(false);
  const [talkingSource, setTalkingSource] = useState<TalkingSource>('script');
  const [talkingScript, setTalkingScript] = useState('');
  const [talkingVoice, setTalkingVoice] = useState(DEFAULT_STOCK_VOICE);
  const [talkingAudio, setTalkingAudio] = useState<TalkingClip | null>(null);
  const [talkingPortrait, setTalkingPortrait] = useState<TalkingStill | null>(null);
  const [talkingConsent, setTalkingConsent] = useState(false);
  const [talkingNote, setTalkingNote] = useState('');
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [aspect, setAspect] = useState<ComposerAspect>(() => composerAspect(canvasWidth, canvasHeight));
  const [settings, setSettings] = useState<VideoSettings>(initialVideoSettings);
  const [references, setReferences] = useState<StudioReference[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [bestNote, setBestNote] = useState(false);
  const [modeMenu, setModeMenu] = useState(false);
  const [addMenu, setAddMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [storageBlock, setStorageBlock] = useState<number | null>(null);
  const [results, setResults] = useState<ResultItem[]>([]);
  const [characterId, setCharacterId] = useState(initialCharacterId || '');
  const [characterTier, setCharacterTier] = useState<Tier>('good');
  const [ugcLook, setUgcLook] = useState<UgcLook | ''>('');
  const [productPath, setProductPath] = useState('');
  const [productName, setProductName] = useState('');
  const [productBusy, setProductBusy] = useState(false);
  const [characterBestNote, setCharacterBestNote] = useState(false);
  const [approvedFrame, setApprovedFrame] = useState<{ url: string; label: string } | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewBusy, setPreviewBusy] = useState(false);
  const savedCharacters = useCharacters(!!user);
  const photoRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  useEffect(() => {
    const next = fallbackTier(plan, settings.tier);
    if (next !== settings.tier) setSettings((current) => ({ ...current, tier: next }));
  }, [plan, settings.tier]);

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(DRAFT_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { prompt?: string; mode?: StudioMode };
        sessionStorage.removeItem(DRAFT_KEY);
        if (typeof saved.prompt === 'string') setPrompt(saved.prompt);
        if (!initialCharacterId && initialMode !== 'video' && (saved.mode === 'video' || saved.mode === 'image')) setMode(saved.mode);
      }
    } catch { /* a bad draft should not block the panel */ }
    if (initialCharacterId) setCharacterId(initialCharacterId);
    if (initialMotion || initialTalking || initialMode === 'video') setMode('video');
    else if (initialCharacterId) setMode('image');
    if (initialTalking) {
      setVideoStyle('talking');
      setSettings((current) => ({ ...current, tier: 'better' }));
    } else if (initialMotion) {
      setVideoStyle('motion');
      setSettings((current) => ({ ...current, tier: 'better' }));
    }
  }, [initialCharacterId, initialMode, initialMotion, initialTalking]);

  useEffect(() => {
    setApprovedFrame(null);
    setPreviewUrl('');
  }, [characterId]);

  const hold = referenceHold(references);
  const kind = attachmentKind(hold.photos.length, Boolean(hold.videoUrl));
  const settledTier = fallbackTier(plan, settings.tier);
  const legal = legalVideoSettings(plan, { ...settings, tier: settledTier }, kind === 'mixed' ? 'video' : kind);
  const selectedCharacter = (savedCharacters.data ?? []).find((item) => item.id === characterId) ?? null;
  const motionOn = mode === 'video' && videoStyle === 'motion';
  const talkingOn = mode === 'video' && videoStyle === 'talking';
  const motionQuality = motionTier(plan, settings.tier);
  const talkingQuality = talkingTier(plan, settings.tier);
  const characterVideo = mode === 'video' && !!selectedCharacter && !motionOn && !talkingOn;
  const savedFrames = useCharacterFrames(mode === 'video' && selectedCharacter ? selectedCharacter : null);
  const framePhotos = approvedFrame ? framesForVideo(approvedFrame.url, hold.photos) : [];
  const studioQuote = quoteStudio({
    plan,
    mode,
    aspect,
    settings,
    photoCount: characterVideo ? Math.max(framePhotos.length, 1) : hold.photos.length,
    hasVideo: characterVideo ? false : Boolean(hold.videoUrl),
  });
  const characterSize = pixelsFor(aspect);
  const stillQuote = selectedCharacter
    ? quoteCharacterImage({
      plan,
      tier: fallbackTier(plan, characterTier),
      references: true,
      width: characterSize.width,
      height: characterSize.height,
    })
    : null;
  const characterQuote = mode === 'image' ? stillQuote : null;
  const motionQuote = quoteMotionClip(plan, motionQuality, orientation, motionReference?.seconds ?? 0);
  const motionLengthNote = motionReference ? motionLengthMessage(plan, motionQuality, orientation, motionReference.seconds) : null;
  const talkingScriptNote = talkingOn && talkingSource === 'script' ? talkingScriptMessage(plan, talkingScript) : null;
  const talkingAudioNote = talkingOn && talkingSource === 'audio' && talkingAudio
    ? talkingLengthMessage(plan, talkingQuality, talkingAudio.seconds)
    : null;
  const talkingLengthNote = talkingScriptNote || talkingAudioNote;
  const talkingQuote = quoteTalking(
    plan,
    talkingQuality,
    talkingSource === 'audio' ? (talkingAudio?.seconds ?? 0) : 0,
    talkingSource === 'script' ? talkingScript : '',
  );
  const quote = talkingOn ? talkingQuote : motionOn ? motionQuote : (characterQuote ?? studioQuote);
  const falReady = providers.data?.known ? providers.data.raw.fal === true : null;
  const meter = creditMeter(creditBalance);
  const credits = talkingOn
    ? (talkingQuote.ok && !talkingLengthNote ? talkingQuote.credits : null)
    : motionOn
      ? (motionQuote.ok && !motionLengthNote ? motionQuote.credits : null)
      : quoteCredits(quote);
  const overBudget = credits != null && meter !== null && !creditsFit(credits, meter.remainingMonth, meter.remainingDay);
  const dailyLine = meter ? dailyCreditsText(meter.remainingDay, meter.dailyCap) : '';
  const shortfall = overBudget && meter
    ? creditShortfallText({ remainingMonth: meter.remainingMonth, remainingDay: meter.remainingDay, dailyCap: meter.dailyCap })
    : '';
  const hasReference = characterVideo
    ? Boolean(approvedFrame?.url.startsWith('http'))
    : hold.photos.length > 0 || Boolean(hold.videoUrl);
  const stillCredits = stillQuote?.ok ? stillQuote.credits : null;
  const stillOver = stillCredits != null && meter !== null && !creditsFit(stillCredits, meter.remainingMonth, meter.remainingDay);
  const ready = talkingOn
    ? canSendTalking({
      plan,
      busy: busy || previewBusy,
      uploading: hold.uploading || productBusy || motionUploading,
      hasPortrait: !!selectedCharacter || !!talkingPortrait,
      consentOk: !!selectedCharacter || talkingConsent,
      quoteOk: talkingQuote.ok,
      lengthOk: !talkingLengthNote,
      falReady,
      overBudget,
    })
    : motionOn
    ? canSendMotion({
      plan,
      busy: busy || previewBusy,
      uploading: hold.uploading || productBusy || motionUploading,
      hasCharacter: !!selectedCharacter,
      hasImage: !!motionImage,
      hasVideo: !!motionReference,
      quoteOk: motionQuote.ok,
      lengthOk: !motionLengthNote,
      falReady,
      overBudget,
    })
    : canSendStudio({
      mode,
      prompt,
      busy: busy || previewBusy,
      uploading: hold.uploading || productBusy,
      hasReference,
      quoteOk: quote.ok,
      falReady,
      overBudget,
    });
  const meterText = creditsMeterText({
    used: meter?.used ?? null,
    allowance: meter?.allowance ?? null,
    uses: credits,
  });
  const planMessage = motionOn && plan === 'free'
    ? MESSAGES.motionPlan
    : talkingOn && plan === 'free'
      ? MESSAGES.talkingPlan
      : '';
  const referenceNeeded = talkingOn
    ? (!selectedCharacter && !talkingPortrait
      ? 'Add a character or a portrait.'
      : !selectedCharacter && !talkingConsent
        ? 'Confirm you can use this portrait.'
        : talkingSource === 'script' && !talkingScript.trim()
          ? 'Write a script for the person to say.'
          : talkingSource === 'audio' && !talkingAudio
            ? 'Upload the audio they should speak.'
            : '')
    : motionOn
      ? (!motionReference
        ? 'Add a reference video.'
        : !selectedCharacter && !motionImage
          ? 'Add a character or a still of the person.'
          : '')
      : mode === 'video' && !hasReference
        ? (characterVideo ? 'Choose an approved frame first.' : 'Add a photo or video first.')
        : '';
  const blockReason = dockBlockReason({
    busy: busy || previewBusy,
    uploading: hold.uploading || productBusy || motionUploading,
    unavailable: falReady === false,
    unavailableMessage: MESSAGES.notConfigured,
    overBudget,
    prompt,
    promptRequired: !motionOn && !talkingOn,
    referenceNeeded,
    lengthMessage: talkingLengthNote || motionLengthNote || '',
    planMessage,
    quoteOk: quote.ok,
    quoteMessage: quoteMessageOf(quote, false),
  });
  const generateHint = ready ? '' : (blockReason || 'Finish the required steps to generate.');
  const showVideoHint = mode === 'video' && !motionOn && !talkingOn && !hasReference && !hold.uploading && !selectedCharacter;
  const quoteMessage = motionOn || talkingOn ? '' : quoteMessageOf(quote, showVideoHint);

  const resolutions = useMemo(() => resolutionChoices(plan, legal.tier), [plan, legal.tier]);

  const switchMode = (next: StudioMode) => {
    setMode(next);
    setModeMenu(false);
    setAddMenu(false);
    setError('');
  };

  const applyChip = (id: string) => {
    const chip = chipsFor(mode).find((item) => item.id === id);
    if (!chip) return;
    setMode(chip.mode);
    setPrompt(chip.prompt);
    setError('');
  };

  const pickTier = (tier: Tier) => {
    if (tier === 'best' && bestTierLocked(plan)) {
      setBestNote(true);
      return;
    }
    setBestNote(false);
    setSettings((current) => ({ ...current, tier, resolution: tier === 'best' ? '720p' : current.resolution }));
  };

  const takeMotionVideo = async (file: File) => {
    if (!user?.id) {
      toast({ title: 'Sign in to add a file', variant: 'destructive' });
      return;
    }
    const typeProblem = checkFile(file, 'video');
    const sizeProblem = motionSizeProblem(file.size, file.name);
    if (typeProblem || sizeProblem) {
      setError(typeProblem || sizeProblem || '');
      return;
    }
    let raw = 0;
    try {
      raw = await readVideoDuration(file);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not read the video length.');
      return;
    }
    const length = motionLengthMessage(plan, motionQuality, orientation, raw);
    const seconds = roundMotionSeconds(raw);
    if (length || seconds == null) {
      setError(length || MESSAGES.motionShort);
      return;
    }
    setMotionUploading(true);
    setError('');
    try {
      const attached = await uploadAttachment(user.id, file, 'video', plan);
      if (!mounted.current) return;
      setMotionReference({ name: file.name, url: attached.url, path: attached.path, seconds });
    } catch (failure) {
      if (!mounted.current) return;
      setError(failure instanceof Error ? failure.message : 'Try again.');
    } finally {
      if (mounted.current) setMotionUploading(false);
    }
  };

  const takeTalkingAudio = async (file: File) => {
    if (!user?.id) {
      toast({ title: 'Sign in to add a file', variant: 'destructive' });
      return;
    }
    const problem = talkingAudioFileProblem(file);
    if (problem) {
      setError(problem);
      return;
    }
    let raw = 0;
    try {
      raw = await readAudioDuration(file);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not read the audio length.');
      return;
    }
    const length = talkingLengthMessage(plan, talkingQuality, raw);
    const seconds = roundMotionSeconds(raw);
    if (length || seconds == null) {
      setError(length || 'Could not read the audio length.');
      return;
    }
    setMotionUploading(true);
    setError('');
    try {
      const attached = await uploadAttachment(user.id, file, 'audio', plan);
      if (!mounted.current) return;
      setTalkingAudio({ name: file.name, url: attached.url, path: attached.path, seconds, bytes: file.size });
    } catch (failure) {
      if (!mounted.current) return;
      setError(failure instanceof Error ? failure.message : 'Try again.');
    } finally {
      if (mounted.current) setMotionUploading(false);
    }
  };

  const takeTalkingPortrait = async (file: File) => {
    if (!user?.id) return;
    const problem = checkFile(file, 'image');
    if (problem) {
      setError(problem);
      return;
    }
    setMotionUploading(true);
    setError('');
    try {
      const attached = await uploadAttachment(user.id, file, 'image', plan);
      if (!mounted.current) return;
      setCharacterId('');
      setTalkingPortrait({ name: file.name, url: attached.url, path: attached.path });
    } catch (failure) {
      if (!mounted.current) return;
      setError(failure instanceof Error ? failure.message : 'Try again.');
    } finally {
      if (mounted.current) setMotionUploading(false);
    }
  };

  const takeMotionImage = async (file: File) => {
    if (!user?.id) return;
    const problem = checkFile(file, 'image');
    if (problem) {
      setError(problem);
      return;
    }
    setMotionUploading(true);
    setError('');
    try {
      const attached = await uploadAttachment(user.id, file, 'image', plan);
      if (!mounted.current) return;
      setMotionImage({ name: file.name, url: attached.url, path: attached.path });
    } catch (failure) {
      if (!mounted.current) return;
      setError(failure instanceof Error ? failure.message : 'Try again.');
    } finally {
      if (mounted.current) setMotionUploading(false);
    }
  };

  const useLibraryAsset = (asset: MediaAsset) => {
    const decision = planLibraryUse({
      asset,
      mode: 'video',
      characterSelected: !!selectedCharacter,
      hasApprovedFrame: false,
      photoCount: 0,
      attachedUrls: [motionReference?.url, motionImage?.url].filter((url): url is string => !!url),
      copyMotion: true,
    });
    if (!decision.ok) {
      toast({ title: decision.title, description: decision.description, variant: 'destructive' });
      return false;
    }
    const effect = decision.effect;
    if (effect.kind === 'reference-video') {
      const known = secondsFromLibraryAsset(asset);
      const sizeProblem = motionSizeProblem(asset.file_size ?? 0, effect.name);
      const seconds = known == null ? null : roundMotionSeconds(known);
      const length = known == null ? 'Could not read the video length.' : motionLengthMessage(plan, motionQuality, orientation, known);
      if (sizeProblem || length || seconds == null) {
        toast({ title: sizeProblem || length || MESSAGES.motionShort, description: effect.name, variant: 'destructive' });
        return false;
      }
      setMotionReference({ name: effect.name, url: effect.url, path: effect.path, seconds });
    } else if (effect.kind === 'character-image') {
      setMotionImage({ name: effect.name, url: effect.url, path: effect.path });
    } else {
      return false;
    }
    toast({ title: decision.title, description: decision.description });
    return true;
  };

  const addFiles = async (kind: 'image' | 'video', picked: File[]) => {
    setAddMenu(false);
    if (!user?.id) {
      toast({ title: 'Sign in to add a file', variant: 'destructive' });
      return;
    }
    for (const file of picked) {
      const problem = checkFile(file, kind);
      if (problem) {
        setError(problem);
        toast({ title: file.name, description: problem, variant: 'destructive' });
        continue;
      }
      setError('');
      const id = randomUUID();
      const previewUrl = URL.createObjectURL(file);
      const incoming: StudioReference = { id, kind, name: file.name, previewUrl, url: '' };
      let rejected = '';
      setReferences((current) => {
        const next = withReference(current, incoming);
        rejected = next.error;
        return next.error ? current : next.items;
      });
      if (rejected) {
        URL.revokeObjectURL(previewUrl);
        toast({ title: rejected, variant: 'destructive' });
        continue;
      }
      try {
        const attached = await uploadAttachment(user.id, file, kind, plan);
        if (!mounted.current) return;
        setReferences((current) => current.map((item) => (item.id === id ? { ...item, url: attached.url } : item)));
      } catch (failure) {
        if (!mounted.current) return;
        setReferences((current) => current.filter((item) => item.id !== id));
        const message = failure instanceof Error && failure.message ? failure.message : 'Try again.';
        if (isStorageFullMessage(message)) {
          setStorageBlock(0);
          setError('');
        } else {
          setError(message);
          toast({
            title: `${file.name} was not uploaded`,
            description: message,
            variant: 'destructive',
          });
        }
      }
    }
  };

  const addProduct = async (file: File | null) => {
    if (!file || !user) return;
    const problem = checkFile(file, 'image');
    if (problem) {
      setError(problem);
      return;
    }
    setProductBusy(true);
    setError('');
    try {
      const attached = await uploadAttachment(user.id, file, 'image', plan);
      if (!mounted.current) return;
      setProductPath(attached.path);
      setProductName(attached.name);
    } catch (failure) {
      if (mounted.current) setError(failure instanceof Error ? failure.message : 'The product photo was not uploaded.');
    } finally {
      if (mounted.current) setProductBusy(false);
    }
  };

  const useSelected = () => {
    setAddMenu(false);
    const url = selectedUrl || '';
    if (!url.startsWith('http')) {
      toast({ title: 'Select a photo or video on the canvas first', variant: 'destructive' });
      return;
    }
    const kind = /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url) ? 'video' : 'image';
    const incoming: StudioReference = { id: randomUUID(), kind, name: 'Canvas', previewUrl: url, url };
    setReferences((current) => {
      const next = withReference(current, incoming);
      if (next.error) toast({ title: next.error, variant: 'destructive' });
      return next.items;
    });
  };

  const removeReference = (id: string) => {
    setReferences((current) => {
      const item = current.find((entry) => entry.id === id);
      if (item?.previewUrl.startsWith('blob:')) URL.revokeObjectURL(item.previewUrl);
      return current.filter((entry) => entry.id !== id);
    });
  };

  const create = async () => {
    if (!ready) return;
    if (falReady === false) {
      setError(MESSAGES.notConfigured);
      return;
    }
    setBusy(true);
    setError('');
    setStorageBlock(null);
    setStatus('Creating…');
    const scope = mode === 'image'
      ? `editor-image:${prompt.slice(0, 40)}:1`
      : `editor-video:${prompt.slice(0, 40)}`;
    const attempt = generationAttempt(scope);
    try {
      if (mode === 'image') {
        const characterScope = selectedCharacter ? `editor-character:${selectedCharacter.id}` : scope;
        const characterAttempt = selectedCharacter ? generationAttempt(characterScope) : attempt;
        const imageBody = selectedCharacter
          ? characterStillRequest({
            characterId: selectedCharacter.id,
            prompt,
            tier: fallbackTier(plan, characterTier),
            width: characterSize.width,
            height: characterSize.height,
            productImagePath: productPath,
            ugcLook: ugcLook || null,
          })
          : studioImageBody(prompt, aspect);
        const { data, error: imageError, pending } = await invokeGeneration(selectedCharacter ? 'generate-character' : 'generate-ad-image', resumeBody(characterScope, {
          ...imageBody,
          idempotencyKey: characterAttempt.idempotencyKey,
          scopeKey: characterAttempt.scopeKey,
        }), keepWatching(characterScope, () => mounted.current, () => setStatus('Still rendering…')));
        if (pending) {
          setStatus('Still rendering…');
          return;
        }
        generationDone(characterScope);
        if (isStorageFullPayload(data) || (imageError && isStorageFullMessage(imageError))) {
          setStorageBlock(creditsReturnedOf(data));
          setError('');
          setStatus('');
          return;
        }
        const urls = selectedCharacter ? characterPreviewUrls(data) : (Array.isArray(data?.images) ? data.images.filter((url): url is string => typeof url === 'string') : typeof data?.imageUrl === 'string' ? [data.imageUrl] : []);
        if (imageError || urls.length === 0) throw new Error(imageError || (typeof data?.error === 'string' ? data.error : 'No image was returned.'));
        setResults((current) => [
          ...urls.filter((url) => typeof url === 'string').map((url) => ({ id: randomUUID(), kind: 'image' as const, url, prompt })),
          ...current,
        ]);
        setSettingsOpen(false);
      } else if (talkingOn) {
        const videoScope = `editor-talking:${selectedCharacter?.id ?? 'portrait'}:${talkingSource}`;
        const videoAttempt = generationAttempt(videoScope);
        const { data, error: videoError, pending } = await invokeGeneration('generate-ad-video', resumeBody(videoScope, {
          ...talkingVideoRequest({
            tier: talkingQuality,
            note: talkingNote,
            characterId: selectedCharacter?.id,
            image: selectedCharacter ? null : talkingPortrait,
            portraitConsent: !!selectedCharacter || talkingConsent,
            source: talkingSource,
            script: talkingScript,
            voiceId: talkingVoice,
            audio: talkingAudio,
          }),
          idempotencyKey: videoAttempt.idempotencyKey,
          scopeKey: videoAttempt.scopeKey,
        }), keepWatching(videoScope, () => mounted.current, () => setStatus('Still rendering…')));
        if (pending) {
          setStatus('Still rendering…');
          return;
        }
        generationDone(videoScope);
        if (isStorageFullPayload(data) || (videoError && isStorageFullMessage(videoError))) {
          setStorageBlock(creditsReturnedOf(data));
          setError('');
          setStatus('');
          return;
        }
        if (videoError) throw new Error(videoError);
        if (typeof data?.videoUrl !== 'string') throw new Error(typeof data?.error === 'string' ? data.error : 'No video was returned.');
        setResults((current) => [{ id: randomUUID(), kind: 'video', url: data.videoUrl as string, prompt: talkingNote || talkingScript }, ...current]);
        setSettingsOpen(false);
      } else if (motionOn && motionReference) {
        const videoScope = `editor-motion:${selectedCharacter?.id ?? 'clip'}:${motionReference.seconds}`;
        const videoAttempt = generationAttempt(videoScope);
        const { data, error: videoError, pending } = await invokeGeneration('generate-ad-video', resumeBody(videoScope, {
          ...motionVideoRequest({
            prompt,
            tier: motionQuality,
            orientation,
            seconds: motionReference.seconds,
            keepSound,
            characterId: selectedCharacter?.id,
            image: motionImage,
            video: motionReference,
          }),
          idempotencyKey: videoAttempt.idempotencyKey,
          scopeKey: videoAttempt.scopeKey,
        }), keepWatching(videoScope, () => mounted.current, () => setStatus('Still rendering…')));
        if (pending) {
          setStatus('Still rendering…');
          return;
        }
        generationDone(videoScope);
        if (isStorageFullPayload(data) || (videoError && isStorageFullMessage(videoError))) {
          setStorageBlock(creditsReturnedOf(data));
          setError('');
          setStatus('');
          return;
        }
        if (videoError) throw new Error(videoError);
        if (typeof data?.videoUrl !== 'string') throw new Error(typeof data?.error === 'string' ? data.error : 'No video was returned.');
        setResults((current) => [{ id: randomUUID(), kind: 'video', url: data.videoUrl as string, prompt }, ...current]);
        setSettingsOpen(false);
      } else {
        const videoScope = selectedCharacter ? `editor-video:${selectedCharacter.id}:${prompt.slice(0, 40)}` : scope;
        const videoAttempt = selectedCharacter ? generationAttempt(videoScope) : attempt;
        const photos = selectedCharacter && approvedFrame ? framesForVideo(approvedFrame.url, hold.photos) : hold.photos;
        const { data, error: videoError, pending } = await invokeGeneration('generate-ad-video', resumeBody(videoScope, withCharacterId({
          ...studioVideoBody({
            prompt,
            aspect,
            settings: legal,
            photos,
            videoUrl: selectedCharacter ? '' : hold.videoUrl,
          }),
          idempotencyKey: videoAttempt.idempotencyKey,
          scopeKey: videoAttempt.scopeKey,
        }, selectedCharacter?.id)), keepWatching(videoScope, () => mounted.current, () => setStatus('Still rendering…')));
        if (pending) {
          setStatus('Still rendering…');
          return;
        }
        generationDone(videoScope);
        if (isStorageFullPayload(data) || (videoError && isStorageFullMessage(videoError))) {
          setStorageBlock(creditsReturnedOf(data));
          setError('');
          setStatus('');
          return;
        }
        if (videoError) throw new Error(videoError);
        if (typeof data?.videoUrl !== 'string') throw new Error(typeof data?.error === 'string' ? data.error : 'No video was returned.');
        setResults((current) => [{ id: randomUUID(), kind: 'video', url: data.videoUrl as string, prompt }, ...current]);
        setSettingsOpen(false);
      }
      refresh();
      setStatus('');
    } catch (failure) {
      setStatus('');
      const message = failure instanceof Error ? failure.message : 'Create failed.';
      const shown = message === 'Failed to fetch' ? 'Create failed.' : message;
      refresh();
      if (isStorageFullMessage(shown)) {
        setStorageBlock(0);
        setError('');
      } else {
        if (shouldRefreshCredits(null, shown)) refresh();
        setError(shown);
      }
    } finally {
      setBusy(false);
    }
  };

  const generatePreview = async () => {
    if (!selectedCharacter || previewBusy || busy || !prompt.trim() || !stillQuote?.ok) return;
    const scopeKey = `editor-video-preview:${selectedCharacter.id}`;
    const attempt = generationAttempt(scopeKey);
    setPreviewBusy(true);
    setError('');
    setStorageBlock(null);
    setStatus('Creating preview…');
    try {
      const { data, error: previewError, pending } = await invokeGeneration('generate-character', resumeBody(scopeKey, {
        ...characterStillRequest({
          characterId: selectedCharacter.id,
          prompt,
          tier: fallbackTier(plan, characterTier),
          width: characterSize.width,
          height: characterSize.height,
          productImagePath: productPath,
          ugcLook: ugcLook || null,
        }),
        idempotencyKey: attempt.idempotencyKey,
        scopeKey: attempt.scopeKey,
      }), keepWatching(scopeKey, () => mounted.current, () => setStatus('Still rendering…')));
      if (pending) {
        setStatus('Still rendering…');
        return;
      }
      generationDone(scopeKey);
      if (isStorageFullPayload(data) || (previewError && isStorageFullMessage(previewError))) {
        setStorageBlock(creditsReturnedOf(data));
        setError('');
        setStatus('');
        return;
      }
      const urls = characterPreviewUrls(data);
      if (previewError || !urls[0]) throw new Error(previewError || 'No image was returned.');
      setPreviewUrl(urls[0]);
      refresh();
      setStatus('');
    } catch (failure) {
      generationDone(scopeKey);
      setStatus('');
      setError(failure instanceof Error ? failure.message : 'Create failed.');
    } finally {
      setPreviewBusy(false);
    }
  };

  const visibleRefs = mode === 'video' ? references : [];

  return (
    <div
      data-testid="ai-studio-dock"
      className={cn('flex h-full min-h-0 w-full flex-col bg-[#151822] text-[#f4f4f4]', padded && 'p-3')}
    >
      {header && (
        <div className="mb-3 flex shrink-0 items-center justify-between">
          <h2 className="text-sm font-semibold tracking-tight">AI Studio</h2>
          {onClose && (
            <button type="button" onClick={onClose} className="grid h-7 w-7 place-items-center rounded-lg text-[#a5aab5] hover:bg-white/10 hover:text-white" aria-label="Close AI Studio">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div data-testid="studio-artwork-hint" className="mb-3 flex shrink-0 items-center gap-2 rounded-lg border border-white/10 bg-black/25 px-2.5 py-2">
          <p className="min-w-0 flex-1 text-[11px] leading-snug text-[#b7bac4]">{STUDIO_ARTWORK_HINT}</p>
          {onOpenText && (
            <button
              type="button"
              data-testid="studio-open-text"
              onClick={onOpenText}
              className="shrink-0 rounded-md px-2 py-1 text-[11px] font-semibold text-[#C8BEFF] hover:bg-white/10"
            >
              {STUDIO_TEXT_ACTION}
            </button>
          )}
        </div>
        <div className="mb-3 flex shrink-0 flex-col items-start gap-2">
          {!motionOn && !talkingOn && chipsFor(mode).map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => applyChip(chip.id)}
              className="inline-flex h-8 items-center rounded-full border border-[#323644] bg-[#1d1f2a] px-3.5 text-[12.5px] font-medium text-[#e8e9ee] shadow-[0_1px_0_rgba(255,255,255,0.03)] hover:border-[#4a4e60]"
            >
              {chip.label}
            </button>
          ))}
        </div>

        <div className="shrink-0 rounded-[18px] border border-[#3A3A3A] bg-[#1A1A1A] p-3 shadow-[0_8px_24px_rgba(0,0,0,0.18)]">
          {visibleRefs.length > 0 && (
            <div className="mb-2.5 flex gap-2">
              {visibleRefs.map((item) => (
                <div key={item.id} data-testid="studio-reference" className="relative h-14 w-14 shrink-0 overflow-hidden rounded-[10px] bg-[#2D2D2D]">
                  {item.kind === 'image' ? (
                    <img src={item.previewUrl || item.url} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <span className="grid h-full w-full place-items-center text-[#C8BEFF]"><Video className="h-4 w-4" /></span>
                  )}
                  {item.url ? null : <span className="absolute inset-0 grid place-items-center bg-black/40"><Loader2 className="h-3.5 w-3.5 animate-spin text-white" /></span>}
                  <button
                    type="button"
                    aria-label={`Remove ${item.name}`}
                    onClick={() => removeReference(item.id)}
                    className="absolute right-1 top-1 grid h-4 w-4 place-items-center rounded-full bg-black/70 text-white"
                  >
                    <X className="h-2.5 w-2.5" strokeWidth={2.6} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {!((motionOn || talkingOn) && plan === 'free') && <CharacterControls
            characters={(savedCharacters.data ?? []).map((item) => ({
              id: item.id,
              name: item.name,
              kind: item.kind,
              brandLabel: item.brandLabel,
            }))}
            characterId={selectedCharacter ? characterId : ''}
            onCharacterId={setCharacterId}
            plan={plan}
            tier={fallbackTier(plan, characterTier)}
            onTier={setCharacterTier}
            look={ugcLook}
            onLook={setUgcLook}
            productName={productName}
            onProductFile={(file) => void addProduct(file)}
            onClearProduct={() => { setProductPath(''); setProductName(''); }}
            credits={mode === 'image' && characterQuote && characterQuote.ok ? characterQuote.credits : null}
            creditsText={characterVideo ? previewCreditsLabel(stillCredits) : null}
            tierLabel={characterVideo ? 'Preview quality' : undefined}
            showBestNote={characterBestNote}
            onBestNote={setCharacterBestNote}
            pickerOnly={motionOn || talkingOn}
          />}

          {mode === 'video' && (
            <VideoStyleToggle
              value={videoStyle}
              onChange={(next) => {
                setVideoStyle(next);
                setError('');
                if (next === 'motion') setSettings((current) => ({ ...current, tier: motionTier(plan, current.tier) }));
                if (next === 'talking') setSettings((current) => ({ ...current, tier: talkingTier(plan, current.tier) }));
              }}
            />
          )}

          {talkingOn && (
            <TalkingPanel
              plan={plan}
              tier={talkingQuality}
              onTier={(next) => setSettings((current) => ({ ...current, tier: next }))}
              source={talkingSource}
              onSource={setTalkingSource}
              script={talkingScript}
              onScript={setTalkingScript}
              voiceId={talkingVoice}
              onVoice={setTalkingVoice}
              audio={talkingAudio}
              onPickAudio={(file) => void takeTalkingAudio(file)}
              onClearAudio={() => setTalkingAudio(null)}
              note={talkingNote}
              onNote={setTalkingNote}
              characterName={selectedCharacter?.name ?? ''}
              still={talkingPortrait}
              onPickPortrait={(file) => void takeTalkingPortrait(file)}
              onClearPortrait={() => setTalkingPortrait(null)}
              consent={talkingConsent}
              onConsent={setTalkingConsent}
              lengthMessage={talkingLengthNote}
              showBestNote={bestNote}
              onBestNote={setBestNote}
            />
          )}

          {motionOn && (
            <CopyMotionPanel
              plan={plan}
              tier={motionQuality}
              onTier={(next) => setSettings((current) => ({ ...current, tier: next }))}
              orientation={orientation}
              onOrientation={setOrientation}
              keepSound={keepSound}
              onKeepSound={setKeepSound}
              reference={motionReference}
              still={motionImage}
              onPickVideo={(file) => void takeMotionVideo(file)}
              onClearVideo={() => setMotionReference(null)}
              onPickImage={(file) => void takeMotionImage(file)}
              onClearImage={() => setMotionImage(null)}
              onOpenLibrary={() => setLibraryOpen(true)}
              lengthMessage={motionLengthNote}
              showBestNote={bestNote}
              onBestNote={setBestNote}
            />
          )}

          {!(motionOn && plan === 'free') && !talkingOn && (
            <textarea
              aria-label="Prompt"
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              rows={compact ? 2 : 3}
              placeholder={motionOn ? 'Optional. Describe a scene or product change.' : mode === 'video' ? 'Describe the motion in the artwork.' : 'Describe the artwork. Not the headline or CTA.'}
              className="mb-2.5 min-h-[64px] w-full resize-none bg-transparent text-[13.5px] leading-snug text-[#f0f0f2] outline-none placeholder:text-[#888888]"
            />
          )}

          <div className="flex items-center gap-2">
            {mode === 'video' && !motionOn && !talkingOn && (
              <div className="relative">
                <button
                  type="button"
                  aria-label="Add a photo or video"
                  aria-expanded={addMenu}
                  onClick={() => { setAddMenu((open) => !open); setModeMenu(false); }}
                  className="grid h-8 w-8 place-items-center rounded-full text-[#E4E4E7] hover:bg-white/10"
                >
                  <Plus className="h-[18px] w-[18px]" strokeWidth={2.2} />
                </button>
                {addMenu && (
                  <div role="menu" className="absolute bottom-10 left-0 z-20 w-52 rounded-xl border border-[#333] bg-[#1A1A1A] p-1 text-left shadow-xl">
                    <MenuRow label="Add a photo" onClick={() => photoRef.current?.click()} />
                    {!characterVideo && <MenuRow label="Add a video" onClick={() => videoRef.current?.click()} />}
                    <MenuRow label="Use selected on canvas" onClick={useSelected} />
                  </div>
                )}
              </div>
            )}

            <div className="relative">
              <button
                type="button"
                aria-label="Generation mode"
                aria-haspopup="menu"
                aria-expanded={modeMenu}
                onClick={() => { setModeMenu((open) => !open); setAddMenu(false); }}
                className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg bg-[#2D2D2D] pl-2 pr-2.5 text-xs font-semibold text-[#ECECEC]"
              >
                {mode === 'video' ? <Video className="h-3.5 w-3.5 text-[#C8BEFF]" /> : <ImageIcon className="h-3.5 w-3.5 text-[#C8BEFF]" />}
                {mode === 'video' ? 'Video' : 'Image'}
              </button>
              {modeMenu && (
                <div role="menu" className="absolute bottom-9 left-0 z-20 w-36 rounded-xl border border-[#333] bg-[#1A1A1A] p-1 shadow-xl">
                  <MenuRow label="Image" selected={mode === 'image'} onClick={() => switchMode('image')} />
                  <MenuRow label="Video" selected={mode === 'video'} onClick={() => switchMode('video')} />
                </div>
              )}
            </div>

            <span className="flex-1" />

            <button
              type="button"
              aria-label="Generation settings"
              aria-pressed={settingsOpen}
              data-testid="studio-settings"
              onClick={() => setSettingsOpen((open) => !open)}
              className={cn(
                'grid h-8 w-8 place-items-center rounded-full text-[#C8C8CC] hover:bg-white/10',
                settingsOpen && 'bg-[rgba(110,86,245,0.18)] text-[#C8BEFF]',
              )}
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Send"
              title={generateHint || 'Send'}
              disabled={!ready}
              onClick={() => void create()}
              className={cn(
                'grid h-8 w-8 place-items-center rounded-full',
                ready ? 'bg-[#6E56F5] text-white' : 'bg-[#2A2A2A] text-[#5a5a5a]',
              )}
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowUp className="h-4 w-4" strokeWidth={2.4} />}
            </button>
          </div>
        </div>

        {characterVideo && !motionOn && !talkingOn && (
          <CharacterVideoSteps
            frames={savedFrames}
            previewUrl={previewUrl}
            approvedUrl={approvedFrame?.url ?? ''}
            stillCredits={stillCredits}
            previewBusy={previewBusy}
            previewDisabled={!prompt.trim() || busy || previewBusy || !stillQuote?.ok || stillOver}
            onUseFrame={(frame) => setApprovedFrame({ url: frame.url, label: frame.label })}
            onGeneratePreview={() => void generatePreview()}
          />
        )}

        {showVideoHint && <p data-testid="studio-video-hint" className="mt-2.5 shrink-0 px-0.5 text-xs leading-snug text-[#a5aab5]">{VIDEO_HINT}</p>}
        {quoteMessage && <p className="mt-2.5 shrink-0 px-0.5 text-xs leading-snug text-[#a5aab5]">{quoteMessage}</p>}
        {hold.uploading && <p className="mt-2.5 shrink-0 px-0.5 text-xs text-[#C8BEFF]">Uploading…</p>}

        {settingsOpen && (
          <div data-testid="studio-settings-sheet" className="mt-2.5 shrink-0 rounded-2xl border border-[#333] bg-[#1A1A1A] px-3 py-3.5">
            {mode === 'video' && !motionOn && !talkingOn && (
              <>
                <p className="mb-2 px-0.5 text-[11px] font-semibold text-[#AAAAAA]">Quality</p>
                <div className="mb-0.5 grid grid-cols-3 gap-2">
                  {QUALITY_TIERS.map((tier) => {
                    const locked = tier === 'best' && bestTierLocked(plan);
                    const on = !locked && legal.tier === tier;
                    return (
                      <button
                        key={tier}
                        type="button"
                        aria-pressed={on}
                        aria-disabled={locked || undefined}
                        onClick={() => pickTier(tier)}
                        className={cn(
                          'relative min-h-[86px] rounded-xl border border-transparent bg-[#242424] px-2 pb-2 pt-2.5 text-left',
                          on && 'border-[#6E56F5] bg-[rgba(110,86,245,0.14)]',
                        )}
                      >
                        {locked && (
                          <span className="absolute right-1.5 top-1.5">
                            <ProBadge />
                          </span>
                        )}
                        <span className={cn(locked && 'opacity-45')}>
                          <span className={cn('mb-2 grid h-7 w-7 place-items-center rounded-lg text-white', tierGradient(tier))}>
                            <Sparkles className="h-3.5 w-3.5" />
                          </span>
                          <span className="block text-[13px] font-semibold text-[#f4f4f4]">{QUALITY_COPY[tier].title}</span>
                          <span className="mt-0.5 block text-[10.5px] leading-tight text-[#9a9aa3]">{QUALITY_COPY[tier].detail}</span>
                        </span>
                      </button>
                    );
                  })}
                  {bestNote && bestTierLocked(plan) && <BestLockNote />}
                </div>
                <SheetLabel>Duration</SheetLabel>
                <div className="flex flex-wrap gap-1.5">
                  {COMPOSER_DURATIONS.map((seconds) => {
                    const allowed = durationAvailable(plan, legal.tier, kind === 'mixed' ? 'video' : kind, seconds);
                    return (
                      <ChoiceChip
                        key={seconds}
                        on={legal.duration === seconds}
                        disabled={!allowed}
                        onClick={() => setSettings((current) => ({ ...current, duration: seconds }))}
                      >
                        {seconds}s
                      </ChoiceChip>
                    );
                  })}
                </div>
              </>
            )}

            <SheetLabel first={mode === 'image'}>Aspect ratio</SheetLabel>
            <div className="flex flex-wrap gap-1.5">
              {COMPOSER_ASPECTS.map((value) => (
                <ChoiceChip key={value} on={aspect === value} onClick={() => setAspect(value)}>
                  <AspectMark ratio={value} />
                  {value}
                </ChoiceChip>
              ))}
            </div>

            {mode === 'video' && !motionOn && !talkingOn && (
              <>
                <SheetLabel>Resolution</SheetLabel>
                <div className="flex flex-wrap gap-1.5">
                  {resolutions.map((value) => (
                    <ChoiceChip
                      key={value}
                      on={legal.resolution === value}
                      onClick={() => setSettings((current) => ({ ...current, resolution: value as Resolution }))}
                    >
                      {value}
                    </ChoiceChip>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {!settingsOpen && (
          <div className="min-h-0 flex-1 pt-3.5">
            <h3 className="mb-2 text-xs font-semibold text-white">Created in this session</h3>
            {results.length === 0 ? (
              <p className="rounded-[10px] border border-dashed border-[#555] px-3 py-3.5 text-xs leading-snug text-[#AAAAAA]">
                {sessionEmptyCopy(mode, hasReference)}
              </p>
            ) : (
              <div className="space-y-2">
                {results.map((result) => (
                  <div key={result.id} className="rounded-[10px] border border-[#3D3D3D] bg-[#1A1A1A] p-2">
                    <SessionThumb className="mb-2 aspect-video w-full rounded-md p-1.5">
                      {result.kind === 'image' ? (
                        <img src={result.url} alt="" className="h-full w-full object-contain" />
                      ) : (
                        <video src={result.url} className="h-full w-full object-contain" controls />
                      )}
                    </SessionThumb>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => result.kind === 'video' ? onAddVideo(result.url) : onAddImage(result.url)}
                        className="h-8 flex-1 rounded-md bg-[#3D3D3D] text-[11px] font-semibold text-white"
                      >
                        {result.kind === 'video' ? 'Add to timeline' : 'Add to canvas'}
                      </button>
                      <a href={result.url} download target="_blank" rel="noreferrer" className="grid h-8 w-8 place-items-center rounded-md bg-[#3D3D3D] text-white" aria-label="Download">
                        <Download className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="mt-auto shrink-0 pt-3">
        <button
          type="button"
          data-testid="studio-create"
          onClick={() => void create()}
          disabled={!ready}
          title={generateHint || undefined}
          aria-describedby={generateHint ? 'studio-generate-hint' : undefined}
          className={cn(
            'flex h-11 w-full items-center justify-center gap-2 rounded-xl text-[13px] font-semibold',
            ready ? 'bg-[#6E56F5] text-white hover:bg-[#5E48E6]' : 'bg-[#2D2D2D] text-[#9A9A9A]',
          )}
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {generateLabel(credits, busy)}
        </button>
        {generateHint && (
          <p id="studio-generate-hint" data-testid="studio-generate-hint" className="mt-2 text-[11px] leading-snug text-[#c4c6cc]">
            {generateHint}
          </p>
        )}

        {meter && (
          <div
            className="mt-2.5 h-1 overflow-hidden rounded-full bg-[#2A2A2A]"
            role="meter"
            aria-label="Credits used"
            aria-valuemin={0}
            aria-valuemax={meter.allowance}
            aria-valuenow={Math.min(meter.used, meter.allowance)}
            data-testid="studio-credit-meter"
            data-state={overBudget ? 'blocked' : 'available'}
          >
            <div
              className={cn('h-full rounded-full', overBudget ? 'bg-[#ff3b5c]' : 'bg-[#6E56F5]')}
              style={{ width: overBudget ? '100%' : meter.used > 0 ? `max(${meter.percent}%, 4px)` : '0%' }}
            />
          </div>
        )}
        <div className={cn('flex items-start justify-between gap-2.5', meter ? 'mt-1.5' : 'mt-2.5')}>
          <p data-testid="studio-credits" className="text-[11px] font-medium leading-snug text-[#8a8f9a]">{meterText}</p>
          <p className="shrink-0 text-[11px] font-medium text-[#8a8f9a]">{creditResetLabel()}</p>
        </div>
        {dailyLine && (
          <p data-testid="studio-daily-credits" className="mt-1 text-[11px] font-medium leading-snug text-[#8a8f9a]">
            {dailyLine}
            <span> · </span>
            <span data-testid="studio-daily-reset">{dailyResetLabel()}</span>
          </p>
        )}
        {overBudget && (
          <p data-testid="studio-credit-shortfall" className="mt-2 text-[11px] leading-snug text-[#d7d7dc]">
            {shortfall}{' '}
            <Link to="/billing" className="font-semibold text-[#C8BEFF] underline">Get more</Link>
          </p>
        )}
        {status && <p className="mt-2 text-xs text-[#C8BEFF]" role="status">{status}</p>}
        {storageBlock != null && <div className="mt-2"><StorageFullNotice plan={plan} tone="dark" creditsReturned={storageBlock} /></div>}
        {error && <p data-testid="studio-error" role="alert" className="mt-2 rounded-lg border border-[#6B3A3A] bg-[#2A1A1A] px-3 py-2 text-xs leading-snug text-[#F3C7C7]">{error}</p>}
      </div>

      {libraryOpen && (
        <AdStudioLibraryDrawer open={libraryOpen} onOpenChange={setLibraryOpen} onUse={useLibraryAsset} />
      )}

      {mode === 'video' && (
        <>
          <input
            ref={photoRef}
            type="file"
            accept={ACCEPT.image}
            multiple
            className="hidden"
            data-testid="studio-photo-input"
            onChange={(event) => {
              const picked = Array.from(event.target.files ?? []);
              event.target.value = '';
              if (picked.length) void addFiles('image', picked);
            }}
          />
          <input
            ref={videoRef}
            type="file"
            accept={ACCEPT.video}
            className="hidden"
            data-testid="studio-video-input"
            onChange={(event) => {
              const picked = Array.from(event.target.files ?? []);
              event.target.value = '';
              if (picked.length) void addFiles('video', picked);
            }}
          />
        </>
      )}
    </div>
  );
};

function tierGradient(tier: Tier): string {
  if (tier === 'better') return 'bg-[linear-gradient(135deg,#8b6cf0,#4c2fbf)]';
  if (tier === 'best') return 'bg-[linear-gradient(135deg,#c4b5fd,#2e1065)]';
  return 'bg-[linear-gradient(135deg,#7d5cff,#5b3fd6)]';
}

function SheetLabel({ children, first = false }: { children: React.ReactNode; first?: boolean }) {
  return <p className={cn('mb-2 px-0.5 text-[11px] font-semibold text-[#AAAAAA]', first ? 'mt-0' : 'mt-3.5')}>{children}</p>;
}

function ChoiceChip({ on, disabled, onClick, children }: { on: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'inline-flex h-[30px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold',
        on ? 'bg-[#6E56F5] text-white' : 'bg-[#2D2D2D] text-[#DDDDDD]',
        disabled && 'opacity-40',
      )}
    >
      {children}
    </button>
  );
}

function AspectMark({ ratio }: { ratio: ComposerAspect }) {
  const box = ratio === '9:16' ? 'h-3 w-2' : ratio === '16:9' ? 'h-2 w-3.5' : 'h-2.5 w-2.5';
  return <span className={cn('rounded-[2px] border border-current', box)} aria-hidden />;
}

function MenuRow({ label, selected, onClick }: { label: string; selected?: boolean; onClick: () => void }) {
  return (
    <button type="button" role="menuitem" onClick={onClick} className={cn('block w-full rounded-lg px-3 py-2 text-left text-xs font-semibold text-white hover:bg-white/10', selected && 'text-[#C8BEFF]')}>
      {label}
    </button>
  );
}

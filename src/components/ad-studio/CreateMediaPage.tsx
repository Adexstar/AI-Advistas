import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Ban, Check, ChevronDown, Clock, CloudUpload, Crown, Image as ImageIcon, Images, Loader2, Palette, PenTool, Plus, Sparkles, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { randomUUID } from '@/lib/randomId';
import { usePlan } from '@/hooks/usePlan';
import { shouldRefreshCredits } from '@/services/billing/lockedPlan';
import { toast } from '@/hooks/use-toast';
import { isMobileBrowser } from '@/lib/mobileBrowser';
import { stylesKey } from '@/components/ad-studio/StyleSheet';
import { ADVISTA_STYLES, styleById, type AdStyle } from '@/lib/adStudio/styles';
import { StyleStore } from '@/lib/adStudio/styleStore';
import { ACCEPT, checkFile, isStorageFullMessage, uploadAttachment } from '@/lib/adStudio/uploads';
import { downloadDataUrl } from '@/lib/adStudio/build';
import { AD_FORMATS } from '@/lib/adStudio/formats';
import { editorStartUrl, setPendingEditorUpload } from '@/lib/designHome';
import { useProviders } from '@/lib/adStudio/providers';
import {
  generationAttempt, generationDone, generationRequestId, invokeGeneration, keepWatching, rememberedJob, rememberJob,
} from '@/services/billing/invokeGeneration';
import { BestLockNote, ProBadge, bestTierLocked, fallbackTier } from '@/components/billing/BestQualityLock';
import { StorageFullNotice } from '@/components/billing/StorageFullNotice';
import { creditsReturnedOf, isStorageFullPayload } from '@/services/billing/storageQuota';
import { MESSAGES, planSlug, quoteCharacterImage, roundMotionSeconds, type CharacterOrientation, type Resolution, type Tier } from '@/services/billing/lockedPlan';
import { useCharacters } from '@/hooks/useCharacters';
import { useMediaAssets, type MediaAsset } from '@/hooks/useMediaLibrary';
import { AdStudioLibraryDrawer } from '@/components/ad-studio/AdStudioLibraryDrawer';
import { CopyMotionPanel, VideoStyleToggle } from '@/components/ad-studio/CopyMotionPanel';
import { TalkingPanel } from '@/components/ad-studio/TalkingPanel';
import { planLibraryUse, studioLibraryCount } from '@/components/ad-studio/libraryAssets';
import {
  canSendMotion, motionLengthMessage, motionSizeProblem, motionTier, motionVideoRequest, quoteMotionClip, readVideoDuration, secondsFromLibraryAsset,
  type MotionClip, type MotionStill, type VideoStyle,
} from '@/lib/adStudio/motion';
import {
  DEFAULT_STOCK_VOICE, canSendTalking, quoteTalking, readAudioDuration, talkingAudioFileProblem, talkingLengthMessage, talkingScriptMessage, talkingTier, talkingVideoRequest,
  type TalkingClip, type TalkingSource, type TalkingStill,
} from '@/lib/adStudio/talking';
import { CharacterControls } from '@/components/characters/CharacterControls';
import { CharacterVideoSteps } from '@/components/characters/CharacterVideoSteps';
import { useCharacterFrames } from '@/hooks/useCharacterFrames';
import { characterPreviewUrls, characterStillRequest } from '@/lib/characters/request';
import { actionCreditsLabel, characterClipHold, previewCreditsLabel, withCharacterId } from '@/lib/characters/videoFlow';
import type { UgcLook } from '@/lib/characters/looks';
import {
  IMAGE_COUNT, IMAGE_RATIOS, IMAGE_SCOPE, IMAGE_SIZE_DETAIL, RESOLUTION_DETAIL, VIDEO_RATIOS, VIDEO_SCOPE, VIDEO_SIZE_DETAIL,
  canGenerate, choiceMode, generationPrompt, imageRequest, lengthsFor, mediaHold, mediaResult, pixelsFor, quoteCreateImage, quoteCreateVideo, quoteError,
  resolutionAllowed, tierCaption, tierLockMessage, videoRequest,
  type ImageRatio, type MediaMode, type VideoRatio,
} from '@/lib/adStudio/createMedia';
import { WORKSPACE_ROLES } from '@/lib/workspaceRoles';

interface Props {
  userId: string;
  onClose: () => void;
  initialCharacterId?: string | null;
  initialMode?: MediaMode;
  initialMotion?: boolean;
  initialTalking?: boolean;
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

/**
 * Credit months follow the ledger key `YYYY-MM` in UTC.
 * That boundary is 00:00 UTC, which is 1:00 AM WAT. The label is the calendar
 * date of that boundary, not a fixed day.
 */
export function creditResetLabel(now = new Date()): string {
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const label = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(reset);
  return `Resets ${label}`;
}

/** True when this task's cost fits in both the month and the day still left. */
export function creditsFit(cost: number, remainingMonth: number, remainingDay: number): boolean {
  return cost <= Math.min(Math.max(0, remainingMonth), Math.max(0, remainingDay));
}

export function creditsMeterText(input: { used: number | null; allowance: number | null; uses: number | null }): string {
  const parts: string[] = [];
  if (input.used != null && input.allowance != null && input.allowance > 0) {
    const usedPct = Math.min(100, Math.round((input.used / input.allowance) * 100));
    parts.push(`${usedPct}% used`);
    if (input.uses != null) {
      const consumesPct = Math.max(1, Math.round((input.uses / input.allowance) * 100));
      parts.push(`Consumes ${consumesPct}%`);
    }
    return parts.join(' · ');
  }
  if (input.used != null && input.allowance != null) parts.push(`${input.used} of ${input.allowance} credits used`);
  if (input.uses != null) parts.push(`This uses ${input.uses}`);
  return parts.join(' · ');
}

/** Short daily line, for example "32 of 40 left today". The cap comes from the balance. */
export function dailyCreditsText(remainingDay: number, dailyCap: number): string {
  return `${remainingDay} of ${dailyCap} left today`;
}

/**
 * Next UTC midnight, written in the viewer's local time.
 * A UTC+1 clock reads "resets 1:00 AM".
 */
export function dailyResetLabel(now = new Date()): string {
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
    .format(reset)
    .replace(/[\u202f\u00a0]/g, ' ');
  return `resets ${time}`;
}

/** Daily when the day is the tighter limit, otherwise the month. */
export function creditShortfallText(input: {
  remainingMonth: number;
  remainingDay: number;
  dailyCap: number;
  now?: Date;
}): string {
  const monthLeft = Math.max(0, input.remainingMonth);
  const dayLeft = Math.max(0, input.remainingDay);
  if (monthLeft <= dayLeft) return 'Not enough credits this month.';
  const time = dailyResetLabel(input.now).replace(/^resets /, '');
  if (dayLeft <= 0) return `You've used today's ${input.dailyCap} credits. More at ${time}.`;
  return `Only ${dayLeft} of today's ${input.dailyCap} credits are left. More at ${time}.`;
}

export function creditMeter(balance: {
  spentMonth?: number | null;
  monthlyAllowance?: number | null;
  dailyCap?: number | null;
  spentDay?: number | null;
  remainingDay?: number | null;
  remainingMonth?: number | null;
} | null | undefined): {
  used: number;
  allowance: number;
  percent: number;
  remainingMonth: number;
  remainingDay: number;
  dailyCap: number;
} | null {
  if (!balance) return null;
  const { spentMonth: used, monthlyAllowance: allowance } = balance;
  if (typeof used !== 'number' || !Number.isFinite(used) || typeof allowance !== 'number' || !Number.isFinite(allowance)) return null;
  const dailyCap = typeof balance.dailyCap === 'number' && Number.isFinite(balance.dailyCap) ? balance.dailyCap : 0;
  const remainingMonth = typeof balance.remainingMonth === 'number' && Number.isFinite(balance.remainingMonth)
    ? Math.max(0, balance.remainingMonth)
    : Math.max(0, allowance - used);
  const remainingDay = typeof balance.remainingDay === 'number' && Number.isFinite(balance.remainingDay)
    ? Math.max(0, balance.remainingDay)
    : typeof balance.spentDay === 'number' && Number.isFinite(balance.spentDay)
      ? Math.max(0, dailyCap - balance.spentDay)
      : dailyCap;
  return {
    used,
    allowance,
    percent: allowance > 0 ? Math.min(100, (used / allowance) * 100) : 0,
    remainingMonth,
    remainingDay,
    dailyCap,
  };
}

export const CreateMediaPage: React.FC<Props> = ({ userId, onClose, initialCharacterId, initialMode = 'image', initialMotion = false, initialTalking = false }) => {
  const { currentPlan, creditBalance, refresh } = usePlan();
  const plan = planSlug(currentPlan, true);
  const providers = useProviders();
  const saved = useQuery({ queryKey: stylesKey(userId), enabled: !!userId, queryFn: () => StyleStore.list(userId) });
  const styles = [...ADVISTA_STYLES, ...(saved.data ?? [])];

  const [mode, setMode] = useState<MediaMode>(initialMode === 'video' || initialMotion || initialTalking ? 'video' : 'image');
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
  const [imagePrompt, setImagePrompt] = useState('');
  const [videoPrompt, setVideoPrompt] = useState('');
  const [styleId, setStyleId] = useState<string | null>(null);
  const [count, setCount] = useState<(typeof IMAGE_COUNT)[number]>(1);
  const [imageRatio, setImageRatio] = useState<ImageRatio>('4:5');
  const [videoRatio, setVideoRatio] = useState<VideoRatio>('9:16');
  const [tier, setTier] = useState<Tier>(initialMotion || initialTalking ? 'better' : 'good');
  const [resolution, setResolution] = useState<Resolution>('480p');
  const [duration, setDuration] = useState(5);
  const [files, setFiles] = useState<LocalFile[]>([]);
  const [sheet, setSheet] = useState<SheetName>(null);
  const [bestNote, setBestNote] = useState(false);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState('');
  const [error, setError] = useState('');
  const [storageBlock, setStorageBlock] = useState<number | null>(null);
  const [result, setResult] = useState<{ mode: MediaMode; urls: string[]; ratio: string } | null>(null);
  const [downloading, setDownloading] = useState(false);
  const mounted = useRef(true);
  const photoRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLInputElement>(null);

  const savedCharacters = useCharacters(!!userId);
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
  const [libraryOpen, setLibraryOpen] = useState(false);
  const libraryQuery = useMediaAssets();
  const libraryCount = libraryQuery.isLoading || libraryQuery.isError ? 0 : studioLibraryCount(libraryQuery.data);

  const style = styleById(styleId, styles);
  const photos = files.filter((file) => file.kind === 'image');
  const clip = files.find((file) => file.kind === 'video') ?? null;
  const uploading = files.some((file) => file.uploading);
  const selectedCharacter = (savedCharacters.data ?? []).find((item) => item.id === characterId) ?? null;
  const motionOn = mode === 'video' && videoStyle === 'motion';
  const talkingOn = mode === 'video' && videoStyle === 'talking';
  const motionQuality = motionTier(plan, tier);
  const talkingQuality = talkingTier(plan, tier);
  const characterVideo = mode === 'video' && !!selectedCharacter && !motionOn && !talkingOn;
  const savedFrames = useCharacterFrames(mode === 'video' && selectedCharacter ? selectedCharacter : null);
  const hold = characterVideo
    ? characterClipHold(approvedFrame?.url ?? null, photos.map((file) => file.url))
    : mediaHold(photos.map((file) => file.url), clip?.url);
  const modeForLengths = choiceMode(hold);
  const imageQuote = quoteCreateImage(plan, imageRatio, count);
  const videoQuote = quoteCreateVideo(plan, tier, resolution, duration, hold);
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
  const talkingCredits = talkingQuote.ok && !talkingLengthNote ? talkingQuote.credits : null;
  const talkingConsentOk = !!selectedCharacter || talkingConsent;
  const talkingPortraitReady = !!selectedCharacter || !!talkingPortrait;
  const stillSize = pixelsFor(mode === 'video' ? videoRatio : imageRatio);
  const stillQuote = selectedCharacter
    ? quoteCharacterImage({
      plan,
      tier: fallbackTier(plan, characterTier),
      references: true,
      width: stillSize.width,
      height: stillSize.height,
    })
    : null;
  const characterQuote = mode === 'image' ? stillQuote : null;
  const quote = mode === 'image' ? (characterQuote ?? imageQuote) : talkingOn ? talkingQuote : motionOn ? motionQuote : videoQuote;
  const falReady = providers.data?.known ? providers.data.raw.fal === true : null;
  const prompt = mode === 'image' ? imagePrompt : videoPrompt;
  const meter = creditMeter(creditBalance);
  const overBudget = quote.ok && meter !== null && !creditsFit(quote.credits, meter.remainingMonth, meter.remainingDay);
  const dailyLine = meter ? dailyCreditsText(meter.remainingDay, meter.dailyCap) : '';
  const shortfall = overBudget && meter
    ? creditShortfallText({ remainingMonth: meter.remainingMonth, remainingDay: meter.remainingDay, dailyCap: meter.dailyCap })
    : '';
  const frameReady = !characterVideo || !!approvedFrame?.url.startsWith('http');
  const ready = talkingOn
    ? canSendTalking({
      plan,
      busy,
      uploading: uploading || motionUploading || productBusy,
      hasPortrait: talkingPortraitReady,
      consentOk: talkingConsentOk,
      quoteOk: talkingQuote.ok,
      lengthOk: !talkingLengthNote,
      falReady,
      overBudget,
    })
    : motionOn
    ? canSendMotion({
      plan,
      busy,
      uploading: uploading || motionUploading || productBusy,
      hasCharacter: !!selectedCharacter,
      hasImage: !!motionImage,
      hasVideo: !!motionReference,
      quoteOk: motionQuote.ok,
      lengthOk: !motionLengthNote,
      falReady,
      overBudget,
    })
    : canGenerate({ prompt, uploading: uploading || productBusy || previewBusy, quoteOk: quote.ok, falReady, busy }) && !overBudget && frameReady;
  const showing = result?.mode === mode && !busy ? result : null;
  const showResolution = tier !== 'best';
  const meterText = creditsMeterText({
    used: meter?.used ?? null,
    allowance: meter?.allowance ?? null,
    uses: quote.ok ? quote.credits : null,
  });
  const stillCredits = stillQuote?.ok ? stillQuote.credits : null;
  const stillOver = stillCredits != null && meter !== null && !creditsFit(stillCredits, meter.remainingMonth, meter.remainingDay);
  const videoButton = busy
    ? 'Generate'
    : talkingOn
      ? actionCreditsLabel('Generate', talkingCredits)
      : motionOn
      ? actionCreditsLabel('Generate', motionQuote.ok && !motionLengthNote ? motionQuote.credits : null)
      : characterVideo
        ? actionCreditsLabel('Generate', quote.ok ? quote.credits : null)
        : 'Generate';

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

  useEffect(() => {
    const next = fallbackTier(plan, tier);
    if (next !== tier) setTier(next);
  }, [plan, tier]);

  useEffect(() => {
    setApprovedFrame(null);
    setPreviewUrl('');
  }, [characterId]);

  const running = useRef(false);

  const run = async (nextMode: MediaMode, body: Record<string, unknown>, route?: { name: string; scope: string }) => {
    if (running.current) return;
    running.current = true;
    const scope = route?.scope ?? (nextMode === 'image' ? IMAGE_SCOPE : VIDEO_SCOPE);
    const name = route?.name ?? (nextMode === 'image' ? 'generate-ad-image' : 'generate-ad-video');
    setMode(nextMode);
    setBusy(true);
    setError('');
    setStorageBlock(null);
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
      refresh();
      if (outcome.error) {
        if (isStorageFullPayload(outcome.data) || isStorageFullMessage(outcome.error)) {
          setStorageBlock(creditsReturnedOf(outcome.data));
          setError('');
          return;
        }
        if (shouldRefreshCredits(outcome.data, outcome.error)) refresh();
        setError(outcome.error);
        return;
      }
      const urls = name === 'generate-character' ? characterPreviewUrls(outcome.data) : mediaResult(nextMode, outcome.data);
      if (!urls.length) {
        setError(nextMode === 'image' ? 'No image was returned.' : 'No video was returned.');
        return;
      }
      setResult({ mode: nextMode, urls, ratio: nextMode === 'video' ? videoRatio : imageRatio });
    } catch (failure) {
      running.current = false;
      if (!mounted.current) return;
      generationDone(scope);
      setBusy(false);
      setPhase('');
      refresh();
      setError(messageOf(failure, 'Generation failed'));
    }
  };

  const generate = () => {
    if (!ready) return;
    if (mode === 'image' && selectedCharacter) {
      const scopeKey = `create-character:${selectedCharacter.id}`;
      const existingCharacter = rememberedJob(scopeKey);
      if (existingCharacter) {
        void run(mode, { requestId: existingCharacter }, { name: 'generate-character', scope: scopeKey });
        return;
      }
      const attempt = generationAttempt(scopeKey);
      const body = characterStillRequest({
        characterId: selectedCharacter.id,
        prompt: generationPrompt(imagePrompt, style),
        tier: fallbackTier(plan, characterTier),
        width: stillSize.width,
        height: stillSize.height,
        productImagePath: productPath,
        ugcLook: ugcLook || null,
      });
      void run(mode, { ...body, idempotencyKey: attempt.idempotencyKey, scopeKey: attempt.scopeKey }, {
        name: 'generate-character',
        scope: scopeKey,
      });
      return;
    }
    if (talkingOn) {
      const scope = `${VIDEO_SCOPE}:talking${selectedCharacter ? `:${selectedCharacter.id}` : ''}`;
      const existing = rememberedJob(scope);
      if (existing) {
        void run(mode, { requestId: existing });
        return;
      }
      const attempt = generationAttempt(scope);
      const body = talkingVideoRequest({
        tier: talkingQuality,
        note: talkingNote,
        characterId: selectedCharacter?.id,
        image: selectedCharacter ? null : talkingPortrait,
        portraitConsent: talkingConsentOk,
        source: talkingSource,
        script: talkingScript,
        voiceId: talkingVoice,
        audio: talkingAudio,
      });
      void run(mode, { ...body, idempotencyKey: attempt.idempotencyKey, scopeKey: attempt.scopeKey });
      return;
    }
    if (motionOn) {
      if (!motionReference) return;
      const scope = `${VIDEO_SCOPE}:motion${selectedCharacter ? `:${selectedCharacter.id}` : ''}`;
      const existing = rememberedJob(scope);
      if (existing) {
        void run(mode, { requestId: existing });
        return;
      }
      const attempt = generationAttempt(scope);
      const body = motionVideoRequest({
        prompt: videoPrompt,
        tier: motionQuality,
        orientation,
        seconds: motionReference.seconds,
        keepSound,
        characterId: selectedCharacter?.id,
        image: motionImage,
        video: motionReference,
      });
      void run(mode, { ...body, idempotencyKey: attempt.idempotencyKey, scopeKey: attempt.scopeKey });
      return;
    }
    const scope = mode === 'image' ? IMAGE_SCOPE : characterVideo && selectedCharacter ? `${VIDEO_SCOPE}:${selectedCharacter.id}` : VIDEO_SCOPE;
    const existing = rememberedJob(scope);
    if (existing) {
      void run(mode, { requestId: existing });
      return;
    }
    const clipHold = characterVideo && selectedCharacter
      ? characterClipHold(approvedFrame?.url ?? null, photos.map((file) => file.url))
      : hold;
    const fresh = mode === 'image'
      ? imageRequest({ prompt: imagePrompt, style, ratio: imageRatio, quantity: count })
      : withCharacterId(videoRequest({ prompt: videoPrompt, style: null, ratio: videoRatio, tier, resolution, duration, hold: clipHold }), selectedCharacter?.id);
    const attempt = generationAttempt(scope);
    void run(mode, { ...fresh, idempotencyKey: attempt.idempotencyKey, scopeKey: attempt.scopeKey });
  };

  const generatePreview = async () => {
    if (!selectedCharacter || previewBusy || busy || !videoPrompt.trim()) return;
    if (!stillQuote?.ok) {
      setError(stillQuote && 'message' in stillQuote ? stillQuote.message : 'That preview is not available.');
      return;
    }
    const scopeKey = `create-video-preview:${selectedCharacter.id}`;
    const attempt = generationAttempt(scopeKey);
    setPreviewBusy(true);
    setError('');
    setStorageBlock(null);
    setPhase('Creating preview…');
    try {
      const outcome = await invokeGeneration('generate-character', {
        ...characterStillRequest({
          characterId: selectedCharacter.id,
          prompt: generationPrompt(videoPrompt, null),
          tier: fallbackTier(plan, characterTier),
          width: stillSize.width,
          height: stillSize.height,
          productImagePath: productPath,
          ugcLook: ugcLook || null,
        }),
        idempotencyKey: attempt.idempotencyKey,
        scopeKey: attempt.scopeKey,
      }, keepWatching(scopeKey, () => mounted.current, () => {
        if (mounted.current) setPhase('Still rendering…');
      }));
      if (!mounted.current) return;
      if (outcome.pending) {
        setPhase('Still rendering…');
        return;
      }
      generationDone(scopeKey);
      setPhase('');
      refresh();
      if (outcome.error) {
        if (isStorageFullPayload(outcome.data) || isStorageFullMessage(outcome.error)) {
          setStorageBlock(creditsReturnedOf(outcome.data));
          return;
        }
        if (shouldRefreshCredits(outcome.data, outcome.error)) refresh();
        setError(outcome.error);
        return;
      }
      const urls = characterPreviewUrls(outcome.data);
      if (!urls[0]) {
        setError('No image was returned.');
        return;
      }
      setPreviewUrl(urls[0]);
    } catch (failure) {
      if (!mounted.current) return;
      generationDone(scopeKey);
      setPhase('');
      setError(messageOf(failure, 'Generation failed'));
    } finally {
      if (mounted.current) setPreviewBusy(false);
    }
  };

  const addProduct = async (file: File | null) => {
    if (!file) return;
    if (!userId) {
      toast({ title: 'Sign in to add a file', variant: 'destructive' });
      return;
    }
    const problem = checkFile(file, 'image');
    if (problem) {
      setError(problem);
      return;
    }
    setProductBusy(true);
    setError('');
    try {
      const attached = await uploadAttachment(userId, file, 'image', plan);
      if (!mounted.current) return;
      setProductPath(attached.path);
      setProductName(attached.name);
    } catch (failure) {
      if (mounted.current) setError(messageOf(failure, 'The product photo was not uploaded.'));
    } finally {
      if (mounted.current) setProductBusy(false);
    }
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
        setError(problem);
        toast({ title: file.name, description: problem, variant: 'destructive' });
        continue;
      }
      setError('');
      if (kind === 'image') imageSlots += 1;
      const id = randomUUID();
      const local = URL.createObjectURL(file);
      setFiles((current) => {
        const withoutVideo = kind === 'video' ? current.filter((item) => item.kind !== 'video') : current;
        return [...withoutVideo, { id, kind, name: file.name, url: local, uploading: true }];
      });
      try {
        const attached = await uploadAttachment(userId, file, kind, plan);
        if (!mounted.current) return;
        setFiles((current) => current.map((item) => (item.id === id ? { ...item, url: attached.url, uploading: false } : item)));
      } catch (failure) {
        if (mounted.current) {
          setFiles((current) => current.filter((item) => item.id !== id));
          const message = messageOf(failure, 'Try again.');
          if (isStorageFullMessage(message)) {
            setStorageBlock(0);
            setError('');
          } else {
            setError(message);
            toast({ title: `${file.name} was not uploaded`, description: message, variant: 'destructive' });
          }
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

  const useLibraryAsset = (asset: MediaAsset) => {
    const decision = planLibraryUse({
      asset,
      mode,
      characterSelected: !!selectedCharacter,
      hasApprovedFrame: !!approvedFrame?.url,
      photoCount: photos.length,
      attachedUrls: [motionReference?.url, motionImage?.url, ...files.map((file) => file.url)].filter((url): url is string => !!url),
      copyMotion: motionOn,
    });
    if (!decision.ok) {
      toast({ title: decision.title, description: decision.description, variant: 'destructive' });
      return false;
    }
    const effect = decision.effect;
    if (effect.kind === 'product') {
      setProductPath(effect.path);
      setProductName(effect.name);
    } else if (effect.kind === 'start-frame') {
      setApprovedFrame({ url: effect.url, label: effect.name });
      if (effect.addFile) {
        const file = { id: randomUUID(), kind: 'image' as const, name: effect.name, url: effect.url };
        setFiles((current) => [...current, file]);
      }
    } else if (effect.kind === 'add-image') {
      const file = { id: randomUUID(), kind: 'image' as const, name: effect.name, url: effect.url };
      setFiles((current) => [...current, file]);
    } else if (effect.kind === 'set-video') {
      const file = { id: randomUUID(), kind: 'video' as const, name: effect.name, url: effect.url };
      setFiles((current) => [...current.filter((item) => item.kind !== 'video'), file]);
    } else if (effect.kind === 'reference-video') {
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
    }
    toast({ title: decision.title, description: decision.description });
    return true;
  };

  const takeMotionVideo = async (file: File) => {
    const typeProblem = checkFile(file, 'video');
    if (typeProblem) {
      setError(typeProblem);
      return;
    }
    const sizeProblem = motionSizeProblem(file.size, file.name);
    if (sizeProblem) {
      setError(sizeProblem);
      return;
    }
    let raw = 0;
    try {
      raw = await readVideoDuration(file);
    } catch (failure) {
      setError(messageOf(failure, 'Could not read the video length.'));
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
      const attached = await uploadAttachment(userId, file, 'video', plan);
      if (!mounted.current) return;
      setMotionReference({ name: file.name, url: attached.url, path: attached.path, seconds });
    } catch (failure) {
      if (!mounted.current) return;
      const message = messageOf(failure, 'Try again.');
      if (isStorageFullMessage(message)) {
        setStorageBlock(0);
        setError('');
      } else {
        setError(message);
      }
    } finally {
      if (mounted.current) setMotionUploading(false);
    }
  };

  const takeTalkingAudio = async (file: File) => {
    const problem = talkingAudioFileProblem(file);
    if (problem) {
      setError(problem);
      return;
    }
    let raw = 0;
    try {
      raw = await readAudioDuration(file);
    } catch (failure) {
      setError(messageOf(failure, 'Could not read the audio length.'));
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
      const attached = await uploadAttachment(userId, file, 'audio', plan);
      if (!mounted.current) return;
      setTalkingAudio({ name: file.name, url: attached.url, path: attached.path, seconds, bytes: file.size });
    } catch (failure) {
      if (!mounted.current) return;
      const message = messageOf(failure, 'Try again.');
      if (isStorageFullMessage(message)) {
        setStorageBlock(0);
        setError('');
      } else {
        setError(message);
      }
    } finally {
      if (mounted.current) setMotionUploading(false);
    }
  };

  const takeTalkingPortrait = async (file: File) => {
    const problem = checkFile(file, 'image');
    if (problem) {
      setError(problem);
      return;
    }
    setMotionUploading(true);
    setError('');
    try {
      const attached = await uploadAttachment(userId, file, 'image', plan);
      if (!mounted.current) return;
      setCharacterId('');
      setTalkingPortrait({ name: file.name, url: attached.url, path: attached.path });
    } catch (failure) {
      if (!mounted.current) return;
      setError(messageOf(failure, 'Try again.'));
    } finally {
      if (mounted.current) setMotionUploading(false);
    }
  };

  const takeMotionImage = async (file: File) => {
    const problem = checkFile(file, 'image');
    if (problem) {
      setError(problem);
      return;
    }
    setMotionUploading(true);
    setError('');
    try {
      const attached = await uploadAttachment(userId, file, 'image', plan);
      if (!mounted.current) return;
      setMotionImage({ name: file.name, url: attached.url, path: attached.path });
    } catch (failure) {
      if (!mounted.current) return;
      setError(messageOf(failure, 'Try again.'));
    } finally {
      if (mounted.current) setMotionUploading(false);
    }
  };

  const uploadOnly = uploading && !hold.videoUrl && hold.photos.imageCount === 0;
  const denied = quoteError(quote);
  const note = uploadOnly || motionOn || talkingOn ? (falReady === false ? MESSAGES.notConfigured : '') : denied || (falReady === false ? MESSAGES.notConfigured : '');
  const tierName = tier.charAt(0).toUpperCase() + tier.slice(1);

  return (
    <div data-testid="create-media-page" className="create-media-surface ad-studio-glow relative flex min-h-full w-full flex-1 flex-col text-white">
      <div className="w-full border-b border-white/10 px-4 py-3.5 sm:px-8">
        <div className="mx-auto grid w-full max-w-[760px] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
          <button
            type="button"
            onClick={() => setLibraryOpen(true)}
            aria-label={libraryCount > 0 ? `Library, ${libraryCount} ${libraryCount === 1 ? 'item' : 'items'}` : 'Library'}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-white/80 transition hover:bg-white/10 hover:text-white"
          >
            <Images className="h-4 w-4 shrink-0 text-[#c4b5fd]" aria-hidden />
            <span>Library</span>
            {libraryCount > 0 && (
              <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[#7d5cff] px-1 text-[11px] font-semibold leading-none text-white">
                {libraryCount > 99 ? '99+' : libraryCount}
              </span>
            )}
          </button>
          <div className="min-w-0">
            <h1 className="text-balance text-center text-[15px] font-semibold leading-tight tracking-tight text-white sm:text-[22px]">
              Create an <span className="ad-studio-gradient-text">image or video</span>
            </h1>
            <p data-testid="create-media-role" className="mt-0.5 text-balance text-center text-[11px] font-normal leading-snug text-white/55 sm:text-xs">
              {WORKSPACE_ROLES.create.description}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid h-8 w-8 place-items-center rounded-lg text-white/75 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div className="mx-auto flex w-full max-w-[760px] flex-1 flex-col px-4 pb-6 pt-4 sm:px-8 sm:pt-5">
        <div className="grid grid-cols-2 rounded-xl border border-white/[0.08] bg-white/[0.05] p-1" role="tablist" aria-label="Create">
          {(['image', 'video'] as const).map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={mode === item}
              onClick={() => { setMode(item); setSheet(null); }}
              className={cn(
                'h-9 rounded-[9px] text-[14px] font-medium transition',
                mode === item
                  ? 'border border-[#8b5cf6]/40 bg-gradient-to-r from-[#7d5cff]/30 to-[#c084fc]/20 text-white shadow-[0_2px_14px_-4px_rgba(124,92,250,0.6)]'
                  : 'text-white/55 hover:text-white/90',
              )}
            >
              {item === 'image' ? 'Image' : 'Video'}
            </button>
          ))}
        </div>

        {mode === 'video' && (
          <VideoStyleToggle
            value={videoStyle}
            onChange={(next) => {
              setVideoStyle(next);
              setSheet(null);
              setError('');
              if (next === 'motion') setTier((current) => motionTier(plan, current));
              if (next === 'talking') setTier((current) => talkingTier(plan, current));
            }}
          />
        )}

        {showing ? (
          <ResultView
            mode={showing.mode}
            urls={showing.urls}
            ratio={showing.ratio}
            downloading={downloading}
            onDownload={download}
            onAnother={() => { setResult(null); setError(''); }}
          />
        ) : (
          <>
            {mode === 'video' && !motionOn && !talkingOn && (
              <div className="relative mt-5">
                <label className="mb-2 block text-[14px] font-semibold text-white/90">Quality</label>
                <button
                  type="button"
                  aria-label="Quality"
                  aria-expanded={sheet === 'quality'}
                  onClick={() => setSheet(sheet === 'quality' ? null : 'quality')}
                  className={cn(
                    'flex w-full items-center justify-between gap-3 rounded-xl border bg-[#15151e] px-3.5 py-2.5 text-left transition',
                    sheet === 'quality'
                      ? 'border-[#8b5cf6] ring-1 ring-[#8b5cf6]/35'
                      : 'border-white/12 hover:border-white/25',
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-normal text-white">{tierName}</span>
                    <span className="sr-only">{tierCaption(plan, tier, modeForLengths)}</span>
                  </span>
                  <ChevronDown className={cn('h-4 w-4 shrink-0 text-white/60 transition-transform', sheet === 'quality' && 'rotate-180')} aria-hidden />
                </button>

                {sheet === 'quality' && (
                  <>
                    <div className="fixed inset-0 z-10" aria-hidden onClick={() => setSheet(null)} />
                    <div
                      role="dialog"
                      aria-label="Quality"
                      className="absolute left-0 right-0 top-full z-20 mt-2 overflow-hidden rounded-2xl border border-white/10 bg-[#181822] py-1.5 shadow-[0_16px_44px_rgba(0,0,0,0.55)]"
                    >
                      {TIERS.map((item) => {
                        const bestLocked = item === 'best' && bestTierLocked(plan);
                        const locked = bestLocked ? null : tierLockMessage(plan, item);
                        const selected = !bestLocked && tier === item;
                        return (
                          <button
                            key={item}
                            type="button"
                            disabled={!!locked}
                            aria-disabled={bestLocked || !!locked || undefined}
                            onClick={() => {
                              if (bestLocked) { setBestNote(true); return; }
                              setBestNote(false);
                              setTier(item);
                              setSheet(null);
                            }}
                            className={cn(
                              'flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition',
                              selected ? 'bg-[#7d5cff]/20' : 'hover:bg-white/[0.05]',
                              (locked || bestLocked) && 'cursor-not-allowed opacity-60',
                            )}
                          >
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-2">
                                <span className="block text-[15px] font-normal text-white">{item.charAt(0).toUpperCase() + item.slice(1)}</span>
                                {bestLocked && <ProBadge />}
                              </span>
                              <span className="mt-0.5 block text-[13px] leading-snug text-white/55">{(bestLocked ? tierLockMessage(plan, item) : locked) ?? tierCaption(plan, item, modeForLengths)}</span>
                            </span>
                            {selected && <Check className="h-4 w-4 shrink-0 text-[#c4b5fd]" />}
                            {(locked || bestLocked) && !selected && <Crown className="h-4 w-4 shrink-0 text-amber-400" />}
                          </button>
                        );
                      })}
                      {bestNote && <div className="px-4 pb-2"><BestLockNote /></div>}
                    </div>
                  </>
                )}
              </div>
            )}

            {mode === 'video' && !((motionOn || talkingOn) && plan === 'free') && (
              <div className="mt-4">
                <CharacterControls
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
                  credits={null}
                  creditsText={selectedCharacter && !motionOn ? previewCreditsLabel(stillCredits) : null}
                  tierLabel={selectedCharacter && !motionOn ? 'Preview quality' : undefined}
                  showBestNote={characterBestNote}
                  onBestNote={setCharacterBestNote}
                  pickerOnly={motionOn || talkingOn}
                />
              </div>
            )}

            {mode === 'image' && (
              <CharacterControls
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
                credits={characterQuote && characterQuote.ok ? characterQuote.credits : null}
                showBestNote={characterBestNote}
                onBestNote={setCharacterBestNote}
              />
            )}

            {!(motionOn && plan === 'free') && !talkingOn && <div className="relative mt-4 flex flex-col rounded-2xl border border-white/10 bg-[#15151e]/90 px-4 pb-3 pt-4 transition focus-within:border-[#8b5cf6]/50">
              {prompt.length > 0 && (
                <button
                  type="button"
                  aria-label="Clear prompt"
                  onClick={() => (mode === 'image' ? setImagePrompt('') : setVideoPrompt(''))}
                  className="absolute right-3.5 top-3.5 grid h-5 w-5 place-items-center rounded-full bg-white/15 text-white transition hover:bg-white/25"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
              <textarea
                value={prompt}
                rows={5}
                aria-label={mode === 'image' ? 'Describe an image' : 'Describe the video'}
                placeholder={mode === 'image' ? "Describe the image in your mind, and I'll bring it to life" : motionOn ? 'Optional. Describe a scene or product change.' : "Describe the video in your mind, and I'll bring it to life"}
                onChange={(event) => (mode === 'image' ? setImagePrompt(event.target.value) : setVideoPrompt(event.target.value))}
                className="block min-h-[148px] w-full resize-none bg-transparent pr-7 text-[15px] leading-relaxed text-white outline-none placeholder:text-white/40"
              />

              <div className="relative mt-2 flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="relative flex items-center">
                  {mode === 'video' && !motionOn && (
                    <>
                      <button
                        type="button"
                        aria-label="Add a photo or a video"
                        onClick={() => setSheet(sheet === 'add' ? null : 'add')}
                        className={cn(
                          'grid h-8 w-8 shrink-0 place-items-center rounded-lg transition',
                          sheet === 'add' ? 'bg-[#7d5cff]/25 text-white' : 'text-white/80 hover:bg-white/10 hover:text-white',
                        )}
                      >
                        <Plus className="h-5 w-5" />
                      </button>
                      {sheet === 'add' && (
                        <>
                          <div className="fixed inset-0 z-10" aria-hidden onClick={() => setSheet(null)} />
                          <div
                            role="dialog"
                            aria-label="Add a photo or a video"
                            className="absolute bottom-full left-0 z-20 mb-2 w-[200px] overflow-hidden rounded-2xl border border-white/10 bg-[#181822] p-1.5 shadow-[0_16px_44px_rgba(0,0,0,0.6)]"
                          >
                            <MenuRow label="Add a photo" disabled={photos.length >= 4} onClick={() => photoRef.current?.click()} />
                            {!characterVideo && <MenuRow label="Add a video" onClick={() => videoRef.current?.click()} />}
                          </div>
                        </>
                      )}
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
                  {mode === 'video' && !motionOn ? (
                    <>
                      <Chip label={`${duration}s`} ariaLabel="Length" active={sheet === 'length'} icon={<Clock className="h-4 w-4" aria-hidden />} onClick={() => setSheet(sheet === 'length' ? null : 'length')} />
                      {showResolution && (
                        <div className="relative">
                          <Chip label={resolution} ariaLabel="Resolution" active={sheet === 'resolution'} onClick={() => setSheet(sheet === 'resolution' ? null : 'resolution')} />
                          {sheet === 'resolution' && (
                            <>
                              <div className="fixed inset-0 z-10" aria-hidden onClick={() => setSheet(null)} />
                              <div
                                role="dialog"
                                aria-label="Resolution"
                                className="absolute right-0 top-full z-20 mt-2 w-[220px] overflow-hidden rounded-2xl border border-white/10 bg-[#181822] py-1.5 shadow-[0_16px_44px_rgba(0,0,0,0.55)]"
                              >
                                {RESOLUTIONS.map((item) => {
                                  const locked = !resolutionAllowed(plan, item);
                                  const selected = resolution === item;
                                  return (
                                    <button
                                      key={item}
                                      type="button"
                                      disabled={locked}
                                      onClick={() => { setResolution(item); setSheet(null); }}
                                      className={cn(
                                        'flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition',
                                        selected ? 'bg-[#7d5cff]/20' : 'hover:bg-white/[0.05]',
                                        locked && 'cursor-not-allowed opacity-60',
                                      )}
                                    >
                                      <span className="min-w-0 flex-1">
                                        <span className="block text-[15px] font-normal text-white">{item}</span>
                                        <span className="mt-0.5 block text-[12px] text-white/55">{locked ? MESSAGES.resolution : RESOLUTION_DETAIL[item]}</span>
                                      </span>
                                      {selected && <Check className="h-4 w-4 shrink-0 text-[#c4b5fd]" />}
                                      {locked && !selected && <Crown className="h-4 w-4 shrink-0 text-amber-400" />}
                                    </button>
                                  );
                                })}
                              </div>
                            </>
                          )}
                        </div>
                      )}
                      <div className="relative">
                        <Chip label={videoRatio} ariaLabel="Video size" active={sheet === 'video-size'} icon={<RatioIcon ratio={videoRatio} />} onClick={() => setSheet(sheet === 'video-size' ? null : 'video-size')} />
                        {sheet === 'video-size' && (
                          <>
                            <div className="fixed inset-0 z-10" aria-hidden onClick={() => setSheet(null)} />
                            <div
                              role="dialog"
                              aria-label="Size"
                              className="absolute right-0 top-full z-20 mt-2 w-[250px] overflow-hidden rounded-2xl border border-white/10 bg-[#181822] py-1.5 shadow-[0_16px_44px_rgba(0,0,0,0.55)]"
                            >
                              {VIDEO_RATIOS.map((ratio) => {
                                const selected = videoRatio === ratio;
                                return (
                                  <button
                                    key={ratio}
                                    type="button"
                                    onClick={() => { setVideoRatio(ratio); setSheet(null); }}
                                    className={cn(
                                      'flex w-full items-center gap-3 px-4 py-2.5 text-left transition',
                                      selected ? 'bg-[#7d5cff]/20' : 'hover:bg-white/[0.05]',
                                    )}
                                  >
                                    <RatioIcon ratio={ratio} />
                                    <span className="min-w-0 flex-1">
                                      <span className="block text-[15px] font-normal text-white">{ratio}</span>
                                      <span className="mt-0.5 block text-[12px] text-white/55">{VIDEO_SIZE_DETAIL[ratio]}</span>
                                    </span>
                                    {selected && <Check className="h-4 w-4 shrink-0 text-[#c4b5fd]" />}
                                  </button>
                                );
                              })}
                            </div>
                          </>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <Chip label={style ? style.name : 'Style'} ariaLabel="Style" active={sheet === 'style'} icon={<Palette className="h-4 w-4" aria-hidden />} highlighted={!!style} onClick={() => setSheet(sheet === 'style' ? null : 'style')} />
                      {!selectedCharacter && <div className="relative">
                        <Chip label={String(count)} ariaLabel="Number of images" active={sheet === 'count'} icon={<ImageIcon className="h-4 w-4" aria-hidden />} onClick={() => setSheet(sheet === 'count' ? null : 'count')} />
                        {sheet === 'count' && (
                          <>
                            <div className="fixed inset-0 z-10" aria-hidden onClick={() => setSheet(null)} />
                            <div
                              role="dialog"
                              aria-label="Number of images"
                              className="absolute right-0 top-full z-20 mt-2 w-[180px] overflow-hidden rounded-2xl border border-white/10 bg-[#181822] py-1.5 shadow-[0_16px_44px_rgba(0,0,0,0.55)]"
                            >
                              {IMAGE_COUNT.map((value) => (
                                <button
                                  key={value}
                                  type="button"
                                  onClick={() => { setCount(value); setSheet(null); }}
                                  className={cn(
                                    'flex w-full items-center justify-between px-4 py-2.5 text-left text-[15px] text-white transition',
                                    count === value ? 'bg-[#7d5cff]/20' : 'hover:bg-white/[0.05]',
                                  )}
                                >
                                  <span>{`${value} ${value === 1 ? 'image' : 'images'}`}</span>
                                  {count === value && <Check className="h-4 w-4 text-[#c4b5fd]" />}
                                </button>
                              ))}
                            </div>
                          </>
                        )}
                      </div>}
                      <Chip label={imageRatio} ariaLabel="Size" active={sheet === 'image-size'} icon={<RatioIcon ratio={imageRatio} />} onClick={() => setSheet(sheet === 'image-size' ? null : 'image-size')} />
                    </>
                  )}
                </div>

                {sheet === 'style' && mode === 'image' && (
                  <>
                    <div className="fixed inset-0 z-10" aria-hidden onClick={() => setSheet(null)} />
                    <div
                      role="dialog"
                      aria-label="Style"
                      className="absolute bottom-full left-0 right-0 z-20 mb-2 max-h-[360px] overflow-y-auto rounded-2xl border border-white/10 bg-[#181822] p-3.5 shadow-[0_18px_48px_rgba(0,0,0,0.6)]"
                    >
                      <div className="grid grid-cols-4 gap-3 sm:grid-cols-5">
                        <StyleTile name="None" none selected={!style} onClick={() => { setStyleId(null); setSheet(null); }} />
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
                    </div>
                  </>
                )}
              </div>
            </div>}

            {mode === 'image' && (photos.length > 0 || clip) && (
              <div className="mt-4">
                <p className="text-[13px] font-semibold text-white/90">Attached</p>
                <ul className="mt-2.5 flex flex-wrap gap-3" aria-label="Attached media">
                  {photos.map((file) => <Thumb key={file.id} file={file} onRemove={() => setFiles((current) => current.filter((item) => item.id !== file.id))} />)}
                  {clip && <Thumb file={clip} onRemove={() => setFiles((current) => current.filter((item) => item.id !== clip.id))} />}
                </ul>
              </div>
            )}

            {talkingOn && (
              <TalkingPanel
                plan={plan}
                tier={talkingQuality}
                onTier={setTier}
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
                onTier={setTier}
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

            {characterVideo && (
              <CharacterVideoSteps
                frames={savedFrames}
                previewUrl={previewUrl}
                approvedUrl={approvedFrame?.url ?? ''}
                stillCredits={stillCredits}
                previewBusy={previewBusy}
                previewDisabled={!videoPrompt.trim() || busy || previewBusy || !stillQuote?.ok || stillOver}
                onUseFrame={(frame) => setApprovedFrame({ url: frame.url, label: frame.label })}
                onGeneratePreview={() => void generatePreview()}
              />
            )}

            {mode === 'video' && !motionOn && !talkingOn && (
              <section className="mt-5" aria-label="References">
                <h2 className="text-[13px] font-semibold text-white/90">References</h2>
                {photos.length === 0 && !clip ? (
                  <div className="mt-2.5 flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 bg-white/[0.03] px-4 py-5 text-center">
                    <p className="text-[13px] text-white/55">{characterVideo ? 'The approved frame starts the video. Add photos only for extra references.' : 'Drop reference photos or a video here or'}</p>
                    <button
                      type="button"
                      aria-label="Add another reference"
                      onClick={() => setSheet('add')}
                      className="mt-3 inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-4 py-2 text-[14px] font-semibold text-white transition hover:bg-white/[0.12]"
                    >
                      <CloudUpload className="h-4 w-4 text-[#c4b5fd]" aria-hidden />
                      Choose references
                      <ChevronDown className="h-4 w-4 text-white/60" aria-hidden />
                    </button>
                  </div>
                ) : (
                  <ul className="mt-3 flex flex-wrap gap-3">
                    {photos.map((file) => <Thumb key={file.id} file={file} onRemove={() => setFiles((current) => current.filter((item) => item.id !== file.id))} />)}
                    {clip && <Thumb file={clip} onRemove={() => setFiles((current) => current.filter((item) => item.id !== clip.id))} />}
                    {photos.length < 4 && (
                      <li>
                        <button
                          type="button"
                          aria-label="Add another reference"
                          onClick={() => setSheet('add')}
                          className="grid h-[116px] w-[88px] place-items-center rounded-2xl border border-dashed border-white/15 bg-white/[0.03] text-white/55 transition hover:border-white/30 hover:bg-white/[0.06]"
                        >
                          <Plus className="h-5 w-5" />
                        </button>
                      </li>
                    )}
                  </ul>
                )}
              </section>
            )}

            <div className="mt-auto pt-6">
              <div className="border-t border-white/10 pt-5">
                <button
                  type="button"
                  aria-label={videoButton}
                  aria-busy={busy}
                  disabled={!ready}
                  onClick={generate}
                  className="ad-studio-primary flex h-12 w-full items-center justify-center gap-2 rounded-xl text-[15px] font-semibold transition hover:brightness-105"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" aria-hidden />}
                  {videoButton}
                </button>

                {meter && (
                  <div
                    className="mt-4 h-[6px] overflow-hidden rounded-full bg-white/10"
                    role="meter"
                    aria-label="Credits used"
                    aria-valuemin={0}
                    aria-valuemax={meter.allowance}
                    aria-valuenow={Math.min(meter.used, meter.allowance)}
                    data-testid="credit-meter"
                    data-state={overBudget ? 'blocked' : 'available'}
                  >
                    <div
                      className={cn(
                        'h-full rounded-full transition-all',
                        overBudget ? 'bg-[#e11d48]' : 'bg-gradient-to-r from-[#8b5cf6] to-[#c084fc]',
                      )}
                      style={{ width: overBudget ? '100%' : meter.used > 0 ? `max(${meter.percent}%, 4px)` : '0%' }}
                    />
                  </div>
                )}

                <div className={cn('flex items-start justify-between gap-3 text-[12px] leading-snug text-white/60', meter ? 'mt-2' : 'mt-3')}>
                  <p data-testid="media-credits">{meterText}</p>
                  <p className="shrink-0 text-right">{creditResetLabel()}</p>
                </div>
                {dailyLine && (
                  <p data-testid="media-daily-credits" className="mt-1 text-[12px] leading-snug text-white/45">
                    {dailyLine}
                    <span className="text-white/30"> · </span>
                    <span data-testid="media-daily-reset">{dailyResetLabel()}</span>
                  </p>
                )}

                {note && <p data-testid="media-note" className="mt-3 text-[13px] leading-snug text-white/75">{note}</p>}
                {overBudget && (
                  <div data-testid="credit-shortfall" className="mt-3 rounded-xl border border-white/10 bg-[#181822] px-4 py-3.5 text-center">
                    <p className="text-[13px] leading-snug text-white/85">{shortfall}</p>
                    <Link to="/billing" className="mt-1.5 inline-flex items-center justify-center gap-1.5 text-[14px] font-medium text-[#c4b5fd] underline underline-offset-2 hover:text-white">
                      <Crown className="h-4 w-4 text-amber-400" aria-hidden />
                      Get more AI
                    </Link>
                  </div>
                )}
                {phase && <p className="mt-2 text-[13px] text-white/65" role="status">{phase}</p>}
                {storageBlock != null && <div className="mt-3"><StorageFullNotice plan={plan} tone="dark" creditsReturned={storageBlock} /></div>}
                {error && <p className="mt-2 text-[13px] text-rose-400" role="alert">{error}</p>}
              </div>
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

      <AdStudioLibraryDrawer open={libraryOpen} onOpenChange={setLibraryOpen} onUse={useLibraryAsset} />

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
    </div>
  );
};

function Chip({ label, ariaLabel, onClick, icon, highlighted = false, active = false }: { label: string; ariaLabel: string; onClick: () => void; icon?: React.ReactNode; highlighted?: boolean; active?: boolean }) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={onClick}
      className={cn(
        'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium transition',
        active
          ? 'bg-[#7d5cff]/25 text-white'
          : highlighted
            ? 'bg-[#7d5cff]/20 text-[#c4b5fd]'
            : 'text-white/75 hover:bg-white/10 hover:text-white',
      )}
    >
      {icon}
      <span className="max-w-[120px] truncate">{label}</span>
    </button>
  );
}

function Thumb({ file, onRemove }: { file: LocalFile; onRemove: () => void }) {
  return (
    <li className="relative h-[112px] w-[88px] shrink-0 overflow-hidden rounded-2xl bg-[#f3ecdf] shadow-xs">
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
      <button type="button" aria-label={`Remove ${file.name}`} onClick={onRemove} className="absolute right-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-full bg-black/70 text-white transition hover:bg-black">
        <X className="h-3 w-3" />
      </button>
    </li>
  );
}

/** Editor artboard whose ratio is closest to the generated frame. */
function presetForGenerated(ratio: string, mode: MediaMode): string {
  const fallback = mode === 'video' ? 'reels' : 'instagramPortrait';
  const [width, height] = ratio.split(':').map(Number);
  if (!width || !height) return fallback;
  let best = fallback;
  let bestGap = Number.POSITIVE_INFINITY;
  const seen = new Set<string>();
  for (const format of AD_FORMATS) {
    for (const size of format.sizes) {
      if (seen.has(size.preset)) continue;
      seen.add(size.preset);
      const [presetWidth, presetHeight] = size.ratio.split(':').map(Number);
      if (!presetWidth || !presetHeight) continue;
      const gap = Math.abs(width / height - presetWidth / presetHeight);
      if (gap < bestGap) {
        bestGap = gap;
        best = size.preset;
      }
    }
  }
  return best;
}

function frameAspectClass(ratio: string): string {
  if (ratio === '1:1') return 'aspect-square';
  if (ratio === '4:5') return 'aspect-[4/5]';
  if (ratio === '16:9') return 'aspect-video';
  return 'aspect-[9/16]';
}

function editorFile(blob: Blob, video: boolean): File {
  const type = blob.type || (video ? 'video/mp4' : 'image/png');
  const subtype = type.split('/')[1]?.split(';')[0]?.split('+')[0] || (video ? 'mp4' : 'png');
  const ext = subtype === 'jpeg' ? 'jpg' : subtype;
  return new File([blob], `${video ? 'video' : 'image'}.${ext}`, { type });
}

function ResultView({ mode, urls, ratio, downloading, onDownload, onAnother }: {
  mode: MediaMode;
  urls: string[];
  ratio: string;
  downloading: boolean;
  onDownload: () => void;
  onAnother: () => void;
}) {
  const navigate = useNavigate();
  const [selected, setSelected] = useState(0);
  const [opening, setOpening] = useState(false);
  const openingRef = useRef(false);
  const alive = useRef(true);
  const active = urls.length > 0 ? Math.min(selected, urls.length - 1) : 0;
  const selectable = mode === 'image' && urls.length > 1;

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const openEditor = async () => {
    const url = urls[active];
    if (!url || openingRef.current) return;
    openingRef.current = true;
    setOpening(true);
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error('The file could not be opened.');
      const blob = await response.blob();
      if (!alive.current) return;
      const video = mode === 'video';
      setPendingEditorUpload(editorFile(blob, video));
      navigate(editorStartUrl({
        preset: presetForGenerated(ratio, mode),
        mode: video ? 'video' : 'photo',
        upload: true,
      }));
    } catch (error) {
      if (!alive.current) return;
      const description = error instanceof Error && error.message ? error.message : 'Try again.';
      toast({ title: 'Could not open in the editor', description, variant: 'destructive' });
    } finally {
      openingRef.current = false;
      if (alive.current) setOpening(false);
    }
  };

  return (
    <div className="mt-4">
      <div className={cn(
        'rounded-[28px] bg-white shadow-[0_18px_50px_-28px_rgba(60,40,120,0.55)]',
        selectable ? 'grid grid-cols-2 gap-3 p-3' : 'overflow-hidden',
      )}>
        {urls.map((url, index) => {
          if (mode === 'video') {
            return (
              <video
                key={`${url}-${index}`}
                src={url}
                controls
                playsInline
                className={cn(frameAspectClass(ratio), 'w-full bg-black object-contain')}
                aria-label="Generated video"
              />
            );
          }
          if (!selectable) {
            return <img key={`${url}-${index}`} src={url} alt="Generated image" className="w-full object-cover" />;
          }
          const pressed = index === active;
          return (
            <button
              key={`${url}-${index}`}
              type="button"
              aria-pressed={pressed}
              aria-label={`Generated image ${index + 1}`}
              onClick={() => setSelected(index)}
              className={cn(
                'block w-full overflow-hidden rounded-[22px] text-left outline-none transition',
                pressed
                  ? 'ring-2 ring-[#5c45f5] ring-offset-2 ring-offset-white'
                  : 'ring-2 ring-transparent ring-offset-2 ring-offset-white hover:ring-black/15',
              )}
            >
              <img src={url} alt="" className={cn(frameAspectClass(ratio), 'w-full object-cover')} />
            </button>
          );
        })}
      </div>
      <div className="mt-4 flex flex-col gap-2">
        <button
          type="button"
          onClick={() => void openEditor()}
          disabled={opening}
          aria-busy={opening}
          className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#5c45f5] px-4 text-[15px] font-semibold text-white transition hover:bg-[#6a54f6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b0b10] disabled:opacity-60"
        >
          {opening ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <PenTool className="h-4 w-4" aria-hidden />}
          {opening ? 'Opening editor…' : 'Edit as Ad'}
        </button>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onDownload}
            disabled={downloading}
            className="inline-flex h-11 items-center justify-center rounded-full border border-white/15 bg-[#16161f] px-3 text-[15px] font-semibold text-white transition hover:bg-[#1e1e28] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b0b10] disabled:opacity-60"
          >
            {downloading ? 'Downloading…' : 'Download'}
          </button>
          <button
            type="button"
            onClick={onAnother}
            className="inline-flex h-11 items-center justify-center rounded-full bg-white px-3 text-[15px] font-semibold text-neutral-950 shadow-sm transition hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b0b10]"
          >
            Make another
          </button>
        </div>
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
      <button type="button" aria-label="Close menu" className="absolute inset-0 bg-black/55" onClick={onClose} />
      <div className="absolute left-1/2 top-[42%] w-[min(240px,calc(100%-3rem))] -translate-x-1/2 -translate-y-1/2 rounded-[22px] border border-white/10 bg-[#181822] p-1.5 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.8)]">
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
        'flex w-full items-center justify-between rounded-2xl px-3.5 py-3 text-left text-[15px] text-white transition hover:bg-white/[0.06]',
        selected && 'bg-[#7d5cff]/20',
        disabled && 'text-white/35',
      )}
    >
      {label}
      {selected && <Check className="h-4 w-4 text-[#c4b5fd]" />}
    </button>
  );
}

function OptionSheet({ title, open, onClose, children }: { title: string; open: boolean; onClose: () => void; children: React.ReactNode }) {
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-x-0 top-0 z-30 flex flex-col justify-end" style={{ bottom: navBottom() }} role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="Close" className="absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="relative mx-auto max-h-[78%] w-full max-w-[760px] overflow-y-auto rounded-t-[24px] border-t border-white/10 bg-[#161620] pb-6 pt-3 text-white shadow-[0_-12px_40px_rgba(0,0,0,0.6)]">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20" />
        <button type="button" aria-label={`Close ${title}`} onClick={onClose} className="sr-only">Close {title}</button>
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
        'flex w-full items-center gap-3 px-5 py-3 text-left transition',
        selected ? 'bg-[#7d5cff]/20' : 'hover:bg-white/[0.05]',
        disabled && 'opacity-60',
      )}
    >
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-normal text-white">{title}</span>
        {detail && <span className="mt-0.5 block text-[13px] leading-snug text-white/55">{detail}</span>}
      </span>
      {selected && <Check className="h-4 w-4 shrink-0 text-[#c4b5fd]" />}
      {disabled && !selected && <Crown className="h-4 w-4 shrink-0 text-amber-400" />}
    </button>
  );
}

function RatioIcon({ ratio }: { ratio: string }) {
  const [w, h] = ratio.split(':').map(Number);
  const box = 14;
  const width = w >= h ? box : Math.max(8, Math.round((box * w) / h));
  const height = h >= w ? box : Math.max(8, Math.round((box * h) / w));
  return <span className="inline-block rounded-[3px] border border-current" style={{ width, height }} aria-hidden />;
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

function StyleTile({ name, tint, selected, none = false, onClick }: { name: string; tint?: [string, string]; selected: boolean; none?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={selected} className="min-w-0 text-center">
      <span
        className={cn(
          'grid aspect-square w-full place-items-center rounded-[18px] border transition',
          selected ? 'border-[#a78bfa] ring-2 ring-[#8b5cf6]/45' : 'border-white/10',
        )}
        style={{ background: tint ? `linear-gradient(160deg, ${tint[0]}, ${tint[1]})` : '#222230' }}
      >
        {none && <Ban className="h-5 w-5 text-white/75" aria-hidden />}
      </span>
      <span className={cn('mt-1.5 line-clamp-2 min-h-[2.2em] text-[12px] font-medium leading-tight', selected ? 'text-[#c4b5fd]' : 'text-white/70')}>{name}</span>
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

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ENDPOINTS, STOCK_TTS_ENDPOINT } from '../../../supabase/functions/_shared/falEndpoints.ts';
import { ChargedError } from '../../../supabase/functions/_shared/falRequest.ts';
import { CONSENT_MESSAGE, PUBLIC_FIGURE_MESSAGE } from '../../../supabase/functions/_shared/characterGuard.ts';
import {
  MESSAGES, TALKING_CHARS_PER_SECOND, estimateTalkingSeconds, maxTalkingChars, maxTalkingSeconds, quoteVideo,
} from '../../../supabase/functions/_shared/lockedPlan.ts';
import {
  STOCK_VOICES, inspectTalkingRequest, prepareTalkingSpeech, providerVoiceId, readSpeechAudio, stockSpeechBody, talkingAvatarBody,
} from '../../../supabase/functions/_shared/talkingVideo.ts';
import { sanitizeSpokenText } from '../../../supabase/functions/_shared/spokenText.ts';
import { STOCK_VOICES as CLIENT_VOICES, quoteTalking, talkingAudioFileProblem, talkingLengthMessage, talkingScriptMessage, talkingVideoRequest } from './talking';

const PORTRAIT = 'user-1/characters/portrait.jpg';

function quote(plan: 'free' | 'starter' | 'pro', tier: 'good' | 'better' | 'best', seconds: number, script = '') {
  return quoteVideo({
    plan,
    tier,
    resolution: '480p',
    duration: seconds,
    imageCount: 1,
    videoCount: 0,
    referenceVideoCount: 0,
    mode: 'talking',
    script,
  });
}

describe('talking quotes', () => {
  it('prices Better at 8 credits a second and Best at 15, and refuses Free', () => {
    expect(TALKING_CHARS_PER_SECOND).toBe(15);
    expect(maxTalkingSeconds('starter', 'better')).toBe(15);
    expect(maxTalkingSeconds('pro', 'best')).toBe(30);
    expect(maxTalkingSeconds('pro', 'better')).toBe(30);
    expect(maxTalkingSeconds('free', 'better')).toBe(0);
    expect(maxTalkingSeconds('starter', 'best')).toBe(0);
    expect(maxTalkingChars('starter')).toBe(225);
    expect(maxTalkingChars('pro')).toBe(450);
    expect(estimateTalkingSeconds('a'.repeat(15))).toBe(1);
    expect(estimateTalkingSeconds('a'.repeat(16))).toBe(2);
    expect(estimateTalkingSeconds('  hi  ')).toBe(1);

    expect(quote('starter', 'better', 15)).toMatchObject({ ok: true, credits: 120, mode: 'talking', duration: 15 });
    expect(quote('starter', 'better', 15.4)).toMatchObject({ ok: true, credits: 120, duration: 15 });
    expect(quote('pro', 'better', 30)).toMatchObject({ ok: true, credits: 240, duration: 30 });
    expect(quote('pro', 'best', 30)).toMatchObject({ ok: true, credits: 450, duration: 30 });
    expect(quote('pro', 'best', 10, '')).toMatchObject({ ok: true, credits: 150, duration: 10 });
    expect(quote('starter', 'better', 16)).toMatchObject({ ok: false, message: MESSAGES.tooLong });
    expect(quote('pro', 'best', 31)).toMatchObject({ ok: false, message: MESSAGES.tooLong });
    expect(quote('starter', 'better', 0.2)).toMatchObject({ ok: false, message: MESSAGES.talkingShort });
    expect(quote('free', 'better', 5)).toMatchObject({ ok: false, message: MESSAGES.talkingPlan });
    expect(quote('starter', 'best', 5)).toMatchObject({ ok: false, message: 'Best is available on Pro.' });
    expect(quote('pro', 'good', 5)).toMatchObject({ ok: false, message: MESSAGES.talkingQuality });
    expect(quote('starter', 'better', 2, 'a'.repeat(30))).toMatchObject({ ok: true, credits: 16, duration: 2 });
    expect(quote('starter', 'better', 15, 'a'.repeat(225))).toMatchObject({ ok: true, credits: 120, duration: 15 });
    expect(quote('starter', 'better', 16, 'a'.repeat(226))).toMatchObject({ ok: false, message: MESSAGES.talkingScript });
    expect(quote('pro', 'best', 30, 'a'.repeat(450))).toMatchObject({ ok: true, credits: 450, duration: 30 });
    expect(quote('pro', 'best', 31, 'a'.repeat(451))).toMatchObject({ ok: false, message: MESSAGES.talkingScript });
    expect(quote('starter', 'better', 1, 'a'.repeat(30))).toMatchObject({ ok: false, message: MESSAGES.talkingMatch });
    expect(talkingScriptMessage('starter', 'a'.repeat(226))).toBe(MESSAGES.talkingScript);
    expect(talkingLengthMessage('starter', 'better', 20)).toBe('Starter talking videos can run up to 15 seconds.');
    expect(talkingLengthMessage('pro', 'best', 10)).toBeNull();
    expect(quoteTalking('pro', 'best', 8)).toMatchObject({ ok: true, credits: 120 });
    expect(quoteVideo({
      plan: 'pro', tier: 'better', resolution: '480p', duration: 5,
      imageCount: 1, videoCount: 0, referenceVideoCount: 0,
    })).toMatchObject({ ok: true, mode: 'i2v', credits: 35 });
  });

  it('stores the same rates and routes in the migration', () => {
    const sql = readFileSync('supabase/migrations/20261210060000_talking_video.sql', 'utf8');
    expect(sql).toContain("('video.talking.better.480', 8");
    expect(sql).toContain("('video.talking.best.720', 15");
    expect(sql).toContain(ENDPOINTS.talking.better);
    expect(sql).toContain(ENDPOINTS.talking.best);
    expect(sql).toContain(STOCK_TTS_ENDPOINT);
    expect(sql).toContain('Talking UGC videos start on Starter.');
    expect(sql).toContain('That script is longer than this plan allows.');
    expect(sql).toContain('Reference videos are not available yet.');
    expect(sql.indexOf("= 'talking'")).toBeLessThan(sql.indexOf("= 'motion'"));
    expect(sql.indexOf("= 'motion'")).toBeLessThan(sql.indexOf('Reference videos are not available yet.'));
    const client = readFileSync('src/lib/adStudio/talking.ts', 'utf8');
    const browser = readFileSync('src/services/billing/lockedPlan.ts', 'utf8');
    expect(client).not.toMatch(/kokoro|kling|fal-ai|af_heart|am_michael/);
    expect(browser).not.toMatch(/kokoro|kling|fal-ai|af_heart/);
    expect(MESSAGES.talkingPlan).not.toMatch(/kokoro|kling|fal-ai|avatar/i);
  });
});

describe('talking voice and request', () => {
  it('maps friendly stock voices and builds a portrait plus speech body', () => {
    expect(providerVoiceId('warm-female')).toBe('af_heart');
    expect(providerVoiceId('bright-female')).toBe('af_bella');
    expect(providerVoiceId('confident-male')).toBe('am_michael');
    expect(providerVoiceId('calm-male')).toBe('am_adam');
    expect(providerVoiceId('af_heart')).toBe('af_heart');
    expect(providerVoiceId('cloned-voice')).toBeNull();
    expect(STOCK_VOICES['clear-female']).toBe('af_nicole');
    expect(CLIENT_VOICES.map((voice) => voice.id).sort()).toEqual(Object.keys(STOCK_VOICES).sort());
    expect(CLIENT_VOICES.map((voice) => voice.label)).toEqual([
      'Warm Female', 'Bright Female', 'Clear Female', 'Soft Female',
      'Confident Male', 'Calm Male', 'Warm Male', 'Bright Male',
    ]);

    expect(stockSpeechBody('Hello there', 'warm-female')).toEqual({ prompt: 'Hello there', voice: 'af_heart', speed: 1 });
    expect(sanitizeSpokenText('Cold-pressed Vitamin C + hyaluronic acid')).toBe('Cold-pressed Vitamin C plus hyaluronic acid');
    expect(sanitizeSpokenText('Vitamin C +')).toBe('Vitamin C plus');
    expect(sanitizeSpokenText('100% natural & organic')).toBe('100 percent natural and organic');
    expect(sanitizeSpokenText('Shop Now →')).toBe('Shop Now');
    expect(sanitizeSpokenText('Before -> after')).toBe('Before, after');
    expect(sanitizeSpokenText('“Glow” — today')).toBe('"Glow", today');
    expect(sanitizeSpokenText('  C++  ')).toBe('C plus plus');
    expect(stockSpeechBody('Cold-pressed Vitamin C + hyaluronic acid', 'warm-female').prompt).toBe('Cold-pressed Vitamin C plus hyaluronic acid');
    const written = 'Vitamin C + hyaluronic';
    const requested = talkingVideoRequest({
      tier: 'better',
      note: 'Warm natural smile',
      characterId: 'char-1',
      portraitConsent: true,
      source: 'script',
      script: written,
      voiceId: 'warm-female',
      audio: null,
    });
    expect(requested.script).toBe(written);
    expect(stockSpeechBody(String(requested.script), 'calm-male').prompt).toBe('Vitamin C plus hyaluronic');
    const avatar = talkingAvatarBody({
      imageUrl: 'https://cdn.example/portrait.jpg',
      audioUrl: 'https://cdn.example/speech.wav',
      prompt: 'Warm natural smile, slight head movement',
    });
    expect(avatar).toEqual({
      image_url: 'https://cdn.example/portrait.jpg',
      audio_url: 'https://cdn.example/speech.wav',
      prompt: 'Warm natural smile, slight head movement',
    });
    expect(JSON.stringify(avatar)).not.toMatch(/kokoro|kling|fal-ai|avatar/i);
    expect(talkingAvatarBody({
      imageUrl: 'https://cdn.example/portrait.jpg',
      audioUrl: 'https://cdn.example/speech.wav',
      prompt: '   ',
    })).not.toHaveProperty('prompt');
    expect(readSpeechAudio({ audio: { url: 'https://cdn.example/speech.wav' } })).toBe('https://cdn.example/speech.wav');

    const request = talkingVideoRequest({
      tier: 'better',
      note: 'Warm natural smile',
      characterId: 'char-1',
      portraitConsent: true,
      source: 'script',
      script: 'a'.repeat(30),
      voiceId: 'warm-female',
      audio: null,
    });
    expect(request).toMatchObject({
      mode: 'talking',
      tier: 'better',
      duration: 2,
      script: 'a'.repeat(30),
      voiceId: 'warm-female',
      characterId: 'char-1',
      resolution: '480p',
    });
    expect(JSON.stringify(request)).not.toMatch(/af_heart|kokoro|kling|fal-ai/);
    expect(talkingAudioFileProblem({ name: 'line.mp3', type: 'audio/mpeg', size: 1000 })).toBeNull();
    expect(talkingAudioFileProblem({ name: 'clip.mp4', type: 'video/mp4', size: 1000 })).toMatch(/MP3, WAV, or M4A/);
    expect(talkingAudioFileProblem({ name: 'long.wav', type: 'audio/wav', size: 16 * 1024 * 1024 })).toMatch(/15 MB/);
  });

  it('refuses a public figure, a missing consent, and a voice that is not stock', () => {
    const named = inspectTalkingRequest({
      tier: 'better',
      characterId: 'char-1',
      script: 'Make it sound like Taylor Swift',
      voiceId: 'warm-female',
    });
    expect(named.ok).toBe(false);
    if (named.ok === false) expect(named.error).toBe(PUBLIC_FIGURE_MESSAGE);

    const consent = inspectTalkingRequest({
      tier: 'better',
      imagePath: PORTRAIT,
      script: 'Hello from the brand',
      voiceId: 'warm-female',
    });
    expect(consent.ok).toBe(false);
    if (consent.ok === false) expect(consent.error).toBe(CONSENT_MESSAGE);

    const ready = inspectTalkingRequest({
      tier: 'best',
      imagePath: PORTRAIT,
      portraitConsent: true,
      audioPath: 'user-1/ad-studio/line.mp3',
      duration: 12,
      audioBytes: 40_000,
      script: 'ignored when audio is attached',
    });
    expect(ready).toMatchObject({ ok: true, tier: 'best', duration: 12, script: '', audioPath: 'user-1/ad-studio/line.mp3' });

    const voice = inspectTalkingRequest({
      tier: 'better',
      characterId: 'char-1',
      script: 'Hello',
      voiceId: 'my-clone',
    });
    expect(voice.ok).toBe(false);
    if (voice.ok === false) expect(voice.error).toBe(MESSAGES.talkingVoice);

    const huge = inspectTalkingRequest({
      tier: 'better',
      characterId: 'char-1',
      audioPath: 'user-1/ad-studio/line.mp3',
      duration: 10,
      audioBytes: 16 * 1024 * 1024,
    });
    expect(huge.ok).toBe(false);
    if (huge.ok === false) expect(huge.error).toMatch(/15 MB/);
  });

  it('prepares stock speech through a mocked fetch and never calls the network itself', async () => {
    const calls: string[] = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method || 'GET'} ${url}`);
      if (String(url).endsWith('/american-english')) {
        expect(JSON.parse(String(init?.body))).toEqual({ prompt: 'Hello there', voice: 'af_heart', speed: 1 });
        return new Response(JSON.stringify({
          request_id: 'speech-1',
          status_url: 'https://queue.example/speech-1/status',
          response_url: 'https://queue.example/speech-1',
        }), { status: 200 });
      }
      if (String(url).endsWith('/status')) {
        return new Response(JSON.stringify({ status: 'COMPLETED' }), { status: 200 });
      }
      return new Response(JSON.stringify({ audio: { url: 'https://cdn.example/speech.wav' } }), { status: 200 });
    }) as typeof fetch;

    const url = await prepareTalkingSpeech({
      script: 'Hello there',
      voiceId: 'warm-female',
      key: 'test-key',
      fetchImpl,
      sleep: async () => {},
    });
    expect(url).toBe('https://cdn.example/speech.wav');
    expect(calls[0]).toContain(STOCK_TTS_ENDPOINT);
    expect(calls.join('\n')).not.toContain('fal.run/fal-ai/kling');

    const failed = (async () => new Response('no', { status: 500 })) as typeof fetch;
    await expect(prepareTalkingSpeech({
      script: 'Hello there',
      voiceId: 'bright-female',
      key: 'test-key',
      fetchImpl: failed,
      sleep: async () => {},
    })).rejects.toMatchObject({ name: 'ChargedError', message: 'The voice could not be prepared.' });
    try {
      await prepareTalkingSpeech({
        script: 'Hello there',
        voiceId: 'bright-female',
        key: 'test-key',
        fetchImpl: failed,
        sleep: async () => {},
      });
    } catch (error) {
      expect(error).toBeInstanceOf(ChargedError);
      expect((error as Error).message).not.toMatch(/kokoro|kling|fal-ai/);
    }
  });
});

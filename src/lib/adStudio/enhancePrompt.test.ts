import { describe, expect, it } from 'vitest';
import {
  bytesToBase64,
  firstTextProvider,
  imageMime,
  inlineReferenceImages,
  MAX_INLINE_IMAGE_BYTES,
} from '../../../supabase/functions/_shared/textProviders';

const env = (values: Record<string, string>) => (name: string) => values[name];

describe('enhance-prompt provider order', () => {
  it('prefers Gemini ahead of every other configured key', () => {
    expect(firstTextProvider(env({
      GROQ_API_KEY: 'groq',
      OPENAI_API_KEY: 'openai',
      GOOGLE_GEMINI_API_KEY: 'gemini',
      ANTHROPIC_API_KEY: 'anthropic',
      LOVABLE_API_KEY: 'lovable',
    }))).toBe('gemini');
    expect(firstTextProvider(env({
      GEMINI_API_KEY: 'gemini',
      GROQ_API_KEY: 'groq',
    }))).toBe('gemini');
  });

  it('falls through the remaining providers when Gemini is unset', () => {
    expect(firstTextProvider(env({ GROQ_API_KEY: 'groq', OPENAI_API_KEY: 'openai' }))).toBe('groq');
    expect(firstTextProvider(env({ OPENAI_API_KEY: 'openai' }))).toBe('openai');
    expect(firstTextProvider(env({ ANTHROPIC_API_KEY: 'anthropic' }))).toBe('anthropic');
    expect(firstTextProvider(env({ LOVABLE_API_KEY: 'lovable' }))).toBe('lovable');
    expect(firstTextProvider(env({}))).toBeNull();
  });
});

describe('enhance-prompt reference images', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x11, 0x22]);

  it('encodes bytes without putting the whole buffer in one call', () => {
    const bytes = new Uint8Array(40_000);
    bytes[0] = 65;
    bytes[39_999] = 66;
    const encoded = bytesToBase64(bytes);
    expect(encoded.length).toBeGreaterThan(1000);
    expect(atob(encoded).charCodeAt(0)).toBe(65);
    expect(atob(encoded).charCodeAt(39_999)).toBe(66);
  });

  it('inlines a fetched image and skips failures and oversized files', async () => {
    const fetchImpl = async (url: string) => {
      if (url.endsWith('/big.jpg')) {
        return {
          ok: true,
          headers: { get: (name: string) => (name === 'content-length' ? String(MAX_INLINE_IMAGE_BYTES + 1) : null) },
          arrayBuffer: async () => jpeg.buffer,
        };
      }
      if (url.endsWith('/missing.jpg')) {
        return { ok: false, headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(0) };
      }
      return {
        ok: true,
        headers: { get: (name: string) => (name === 'content-type' ? 'image/jpeg' : null) },
        arrayBuffer: async () => jpeg.buffer,
      };
    };
    const parts = await inlineReferenceImages(
      ['https://cdn.example/photo.jpg', 'https://cdn.example/missing.jpg', 'https://cdn.example/big.jpg'],
      fetchImpl,
    );
    expect(parts).toHaveLength(1);
    expect(parts[0].inlineData.mimeType).toBe('image/jpeg');
    expect(parts[0].inlineData.data).toBe(bytesToBase64(jpeg));
    expect(parts[0]).not.toHaveProperty('fileData');
    expect(imageMime(jpeg, null)).toBe('image/jpeg');
  });
});

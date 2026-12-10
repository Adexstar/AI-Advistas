// Provider order and reference-image encoding for enhance-prompt.
// Gemini is first whenever a key is set. Remote image URLs are inlined:
// the Gemini API rejects ordinary https links in fileUri.

export type TextProviderId = 'gemini' | 'groq' | 'openai' | 'anthropic' | 'lovable';

export type EnvLookup = (name: string) => string | undefined;

/** Gemini, then Groq, OpenAI, Anthropic, and Lovable. */
export function firstTextProvider(env: EnvLookup): TextProviderId | null {
  if (env('GOOGLE_GEMINI_API_KEY') || env('GEMINI_API_KEY')) return 'gemini';
  if (env('GROQ_API_KEY')) return 'groq';
  if (env('OPENAI_API_KEY')) return 'openai';
  if (env('ANTHROPIC_API_KEY')) return 'anthropic';
  if (env('LOVABLE_API_KEY')) return 'lovable';
  return null;
}

export const MAX_INLINE_IMAGE_BYTES = 4 * 1024 * 1024;

export interface InlineImagePart {
  inlineData: { mimeType: string; data: string };
}

/** Base64 in chunks so a multi-megabyte photo cannot overflow the call stack. */
export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let index = 0; index < bytes.length; index += chunkSize) {
    const chunk = bytes.subarray(index, Math.min(bytes.length, index + chunkSize));
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function imageMime(bytes: Uint8Array, header: string | null | undefined): string | null {
  const declared = header?.split(';')[0]?.trim().toLowerCase() ?? '';
  if (declared.startsWith('image/')) return declared;
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (
    bytes.length >= 12
    && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) return 'image/webp';
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif';
  return null;
}

type FetchResponse = {
  ok: boolean;
  headers: { get(name: string): string | null };
  body?: { getReader?: () => ReadableStreamDefaultReader<Uint8Array> } | null;
  arrayBuffer: () => Promise<ArrayBuffer>;
};

async function readLimited(response: FetchResponse, maxBytes: number): Promise<Uint8Array | null> {
  const declared = Number(response.headers.get('content-length') || 0);
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  const reader = response.body?.getReader?.();
  if (!reader) {
    const buffer = new Uint8Array(await response.arrayBuffer());
    return buffer.byteLength > 0 && buffer.byteLength <= maxBytes ? buffer : null;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  if (total === 0) return null;
  const buffer = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return buffer;
}

/**
 * Fetch each reference and return Gemini inlineData parts.
 * A URL that fails, times out, or is over the size cap is skipped.
 */
export async function inlineReferenceImages(
  urls: string[],
  fetchImpl: (input: string, init?: { signal?: AbortSignal }) => Promise<FetchResponse> = fetch,
  options: { maxBytes?: number; timeoutMs?: number } = {},
): Promise<InlineImagePart[]> {
  const maxBytes = options.maxBytes ?? MAX_INLINE_IMAGE_BYTES;
  const timeoutMs = options.timeoutMs ?? 8000;
  const parts: InlineImagePart[] = [];
  for (const url of urls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url, { signal: controller.signal });
      if (!response.ok) continue;
      const bytes = await readLimited(response, maxBytes);
      if (!bytes) continue;
      const mimeType = imageMime(bytes, response.headers.get('content-type'));
      if (!mimeType) continue;
      parts.push({ inlineData: { mimeType, data: bytesToBase64(bytes) } });
    } catch {
      /* Skip this reference and keep the ones that did load. */
    } finally {
      clearTimeout(timer);
    }
  }
  return parts;
}

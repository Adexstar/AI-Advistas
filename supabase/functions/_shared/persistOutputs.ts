// Best-effort copy of provider output into the private media-library bucket.
// A failed copy is logged and swallowed, except a quota rejection: that is
// rethrown so the caller can refund the hold. The file was not kept.

export const MEDIA_BUCKET = 'media-library';
export const MAX_MEDIA_BYTES = 50 * 1024 * 1024;

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/aac': 'aac',
};

/** Raised when storage refuses the object because the plan quota is full. */
export class StorageFullError extends Error {
  readonly code = 'storage_full';
  constructor(message = 'Your media storage is full.') {
    super(message);
    this.name = 'StorageFullError';
  }
}

export function isStorageFullError(error: unknown): boolean {
  if (error instanceof StorageFullError) return true;
  if (!error || typeof error !== 'object') return false;
  const row = error as { code?: unknown; message?: unknown; name?: unknown; error?: unknown };
  if (row.code === 'storage_full' || row.name === 'StorageFullError') return true;
  const text = `${typeof row.message === 'string' ? row.message : ''} ${typeof row.error === 'string' ? row.error : ''}`;
  return /\bstorage_full\b/i.test(text);
}

export interface PersistDeps {
  userId: string;
  ledgerId: string;
  download: (url: string) => Promise<Response>;
  upload: (path: string, body: Uint8Array | ReadableStream<Uint8Array>, contentType: string, sizeBytes: number) => Promise<void>;
  settle: (result: Record<string, unknown>) => Promise<void>;
  log: () => void;
  /** When set, replaces the generations/ path for this object. */
  pathFor?: (index: number, extension: string) => string;
}

export function outputUrls(asset: unknown): string[] {
  if (!asset || typeof asset !== 'object') return [];
  const data = asset as Record<string, unknown>;
  const urls: string[] = [];
  const push = (value: unknown) => {
    if (typeof value !== 'string' || !value.startsWith('http') || urls.includes(value)) return;
    urls.push(value);
  };
  push(data.videoUrl);
  push(data.imageUrl);
  if (Array.isArray(data.images)) data.images.forEach(push);
  return urls;
}

export function extensionFor(contentType: string): string {
  const mime = contentType.split(';')[0].trim().toLowerCase();
  if (EXTENSIONS[mime]) return EXTENSIONS[mime];
  const match = /^(image|video|audio)\/([a-z0-9]+)$/.exec(mime);
  if (!match) return 'bin';
  if (match[2] === 'jpeg') return 'jpg';
  return match[2];
}

export function generationPath(userId: string, ledgerId: string, index: number, extension: string): string {
  return `${userId}/generations/${ledgerId}-${index}.${extension}`;
}

function safeLog(deps: PersistDeps): void {
  try {
    deps.log();
  } catch {
    // A log must never fail the generation.
  }
}

function declaredLength(response: Response): number | null {
  const raw = response.headers.get('content-length');
  if (!raw) return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return null;
  return value;
}

async function readCapped(body: ReadableStream<Uint8Array>, max: number): Promise<Uint8Array | null> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value?.byteLength) continue;
      total += value.byteLength;
      if (total > max) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

async function storeOne(url: string, index: number, deps: PersistDeps): Promise<string | null> {
  const response = await deps.download(url);
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error('download failed');
  }
  const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const allowed = contentType.startsWith('image/') || contentType.startsWith('video/') || contentType.startsWith('audio/');
  if (!allowed || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    safeLog(deps);
    return null;
  }
  const length = declaredLength(response);
  if (length === 0 || (length !== null && length > MAX_MEDIA_BYTES)) {
    await response.body.cancel().catch(() => undefined);
    safeLog(deps);
    return null;
  }
  const extension = extensionFor(contentType);
  const path = deps.pathFor ? deps.pathFor(index, extension) : generationPath(deps.userId, deps.ledgerId, index, extension);
  if (length !== null) {
    await deps.upload(path, response.body, contentType, length);
    return path;
  }
  const buffered = await readCapped(response.body, MAX_MEDIA_BYTES);
  if (!buffered) {
    safeLog(deps);
    return null;
  }
  await deps.upload(path, buffered, contentType, buffered.byteLength);
  return path;
}

export async function persistOutputs(asset: unknown, deps: PersistDeps): Promise<void> {
  try {
    const urls = outputUrls(asset);
    if (urls.length === 0) return;
    const paths: string[] = [];
    let failed = false;
    for (let index = 0; index < urls.length; index += 1) {
      try {
        const saved = await storeOne(urls[index], index, deps);
        if (saved) paths.push(saved);
      } catch (error) {
        if (isStorageFullError(error)) throw error;
        failed = true;
        safeLog(deps);
      }
    }
    if (failed || paths.length === 0) return;
    const record = asset && typeof asset === 'object' && !Array.isArray(asset)
      ? asset as Record<string, unknown>
      : null;
    const stored = { ...(record ?? {}), paths };
    if (record) record.paths = paths;
    await deps.settle(stored);
  } catch (error) {
    if (isStorageFullError(error)) throw error;
    safeLog(deps);
  }
}

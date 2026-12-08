// Files attached on the opening screen. They go to the private `media-library`
// bucket (owner folder) and into `media_assets`, so the editor's Uploads panel
// sees them too.

import { supabase } from '@/integrations/supabase/client';
import { signedMediaUrl } from '@/lib/mediaUrl';
import { mediaStorageFromUsedBytes, sumStorageUsageBytes, type MediaStorageSnapshot } from '@/services/billing/storageQuota';
import { storageFullNotice, type PlanSlug } from '@/services/billing/lockedPlan';
import type { AttachedFile, FileKind } from './sessions';

/**
 * Matches `storage.buckets.file_size_limit` for `media-library`.
 * Supabase Free plan's global upload cap is also 50 MB and takes precedence
 * if a bucket limit is set higher, so the client rejects the same ceiling.
 */
export const MAX_UPLOAD_MB = 50;
export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
export const MAX_IMAGE_MB = MAX_UPLOAD_MB;
export const MAX_VIDEO_MB = MAX_UPLOAD_MB;

export const UPLOADS_NOT_READY = "Uploads aren't set up yet";

export type UploadKind = Exclude<FileKind, 'design'> | 'audio';

export const ACCEPT: Record<UploadKind, string> = {
  image: 'image/png,image/jpeg,image/webp,image/gif',
  video: 'video/mp4,video/quicktime,video/webm',
  logo: 'image/png,image/jpeg,image/webp,image/svg+xml',
  audio: 'audio/*',
};

export function fileTooLargeMessage(name: string): string {
  return `${name} is larger than ${MAX_UPLOAD_MB} MB.`;
}

export function unsupportedTypeMessage(name: string): string {
  return `${name} isn't a supported file. Use a photo, video, or audio file.`;
}

export const UPLOAD_NETWORK_MESSAGE = 'The upload failed. Check your connection and try again.';
export const STORAGE_FULL_UPLOAD = 'Your media storage is full.';
const STORAGE_USAGE_UNAVAILABLE = 'Could not check media storage. Try again before uploading.';
const MEDIA_BUCKET = 'media-library';

export function isStorageFullMessage(value: string): boolean {
  return /media storage is full|\bstorage_full\b/i.test(value);
}

export function checkFile(file: File, kind: UploadKind): string | null {
  if (kind === 'video' && !file.type.startsWith('video/')) return `${file.name} is not a video.`;
  if (kind === 'audio' && !file.type.startsWith('audio/')) return `${file.name} is not an audio file.`;
  if ((kind === 'image' || kind === 'logo') && !file.type.startsWith('image/')) return `${file.name} is not an image.`;
  if (file.size > MAX_UPLOAD_BYTES) return fileTooLargeMessage(file.name);
  return null;
}

/** Kind inferred from the browser mime type, for library and panel uploads. */
export function uploadKindOf(file: File): UploadKind | null {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('audio/')) return 'audio';
  return null;
}

/** Client-side size and type check when the caller does not already know the kind. */
export function checkUpload(file: File): string | null {
  const kind = uploadKindOf(file);
  if (!kind) return unsupportedTypeMessage(file.name);
  return checkFile(file, kind);
}

export async function readMediaStorageSnapshot(userId: string, plan: PlanSlug): Promise<MediaStorageSnapshot> {
  const usedBytes = await sumStorageUsageBytes(userId, async (path, options) => {
    const { data, error } = await supabase.storage.from(MEDIA_BUCKET).list(path, options);
    return { data, error };
  });
  return mediaStorageFromUsedBytes(usedBytes, plan);
}

export async function assertMediaStorageCapacity(userId: string, incomingBytes: number, plan: PlanSlug): Promise<void> {
  let snapshot: MediaStorageSnapshot;
  try {
    snapshot = await readMediaStorageSnapshot(userId, plan);
  } catch {
    throw new Error(STORAGE_USAGE_UNAVAILABLE);
  }
  const requiredBytes = Math.max(1, Number.isFinite(incomingBytes) ? incomingBytes : 1);
  if (snapshot.usedBytes + requiredBytes > snapshot.quotaBytes) {
    throw new Error(storageFullNotice(plan).message);
  }
}

interface ErrorParts {
  message: string;
  status: number;
  name: string;
  code: string;
}

function readError(error: unknown): ErrorParts {
  if (typeof error === 'string') return { message: error, status: 0, name: '', code: '' };
  if (!error || typeof error !== 'object') return { message: '', status: 0, name: '', code: '' };
  const row = error as { message?: unknown; error?: unknown; status?: unknown; statusCode?: unknown; name?: unknown; code?: unknown };
  const message = typeof row.message === 'string' ? row.message : typeof row.error === 'string' ? row.error : '';
  const statusCodeText = typeof row.statusCode === 'string' ? row.statusCode : '';
  const code = typeof row.code === 'string' ? row.code : Number.isNaN(Number(statusCodeText)) ? statusCodeText : '';
  const statusFromField = typeof row.status === 'number' ? row.status : Number(row.status);
  const statusFromCode = typeof row.statusCode === 'number' ? row.statusCode : Number(row.statusCode);
  const status = Number.isFinite(statusFromField) && statusFromField > 0
    ? statusFromField
    : Number.isFinite(statusFromCode) ? statusFromCode : 0;
  const name = typeof row.name === 'string' ? row.name : '';
  return { message, status, name, code };
}

function isNetworkFailure(error: unknown, parts: ErrorParts): boolean {
  if (parts.name === 'StorageUnknownError') return true;
  if (error instanceof TypeError && /fetch|network|load failed/i.test(parts.message)) return true;
  return /failed to fetch|networkerror|network request failed|load failed|econnreset|econnrefused|enotfound/i.test(parts.message);
}

/** Plain-English text for a storage failure. Client-side checkFile messages pass through. */
export function uploadErrorMessage(error: unknown, name = 'This file'): string {
  const parts = readError(error);
  const blob = `${parts.message} ${parts.code}`.toLowerCase();
  if (blob.includes('bucket not found') || parts.code === 'NoSuchBucket') return UPLOADS_NOT_READY;
  if (blob.includes('storage_full')) return STORAGE_FULL_UPLOAD;
  if (
    parts.status === 413
    || blob.includes('entitytoolarge')
    || blob.includes('payload too large')
    || blob.includes('exceeded the maximum allowed size')
  ) {
    return fileTooLargeMessage(name);
  }
  if (
    parts.status === 415
    || blob.includes('invalidmimetype')
    || /mime type .+ is not supported/.test(blob)
    || blob.includes('invalid mime type')
  ) {
    return unsupportedTypeMessage(name);
  }
  if (isNetworkFailure(error, parts)) return UPLOAD_NETWORK_MESSAGE;
  if (parts.message) return parts.message;
  return 'The file could not be uploaded. Try again.';
}

const attachmentId = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `file-${Math.random().toString(36).slice(2, 10)}`;

export interface StoredUpload {
  id: string;
  kind: UploadKind;
  name: string;
  url: string;
  path: string;
  mime: string;
}

export async function uploadAttachment<K extends UploadKind>(userId: string, file: File, kind: K, plan: PlanSlug): Promise<StoredUpload & { kind: K }> {
  const problem = checkFile(file, kind);
  if (problem) throw new Error(problem);
  await assertMediaStorageCapacity(userId, file.size, plan);
  const safe = file.name.replace(/[^\w.-]+/g, '_');
  const path = `${userId}/ad-studio/${Date.now()}-${safe}`;
  const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, file, { upsert: false, contentType: file.type });
  if (error) throw new Error(uploadErrorMessage(error, file.name));
  let url: string;
  try {
    url = await signedMediaUrl(path);
  } catch (failure) {
    throw new Error(uploadErrorMessage(failure, file.name));
  }
  // Best effort: the editor's Uploads panel reads this table.
  await supabase.from('media_assets').insert({
    user_id: userId,
    name: file.name,
    type: kind === 'video' ? 'video' : kind === 'audio' ? 'audio' : 'image',
    file_path: path,
    file_url: url,
    file_size: file.size,
    mime_type: file.type,
    source: 'upload',
  } as never);
  return { id: attachmentId(), kind, name: file.name, url, path, mime: file.type };
}

export function designAttachment(design: { id: string; name: string; preview_url: string | null }): AttachedFile {
  return { id: attachmentId(), kind: 'design', name: design.name || 'Design', url: design.preview_url || '', designId: design.id };
}

/** Pictures usable as scene images: product photos and design previews. */
export function imageUrlsOf(files: AttachedFile[]): string[] {
  return files.filter((file) => (file.kind === 'image' || file.kind === 'design') && file.url).map((file) => file.url);
}

export function logoUrlOf(files: AttachedFile[]): string | null {
  return files.find((file) => file.kind === 'logo' && file.url)?.url ?? null;
}

import { beforeEach, describe, expect, it, vi } from 'vitest';

const storageUpload = vi.hoisted(() => vi.fn());
const storageList = vi.hoisted(() => vi.fn(async () => ({ data: [], error: null })));
const signedMediaUrl = vi.hoisted(() => vi.fn());
const insert = vi.hoisted(() => vi.fn(async () => ({ error: null })));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    storage: { from: () => ({ upload: storageUpload, list: storageList }) },
    from: () => ({ insert }),
  },
}));

vi.mock('@/lib/mediaUrl', () => ({
  signedMediaUrl,
}));

import {
  MAX_UPLOAD_MB,
  STORAGE_FULL_UPLOAD,
  UPLOAD_NETWORK_MESSAGE,
  UPLOADS_NOT_READY,
  checkFile,
  checkUpload,
  fileTooLargeMessage,
  unsupportedTypeMessage,
  uploadAttachment,
  uploadErrorMessage,
} from './uploads';

const file = (name: string, type: string, mb: number) => Object.defineProperty(new File(['x'], name, { type }), 'size', { value: mb * 1024 * 1024 }) as File;

describe('client-side upload checks', () => {
  it('accepts photos, SVG logos, video, and audio at the 50 MB ceiling', () => {
    expect(MAX_UPLOAD_MB).toBe(50);
    expect(checkFile(file('a.png', 'image/png', 50), 'image')).toBeNull();
    expect(checkFile(file('logo.svg', 'image/svg+xml', 1), 'logo')).toBeNull();
    expect(checkFile(file('clip.mp4', 'video/mp4', 50), 'video')).toBeNull();
    expect(checkFile(file('voice.mp3', 'audio/mpeg', 50), 'audio')).toBeNull();
    expect(checkUpload(file('take.wav', 'audio/wav', 2))).toBeNull();
  });

  it('rejects the wrong type before an upload', () => {
    expect(checkFile(file('notes.pdf', 'application/pdf', 1), 'image')).toBe('notes.pdf is not an image.');
    expect(checkFile(file('clip.mp4', 'video/mp4', 1), 'image')).toBe('clip.mp4 is not an image.');
    expect(checkFile(file('photo.png', 'image/png', 1), 'video')).toBe('photo.png is not a video.');
    expect(checkFile(file('photo.png', 'image/png', 1), 'audio')).toBe('photo.png is not an audio file.');
    expect(checkFile(file('logo.txt', 'text/plain', 1), 'logo')).toBe('logo.txt is not an image.');
    expect(checkUpload(file('notes.pdf', 'application/pdf', 1))).toBe(unsupportedTypeMessage('notes.pdf'));
  });

  it('rejects files over 50 MB and states the limit', () => {
    expect(checkFile(file('huge.png', 'image/png', 50.1), 'image')).toBe(fileTooLargeMessage('huge.png'));
    expect(checkFile(file('huge.mp4', 'video/mp4', 51), 'video')).toBe('huge.mp4 is larger than 50 MB.');
    expect(checkFile(file('huge.mp3', 'audio/mpeg', 80), 'audio')).toBe(fileTooLargeMessage('huge.mp3'));
    expect(checkUpload(file('huge.svg', 'image/svg+xml', 60))).toBe('huge.svg is larger than 50 MB.');
  });
});

describe('upload error mapping', () => {
  it('says when the bucket is missing', () => {
    expect(uploadErrorMessage({ message: 'Bucket not found', status: 404, statusCode: '404' })).toBe(UPLOADS_NOT_READY);
    expect(uploadErrorMessage({ message: 'Not found', statusCode: 'NoSuchBucket', code: 'NoSuchBucket' })).toBe(UPLOADS_NOT_READY);
  });

  it('states the 50 MB limit when storage rejects the size', () => {
    const error = Object.assign(new Error('The object exceeded the maximum allowed size'), { status: 413, statusCode: '413', name: 'StorageApiError' });
    expect(uploadErrorMessage(error, 'clip.mp4')).toBe('clip.mp4 is larger than 50 MB.');
    expect(uploadErrorMessage({ message: 'Payload too large', status: 413 }, 'voice.mp3')).toBe(fileTooLargeMessage('voice.mp3'));
  });

  it('names an unsupported type', () => {
    expect(uploadErrorMessage({ message: 'mime type application/pdf is not supported', status: 415, statusCode: '415' }, 'notes.pdf'))
      .toBe(unsupportedTypeMessage('notes.pdf'));
    expect(uploadErrorMessage({ message: 'Invalid mime type', statusCode: 'InvalidMimeType', code: 'InvalidMimeType' }, 'notes.pdf'))
      .toBe("notes.pdf isn't a supported file. Use a photo, video, or audio file.");
  });

  it('names a network failure and leaves other storage errors readable', () => {
    expect(uploadErrorMessage(Object.assign(new Error('Failed to fetch'), { name: 'StorageUnknownError' }))).toBe(UPLOAD_NETWORK_MESSAGE);
    expect(uploadErrorMessage(new TypeError('Failed to fetch'))).toBe(UPLOAD_NETWORK_MESSAGE);
    expect(uploadErrorMessage({ message: 'Object not found', status: 404, statusCode: '404' })).toBe('Object not found');
  });
});

describe('uploadAttachment', () => {
  beforeEach(() => {
    storageUpload.mockReset();
    storageList.mockReset();
    storageList.mockResolvedValue({ data: [], error: null });
    signedMediaUrl.mockReset();
    insert.mockClear();
    signedMediaUrl.mockResolvedValue('https://cdn.example/signed');
    storageUpload.mockResolvedValue({ error: null });
  });

  it('returns the signed url for a photo, an SVG logo, and audio', async () => {
    const photo = await uploadAttachment('user-1', file('Bottle.png', 'image/png', 1), 'image', 'free');
    expect(photo.url).toBe('https://cdn.example/signed');
    expect(photo.kind).toBe('image');
    expect(storageUpload).toHaveBeenCalledWith(expect.stringMatching(/^user-1\/ad-studio\/\d+-Bottle\.png$/), expect.any(File), {
      upsert: false,
      contentType: 'image/png',
    });

    const logo = await uploadAttachment('user-1', file('mark.svg', 'image/svg+xml', 1), 'logo', 'free');
    expect(logo.kind).toBe('logo');
    expect(logo.mime).toBe('image/svg+xml');

    const audio = await uploadAttachment('user-1', file('bed.mp3', 'audio/mpeg', 2), 'audio', 'free');
    expect(audio.kind).toBe('audio');
    expect(audio.url).toBe('https://cdn.example/signed');
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ type: 'audio', mime_type: 'audio/mpeg', source: 'upload' }));
  });

  it('throws the plain-English storage errors and does not upload an illegal file', async () => {
    storageUpload.mockResolvedValueOnce({ error: { message: 'Bucket not found', status: 404, statusCode: '404' } });
    await expect(uploadAttachment('user-1', file('a.png', 'image/png', 1), 'image', 'free')).rejects.toThrow(UPLOADS_NOT_READY);

    storageUpload.mockResolvedValueOnce({ error: Object.assign(new Error('The object exceeded the maximum allowed size'), { status: 413, name: 'StorageApiError' }) });
    await expect(uploadAttachment('user-1', file('a.mp4', 'video/mp4', 1), 'video', 'free')).rejects.toThrow('a.mp4 is larger than 50 MB.');

    storageUpload.mockResolvedValueOnce({ error: { message: 'storage_full', status: 400, code: 'check_violation' } });
    await expect(uploadAttachment('user-1', file('a.png', 'image/png', 1), 'image', 'free')).rejects.toThrow(STORAGE_FULL_UPLOAD);

    storageUpload.mockResolvedValueOnce({ error: { message: 'mime type text/plain is not supported', status: 415 } });
    await expect(uploadAttachment('user-1', file('a.png', 'image/png', 1), 'image', 'free')).rejects.toThrow(unsupportedTypeMessage('a.png'));

    signedMediaUrl.mockRejectedValueOnce(Object.assign(new Error('Failed to fetch'), { name: 'StorageUnknownError' }));
    storageUpload.mockResolvedValueOnce({ error: null });
    await expect(uploadAttachment('user-1', file('a.png', 'image/png', 1), 'image', 'free')).rejects.toThrow(UPLOAD_NETWORK_MESSAGE);

    storageUpload.mockClear();
    await expect(uploadAttachment('user-1', file('huge.png', 'image/png', 60), 'image', 'free')).rejects.toThrow(fileTooLargeMessage('huge.png'));
    expect(storageUpload).not.toHaveBeenCalled();
  });

  it('refuses an upload that would exceed the Free storage limit before writing the file', async () => {
    storageList.mockResolvedValueOnce({
      data: [{ id: 'existing', name: 'large.jpg', metadata: { size: 5368709120 } }],
      error: null,
    });
    await expect(uploadAttachment('user-1', file('new.png', 'image/png', 1), 'image', 'free'))
      .rejects.toThrow('Your 5 GB of media storage is full.');
    expect(storageUpload).not.toHaveBeenCalled();
  });

  it('fails closed when current storage usage cannot be read', async () => {
    storageList.mockResolvedValueOnce({ data: null, error: new Error('offline') });
    await expect(uploadAttachment('user-1', file('new.png', 'image/png', 1), 'image', 'free'))
      .rejects.toThrow('Could not check media storage. Try again before uploading.');
    expect(storageUpload).not.toHaveBeenCalled();
  });
});

import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Download, Eye, Image as ImageIcon, Images, Loader2, PenTool, Play, Search, Video } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { useMediaAssets, type MediaAsset } from '@/hooks/useMediaLibrary';
import { toast } from '@/hooks/use-toast';
import { downloadDataUrl } from '@/lib/adStudio/build';
import { editorStartUrl, setPendingEditorUpload } from '@/lib/designHome';
import { cn } from '@/lib/utils';
import { filterStudioLibrary, libraryAssetUrl, videoBadgeLabel, type LibraryFilter } from '@/components/ad-studio/libraryAssets';

const FILTERS: { id: LibraryFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'image', label: 'Images' },
  { id: 'video', label: 'Videos' },
];

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUse: (asset: MediaAsset) => boolean;
}

export const AdStudioLibraryDrawer: React.FC<Props> = ({ open, onOpenChange, onUse }) => {
  const navigate = useNavigate();
  const library = useMediaAssets();
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [query, setQuery] = useState('');
  const [preview, setPreview] = useState<MediaAsset | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const assets = library.data ?? [];
  const items = filterStudioLibrary(assets, filter, query);
  const loading = library.isLoading && !library.data;
  const failed = library.isError && !library.data;

  const downloadAsset = async (asset: MediaAsset) => {
    const url = libraryAssetUrl(asset);
    if (!url) {
      toast({ title: 'Nothing to download', description: asset.name, variant: 'destructive' });
      return;
    }
    setDownloadingId(asset.id);
    try {
      await downloadDataUrl(url, asset.name || 'advista');
    } catch (error) {
      const description = error instanceof Error && error.message ? error.message : 'Try again.';
      toast({ title: 'Download failed', description, variant: 'destructive' });
    } finally {
      setDownloadingId((current) => (current === asset.id ? null : current));
    }
  };

  const openInEditor = async (asset: MediaAsset) => {
    const url = libraryAssetUrl(asset);
    const kind = asset.type === 'video' ? 'video' : asset.type === 'image' ? 'image' : null;
    if (!url || !kind) {
      toast({ title: 'That file cannot open in the editor', variant: 'destructive' });
      return;
    }
    setOpeningId(asset.id);
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error('The file could not be opened.');
      const blob = await response.blob();
      const type = asset.mime_type || blob.type || (kind === 'video' ? 'video/mp4' : 'image/png');
      const file = new File([blob], asset.name || (kind === 'video' ? 'video.mp4' : 'image.png'), { type });
      setPendingEditorUpload(file);
      navigate(editorStartUrl({
        preset: kind === 'video' ? 'reels' : 'instagramPortrait',
        mode: kind === 'video' ? 'video' : 'photo',
        upload: true,
      }));
    } catch (error) {
      const description = error instanceof Error && error.message ? error.message : 'Try again.';
      toast({ title: 'Could not open in the editor', description, variant: 'destructive' });
    } finally {
      setOpeningId((current) => (current === asset.id ? null : current));
    }
  };

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          data-testid="ad-studio-library-drawer"
          className="flex h-full w-full max-w-full flex-col gap-0 overflow-hidden border-l border-white/10 bg-[#0c0c11] p-0 text-white shadow-[0_0_40px_rgba(0,0,0,0.45)] sm:max-w-[440px]"
        >
          <SheetHeader className="shrink-0 space-y-1 border-b border-white/10 px-4 pb-3 pr-12 pt-4 text-left">
            <SheetTitle className="flex items-center gap-2 text-[17px] font-semibold text-white">
              <Images className="h-4 w-4 text-[#c4b5fd]" aria-hidden />
              Library
            </SheetTitle>
            <SheetDescription className="text-[13px] text-white/50">
              Previous images and videos, newest first.
            </SheetDescription>
            <Link
              to="/media-library"
              className="inline-flex w-fit text-[12px] font-medium text-[#c4b5fd] underline-offset-2 hover:underline"
            >
              Open full Media Library
            </Link>
          </SheetHeader>

          <div className="shrink-0 px-4 pb-2 pt-3">
            <div className="grid grid-cols-3 rounded-xl border border-white/[0.08] bg-white/[0.05] p-1" role="tablist" aria-label="Library filter">
              {FILTERS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={filter === item.id}
                  onClick={() => setFilter(item.id)}
                  className={cn(
                    'h-8 rounded-[9px] text-[13px] font-medium transition',
                    filter === item.id
                      ? 'border border-[#8b5cf6]/40 bg-gradient-to-r from-[#7d5cff]/30 to-[#c084fc]/20 text-white'
                      : 'text-white/55 hover:text-white/90',
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <label className="relative mt-3 block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/35" aria-hidden />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search by name or prompt"
                aria-label="Search library"
                className="h-10 w-full rounded-xl border border-white/10 bg-white/[0.04] pl-9 pr-3 text-[16px] text-white outline-none placeholder:text-white/35 focus:border-[#8b5cf6] sm:text-[14px]"
              />
            </label>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
            {loading && (
              <div className="grid grid-cols-2 gap-3" data-testid="library-loading" role="status" aria-label="Loading library">
                {Array.from({ length: 6 }).map((_, index) => (
                  <div key={index}>
                    <Skeleton className="aspect-square rounded-xl border-white/10 bg-white/[0.06]" />
                    <Skeleton className="mt-2 h-3 w-3/4 border-white/10 bg-white/[0.06]" />
                  </div>
                ))}
              </div>
            )}

            {failed && (
              <div className="rounded-2xl border border-dashed border-white/15 px-4 py-10 text-center">
                <p className="text-[14px] font-medium text-white">Couldn’t load your library</p>
                <p className="mt-1 text-[13px] text-white/50">Check your connection and try again.</p>
                <button
                  type="button"
                  onClick={() => void library.refetch()}
                  className="mt-4 inline-flex h-9 items-center rounded-xl border border-white/15 px-3 text-[13px] font-medium text-white hover:bg-white/10"
                >
                  Try again
                </button>
              </div>
            )}

            {!loading && !failed && items.length === 0 && (
              <div className="rounded-2xl border border-dashed border-white/15 bg-white/[0.03] px-4 py-10 text-center">
                <div className="mx-auto grid h-11 w-11 place-items-center rounded-2xl bg-[#7d5cff]/15 text-[#c4b5fd]">
                  {filter === 'video' ? <Video className="h-5 w-5" aria-hidden /> : <ImageIcon className="h-5 w-5" aria-hidden />}
                </div>
                <p className="mt-3 text-[14px] font-medium text-white">
                  {query.trim()
                    ? 'No matches'
                    : filter === 'image'
                      ? 'No images yet'
                      : filter === 'video'
                        ? 'No videos yet'
                        : 'No images or videos yet'}
                </p>
                <p className="mt-1 text-[13px] leading-snug text-white/50">
                  {query.trim()
                    ? 'Try another name or prompt.'
                    : 'Files you generate and upload show up here.'}
                </p>
              </div>
            )}

            {!loading && !failed && items.length > 0 && (
              <ul className="grid grid-cols-2 gap-3">
                {items.map((asset) => (
                  <li key={asset.id} className="min-w-0">
                    <LibraryCard
                      asset={asset}
                      busyEditor={openingId === asset.id}
                      busyDownload={downloadingId === asset.id}
                      onPreview={() => setPreview(asset)}
                      onUse={() => {
                        if (onUse(asset)) onOpenChange(false);
                      }}
                      onEdit={() => void openInEditor(asset)}
                      onDownload={() => void downloadAsset(asset)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="shrink-0 border-t border-white/10 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <Link
              to="/media-library"
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-white/15 text-[14px] font-medium text-[#c4b5fd] transition hover:bg-white/10 hover:text-white"
            >
              <ImageIcon className="h-4 w-4" aria-hidden />
              Open full Media Library
            </Link>
          </div>
        </SheetContent>
      </Sheet>

      <Dialog open={!!preview} onOpenChange={(next) => !next && setPreview(null)}>
        <DialogContent className="max-w-3xl border-white/10 bg-[#0c0c11] text-white sm:rounded-2xl">
          {preview && (
            <>
              <DialogHeader>
                <DialogTitle className="truncate pr-6 text-white">{preview.name}</DialogTitle>
                <DialogDescription className="text-white/50">
                  {preview.type === 'video' ? 'Video preview' : 'Image preview'}
                </DialogDescription>
              </DialogHeader>
              <div className="relative overflow-hidden rounded-xl bg-black">
                {preview.type === 'video' ? (
                  <video
                    src={libraryAssetUrl(preview)}
                    controls
                    playsInline
                    className="max-h-[70vh] w-full bg-black object-contain"
                    aria-label={`Preview ${preview.name}`}
                  />
                ) : (
                  <img
                    src={libraryAssetUrl(preview)}
                    alt={preview.name}
                    className="max-h-[70vh] w-full object-contain"
                  />
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};

function LibraryCard({
  asset,
  busyEditor,
  busyDownload,
  onPreview,
  onUse,
  onEdit,
  onDownload,
}: {
  asset: MediaAsset;
  busyEditor: boolean;
  busyDownload: boolean;
  onPreview: () => void;
  onUse: () => void;
  onEdit: () => void;
  onDownload: () => void;
}) {
  const url = libraryAssetUrl(asset);
  const video = asset.type === 'video';
  return (
    <article className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03]">
      <button
        type="button"
        onClick={onPreview}
        aria-label={`Preview ${asset.name}`}
        className="relative block aspect-square w-full bg-[#15151e]"
      >
        {video ? (
          <>
            {url ? (
              <video src={url} muted playsInline preload="metadata" aria-hidden className="h-full w-full object-cover" />
            ) : (
              <span className="absolute inset-0 bg-gradient-to-br from-[#2a2438] to-[#12121a]" />
            )}
            <span className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-white">
              <Play className="h-2.5 w-2.5 fill-white" aria-hidden />
              {videoBadgeLabel(asset)}
            </span>
          </>
        ) : url ? (
          <img src={asset.thumbnail_url || url} alt="" className="h-full w-full object-cover" />
        ) : (
          <span className="grid h-full place-items-center text-white/30">
            <ImageIcon className="h-6 w-6" aria-hidden />
          </span>
        )}
        <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-medium text-white">
          <Eye className="h-2.5 w-2.5" aria-hidden />
          Preview
        </span>
      </button>
      <div className="space-y-1.5 p-2">
        <p className="truncate text-[12px] font-medium text-white/90" data-testid="library-asset-name" title={asset.name}>
          {asset.name}
        </p>
        <button
          type="button"
          onClick={onUse}
          aria-label={`Use ${asset.name} in Studio`}
          className="ad-studio-primary flex h-8 w-full items-center justify-center rounded-lg text-[12px] font-semibold"
        >
          Use in Studio
        </button>
        <div className="grid grid-cols-2 gap-1">
          <CardAction
            label={`Open ${asset.name} in Editor`}
            icon={busyEditor ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PenTool className="h-3.5 w-3.5" />}
            text="Editor"
            onClick={onEdit}
            disabled={busyEditor}
          />
          <CardAction
            label={`Download ${asset.name}`}
            icon={busyDownload ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            text="Download"
            onClick={onDownload}
            disabled={busyDownload}
          />
        </div>
      </div>
    </article>
  );
}

function CardAction({
  label,
  icon,
  text,
  onClick,
  disabled = false,
}: {
  label: string;
  icon: React.ReactNode;
  text: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg border border-white/10 px-1 text-[10px] font-medium leading-none text-white/75 transition hover:bg-white/10 hover:text-white disabled:opacity-60"
    >
      {icon}
      <span>{text}</span>
    </button>
  );
}

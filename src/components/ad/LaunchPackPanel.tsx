import { useState } from 'react';
import { Copy, Download, ExternalLink, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  AD_COPY_FIELDS,
  LAUNCH_PACK_NOTE,
  adsManagerLinks,
  creativeFileExtension,
  formatAdCopy,
  type AdCopyFields,
} from '@/lib/createAdWizard';

async function writeClipboard(text: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.left = '-9999px';
  document.body.appendChild(area);
  area.select();
  document.execCommand('copy');
  area.remove();
}

async function downloadCreative(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Could not download this creative');
  const blob = await response.blob();
  const extension = creativeFileExtension(blob.type || '', url);
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = `creative.${extension}`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}

export function LaunchPackPanel({
  copy,
  mediaUrl,
  platforms,
}: {
  copy: AdCopyFields;
  mediaUrl: string;
  platforms: string[];
}) {
  const [downloading, setDownloading] = useState(false);
  const links = adsManagerLinks(platforms);
  const allCopy = formatAdCopy(copy);

  const copyText = async (value: string, label: string) => {
    const text = value.trim();
    if (!text) {
      toast.message(`No ${label.toLowerCase()} to copy`);
      return;
    }
    try {
      await writeClipboard(text);
      toast.success(`${label} copied`);
    } catch {
      toast.error('Could not copy that text');
    }
  };

  const download = async () => {
    if (!mediaUrl) {
      toast.error('Add a creative in Step 2 before downloading');
      return;
    }
    setDownloading(true);
    try {
      await downloadCreative(mediaUrl);
    } catch {
      const anchor = document.createElement('a');
      anchor.href = mediaUrl;
      anchor.target = '_blank';
      anchor.rel = 'noreferrer';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      toast.message('Opened the creative so you can save it');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <section id="launch-pack" aria-label="Launch pack" className="rounded-xl border border-border bg-background p-4">
      <h4 className="text-sm font-semibold text-foreground">Launch pack</h4>
      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{LAUNCH_PACK_NOTE}</p>

      <button
        type="button"
        onClick={() => void download()}
        disabled={downloading || !mediaUrl}
        className="mt-4 inline-flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium text-foreground transition hover:bg-muted/50 disabled:opacity-50"
      >
        {downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
        Download creative
      </button>

      <div className="mt-4 space-y-2">
        <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Ad copy</p>
        {AD_COPY_FIELDS.map(({ key, label }) => (
          <div key={key} className="flex items-center justify-between gap-3 rounded-lg border border-border/70 px-3 py-2">
            <div className="min-w-0">
              <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
              <p className="truncate text-sm text-foreground">{copy[key].trim() || '—'}</p>
            </div>
            <button
              type="button"
              onClick={() => void copyText(copy[key], label)}
              className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10"
              aria-label={`Copy ${label}`}
            >
              <Copy className="h-3 w-3" />
              Copy
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => void copyText(allCopy, 'Ad copy')}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium text-foreground transition hover:bg-muted/50"
        >
          <Copy className="h-3.5 w-3.5" />
          Copy all ad copy
        </button>
      </div>

      {links.length > 0 && (
        <div className="mt-4">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Open Ads Manager</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {links.map((link) => (
              <a
                key={link.href}
                href={link.href}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-medium text-foreground transition hover:bg-muted/50"
              >
                {link.label}
                <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
              </a>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

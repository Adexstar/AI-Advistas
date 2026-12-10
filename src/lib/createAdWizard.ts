/** Create Ad wizard step choice and launch-pack copy. Live publishing stays in PublishingService. */

export const LAUNCH_PACK_NOTE =
  'Direct 1-click ad publishing is coming soon. Export your creative and copy to launch in your ad account — AdVista never charges your ad spend.';

export const ATTACHED_CREATIVE_NOTE = 'Creative attached — ready in Step 2';

export type AdCopyFields = {
  primaryText: string;
  headline: string;
  descriptionCopy: string;
  cta: string;
  websiteUrl: string;
};

export const AD_COPY_FIELDS: { key: keyof AdCopyFields; label: string }[] = [
  { key: 'primaryText', label: 'Primary text' },
  { key: 'headline', label: 'Headline' },
  { key: 'descriptionCopy', label: 'Description' },
  { key: 'cta', label: 'CTA' },
  { key: 'websiteUrl', label: 'Destination URL' },
];

const ADS_MANAGERS: Record<string, { label: string; href: string }> = {
  facebook: { label: 'Meta Ads Manager', href: 'https://adsmanager.facebook.com/' },
  instagram: { label: 'Meta Ads Manager', href: 'https://adsmanager.facebook.com/' },
  tiktok: { label: 'TikTok Ads Manager', href: 'https://ads.tiktok.com/' },
  google: { label: 'Google Ads', href: 'https://ads.google.com/' },
  youtube: { label: 'Google Ads', href: 'https://ads.google.com/' },
  linkedin: { label: 'LinkedIn Campaign Manager', href: 'https://www.linkedin.com/campaignmanager/' },
  pinterest: { label: 'Pinterest Ads', href: 'https://ads.pinterest.com/' },
  twitter: { label: 'X Ads', href: 'https://ads.x.com/' },
};

export function parseWizardStep(value: string | null | undefined): number | null {
  if (value == null || value.trim() === '') return null;
  const step = Number(value);
  if (!Number.isInteger(step) || step < 1 || step > 5) return null;
  return step;
}

export function platformsFromList(value: string | null | undefined): string[] {
  return String(value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function campaignCanSkipSetup(name: string | null | undefined, platforms: string[]): boolean {
  return Boolean(name?.trim()) && platforms.length > 0;
}

/**
 * Which step to open.
 * An attached creative with no campaign always starts on Setup.
 * A restored campaign honors `?step=` (or opens Creative when step is omitted)
 * only when it already has a name and at least one platform.
 */
export function resolveWizardStep(input: {
  requestedStep: number | null;
  hasCampaign: boolean;
  hasAttachedCreative: boolean;
  campaignReady: boolean;
}): number {
  if (input.hasCampaign) {
    if (!input.campaignReady) return 1;
    return input.requestedStep ?? 2;
  }
  if (input.hasAttachedCreative) return 1;
  return input.requestedStep ?? 1;
}

export function canSelectWizardStep(current: number, target: number): boolean {
  return target >= 1 && target < current && target <= 5;
}

export type LaunchPackIssue = { step: number; message: string };

export function launchPackIssue(values: {
  name: string;
  platforms: string[];
  location: string;
  budgetAmount: number;
}): LaunchPackIssue | null {
  if (!values.name.trim()) return { step: 1, message: 'Campaign name is required' };
  if (!values.platforms.some((platform) => platform.trim())) return { step: 1, message: 'Choose at least one platform' };
  if (!values.location.trim()) return { step: 3, message: 'Please enter a target location' };
  if (!Number(values.budgetAmount) || Number(values.budgetAmount) <= 0) return { step: 4, message: 'Please set a budget amount' };
  return null;
}

export function formatAdCopy(fields: AdCopyFields): string {
  return AD_COPY_FIELDS
    .map(({ key, label }) => `${label}: ${fields[key].trim() || '—'}`)
    .join('\n');
}

export function adsManagerLinks(platforms: string[]): { label: string; href: string }[] {
  const seen = new Set<string>();
  const links: { label: string; href: string }[] = [];
  for (const platform of platforms) {
    const entry = ADS_MANAGERS[platform.trim().toLowerCase()];
    if (!entry || seen.has(entry.href)) continue;
    seen.add(entry.href);
    links.push(entry);
  }
  return links;
}

export function creativeFileExtension(mime: string, url: string): string {
  const type = mime.toLowerCase();
  const path = url.split('?')[0]?.toLowerCase() ?? '';
  if (type.includes('mp4') || path.endsWith('.mp4')) return 'mp4';
  if (type.includes('webm') || path.endsWith('.webm')) return 'webm';
  if (type.includes('quicktime') || path.endsWith('.mov')) return 'mov';
  if (type.includes('png') || path.endsWith('.png')) return 'png';
  if (type.includes('webp') || path.endsWith('.webp')) return 'webp';
  if (type.includes('gif') || path.endsWith('.gif')) return 'gif';
  return 'jpg';
}

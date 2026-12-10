import { describe, expect, it } from 'vitest';
import { PublishingService } from '@/services/publishing';
import {
  adsManagerLinks,
  campaignCanSkipSetup,
  canSelectWizardStep,
  creativeFileExtension,
  formatAdCopy,
  launchPackIssue,
  parseWizardStep,
  platformsFromList,
  resolveWizardStep,
} from './createAdWizard';

describe('create ad wizard step', () => {
  it('parses only steps 1 through 5', () => {
    expect(parseWizardStep('2')).toBe(2);
    expect(parseWizardStep(' 4 ')).toBe(4);
    expect(parseWizardStep('0')).toBeNull();
    expect(parseWizardStep('6')).toBeNull();
    expect(parseWizardStep('2.5')).toBeNull();
    expect(parseWizardStep('nope')).toBeNull();
    expect(parseWizardStep(null)).toBeNull();
  });

  it('keeps an attached creative on setup, even when step=2 is in the url', () => {
    expect(resolveWizardStep({
      requestedStep: 2,
      hasCampaign: false,
      hasAttachedCreative: true,
      campaignReady: false,
    })).toBe(1);
  });

  it('opens step 2 for a named campaign with a platform, and setup otherwise', () => {
    expect(campaignCanSkipSetup('Spring Launch', ['facebook'])).toBe(true);
    expect(campaignCanSkipSetup('  ', ['facebook'])).toBe(false);
    expect(campaignCanSkipSetup('Spring Launch', [])).toBe(false);
    expect(platformsFromList('facebook, instagram,')).toEqual(['facebook', 'instagram']);

    expect(resolveWizardStep({
      requestedStep: 2,
      hasCampaign: true,
      hasAttachedCreative: false,
      campaignReady: true,
    })).toBe(2);

    expect(resolveWizardStep({
      requestedStep: 2,
      hasCampaign: true,
      hasAttachedCreative: false,
      campaignReady: false,
    })).toBe(1);

    expect(resolveWizardStep({
      requestedStep: 1,
      hasCampaign: true,
      hasAttachedCreative: false,
      campaignReady: true,
    })).toBe(1);

    expect(resolveWizardStep({
      requestedStep: null,
      hasCampaign: true,
      hasAttachedCreative: false,
      campaignReady: true,
    })).toBe(2);
  });

  it('lets the progress bar move back, not forward', () => {
    expect(canSelectWizardStep(4, 1)).toBe(true);
    expect(canSelectWizardStep(2, 1)).toBe(true);
    expect(canSelectWizardStep(3, 3)).toBe(false);
    expect(canSelectWizardStep(2, 5)).toBe(false);
  });
});

describe('launch pack', () => {
  it('points each missing field at the step that can fix it', () => {
    expect(launchPackIssue({ name: ' ', platforms: ['facebook'], location: 'Austin', budgetAmount: 20 })).toEqual({
      step: 1,
      message: 'Campaign name is required',
    });
    expect(launchPackIssue({ name: 'Spring', platforms: [], location: 'Austin', budgetAmount: 20 })?.message).toBe('Choose at least one platform');
    expect(launchPackIssue({ name: 'Spring', platforms: ['tiktok'], location: ' ', budgetAmount: 20 })?.step).toBe(3);
    expect(launchPackIssue({ name: 'Spring', platforms: ['tiktok'], location: 'Austin', budgetAmount: 0 })?.step).toBe(4);
    expect(launchPackIssue({ name: 'Spring', platforms: ['tiktok'], location: 'Austin', budgetAmount: 25 })).toBeNull();
  });

  it('formats copy and dedupes ads manager links', () => {
    expect(formatAdCopy({
      primaryText: 'Fresh for spring',
      headline: 'Spring edit',
      descriptionCopy: '',
      cta: 'Shop Now',
      websiteUrl: 'https://shop.example',
    })).toBe([
      'Primary text: Fresh for spring',
      'Headline: Spring edit',
      'Description: —',
      'CTA: Shop Now',
      'Destination URL: https://shop.example',
    ].join('\n'));

    expect(adsManagerLinks(['instagram', 'facebook', 'tiktok', 'linkedin', 'youtube'])).toEqual([
      { label: 'Meta Ads Manager', href: 'https://adsmanager.facebook.com/' },
      { label: 'TikTok Ads Manager', href: 'https://ads.tiktok.com/' },
      { label: 'LinkedIn Campaign Manager', href: 'https://www.linkedin.com/campaignmanager/' },
      { label: 'Google Ads', href: 'https://ads.google.com/' },
    ]);
    expect(creativeFileExtension('video/mp4', 'https://cdn.example/ad')).toBe('mp4');
    expect(creativeFileExtension('', 'https://cdn.example/ad.png?token=1')).toBe('png');
  });

  it('keeps PublishingService available for live provider launch', () => {
    expect(typeof PublishingService.publish).toBe('function');
  });
});

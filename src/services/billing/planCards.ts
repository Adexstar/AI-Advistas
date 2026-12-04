import {
  ALLOWANCES,
  IMAGE_CREDITS,
  MEDIA_STORAGE_BYTES,
  VIDEO_CREDITS,
  formatStorageAmount,
  maxVideoSeconds,
  resolutionsFor,
  tiersFor,
  type PlanSlug,
  type Tier,
} from './lockedPlan';

/** What a person sees when choosing a plan. Section 5.6 of the locked plan, plus the duration and resolution unlocks. */
export interface PlanCard {
  name: string;
  planKey: PlanSlug;
  price: number;
  priceLabel: string;
  credits: number;
  dailyCap: number;
  description: string;
  features: string[];
  popular: boolean;
}

const TIER_LABEL: Record<Tier, string> = {
  good: 'Good',
  better: 'Better',
  best: 'Best',
};

/** Example length used for the "or N videos" lines. Same credits as the monthly allowance. */
const EXAMPLE_SECONDS = 5;
const EXAMPLE_RESOLUTION = '480p' as const;

function joinAnd(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function lengthLine(plan: PlanSlug): string {
  const groups: { seconds: number; names: string[] }[] = [];
  for (const tier of tiersFor(plan)) {
    const seconds = maxVideoSeconds(plan, tier, 'i2v');
    const name = TIER_LABEL[tier];
    const last = groups[groups.length - 1];
    if (last && last.seconds === seconds) last.names.push(name);
    else groups.push({ seconds, names: [name] });
  }
  return groups.map((group) => `${joinAnd(group.names)} up to ${group.seconds} seconds`).join(', ');
}

function exampleLine(plan: PlanSlug): string {
  const images = Math.floor(ALLOWANCES[plan].month / IMAGE_CREDITS.flux).toLocaleString('en-GB');
  const videos = tiersFor(plan).map((tier) => {
    const credits = VIDEO_CREDITS.i2v[tier][EXAMPLE_RESOLUTION] * EXAMPLE_SECONDS;
    const count = Math.floor(ALLOWANCES[plan].month / credits).toLocaleString('en-GB');
    return `${count} ${TIER_LABEL[tier]} videos`;
  });
  if (videos.length === 1) {
    return `Enough for ${images} typical images, or ${videos[0]} of ${EXAMPLE_SECONDS} seconds at ${EXAMPLE_RESOLUTION}`;
  }
  return `Enough for ${images} typical images, or ${videos.join(', or ')}. Each example video is ${EXAMPLE_SECONDS} seconds at ${EXAMPLE_RESOLUTION}`;
}

/**
 * Image and video counts are examples of one shared monthly allowance, not extra bundles.
 * A typical image is IMAGE_CREDITS.flux. Video examples are photo-to-video at 480p.
 */
function featuresFor(plan: PlanSlug): string[] {
  const allowance = ALLOWANCES[plan];
  const tiers = tiersFor(plan);
  const lines = [
    `${allowance.month.toLocaleString('en-GB')} credits a month`,
    `${allowance.day}-credit daily cap`,
    `${formatStorageAmount(MEDIA_STORAGE_BYTES[plan])} media storage`,
  ];
  const onlyTier = tiers[0] ?? 'good';
  if (tiers.length === 1) {
    lines.push(`${TIER_LABEL[onlyTier]} quality only, ${resolutionsFor(plan).join(' and ')}, up to ${maxVideoSeconds(plan, onlyTier, 'i2v')} seconds`);
  } else {
    lines.push(`${joinAnd(tiers.map((tier) => TIER_LABEL[tier]))}, ${resolutionsFor(plan).join(' and ')}`);
    lines.push(lengthLine(plan));
    if (!tiers.includes('best')) lines.push('Best is not included');
  }
  lines.push(exampleLine(plan));
  lines.push('Ad copy does not use credits');
  return lines;
}

export const PLAN_CARDS: PlanCard[] = [
  {
    name: 'Free',
    planKey: 'free',
    price: 0,
    priceLabel: '$0',
    credits: ALLOWANCES.free.month,
    dailyCap: ALLOWANCES.free.day,
    description: 'For a first look at images and Good video.',
    features: featuresFor('free'),
    popular: false,
  },
  {
    name: 'Starter',
    planKey: 'starter',
    price: 19,
    priceLabel: '$19',
    credits: ALLOWANCES.starter.month,
    dailyCap: ALLOWANCES.starter.day,
    description: 'For regular image and video work, with Better included.',
    features: featuresFor('starter'),
    popular: true,
  },
  {
    name: 'Pro',
    planKey: 'pro',
    price: 49,
    priceLabel: '$49',
    credits: ALLOWANCES.pro.month,
    dailyCap: ALLOWANCES.pro.day,
    description: 'For higher volume, including Best.',
    features: featuresFor('pro'),
    popular: false,
  },
];

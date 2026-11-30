import { ALLOWANCES, type PlanSlug } from './lockedPlan';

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

export const PLAN_CARDS: PlanCard[] = [
  {
    name: 'Free',
    planKey: 'free',
    price: 0,
    priceLabel: '$0',
    credits: ALLOWANCES.free.month,
    dailyCap: ALLOWANCES.free.day,
    description: 'For trying images and a first Good video.',
    features: [
      '40 credit daily cap',
      '100 images',
      '5 Good videos at 5 s, 480p',
      'Better locked',
      'Best locked',
      'Good only, 480p, up to 5 s',
      'Ad copy does not use credits',
    ],
    popular: false,
  },
  {
    name: 'Starter',
    planKey: 'starter',
    price: 19,
    priceLabel: '$19',
    credits: ALLOWANCES.starter.month,
    dailyCap: ALLOWANCES.starter.day,
    description: 'For regular image and video work, with Better unlocked.',
    features: [
      '100 credit daily cap',
      '500 images',
      '25 Good videos, or 14 Better videos at 5 s, 480p',
      'Best locked',
      'Good and Better, 480p and 720p',
      'Good up to 10 s, Better up to 8 s',
      'Ad copy does not use credits',
    ],
    popular: true,
  },
  {
    name: 'Pro',
    planKey: 'pro',
    price: 49,
    priceLabel: '$49',
    credits: ALLOWANCES.pro.month,
    dailyCap: ALLOWANCES.pro.day,
    description: 'For higher volume, with every tier including Best.',
    features: [
      '400 credit daily cap',
      '2,000 images',
      '100 Good, 57 Better, or 18 Best videos at 5 s',
      'All tiers, including Best',
      '480p and 720p',
      'Good 12 s, Better 12 s, Best 8 s',
      'Ad copy does not use credits',
    ],
    popular: false,
  },
];

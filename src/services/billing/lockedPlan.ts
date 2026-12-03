export {
  ALLOWANCES, IMAGE_CREDITS, MESSAGES, VIDEO_CREDITS,
  chargeablePhotos, durationChoices, legalVideoChoice, maxVideoSeconds, planSlug, quoteCopy, quoteImage, quoteVideo,
  refundNotice, resolutionsFor, shouldRefreshCredits, snapImageSize, tiersFor,
} from '../../../supabase/functions/_shared/lockedPlan.ts';
export type { PlanSlug, Quote, Resolution, Tier, VideoMode } from '../../../supabase/functions/_shared/lockedPlan.ts';

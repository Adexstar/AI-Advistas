export {
  AI_PERSON_DISCLOSURE, CONSENT_MESSAGE, PUBLIC_FIGURE_MESSAGE,
  consentProblem, isCharacterKind, isConsentSource, mentionsPublicFigure, publicFigureFields, storedConsentProblem,
} from '../../../supabase/functions/_shared/characterGuard.ts';
export type { CharacterConsent, CharacterKind, ConsentSource } from '../../../supabase/functions/_shared/characterGuard.ts';

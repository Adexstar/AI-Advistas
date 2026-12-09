// Consent and public-figure checks. The same messages are shown in the app
// and returned by the Edge Function before any credit hold.

export const PUBLIC_FIGURE_MESSAGE = 'We can\'t create a real celebrity or public figure. Use a fictional brand face, or a photo of yourself or someone who has agreed to appear.';

export const CONSENT_MESSAGE = 'Confirm this photo is you, or that the person agreed to appear, before creating a character.';

export const AI_PERSON_DISCLOSURE = 'Realistic people in these photos are AI-generated.';

export type CharacterKind = 'person' | 'mascot' | 'product';
export type ConsentSource = 'generated' | 'uploaded_self' | 'uploaded_consented';

export interface CharacterConsent {
  confirmed?: boolean;
  source?: ConsentSource | string;
  confirmed_at?: string;
}

const PUBLIC_FIGURES = [
  'taylor swift', 'beyonce', 'rihanna', 'ariana grande', 'selena gomez', 'billie eilish', 'dua lipa',
  'lady gaga', 'adele', 'justin bieber', 'harry styles', 'the weeknd', 'kanye west', 'travis scott',
  'bad bunny', 'drake', 'kim kardashian', 'kylie jenner', 'kendall jenner', 'khloe kardashian',
  'oprah winfrey', 'oprah', 'zendaya', 'timothee chalamet', 'leonardo dicaprio', 'brad pitt',
  'angelina jolie', 'tom cruise', 'scarlett johansson', 'emma watson', 'daniel radcliffe',
  'robert downey', 'chris hemsworth', 'chris evans', 'keanu reeves', 'tom hanks', 'morgan freeman',
  'dwayne johnson', 'will smith', 'jennifer lawrence', 'margot robbie', 'sydney sweeney',
  'donald trump', 'joe biden', 'barack obama', 'michelle obama', 'kamala harris', 'hillary clinton',
  'vladimir putin', 'xi jinping', 'narendra modi', 'emmanuel macron', 'volodymyr zelensky', 'zelensky',
  'elon musk', 'jeff bezos', 'mark zuckerberg', 'bill gates', 'tim cook', 'sam altman',
  'lionel messi', 'cristiano ronaldo', 'lebron james', 'michael jordan', 'serena williams',
  'roger federer', 'novak djokovic', 'usain bolt', 'tom brady', 'patrick mahomes',
  'mrbeast', 'mr beast', 'pewdiepie', 'charli d\'amelio', 'khaby lame', 'addison rae',
];

const BLOCKED_PATTERNS = [
  /\bcelebrities\b/,
  /\bcelebrity\b/,
  /\bpublic figures?\b/,
  /\bdeepfakes?\b/,
  /\blookalikes?\b/,
  /\bimpersonat(?:e|es|ing|ion)\b/,
];

function normalize(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '');
}

function hasPhrase(text: string, phrase: string): boolean {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\'/g, '');
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(text);
}

/** True when the text asks for a named real celebrity or public figure. */
export function mentionsPublicFigure(value: string | null | undefined): boolean {
  const text = normalize(String(value ?? ''));
  if (!text.trim()) return false;
  if (BLOCKED_PATTERNS.some((pattern) => pattern.test(text))) return true;
  return PUBLIC_FIGURES.some((name) => hasPhrase(text, normalize(name)));
}

export function publicFigureFields(fields: Array<string | null | undefined>): string | null {
  if (fields.some((field) => mentionsPublicFigure(field))) return PUBLIC_FIGURE_MESSAGE;
  return null;
}

export function isCharacterKind(value: unknown): value is CharacterKind {
  return value === 'person' || value === 'mascot' || value === 'product';
}

export function isConsentSource(value: unknown): value is ConsentSource {
  return value === 'generated' || value === 'uploaded_self' || value === 'uploaded_consented';
}

/**
 * A person created from uploaded photos must have an explicit confirmation.
 * Described fictional faces, mascots, and products do not.
 */
export function consentProblem(input: {
  kind: CharacterKind;
  uploaded: boolean;
  consent?: CharacterConsent | null;
}): string | null {
  if (input.kind !== 'person' || !input.uploaded) return null;
  if (input.consent?.confirmed !== true) return CONSENT_MESSAGE;
  if (input.consent.source !== 'uploaded_self' && input.consent.source !== 'uploaded_consented') return CONSENT_MESSAGE;
  return null;
}

export function storedConsentProblem(kind: CharacterKind, consent: CharacterConsent | null | undefined): string | null {
  if (kind !== 'person') return null;
  if (consent?.confirmed !== true) return CONSENT_MESSAGE;
  if (!isConsentSource(consent.source)) return CONSENT_MESSAGE;
  return null;
}

// Spoken form of a script. The textarea keeps the original writing.
// This only changes the string sent to speech synthesis.

const SMART_SINGLE = /[\u2018\u2019\u201A\u201B\u2032]/g;
const SMART_DOUBLE = /[\u201C\u201D\u201E\u201F]/g;
const SMART_DASH = /[\u2012\u2013\u2014\u2015\u2212]/g;
const ARROWS = /[→⇒⟶➔➜➝►▶]/g;

/**
 * Reads ad-copy symbols the way a person would say them.
 * `Vitamin C +` becomes `Vitamin C plus`. The caller's text is not modified.
 */
export function sanitizeSpokenText(script: string): string {
  return script
    .replace(SMART_SINGLE, "'")
    .replace(SMART_DOUBLE, '"')
    .replace(/\u2026/g, ', ')
    .replace(SMART_DASH, ', ')
    .replace(ARROWS, ', ')
    .replace(/->/g, ', ')
    .replace(/(\d)\s*%/g, '$1 percent')
    .replace(/%/g, ' percent')
    .replace(/\s*&\s*/g, ' and ')
    .replace(/\s*\+\s*/g, ' plus ')
    .replace(/\s+,/g, ',')
    .replace(/,(?:\s*,)+/g, ',')
    .replace(/\s+/g, ' ')
    .replace(/^[,\s]+/, '')
    .replace(/[,\s]+$/, '')
    .trim();
}

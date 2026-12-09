// UGC look presets. Labels are safe to show. Directions are prepended to prompts.
// Model ids do not live in this file.

export const UGC_LOOKS = [
  'selfie',
  'handheld',
  'natural_light',
  'bathroom',
  'kitchen',
  'car',
  'street',
  'review',
] as const;

export type UgcLook = (typeof UGC_LOOKS)[number];

export const UGC_LOOK_LABELS: Record<UgcLook, string> = {
  selfie: 'Selfie',
  handheld: 'Handheld',
  natural_light: 'Natural light',
  bathroom: 'Bathroom',
  kitchen: 'Kitchen',
  car: 'Car',
  street: 'Street',
  review: 'Review',
};

export const UGC_LOOK_DIRECTION: Record<UgcLook, string> = {
  selfie: 'Casual smartphone selfie at arm\'s length, slight wide-angle, authentic user-generated photo.',
  handheld: 'Handheld phone photo, slight motion, imperfect framing, authentic user-generated photo.',
  natural_light: 'Soft natural window light, realistic skin, no studio flash, authentic user-generated photo.',
  bathroom: 'Everyday bathroom or vanity setting, ordinary indoor light, authentic user-generated photo.',
  kitchen: 'Home kitchen, daylight, lived-in and ordinary, authentic user-generated photo.',
  car: 'Seated inside a car, daylight through the windows, authentic user-generated photo.',
  street: 'Outdoor street setting, natural daylight, authentic user-generated photo.',
  review: 'Product review still, the person showing the product toward the camera, authentic user-generated photo.',
};

export function isUgcLook(value: unknown): value is UgcLook {
  return typeof value === 'string' && (UGC_LOOKS as readonly string[]).includes(value);
}

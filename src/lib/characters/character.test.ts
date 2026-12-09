import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CHARACTER_EDIT_ENDPOINTS, CHARACTER_SHEET_ENDPOINT,
} from '../../../supabase/functions/_shared/falEndpoints.ts';
import {
  aspectLabel, buildStillPrompt, falCharacterEditBody, falCharacterSheetBody,
} from '../../../supabase/functions/_shared/characterFal.ts';
import {
  CONSENT_MESSAGE, PUBLIC_FIGURE_MESSAGE, consentProblem, mentionsPublicFigure,
} from '../../../supabase/functions/_shared/characterGuard.ts';
import { advanceCharacterJob, describeCharacterOutputs, encodeJob } from '../../../supabase/functions/_shared/characterPipeline.ts';
import { characterPreflight } from '../../../supabase/functions/_shared/characterPreflight.ts';
import { createLedger } from '../../../supabase/functions/_shared/creditLedger.ts';
import {
  CHARACTER_IMAGE_CREDITS, CHARACTER_LIMITS, CHARACTER_SHEET_SIZE, atCharacterLimit, quoteCharacterImage,
} from '@/services/billing/lockedPlan';

const CHARACTER_ID = '11111111-1111-4111-8111-111111111111';

describe('character image plan', () => {
  it('quotes 4, 6, and 11 credits and keeps the endpoint off the client', () => {
    expect(CHARACTER_IMAGE_CREDITS).toEqual({ good: 4, better: 6, best: 11 });
    expect(CHARACTER_LIMITS).toEqual({ free: 1, starter: 3, pro: 10 });
    expect(atCharacterLimit(1, 'free')).toBe(true);
    expect(atCharacterLimit(3, 'starter')).toBe(true);
    expect(atCharacterLimit(9, 'pro')).toBe(false);
    const good = quoteCharacterImage({ plan: 'free', tier: 'good' });
    expect(good).toMatchObject({ ok: true, credits: 4, endpoint: null, estimatedCost: 0, mode: 'character_image', width: CHARACTER_SHEET_SIZE.width, height: CHARACTER_SHEET_SIZE.height });
    expect(quoteCharacterImage({ plan: 'starter', tier: 'better', references: true, width: 800, height: 1000 })).toMatchObject({ ok: true, credits: 6, endpoint: null, width: 800, height: 1000 });
    expect(quoteCharacterImage({ plan: 'pro', tier: 'best' })).toMatchObject({ ok: true, credits: 11, endpoint: null });
    expect(quoteCharacterImage({ plan: 'free', tier: 'better' })).toMatchObject({ ok: false, code: 'not_allowed' });
    expect(quoteCharacterImage({ plan: 'starter', tier: 'best' })).toMatchObject({ ok: false, message: 'Best is available on Pro.' });
    const source = readFileSync('supabase/functions/_shared/lockedPlan.ts', 'utf8');
    expect(source).not.toMatch(/fal-ai|nano-banana|seedream|flux-2/);
    const browser = readFileSync('src/services/billing/lockedPlan.ts', 'utf8');
    expect(browser).not.toMatch(/fal-ai|nano-banana|seedream|flux-2/);
  });

  it('stores the same credits, limits, and routes in SQL', () => {
    const sql = readFileSync('supabase/migrations/20261209205121_characters.sql', 'utf8');
    expect(sql).toContain("('character_limit.free', 1,");
    expect(sql).toContain("('character_limit.starter', 3,");
    expect(sql).toContain("('character_limit.pro', 10,");
    expect(sql).toContain("('character_image.good', 4,");
    expect(sql).toContain("('character_image.better', 6,");
    expect(sql).toContain("('character_image.best', 11,");
    expect(sql).toContain(CHARACTER_SHEET_ENDPOINT);
    expect(sql).toContain(CHARACTER_EDIT_ENDPOINTS.good);
    expect(sql).toContain(CHARACTER_EDIT_ENDPOINTS.better);
    expect(sql).toContain(CHARACTER_EDIT_ENDPOINTS.best);
    expect(sql).toContain("ledger.job IN ('image', 'video', 'character_image')");
    expect(sql).toContain("job IN ('image', 'character_image')");
  });
});

describe('character guardrails', () => {
  it('refuses named public figures and requires consent for an uploaded person', () => {
    expect(mentionsPublicFigure('a glass bottle on a table')).toBe(false);
    expect(mentionsPublicFigure('Mira Sol, a fictional brand face')).toBe(false);
    expect(mentionsPublicFigure('Make it look like Taylor Swift')).toBe(true);
    expect(PUBLIC_FIGURE_MESSAGE).not.toMatch(/fal-ai|nano-banana/);
    expect(consentProblem({ kind: 'person', uploaded: false, consent: {} })).toBeNull();
    expect(consentProblem({ kind: 'mascot', uploaded: true, consent: {} })).toBeNull();
    expect(consentProblem({ kind: 'person', uploaded: true, consent: { confirmed: false, source: 'uploaded_self' } })).toBe(CONSENT_MESSAGE);
    expect(consentProblem({ kind: 'person', uploaded: true, consent: { confirmed: true, source: 'uploaded_consented' } })).toBeNull();
    const named = characterPreflight({
      userId: 'user-1',
      plan: 'pro',
      characterId: CHARACTER_ID,
      body: { action: 'create_sheet', idempotencyKey: 'key', kind: 'person', name: 'Mira', prompt: 'taylor swift at a cafe', tier: 'best' },
    });
    expect(named.ok).toBe(false);
    if (named.ok === false) expect(named.body.error).toBe(PUBLIC_FIGURE_MESSAGE);
    const missing = characterPreflight({
      userId: 'user-1',
      plan: 'free',
      characterId: CHARACTER_ID,
      body: { action: 'create_sheet', idempotencyKey: 'key', kind: 'person', name: 'Mira', prompt: '', tier: 'good', image_paths: ['user-1/photo.png'] },
    });
    expect(missing.ok).toBe(false);
    if (missing.ok === false) expect(missing.body.error).toBe(CONSENT_MESSAGE);
  });
});

describe('character edit request', () => {
  it('sends image urls and a look without putting the route in an error', () => {
    const flux = falCharacterEditBody({
      endpoint: CHARACTER_EDIT_ENDPOINTS.good,
      prompt: 'Hold the bottle',
      imageUrls: ['https://cdn.example/portrait.png', 'https://cdn.example/product.png'],
      look: 'kitchen',
      width: 1080,
      height: 1350,
    });
    expect(flux.image_urls).toEqual(['https://cdn.example/portrait.png', 'https://cdn.example/product.png']);
    expect(String(flux.prompt)).toContain('kitchen');
    expect(flux.image_size).toEqual({ width: 1080, height: 1350 });
    expect(flux.enable_safety_checker).toBe(true);
    const seed = falCharacterEditBody({
      endpoint: CHARACTER_EDIT_ENDPOINTS.better,
      prompt: 'Hold the bottle',
      imageUrls: ['https://cdn.example/portrait.png'],
      width: 1024,
      height: 1024,
    });
    expect(seed).not.toHaveProperty('enable_safety_checker');
    expect(seed.image_size).toEqual({ width: 1024, height: 1024 });
    const sheet = falCharacterSheetBody('A fictional founder');
    expect(sheet).toMatchObject({ aspect_ratio: '16:9', resolution: '1K', output_format: 'png', num_images: 1 });
    const edited = falCharacterEditBody({
      endpoint: CHARACTER_EDIT_ENDPOINTS.best,
      prompt: 'Portrait',
      imageUrls: ['https://cdn.example/sheet.png'],
      width: 1280,
      height: 720,
    });
    expect(edited.aspect_ratio).toBe(aspectLabel(1280, 720));
    expect(edited).not.toHaveProperty('image_size');
    expect(() => falCharacterEditBody({ endpoint: CHARACTER_EDIT_ENDPOINTS.good, prompt: 'Hi', imageUrls: [] })).toThrow('Add a character photo first.');
    expect(() => falCharacterEditBody({ endpoint: '', prompt: 'Hi', imageUrls: ['https://cdn.example/a.png'] })).toThrow('No generation route for this choice.');
    expect(buildStillPrompt({ prompt: 'Smile', identityNotes: 'short hair', look: 'selfie', hasProduct: true })).toContain('product');
  });
});

describe('character pipeline', () => {
  it('makes the sheet, then the portrait, and a resume does not start over', async () => {
    let portraits = 0;
    const first = await advanceCharacterJob({
      job: { responseUrl: encodeJob({ kind: 'create_sheet', falStatus: 'https://status.example/sheet', falResult: 'https://result.example/sheet', portraitPrompt: 'Clean portrait', characterId: CHARACTER_ID, sourcePaths: ['user-1/photo.png'] }) },
      attempts: 1,
      sleep: async () => {},
      poll: async (job) => ({ state: 'success', imageUrl: job.responseUrl.includes('/sheet') ? 'https://cdn.example/sheet.png' : 'https://cdn.example/portrait.png' }),
      submitPortrait: async () => {
        portraits += 1;
        return { requestId: 'portrait', statusUrl: 'https://status.example/portrait', responseUrl: 'https://result.example/portrait' };
      },
      remember: async () => {},
    });
    expect(portraits).toBe(1);
    expect(first).toMatchObject({ state: 'success', images: ['https://cdn.example/sheet.png', 'https://cdn.example/portrait.png'], roles: ['sheet', 'portrait'] });

    const resumed = await advanceCharacterJob({
      job: { responseUrl: encodeJob({ kind: 'create_sheet', stage: 'portrait', falStatus: 'https://status.example/portrait', falResult: 'https://result.example/portrait', sheetUrl: 'https://cdn.example/sheet.png', characterId: CHARACTER_ID, sourcePaths: [] }) },
      attempts: 1,
      sleep: async () => {},
      poll: async () => ({ state: 'success', imageUrl: 'https://cdn.example/portrait.png' }),
      submitPortrait: async () => { portraits += 1; return { requestId: 'again', statusUrl: 's', responseUrl: 'r' }; },
      remember: async () => {},
    });
    expect(portraits).toBe(1);
    expect(resumed).toMatchObject({ state: 'success', roles: ['sheet', 'portrait'] });

    const still = await advanceCharacterJob({
      job: { responseUrl: encodeJob({ kind: 'generate_still', falStatus: 'https://status.example/still', falResult: 'https://result.example/still', characterId: CHARACTER_ID }) },
      attempts: 1,
      sleep: async () => {},
      poll: async () => ({ state: 'success', imageUrl: 'https://cdn.example/still.png' }),
      remember: async () => {},
    });
    expect(still).toMatchObject({ state: 'success', images: ['https://cdn.example/still.png'], roles: ['still'] });
    expect(describeCharacterOutputs({
      action: 'create_sheet',
      paths: [`user-1/characters/${CHARACTER_ID}/portrait.png`, `user-1/characters/${CHARACTER_ID}/sheet.png`],
      roles: ['sheet', 'portrait'],
      sourcePaths: ['user-1/photo.png'],
    })).toMatchObject({
      portraitPath: `user-1/characters/${CHARACTER_ID}/portrait.png`,
      sheetPath: `user-1/characters/${CHARACTER_ID}/sheet.png`,
      referencePaths: ['user-1/photo.png', `user-1/characters/${CHARACTER_ID}/sheet.png`],
    });
  });

  it('refunds a character hold that is older than 10 minutes', () => {
    const ledger = createLedger();
    const opened = ledger.begin({
      userId: 'user-1',
      plan: 'pro',
      job: 'character_image',
      character: { tier: 'good' },
      idempotencyKey: 'character-hold',
      createdAt: new Date(Date.now() - 11 * 60 * 1000),
    });
    expect(opened.ok && opened.credits).toBe(4);
    expect(opened.ok && opened.endpoint).toBeNull();
    expect(ledger.sweep('user-1')).toBe(1);
    expect(ledger.rows[0]?.status).toBe('refunded');
    expect(ledger.rows[0]?.credits).toBe(4);
    expect(JSON.stringify(ledger.history('user-1'))).not.toMatch(/fal-ai|nano-banana|seedream/);
  });
});

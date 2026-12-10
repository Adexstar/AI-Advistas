import { describe, expect, it } from 'vitest';
import {
  addShot, applyPreset, estimateCredits, fitShots, moveShot, parseShotPlan, planFromModel,
  planToPrompt, removeShot, shotToPrompt, templatePlan, totalDuration, blankPlan, videoFailureMessage, videoPhotoRequest,
} from './adVideoPlan';
import { quoteVideo } from '@/services/billing/lockedPlan';

describe('ad video director plan', () => {
  it('builds a template shot list whose times add up to the chosen length', () => {
    for (const duration of [5, 10, 15] as const) {
      const plan = templatePlan(blankPlan({ duration, category: 'fashion/sneakers', productName: 'Court Runner' }));
      expect(plan.source).toBe('template');
      expect(plan.shots.length).toBeGreaterThanOrEqual(3);
      expect(plan.shots.length).toBeLessThanOrEqual(6);
      expect(totalDuration(plan.shots)).toBe(duration);
      expect(plan.shots.every((shot) => shot.from === 'template' && shot.camera && shot.action && shot.onScreenText)).toBe(true);
    }
    expect(templatePlan(blankPlan({ duration: 15 })).shots).toHaveLength(6);
    expect(templatePlan(blankPlan({ duration: 5 })).shots).toHaveLength(3);
  });

  it('keeps the total when shots are reordered, removed, or added', () => {
    const plan = templatePlan(blankPlan({ duration: 10, productName: 'Bowl' }));
    const moved = moveShot(plan.shots, 0, 1);
    expect(moved[0].id).toBe(plan.shots[1].id);
    expect(totalDuration(moved)).toBe(10);
    const shorter = removeShot(plan.shots, 1, 10);
    expect(shorter).toHaveLength(3);
    expect(totalDuration(shorter)).toBe(10);
    expect(removeShot(templatePlan(blankPlan({ duration: 5 })).shots, 0, 5)).toHaveLength(3);
    const longer = addShot({ ...plan, shots: shorter });
    expect(longer).toHaveLength(4);
    expect(totalDuration(longer)).toBe(10);
  });

  it('reads a model shot list and ignores prose', () => {
    const base = blankPlan({ duration: 10, productName: 'Court Runner', category: 'fashion/sneakers' });
    expect(parseShotPlan('not json')).toBeNull();
    const raw = JSON.stringify({
      look: 'paper sweep',
      lighting: 'soft left',
      musicMood: 'dry pulse',
      shots: [
        { camera: 'macro glide', action: 'The shoe is still.', onScreenText: 'Court Runner', transition: 'cut' },
        { camera: 'orbit', action: 'It turns.', onScreenText: 'Same last', transition: 'dissolve' },
        { camera: 'reveal', action: 'The pair.', onScreenText: 'Shop the drop', transition: 'cut' },
        { camera: 'crane pull-back', action: 'Wide.', onScreenText: 'Friday', transition: 'cut' },
      ],
    });
    const plan = planFromModel(base, `Here you go\n\`\`\`json\n${raw}\n\`\`\``);
    expect(plan?.source).toBe('model');
    expect(plan?.shots).toHaveLength(4);
    expect(totalDuration(plan!.shots)).toBe(10);
    expect(plan?.shots[0].from).toBe('model');
    const prompt = planToPrompt(plan!);
    expect(prompt).toContain('macro glide');
    expect(prompt).toContain('no warped or garbled text');
    expect(prompt).not.toContain('On-screen text');
    expect(prompt).not.toContain('Shop the drop');
    expect(prompt).not.toContain('Same last');
    expect(prompt).not.toContain('Transition:');
    expect(prompt).toContain('No warping, melting, squishing, or stretching.');
    expect(prompt).toMatch(/no baked-in text/i);
    expect(prompt).toMatch(/no spoken words/i);
  });

  it('writes a 5s product shot as one steady move and leaves the headline out', () => {
    const headline = 'Glow that shows up by Monday. Cold-pressed Vitamin C + hyaluronic acid. Zero stickiness.';
    const plan = blankPlan({
      duration: 5,
      aspect: '9:16',
      productName: 'Vitamin C serum',
      vibe: 'Quiet',
      shots: [{
        id: 's1',
        duration: 5,
        camera: 'crane pull-back',
        action: 'Pull back to show the whole bottle.',
        onScreenText: headline,
        transition: 'cut',
        frameUrl: '',
        from: 'model',
      }],
    });
    const prompt = planToPrompt(plan);
    expect(prompt).not.toContain(headline);
    expect(prompt).not.toContain('On-screen text');
    expect(prompt).not.toContain('Zero stickiness');
    expect(prompt).not.toContain('Vitamin C +');
    expect(prompt).not.toContain('crane pull-back');
    expect(prompt).not.toMatch(/\bpull back\b/i);
    expect(prompt).toContain('One continuous 5s shot.');
    expect(prompt).toContain('Single continuous smooth shot.');
    expect(prompt).toContain('No warping, melting, squishing, or stretching.');
    expect(prompt).toContain('No baked-in text');
    expect(prompt).toMatch(/Frame 9:16/);
    expect(shotToPrompt(plan, plan.shots[0])).not.toContain('crane pull-back');
    expect(shotToPrompt(plan, plan.shots[0])).not.toContain(headline);
  });

  it('prefills a starter and prices the button', () => {
    const sneaker = applyPreset('sneaker-drop', { productImage: 'blob:kept', duration: 15, aspect: '1:1' });
    expect(sneaker.productName).toBe('Court Runner');
    expect(sneaker.productImage).toBe('blob:kept');
    expect(sneaker.duration).toBe(15);
    expect(sneaker.aspect).toBe('1:1');
    expect(sneaker.category).toBe('fashion/sneakers');
    expect(estimateCredits('one-shot', 10, 4)).toBe(40);
    expect(estimateCredits('per-shot', 10, 4)).toBe(80);
    expect(videoFailureMessage('Plan limit reached')).toBe('Plan limit reached. The shot list is saved. The on-screen lines are on the timeline.');
    expect(videoFailureMessage('Not enough credits')).toContain('Not enough credits');
    expect(videoFailureMessage('Credits were returned.')).not.toContain('RUNWARE_API_KEY');
    const base = blankPlan();
    const shot = base.shots[0];
    const filmed = (urls: string[], productImage = '') => blankPlan({
      productImage,
      shots: urls.map((frameUrl, index) => ({ ...shot, id: `s${index}`, frameUrl })),
    });
    const ends = videoPhotoRequest(filmed(['https://cdn.example/a.jpg', 'https://cdn.example/b.jpg']));
    expect(ends).toMatchObject({ imageCount: 1, references: [], firstFrame: 'https://cdn.example/a.jpg', lastFrame: 'https://cdn.example/b.jpg' });
    const extra = videoPhotoRequest(filmed(['https://cdn.example/a.jpg'], 'https://cdn.example/p.jpg'));
    expect(extra.imageCount).toBe(2);
    expect(extra.references).toEqual(['https://cdn.example/p.jpg', 'https://cdn.example/a.jpg']);
    const attached = videoPhotoRequest(blankPlan({ productImage: 'blob:local' }), ['https://cdn.example/1.jpg', 'blob:skip', 'https://cdn.example/2.jpg']);
    expect(attached.imageCount).toBe(2);
    expect(quoteVideo({ plan: 'free', tier: 'good', resolution: '480p', duration: 5, imageCount: attached.imageCount, videoCount: 0, referenceVideoCount: 0 })).toMatchObject({ credits: 35, mode: 'reference' });
    expect(quoteVideo({ plan: 'free', tier: 'good', resolution: '480p', duration: 5, imageCount: ends.imageCount, videoCount: 0, referenceVideoCount: 0 })).toMatchObject({ credits: 20, mode: 'i2v' });
    const refit = fitShots(sneaker.shots, 15);
    expect(totalDuration(refit)).toBe(15);
  });
});

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('public landing copy', () => {
  const page = read('src/pages/Index.tsx');
  const nav = read('src/components/Navigation.tsx');
  const footer = read('src/components/Footer.tsx');
  const html = read('index.html');
  const surfaces = [page, nav, footer];

  it('says what the product does, in the agreed words', () => {
    expect(page).toContain('Create ad images and short videos, then finish them in one workspace.');
    expect(page).toContain('Describe an image and generate it from text. Turn a photo into a short video. Write ad copy without using credits. Then open the result in the editor and keep the work on a campaign in one place.');
    expect(page).toContain('There is no text-to-video.');
    expect(page).toContain('Product preview');
    expect(page).toContain('PLAN_CARDS');
    expect(page).not.toContain('id="about"');
    expect(page).not.toContain('Why teams switch');
  });

  it('does not claim publishing, exporting, or coming-soon tools', () => {
    const banned = ['publish', 'Publish', 'Export', 'Operating lanes', 'command system', 'favorites', 'Public chrome', 'Campaign Command'];
    for (const surface of surfaces) {
      for (const phrase of banned) expect(surface).not.toContain(phrase);
      for (const path of ['/exports', '/notifications', '/automation', '/team', '/marketplace', '/developer', '/dashboard']) {
        expect(surface).not.toContain(path);
      }
    }
    expect(nav).toContain('/create');
    expect(nav).toContain('/auth');
    expect(footer).toContain('/legal/privacy');
    expect(footer).toContain('/legal/terms');
    expect(footer).toContain('/legal/cookies');
  });

  it('sets an honest title, description, and logo share image', () => {
    expect(html).toContain('AdVista — Ad images and short videos in one workspace');
    expect(html).toContain('Create ad images from text, turn a photo into a short video, and finish the design in a visual editor. Start free with 100 credits.');
    expect(html).toContain('content="/brand/logo.webp"');
    expect(html).not.toMatch(/publish/i);
    expect(html).toContain('family=Figtree');
    expect(html).toContain('family=Outfit');
  });
});
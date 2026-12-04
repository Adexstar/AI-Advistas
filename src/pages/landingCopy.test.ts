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
    expect(page).toContain('Create, edit, and run ad campaigns in one place.');
    expect(page).toContain('Sending the finished ad to a social network is coming soon.');
    expect(page).toContain('There is no text-to-video.');
    expect(page).toContain('AdVista does not send the ad to a social network yet');
    expect(page).toContain('Coming soon');
    expect(page).toContain('visual editor, including AI Studio');
    expect(page).toContain('media library');
    expect(page).toContain('AI Assistant');
    expect(page).toContain('Product preview');
    expect(page).toContain('PLAN_CARDS');
    expect(page).not.toContain('id="about"');
    expect(page).not.toContain('Why teams switch');
    expect(page).not.toMatch(/launch teams|ad team|for teams|your team/i);
    expect(page).not.toMatch(/\b(Facebook|Instagram|TikTok|LinkedIn|YouTube|Pinterest|Meta)\b/);
  });

  it('does not claim live delivery, exporting, or coming-soon tools', () => {
    const banned = ['Export', 'Operating lanes', 'command system', 'favorites', 'Public chrome', 'Campaign Command'];
    for (const surface of surfaces) {
      for (const phrase of banned) expect(surface).not.toContain(phrase);
      for (const path of ['/exports', '/notifications', '/automation', '/team', '/marketplace', '/developer', '/dashboard']) {
        expect(surface).not.toContain(path);
      }
    }
    expect(page).toContain('publishing job');
    expect(page).toContain('does not send the ad');
    expect(nav).toContain('/create');
    expect(nav).toContain('/auth');
    expect(footer).toContain('/legal/privacy');
    expect(footer).toContain('/legal/terms');
    expect(footer).toContain('/legal/cookies');
    expect(footer).toContain('coming soon');
  });

  it('sets an honest title, description, and logo share image', () => {
    expect(html).toContain('AdVista — Create, edit, and run ad campaigns');
    expect(html).toContain('Create ad images and short videos, refine them in the editor, and keep the campaign in one place. Launching to a social network is coming soon. Start free with 100 credits.');
    expect(html).toContain('content="/brand/logo.webp"');
    expect(html).not.toMatch(/publish/i);
    expect(html).toContain('family=Figtree');
    expect(html).toContain('family=Outfit');
  });
});
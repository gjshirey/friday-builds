import { describe, expect, it } from 'vitest';
import { rollRandomTheme, THEME_IDEAS } from '@renderer/utils/themeIdeas';

describe('theme roulette', () => {
  it('rolls curated random jam themes without immediate duplicates', () => {
    expect(THEME_IDEAS.length).toBeGreaterThanOrEqual(40);
    const first = rollRandomTheme();
    expect(first.title.length).toBeGreaterThan(2);
    expect(first.pitch.length).toBeGreaterThan(10);
    for (let i = 0; i < 10; i += 1) {
      const next = rollRandomTheme(first.title);
      expect(next.title).not.toBe(first.title);
    }
  });
});

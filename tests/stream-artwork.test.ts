import { describe, expect, it } from 'vitest';
import { curatedStreamArtwork } from '../src/lib/stream-artwork';

describe('24/7 channel artwork', () => {
  it.each([
    ['24/7 Family Guy', 'family-guy.webp'],
    ['24/7 South Park', 'south-park.webp'],
    ['24/7 The Simpsons', 'the-simpsons.webp'],
  ])('uses the correctly named Cloudflare image for %s', (title, file) => {
    expect(curatedStreamArtwork({ title, alwaysLive: true })).toEqual({
      cloudflare: `https://freef1-assets.pages.dev/assets/stream-art/${file}`,
      local: `/assets/stream-art/${file}`,
    });
  });
  it('does not override event artwork or unrelated channels', () => {
    expect(curatedStreamArtwork({ title: 'Family Guy special event', alwaysLive: false })).toBeNull();
    expect(curatedStreamArtwork({ title: '24/7 Sky Sports', alwaysLive: true })).toBeNull();
  });
});

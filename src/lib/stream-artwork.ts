import type { OtherStreamItem } from './other-streams';

/** Curated artwork for named 24/7 channels, served by our Cloudflare Pages assets project. */
export function curatedStreamArtwork(item: Pick<OtherStreamItem, 'title' | 'alwaysLive'>): {cloudflare: string; local: string} | null {
  if (!item.alwaysLive) return null;
  const title = item.title.toLowerCase();
  const file = /\bfamily\s*guy\b/.test(title) ? 'family-guy.webp'
    : /\bsouth\s*park\b/.test(title) ? 'south-park.webp'
    : /\b(?:the\s+)?simpsons\b/.test(title) ? 'the-simpsons.webp' : null;
  if (!file) return null;
  const local = ['', 'assets', 'stream-art', file].join('/');
  return { cloudflare: `https://freef1-assets.pages.dev${local}`, local };
}

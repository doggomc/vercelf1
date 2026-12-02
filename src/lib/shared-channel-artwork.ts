import type { OtherStreamItem } from './other-streams';

/** Reuse BinTV channel posters only for exact channel-name matches. Source
 * suffixes after the catalogue separator don't change the channel itself. */
export function shareBintvChannelArtwork(items: OtherStreamItem[]): OtherStreamItem[] {
  const name = (title: string) => title.split(' · ')[0].normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
  const artwork = new Map<string, string | null>();
  for (const item of items) {
    if (item.provider !== 'bintv' || !item.alwaysLive || !item.artwork) continue;
    const key = name(item.title);
    if (!key) continue;
    const previous = artwork.get(key);
    artwork.set(key, previous === undefined || previous === item.artwork ? item.artwork : null);
  }
  return items.map(item => {
    if (item.provider === 'bintv' || !item.alwaysLive) return item;
    const poster = artwork.get(name(item.title));
    return poster && poster !== item.artwork ? { ...item, artworkFallback: item.artwork, artwork: poster } : item;
  });
}

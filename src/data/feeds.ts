import { SITE_SEASON } from '../config';

/* ═══ Specials ═══
   weelo relays the onboards and the data channel: the id is the address (weelo.live/<id>/index.html
   is an HLS master playlist) and /players/state.json says whether it is up. They are drawn in their
   own block, and one that is not on air says so instead of opening a dead frame. */
/* label:stream id:kind — the id is the whole address, so it is written once. */
/* [label, weelo id, special, language, chip id]. Language comes from weelo's own event feed:
   'Multi-audio' is weelo's label for the English world feed with alternate commentaries, so it is
   still English.
   The chip id is written out, NOT derived from the stream id: those ids share their first eight
   characters, so deriving one gave every onboard the same id ('weelo-ogcgpgbg') and none of them
   was the id Race Control disables ('weelo-kimi'). A disable matched no chip and silently did
   nothing. This list is the contract with f1admin's FEED_SOURCES — keep the ids identical. */

export type Feed = readonly [label: string, weelo: string, special: 'feed' | 'onboard' | 'data', lang: 'en' | 'other', id: string];

/* One list per season: weelo publishes new stream ids for every season. The 2027 list is a blank
   to fill before SITE_SEASON is flipped (see SEASON-2027.md). */
export const FEEDS_BY_SEASON: Record<number, readonly Feed[]> = {
  2026: [
  /* Broadcast feed first, then the timing feeds, then the onboards, then the rest of weelo's list.
     Every one of them is English: International Feed carries the English world commentary and was
     filed under Other only because weelo labels it 'Multi-audio'. English is the default view, so a
     language tab must never be the reason a feed is missing from it. */
  ['Sky Sports (weelo)', 'dflgjhacdfahpgchehacbdacoekfacieee', 'feed', 'en', 'weelo-skyweelo'],
  ['Drivers Track', 'gebdacefgfaciceechjgghfgchacefchbgdglgfgchjcacieee', 'onboard', 'en', 'weelo-drivers'],
  ['Data Channel', 'gebdacefgfaciceebgehbgacdeigbgogogfgmgjcacieee', 'data', 'en', 'weelo-data'],
  ['Kimi Antonelli', 'peogcgpgbgchegaciclejgngjgacbeogehpgogfgmgmgjgjcacieee', 'onboard', 'en', 'weelo-kimi'],
  ['Charles Leclerc', 'peogcgpgbgchegacicdeigbgchmgfgdhacmefgdgmgfgchdgjcacieee', 'onboard', 'en', 'weelo-charles'],
  ['Max Verstappen', 'peogcgpgbgchegacicnebgihacgffgchdhehbgahahfgogjcacieee', 'onboard', 'en', 'weelo-max'],
  ['International Feed', 'jeogehfgchogbgehjgpgogbgmgacgefgfgegacicgebdjcacieee', 'feed', 'en', 'weelo-intl'],
  ['F1 TV (World)', 'gebdacefgfacieee', 'feed', 'en', 'weelo-f1tvworld'],
  ['F1 TV (Shows)', 'gebdacefgfacicdfigpghhdhjcacieee', 'feed', 'en', 'weelo-shows']
],
  2027: [],
};

/** The feeds of the season the site shows. */
export const SPECIALS: readonly Feed[] = FEEDS_BY_SEASON[SITE_SEASON] ?? [];

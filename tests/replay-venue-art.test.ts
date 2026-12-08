import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import archive from '../src/data/replays-browser.json';
import venues from '../scripts/data/replay-venues.json';
import { fullRacesEvents, groupWeekends, mergeRacingLap } from '../src/lib/replays-feed';
import { artFor } from '../src/lib/replay-art';
import { REPLAY_VENUE_ART, REPLAY_VENUE_BY_LOCALITY, REPLAY_VENUE_BY_TITLE } from '../src/data/replay-venue-art';
import { REPLAY_VENUE_CREDITS } from '../src/data/replay-venue-credits';

const asset = (href: string) => fileURLToPath(new URL(`..${href}`, import.meta.url));
const listed: Record<string, { name: string; art?: string }> = venues.venues;
const weekends = groupWeekends(mergeRacingLap(fullRacesEvents(archive.items), archive.racinglap as never));
const ownPhotos = Object.keys(REPLAY_VENUE_ART).filter(key => REPLAY_VENUE_ART[key].startsWith('/assets/replay-venues/'));

describe('replay venue photographs', () => {
  it('gives every replay weekend a picture', () => {
    expect(weekends.length).toBeGreaterThan(500);
    expect(weekends.filter(w => !artFor(w)).map(w => `${w.season} ${w.circuit}`)).toEqual([]);
  });

  it('has the three widths of every picture a card asks for', () => {
    const pictures = [...new Set(weekends.map(artFor).filter((art): art is string => !!art))];
    expect(pictures.length).toBeGreaterThan(80);
    const missing = pictures.flatMap(base => [640, 960, 1440].filter(size => !existsSync(asset(`${base}-${size}.webp`))));
    expect(missing).toEqual([]);
  });

  it('names only venues that have a picture', () => {
    const known = new Set(Object.keys(venues.venues));
    expect([...Object.keys(REPLAY_VENUE_ART)].sort()).toEqual([...known].sort());
    const mapped = [...Object.values(REPLAY_VENUE_BY_TITLE), ...Object.values(REPLAY_VENUE_BY_LOCALITY)];
    expect(mapped.filter(key => !REPLAY_VENUE_ART[key])).toEqual([]);
    /* Every venue the data lists needs a picture unless it already has one of the season photographs. */
    expect([...known].filter(key => !listed[key].art && !REPLAY_VENUE_ART[key])).toEqual([]);
  });

  it('credits every photograph of its own', () => {
    expect(REPLAY_VENUE_CREDITS.map(credit => credit.label).sort()).toEqual(ownPhotos.map(key => listed[key].name).sort());
    for (const credit of REPLAY_VENUE_CREDITS) {
      expect(credit.author, credit.label).toBeTruthy();
      expect(credit.licence, credit.label).toBeTruthy();
      expect(credit.source, credit.label).toMatch(/^https:\/\/(commons\.wikimedia\.org|en\.wikipedia\.org)\/wiki\/File:/);
    }
  });
});

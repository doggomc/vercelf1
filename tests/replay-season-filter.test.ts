import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

describe('replay archive defaults', () => {
  it('defaults to F1 and 2026 with an accessible season selector', () => {
    const page = readFileSync(new URL('../replays.html', import.meta.url), 'utf8');
    const script = readFileSync(new URL('../src/pages/replays.ts', import.meta.url), 'utf8');
    expect(page).toContain('for="seasonFilter"');
    expect(page).toContain('id="seasonFilter"');
    // A season opens on a series that has a race in it, F1 while it has one.
    expect(script).toContain("filter = next.find(([key]) => racing.has(key))?.[0] || next[0]?.[0] || 'f1'");
    // A season is listed only while it has a race to watch.
    expect(script).toContain('const listed=weekends.filter(w=>hasRace(w))');
    expect(script).toContain('isRaceSession(s.key)')
    expect(script).toContain("query.get('series')!");
    expect(script).toContain('? requestedSeason : SCHEDULE_SEASON');
    // Every season the archive holds can be asked for, and nothing older.
    expect(script).toContain('requestedSeason >= 2015');
    expect(script).toContain('requestedSeason <= 2100');
    expect(script).toContain('SERIES_ORDER.includes(query.get(\'series\') as Series)');
    expect(script).toContain("import { SCHEDULE_SEASON } from '../data/schedule'");
    expect(script).toContain('weekends.filter(w=>w.season===season)');
  });
});

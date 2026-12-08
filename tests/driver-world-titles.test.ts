import { describe, expect, it } from 'vitest';
import { driverWorldTitles } from '../src/data/driver-world-titles';
import { seasonNumber } from '../src/data/driver-numbers';
import { readFileSync } from 'node:fs';
describe('driver world titles', () => {
  it('shows completed titles through 2026 without guessing for unknown drivers', () => {
    expect(driverWorldTitles('hamilton')).toBe(7);
    expect(driverWorldTitles('max_verstappen')).toBe(4);
    expect(driverWorldTitles('alonso')).toBe(2);
    expect(driverWorldTitles('norris')).toBe(1);
    /* The 2026 champion. */
    expect(driverWorldTitles('antonelli')).toBe(1);
    expect(driverWorldTitles('russell')).toBe(0);
    expect(driverWorldTitles('unknown')).toBeNull();
  });
  it('says so on the page, and says which season the count ends with', () => {
    const html = readFileSync('driver.html', 'utf8');
    expect(html).toContain('· through 2026');
    expect(html).not.toContain('· through 2025');
    expect(readFileSync('src/pages/driver.ts', 'utf8')).toContain("'Completed championships through 2026'");
  });
});

describe('the number a driver races under in a season that has not started', () => {
  it('is the one the site knows for that season, not the one the feed knows him by', () => {
    /* Lando Norris carried the champion's 1 in 2026; 2027 gives him his own number back. */
    expect(seasonNumber(2027, 'norris')).toBe('4');
    expect(seasonNumber(2026, 'norris')).toBe('');
    expect(seasonNumber(2027, 'antonelli')).toBe('');
    expect(seasonNumber(2027, 'nobody')).toBe('');
  });
  it('places world titles last, without the duplicated team fact', () => {
    const html = readFileSync('driver.html', 'utf8');
    expect(html).not.toContain('id="factTeam"');
    expect(html.indexOf('id="factTitles"')).toBeGreaterThan(html.indexOf('id="factDebut"'));
  });
});

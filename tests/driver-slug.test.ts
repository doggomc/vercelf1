import { describe, expect, it } from 'vitest';
import { driverSlugFromName } from '../src/data/slugs';

describe('driver profile links', () => {
  it("sends a timing feed's short name to the profile the site publishes", () => {
    expect(driverSlugFromName('Kimi', 'Antonelli')).toBe('andrea-kimi-antonelli');
    expect(driverSlugFromName('Andrea Kimi', 'Antonelli')).toBe('andrea-kimi-antonelli');
    expect(driverSlugFromName('Max', 'Verstappen')).toBe('max-verstappen');
  });
});

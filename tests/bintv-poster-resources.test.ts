import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../src/ui/bintv-poster.ts', import.meta.url), 'utf8');
const directory = readFileSync(new URL('../src/pages/other-streams.ts', import.meta.url), 'utf8');
describe('BinTV artwork resources', () => {
  it('bounds cached posters and logos and disconnects removed lazy cards', () => {
    expect(source).toContain('remember(images, url, promise, 48)');
    expect(source).toContain('remember(cache,key,promise,96)');
    expect(source).toContain('observer?.disconnect(); pending.clear()');
    expect(directory).toContain('clearPendingBintvPosters()');
  });
});

import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
it('excludes Matchora from main cockpit discovery but keeps the Other Streams provider', () => {
  const app=readFileSync(new URL('../src/app.ts',import.meta.url),'utf8');
  const streamlib=readFileSync(new URL('../src/lib/other-streams.ts',import.meta.url),'utf8');
  expect(app).not.toContain("matchora: ['matchora.st']");
  expect(app).toContain("!['matchora','zlive'].includes(playing.autoProvider || '')");
  expect(streamlib).toContain("track('matchora'");
  expect(streamlib).toContain('...matchoraItems');
});

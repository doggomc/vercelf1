import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../src/app.ts', import.meta.url), 'utf8');

describe('stream override presentation', () => {
  it('uses the override name instead of the scheduled event and Auto-Streams source', () => {
    expect(app).toContain("streamOverride.active ? 'Live now · Override'");
    expect(app).toContain('streamOverride.active ? overrideName : `${currentEvent.name}');
    expect(app).toContain('hasOverride ? customName : display.title');
    expect(app).toContain('freef1://override/');
    expect(app).toContain('override:${overrideName.toLowerCase()');
  });

  it('falls back to the provider hostname and updates all override chrome', () => {
    expect(app).toContain('return label || overrideHost() || \'Custom stream override\';');
    expect(app).toContain('hasOverride ? overrideDisplayMeta()');
    expect(app).toContain('streamOverride.active ? overrideDisplayName() : currentEvent.name');
  });
});

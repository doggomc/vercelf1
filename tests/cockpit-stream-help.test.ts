import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('cockpit playback help', () => {
  it.each(['cockpit.html', 'private-cockpit.html', 'replay-cockpit.html'])('links to the stream help guide from %s', name => {
    const html = readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
    expect(html).toMatch(/<a class="stream-help-link" href="\/help#streams-help">Streams not working\?/);
  });
  it.each(['private-cockpit.html', 'replay-cockpit.html'])('keeps the help link in visible player controls in %s', name => {
    const html = readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
    const actions = html.match(/<div class="wplayer-actions-main" id="stageActions">([\s\S]*?)<\/div>/)?.[1] ?? '';
    expect(actions).toContain('class="stream-help-link"');
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
describe('private cockpit player sizing', () => {
  it('keeps the full player visible and allows scrolling when controls need space', () => {
    const html = readFileSync(new URL('../private-cockpit.html', import.meta.url), 'utf8');
    expect(html).toMatch(/body\[data-page="private-cockpit"\]\.theater \.wplayer\s*\{\s*flex:\s*0 0 auto/);
    expect(html).toMatch(/body\[data-page="private-cockpit"\]\.theater \.wrap\.watch-grid\s*\{\s*overflow-y:\s*auto/);
    expect(html).toMatch(/body\[data-page="private-cockpit"\]\.theater \.watch-main\s*\{\s*height:\s*auto/);
  });
  it('protects the main cockpit theater player too', () => {
    /* On the main cockpit, theater is the multiviewer with one tile: the player is a grid tile
       sized as the largest 16:9 box under the bar, so it can never be squeezed out of shape. */
    const css = readFileSync(new URL('../src/styles/app.css', import.meta.url), 'utf8');
    expect(css).toMatch(/body\[data-page="cockpit"\]\.theater #watch \.wplayer-stage\s*\{[\s\S]*?grid-area:\s*2 \/ 1;[\s\S]*?min-height:\s*0;[\s\S]*?width:\s*min\(calc\(100% - 16px\), calc\(\(100cqh - 64px\) \* 16 \/ 9\)\);/);
    expect(css).toMatch(/body\[data-page="cockpit"\]\.theater #watch\.is-idle \.wplayer-stage\s*\{[\s\S]*?width:\s*min\(100%, calc\(\(100cqh - 4px\) \* 16 \/ 9\)\);/);
    /* Nothing in the theater box is a flex child any more, so nothing can shrink the player. */
    expect(css).not.toMatch(/body\[data-page="cockpit"\]\.theater #watch \.wplayer\s*\{\s*flex:/);
  });
});

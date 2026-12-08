import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const html = readFileSync('cockpit.html', 'utf8');
const css = readFileSync('src/styles/app.css', 'utf8');
/* The Race Control restyle only: the theater that follows it is its own block. */
const refresh = css.slice(css.indexOf('/* Cockpit / Race Control:'), css.indexOf('   THEATER — the multiviewer with one tile'));
describe('cockpit Race Control styling', () => {
  it('preserves the original cockpit heading and adopts the outage card language', () => {
    expect(html).toContain('<span class="eyebrow">Broadcast Control</span>');
    expect(html).toContain('<h2>The <span class="accent">Cockpit</span></h2>');
    expect(refresh).toContain('--cockpit-card: #18191d');
    expect(refresh).toContain("'Archivo','Inter',sans-serif");
    expect(refresh).toContain('border-radius: 20px');
    expect(refresh).not.toMatch(/\.watch-head h2\s*\{/);
  });
  it('uses neutral cards without red halos and rounded controls', () => {
    expect(refresh).toContain('background: var(--cockpit-card)');
    expect(refresh).not.toContain('radial-gradient(120% 90% at 50% 0%,rgba(225,6,0');
    expect(refresh).toContain('#speedCanvas { display: none; }');
    expect(refresh).toContain('.wplayer-dot i { animation: none; box-shadow: none; }');
    expect(refresh).toContain('border-radius: 999px');
  });
  it('uses the selected team colour and contrast ink for active timing and theater buttons', () => {
    expect(css).toContain('background:var(--team, #e10600); border-color:var(--team, #e10600)');
    expect(css).toContain('color:var(--team-ink, #fff); box-shadow:none');
    expect(refresh).not.toContain('.btn[aria-pressed="true"] { background: rgba(225,6,0');
  });
  it('animates only the timing cue and respects reduced motion', () => {
    const cue = css.slice(css.indexOf('/* A quiet directional cue'));
    expect(cue).toContain('animation: timing-action-nudge 3.4s ease-in-out infinite');
    expect(cue).toContain('prefers-reduced-motion: reduce');
    expect(cue).toContain('animation: none');
    expect(cue).toContain('transform: none');
  });
  it('does not modify the player stage or theater layout and keeps the existing controls', () => {
    expect(refresh).not.toMatch(/\.wplayer-stage\s*\{/);
    expect(refresh).not.toMatch(/\.watch-grid\s*\{/);
    for (const id of ['player', 'loader', 'noStream', 'stageActions', 'mvToggle', 'compactTimingToggle', 'theaterBtn', 'raceTimesBtn', 'teamSelectBtn', 'feedTabs', 'links']) expect(html).toContain(`id="${id}"`);
    /* Theater's own controls: the bar and its two drawers. */
    for (const id of ['theaterBar', 'theaterSourcesBtn', 'theaterTimingBtn', 'theaterFullBtn', 'theaterCloseBtn', 'theaterSources', 'theaterTiming']) expect(html).toContain(`id="${id}"`);
    expect(html).not.toContain('id="sourcesToggle"');
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('Discord link in private cockpit controls', () => {
  it.each(['private-cockpit.html', 'replay-cockpit.html'])('keeps the Discord button alongside player controls in %s', name => {
    const html = readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
    const actions = html.match(/<div class="wplayer-actions-main" id="stageActions">([\s\S]*?)<\/div>/)?.[1] ?? '';
    expect(actions).toContain('id="reloadFeedBtn"');
    expect(actions).toContain('id="backStreamsBtn"');
    expect(actions).toContain('href="https://discord.gg/KYXHCAzhN4"');
    expect(actions).toContain('target="_blank"');
    expect(actions).toContain('rel="noopener noreferrer"');
    expect(actions).toContain('aria-label="Join FreeF1 on Discord"');
    expect(actions).toContain('<span>Discord</span>');
  });
  it('centres the Other Streams back arrow independently of the text baseline', () => {
    const html = readFileSync(new URL('../private-cockpit.html', import.meta.url), 'utf8');
    expect(html).toMatch(/id="backStreamsBtn"[^>]*><svg[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/svg><span>Other streams<\/span><\/a>/);
    expect(html).toContain('#backStreamsBtn svg { display: block; flex: none; }');
  });
  it('centres the Replays back arrow independently of the text baseline', () => {
    const html = readFileSync(new URL('../replay-cockpit.html', import.meta.url), 'utf8');
    expect(html).toMatch(/id="backStreamsBtn"[^>]*><svg[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/svg><span>Replays<\/span><\/a>/);
    expect(html).toContain('#backStreamsBtn svg { display: block; flex: none; }');
  });
  it('keeps replay controls scrollable without bringing back the Open player button', () => {
    const html = readFileSync(new URL('../replay-cockpit.html', import.meta.url), 'utf8');
    expect(html).toContain('overflow-y: auto');
    expect(html).not.toMatch(/>\s*Open player\s*</i);
  });
});

describe('replay cockpit session rail', () => {
  it('places session and feed controls in a responsive right-hand rail', () => {
    const html = readFileSync(new URL('../replay-cockpit.html', import.meta.url), 'utf8');
    expect(html).toMatch(/<aside class="replay-rail"[\s\S]*id="replayControls"[\s\S]*<\/aside>/);
    expect(html).toContain('.replay-rail.is-beside');
    expect(html).toMatch(/replay-page \.wplayer\s*\{\s*flex-shrink:\s*0/);
    // The bundled stylesheet is moved behind this block by the build: the overrides must outrank
    // the theater rules of the same weight, or the page is pinned and the rail can fall off-screen.
    expect(html).not.toMatch(/(?<![\w\]"=])body\.theater\.replay-page/);
    expect(html).toMatch(/body\[data-page="private-cockpit"\]\.theater\.replay-page \{ overflow-x: hidden; overflow-y: auto; \}/);
    expect(html).not.toMatch(/replay-page \.wplayer\s*\{[^}]*\bwidth\s*:/);
    const script = readFileSync(new URL('../src/pages/replay-cockpit.ts', import.meta.url), 'utf8');
    expect(script).toContain('player.getBoundingClientRect().right');
    expect(script).toContain('railContainer.getBoundingClientRect().right');
    expect(script).toContain('if (!railReady) return');
    expect(script).toContain('railReady = true; fitReplayRail()');
    expect(script).toContain("rail.classList.toggle('is-beside', beside)");
    expect(html).toContain('overflow-y: auto');
  });
});

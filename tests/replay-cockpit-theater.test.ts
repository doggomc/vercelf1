import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const html = readFileSync(new URL('../replay-cockpit.html', import.meta.url), 'utf8');
const script = readFileSync(new URL('../src/pages/replay-cockpit.ts', import.meta.url), 'utf8');

describe('replay cockpit theater mode', () => {
  it('has a Theater button in the player controls and a strip with Sources, full screen and close', () => {
    const actions = html.match(/<div class="wplayer-actions-main" id="stageActions">([\s\S]*?)<\/div>/)?.[1] ?? '';
    expect(actions).toMatch(/id="theaterBtn"[^>]*aria-pressed="false"/);
    expect(html).toMatch(/<header class="mvx-top mvx-bar" id="theaterBar"/);
    for (const id of ['theaterSourcesBtn', 'theaterFullBtn', 'theaterCloseBtn', 'theaterNow']) expect(html).toContain(`id="${id}"`);
    /* The strip is the replay cockpit's own: no live timing, and hidden until theater is on. */
    expect(html).not.toContain('id="theaterTimingBtn"');
    expect(html).toContain('html:not(.has-theater) body[data-page="private-cockpit"] #theaterBar { display: none; }');
    expect(html).toContain('<div class="mvx-wake" id="theaterWake" aria-hidden="true"></div>');
  });
  it('fills the window with the player and collapses the strip when idle', () => {
    expect(html).toMatch(/html\.has-theater body\[data-page="private-cockpit"\]\.theater\.replay-page #watch \{[\s\S]*?position: fixed;[\s\S]*?inset: 0;/);
    expect(html).toMatch(/#watch \.wplayer-stage \{[\s\S]*?grid-area: 2 \/ 1;[\s\S]*?width: min\(calc\(100% - 16px\), calc\(\(100cqh - 64px\) \* 16 \/ 9\)\);/);
    expect(html).toMatch(/#watch\.is-idle \.wplayer-stage \{[\s\S]*?width: min\(100%, calc\(\(100cqh - 4px\) \* 16 \/ 9\)\);/);
    expect(script).toContain("document.documentElement.classList.toggle('has-theater', on)");
    expect(script).toContain("watch.classList.toggle('mvx', on)");
    expect(script).toContain("watch.classList.add('is-idle')");
    expect(script).toContain('}, 3500);');
    expect(script).toContain("localStorage.getItem('freef1_mvx_auto_hide_v1') !== 'false'");
    expect(script).toContain("watch.addEventListener(type, theaterShowControls, { passive: true })");
  });
  it('shows the sources bar beside the player in theater, and as a bottom sheet on a phone', () => {
    expect(html).toMatch(/#watch \.replay-rail \{[\s\S]*?grid-area: 2 \/ 2;[\s\S]*?width: 360px;/);
    expect(html).toMatch(/@media \(max-width: 767px\)[\s\S]*?#watch \.replay-rail \{[\s\S]*?position: absolute;[\s\S]*?bottom: 0;[\s\S]*?width: 100%;/);
    /* The strip never hides while the bar is open, or the way back would go with it. */
    expect(script).toContain('if (!theater.on || sourcesOpen || !theaterAutoHide()) return;');
  });
  it('leaves with Escape, closing the sources bar first, and toggles full screen with F', () => {
    expect(script).toContain('if (sourcesOpen) { setSources(false); return; }');
    expect(script).toContain('if (theater.on && !document.fullscreenElement) setTheater(false);');
    expect(script).toContain("if (e.key === 'f' || e.key === 'F') toggleTheaterFullscreen();");
    expect(script).toContain("theaterFullBtn.classList.toggle('is-fullscreen', isFs)");
  });
  it('keeps the stream playing through the switch', () => {
    /* The player never moves in the document: only the wrappers change display. */
    const setTheater = script.slice(script.indexOf('function setTheater('), script.indexOf('function display('));
    expect(html).toContain('#watch .wplayer { display: contents; }');
    expect(setTheater).not.toContain('iframe');
    expect(setTheater).not.toContain('display(');
    expect(setTheater).toContain('setSources(false)');
  });
});

describe('replay cockpit series slider', () => {
  it('reuses the main cockpit switcher: equal columns, an ink one column wide', () => {
    expect(html).toContain('<div class="wtabs replay-series" id="seriesTabs" role="tablist" aria-label="Series"></div>');
    expect(html).toMatch(/\.wtabs\.replay-series \{[^}]*grid-auto-columns: minmax\(0, 1fr\)/);
    expect(html).toMatch(/\.wtabs\.replay-series \{[^}]*background: #111215; border-color: rgba\(255, 255, 255, \.08\)/);
    expect(html).toMatch(/\.wtabs\.replay-series::before \{[^}]*width: calc\(\(100% - 6px\) \/ var\(--series-count, 3\)\); transform: translateX\(calc\(var\(--series-index, 0\) \* 100%\)\)/);
    expect(html).toMatch(/\.wtabs\.replay-series::before \{[^}]*background: #2c2d32/);
    expect(html).toMatch(/\.wtabs\.replay-series \.chip\.active \{ color: #fff; \}/);
    expect(script).toContain("tabs.style.setProperty('--series-count', String(present.length))");
    expect(script).toContain("tabs.style.setProperty('--series-index', String(i))");
    expect(script).not.toContain('syncSeriesInk');
  });
  it('offers the series of the weekend only, with no All tab', () => {
    expect(script).toContain('const seriesOrder: Series[] = SERIES_ORDER');
    expect(script).toContain("import { fetchWeekends, safeSource, SERIES_ORDER, seriesNames, weekendTitle,");
    expect(script).toContain('const present = seriesOrder.filter(id => weekend?.events.some(e => e.series === id))');
    expect(script).not.toContain("'All'");
  });
});

describe('replay cockpit chips', () => {
  it('builds the stream sources as the main cockpit source pills', () => {
    expect(script).toContain('buttons.className = `replay-buttons wsource-list is-${kind}`');
    expect(script).toContain("b.className = 'chip src-pill'");
    expect(script).toContain("b.className = 'chip'; b.textContent = s.name;");
    expect(script).toContain("b.setAttribute('aria-label', pill.name)");
    expect(script).toContain("[['src-pill-tag auto-provider-tag', pill.provider], ['src-pill-title', pill.title], ['src-pill-sub', pill.sub]]");
    expect(html).toMatch(/\.replay-buttons > button\.chip \{ border-radius: 999px; background: #212227;/);
    expect(html).toMatch(/\.replay-buttons > button\.chip\.active \{ background: #f5f5f5; color: #18181b; box-shadow: none; scale: 1\.08; \}/);
    expect(html).toMatch(/\.replay-buttons\.is-feeds > button\.chip\.active::before \{ background: #e10600; box-shadow: none; \}/);
    expect(html).toMatch(/\.replay-buttons\.is-sessions > button\.chip::before \{ display: none; \}/);
  });
});

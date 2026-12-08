import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../src/styles/app.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('../cockpit.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../src/app.ts', import.meta.url), 'utf8');

describe('theater mode source labels', () => {
  it('keeps long titles and broadcaster labels inside the multiviewer library drawer at every width', () => {
    /* Theater's source list is the multiviewer's own library: a drawer of fixed width whose rows
       clip their text and whose body scrolls. A long PPV session title can therefore never widen
       the drawer, push the player aside or make the page scroll sideways. */
    expect(html).toContain('<aside class="mvx-library" id="theaterSources"');
    expect(html).toContain('<div id="theaterList"></div>');
    expect(css).toMatch(/\.mvx-library\s*\{[\s\S]*?width:\s*360px;/);
    expect(css).toMatch(/\.mvx-lib-body\s*\{[\s\S]*?overflow-y:\s*auto;/);
    expect(css).toMatch(/\.mvx-feed-copy\s*\{[\s\S]*?min-width:\s*0;/);
    expect(css).toMatch(/\.mvx-feed-t\s*\{[\s\S]*?overflow:\s*hidden;[\s\S]*?text-overflow:\s*ellipsis;[\s\S]*?white-space:\s*nowrap;/);
    expect(css).toMatch(/\.mvx-feed-s\s*\{[\s\S]*?overflow:\s*hidden;[\s\S]*?text-overflow:\s*ellipsis;[\s\S]*?white-space:\s*nowrap;/);
    /* On a phone the same drawer is a full-width bottom sheet. */
    expect(css).toMatch(/@media \(max-width: 767px\)[\s\S]*?\.mvx-library\s*\{[\s\S]*?width:\s*100%;/);
    /* And theater builds its rows with those classes, not with the old source rail's chips. */
    expect(app).toContain('class="mvx-feed mvx-lib-row');
    expect(app).toContain('<span class="mvx-feed-copy">');
    expect(app).toContain('<span class="mvx-feed-t">');
    expect(app).toContain('<span class="mvx-feed-s">');
    expect(app).not.toContain('theater-no-sources');
  });
});

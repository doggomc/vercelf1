import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const home = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const other = readFileSync(new URL('../other.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles/layout.css', import.meta.url), 'utf8');
describe('home exploration cards', () => {
  it('includes all navigation cards including Replays and Other Streams', () => {
    for (const path of ['cockpit','schedule','standings','live-timing','drivers','teams','replays','other-streams']) expect(home).toMatch(new RegExp(`<a class="ex-card(?: [^"]+)?" href="/${path}"`));
  });
  it('uses distinct home-only colors for the added cards', () => {
    expect(home).toContain('href="/replays" style="--tc:#A855F7"');
    expect(home).toContain('href="/other-streams" style="--tc:#F472B6"');
    expect(other).toContain('href="/replays" style="--tc:#E10600"');
    expect(other).toContain('href="/other-streams" style="--tc:#00D2BE"');
  });
  it('applies slower motion to home and Other cards and accommodates reduced motion', () => {
    expect(home).toContain('explore-cards'); expect(other).toContain('explore-cards'); expect(css).toContain('.explore-cards .team-card'); expect(css).toContain('.explore-cards .ex-card:hover .ex-ph');
    expect(css).toMatch(/prefers-reduced-motion:reduce[^}]+\.explore-cards \.ex-card/s);
    /* Phone scrolling: the blurred circles must not force a live backdrop on every tile. */
    /* The Other page's chip cards, repeated under the bento with their own links. */
    expect(css).toContain('.explore-cards .ex-chipcard');
    for (const path of ['replays', 'motorsports', 'other-streams']) expect(home).toContain(`class="ex-chipcard" href="/${path}"`);
    expect(css).toMatch(/@media \(max-width:699px\)[\s\S]*\.explore-cards \.ex-chips \{ grid-template-columns:1fr/s);    expect(css).toMatch(/@media \(hover:none\)[^}]+backdrop-filter:none/s);
    /* Every card photo reserves its box, so decoding cannot shift the grid mid-scroll. */
    for (const img of home.match(/<img class="ex-ph"[^>]*>/g) || []) {
      expect(img).toMatch(/ width="\d+" height="\d+"/);
      expect(img).toContain('loading="lazy"');
    }
  });
});

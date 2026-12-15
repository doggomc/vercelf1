import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
const home = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const other = readFileSync(new URL('../other.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles/layout.css', import.meta.url), 'utf8');
describe('home exploration cards', () => {
  it('includes all navigation cards including Replays and Other Streams', () => {
    for (const path of ['cockpit','schedule','standings','live-timing','drivers','teams','replays','other-streams']) expect(home).toMatch(new RegExp(`<a class="ex-card(?: [^"]+)?" href="/${path}"`));
  });
  it('gives the Other page the same photo cards, three across and stacked on phones', () => {
    for (const path of ['replays', 'motorsports', 'other-streams']) expect(other).toMatch(new RegExp(`<a class="ex-card" href="/${path}"`));
    for (const img of other.match(/<img class="ex-ph"[^>]*>/g) || []) {
      expect(img).toMatch(/ width="\d+" height="\d+"/);
      expect(img).toContain('loading="lazy"');
    }
    expect(other).not.toContain('team-card');
    expect(css).toMatch(/\.explore-cards \.ex-grid-3 \{ grid-template-columns:repeat\(3/s);
    expect(css).toMatch(/@media \(max-width:699px\)[\s\S]*\.explore-cards \.ex-grid-3 \{ grid-template-columns:1fr/s);
  });
  it('uses distinct home-only colors for the added cards', () => {
    expect(home).toContain('href="/replays" style="--tc:#A855F7"');
    expect(home).toContain('href="/other-streams" style="--tc:#F472B6"');
    expect(other).toContain('href="/replays" style="--tc:#E10600"');
    expect(other).toContain('href="/other-streams" style="--tc:#00D2BE"');
  });
  it('uses a wheel icon for the Motorsports card', () => {
    expect(other).toContain('<circle cx="128" cy="128" r="96" fill="none" style="fill:none"');
    expect(other).toContain('<path d="M128 32v62M128 162v62M32 128h62M162 128h62M60 60l44 44M152 152l44 44M60 196l44-44M152 104l44-44" fill="none" style="fill:none"');
    expect(other).toContain('<circle cx="128" cy="128" r="62"');
    expect(other).toContain('<circle cx="128" cy="128" r="18"');
  });
  it('uses a soft, spread-out hover glow instead of a hard bottom band', () => {
    expect(css).toContain('0 22px 48px -20px color-mix');
    expect(css).not.toContain('0 12px 30px color-mix');
  });
  it('applies slower motion to home and Other cards and accommodates reduced motion', () => {
    expect(home).toContain('explore-cards'); expect(other).toContain('explore-cards'); expect(css).toContain('.explore-cards .ex-card:hover .ex-ph');
    expect(css).toMatch(/prefers-reduced-motion:reduce[^}]+\.explore-cards \.ex-card/s);
    /* Phone scrolling: the blurred circles must not force a live backdrop on every tile. */
    expect(css).toMatch(/@media \(hover:none\)[^}]+backdrop-filter:none/s);
    /* Every card photo reserves its box, so decoding cannot shift the grid mid-scroll. */
    for (const img of home.match(/<img class="ex-ph"[^>]*>/g) || []) {
      expect(img).toMatch(/ width="\d+" height="\d+"/);
      expect(img).toContain('loading="lazy"');
    }
  });
});

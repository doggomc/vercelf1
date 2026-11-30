import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';

describe('installable web app', () => {
  it('links every page to a same-origin standalone app manifest', () => {
    for (const path of readdirSync('.').filter(path => path.endsWith('.html'))) {
      const html = readFileSync(path, 'utf8');
      expect(html, path).toContain('rel="manifest" href="/manifest.webmanifest"');
    }
    const manifest = JSON.parse(readFileSync('site-assets/manifest.webmanifest', 'utf8'));
    expect(manifest).toMatchObject({ id: '/', start_url: '/', scope: '/', display: 'standalone' });
    for (const size of [192, 512]) {
      const icon = manifest.icons.find((entry: { sizes: string }) => entry.sizes === `${size}x${size}`);
      expect(icon.type).toBe('image/png');
      const png = readFileSync(`.${icon.src.split('?')[0]}`);
      expect(png.readUInt32BE(16)).toBe(size);
      expect(png.readUInt32BE(20)).toBe(size);
    }
  });
});

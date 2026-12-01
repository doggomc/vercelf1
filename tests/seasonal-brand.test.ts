import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

describe('Christmas branding', () => {
  it('switches the site and install manifest back at midnight South African time', () => {
    const script = readFileSync('site-assets/seasonal-brand.js', 'utf8');
    function check(now: string) {
      const links: Record<string, any> = { icon: {}, 'apple-touch-icon': {}, manifest: {} };
      let festive = false;
      const document = { readyState: 'complete', head: {appendChild() {}}, documentElement: {classList:{toggle(_name: string, value: boolean) {festive=value;}}}, createElement: () => ({}), querySelectorAll: (selector: string) => [links[selector.match(/"([^"]+)"/)![1]]] };
      runInNewContext(script, { document, Date: {parse: Date.parse, now: () => Date.parse(now)}, setTimeout() {} });
      return {links,festive};
    }
    expect(check('2026-12-31T21:59:59Z')).toMatchObject({festive:true,links:{manifest:{href:'/manifest-christmas.webmanifest'},icon:{href:'/assets/christmas-icon-192.png'}}});
    expect(check('2026-12-31T22:00:00Z')).toMatchObject({festive:false,links:{manifest:{href:'/manifest.webmanifest'},icon:{href:'/assets/favicon.svg'}}});
  });
  it('loads seasonal branding on every page and preserves the app identity', () => {
    for (const file of readdirSync('.').filter(file => file.endsWith('.html'))) {
      expect(readFileSync(file,'utf8'), file).toContain('/seasonal-brand.js');
      expect(readFileSync(file,'utf8'), file).toContain('/christmas-theme.css');
    }
    const normal = JSON.parse(readFileSync('site-assets/manifest.webmanifest','utf8'));
    const christmas = JSON.parse(readFileSync('site-assets/manifest-christmas.webmanifest','utf8'));
    expect(christmas).toMatchObject({id:normal.id,scope:normal.scope,start_url:normal.start_url,display:'standalone'});
  });
});

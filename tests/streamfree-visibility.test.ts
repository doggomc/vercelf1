import { describe, expect, it } from 'vitest';
import { isMobileDevice, showStreamfreeSource } from '../src/lib/streamfree-visibility';

describe('mobile-only stripped StreamFree', () => {
  it('detects phones and tablets without mistaking narrow desktop windows for mobile', () => {
    expect(isMobileDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe(true);
    expect(isMobileDevice('Mozilla/5.0 (Linux; Android 14)')).toBe(true);
    expect(isMobileDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X)', 'MacIntel', 5)).toBe(true);
    expect(isMobileDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Win32', 0)).toBe(false);
    expect(isMobileDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X)', 'MacIntel', 0)).toBe(false);
  });
  it('hides only the stripped StreamFree source on desktop, for manual and Auto-Streams', () => {
    const manual = {id:'sky-strmfree-stripped', stripped:true, sandboxDirect:true};
    const auto = {id:'auto-strmfree-123-sandbox', managedAuto:true, autoProvider:'strmfree', stripped:true, sandboxDirect:true};
    for (const source of [manual, auto]) { expect(showStreamfreeSource(source,false)).toBe(false); expect(showStreamfreeSource(source,true)).toBe(true); }
    expect(showStreamfreeSource({id:'sky-strmfree',sandboxDirect:true}, false)).toBe(true);
    expect(showStreamfreeSource({id:'another',stripped:true}, false)).toBe(true);
  });
});

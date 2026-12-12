import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('../src/pages/private-cockpit.ts', import.meta.url), 'utf8');

describe('private cockpit load detection', () => {
  it('marks a stalled iframe as failed instead of ready', () => {
    expect(source).toContain('loadTimer = window.setTimeout(failLoad, 8000)');
    expect(source).toContain("frame.addEventListener('error', () => failLoad()");
    expect(source).toContain('frame.remove();');
    expect(source).toContain("noStreamTitleEl.textContent = 'Feed unavailable'");
    expect(source).toContain('retryBtn.hidden = false');
    expect(source).not.toContain('}, 4200);');
  });

  it('tries the backup feed before showing the failure state', () => {
    const block = source.slice(source.indexOf('const failLoad'), source.indexOf("frame.addEventListener('load'"));
    expect(block).toContain('void mountStream(true)');
    expect(block).toContain('resolved.fallbackUrl !== resolved.embedUrl');
    expect(block).toContain('Check your connection, try again, or choose another feed.');
  });

  it('uses PPV-style connectivity detection and opens a failure popup immediately', () => {
    expect(source).toContain('`${url.origin}/cdn-cgi/trace`');
    expect(source).toContain("mode: 'no-cors'");
    expect(source).toContain('probeStreamConnection(targetUrl, () => failLoad(true))');
    expect(source).toContain('(settled && !force)');
    expect(source).toContain('showStreamFailureNotice();');
    expect(source).toContain('Fixing Playback Issues');
    expect(source).toContain('Unable to load stream');
    expect(source).toContain("import '../styles/notice.css'");
  });
});

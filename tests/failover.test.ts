import { describe, expect, it, vi } from 'vitest';
import { applyFailover, failoverDestination, initializeBackupGate } from '../src/features/failover';
import { parseSiteConfig } from '../src/types/site-config';
describe('manual failover', () => {
  it('redirects only the main production site when enabled, preserving the route', () => {
    expect(failoverDestination('freef1.online', true, '/replays', '?e=1', '#top')).toBe('https://backup.freef1.online/replays?e=1&__ff_handoff=1#top');
    expect(failoverDestination('www.freef1.online', true, '/replays', '?e=1', '#top')).toBe('https://backup.freef1.online/replays?e=1&__ff_handoff=1#top');
    expect(failoverDestination('www.freef1.online', true, '/replays', '?e=1', '#top')).toBe('https://backup.freef1.online/replays?e=1&__ff_handoff=1#top');
    expect(failoverDestination('freef1.online', false, '/')).toBeNull();
    expect(failoverDestination('backup.freef1.online', true, '/')).toBeNull();
    expect(failoverDestination('example.com', true, '/')).toBeNull();
    expect(failoverDestination('freef1.online', true, '//evil.example')).toBe('https://backup.freef1.online//evil.example?__ff_handoff=1');
  });
  it('shows the standby message on backup and removes it when activated', () => {
    let stage: any = null;
    vi.stubGlobal('location', {hostname:'backup.freef1.online', pathname:'/', search:'', hash:'', replace:vi.fn()});
    vi.stubGlobal('document', {
      getElementById: () => stage,
      createElement: () => ({ style:{}, setAttribute:vi.fn(), innerHTML:'', remove: () => {stage = null;} }),
      body: { appendChild: (element: any) => { stage = element; } },
    });
    initializeBackupGate();
    expect(stage.innerHTML).toContain('Checking site status');
    expect(stage.innerHTML).not.toContain('Backup site offline');
    applyFailover(false);
    expect(stage.innerHTML).toContain('Backup site offline');
    expect(stage.innerHTML).toContain('The main site appears to be online.');
    expect(stage.innerHTML).toContain('Go to main site');
    expect(stage.innerHTML).toContain('href="https://www.freef1.online/"');
    expect(stage.innerHTML).toContain('Discord');
    applyFailover(true);
    expect(stage).toBeNull();
    vi.unstubAllGlobals();
  });
  it('locks background scroll while the gate is shown so mobile overscroll cannot reveal the page, and unlocks it on activation', () => {
    let stage: any = null;
    const rootClasses = new Set<string>();
    const bodyClasses = new Set<string>();
    vi.stubGlobal('location', {hostname:'backup.freef1.online', pathname:'/', search:'', hash:'', replace:vi.fn()});
    vi.stubGlobal('window', { scrollTo: vi.fn() });
    vi.stubGlobal('document', {
      getElementById: () => stage,
      createElement: () => ({ style:{}, setAttribute:vi.fn(), innerHTML:'', remove: () => {stage = null;} }),
      body: { appendChild: (element: any) => { stage = element; }, classList: { add: (c: string) => bodyClasses.add(c), remove: (c: string) => bodyClasses.delete(c) } },
      documentElement: { classList: { add: (c: string) => rootClasses.add(c), remove: (c: string) => rootClasses.delete(c) } },
    });
    applyFailover(false);
    expect(rootClasses.has('outage-locked')).toBe(true);
    expect(bodyClasses.has('outage-locked')).toBe(true);
    applyFailover(true);
    expect(rootClasses.has('outage-locked')).toBe(false);
    expect(bodyClasses.has('outage-locked')).toBe(false);
    vi.unstubAllGlobals();
  });
  it('keeps a redirected visitor on a neutral screen while the backup catches up', async () => {
    vi.resetModules(); vi.useFakeTimers();
    let stage: any = null;
    vi.stubGlobal('location', {hostname:'backup.freef1.online', pathname:'/replays', search:'?__ff_handoff=1', hash:'', replace:vi.fn()});
    vi.stubGlobal('history', {state:null, replaceState:vi.fn()});
    vi.stubGlobal('document', {
      getElementById: () => stage,
      createElement: () => ({style:{}, setAttribute:vi.fn(), innerHTML:'', remove:() => {stage = null;}}),
      body: {appendChild:(el: any) => {stage = el;}},
    });
    const module = await import('../src/features/failover');
    module.applyFailover(false);
    expect(stage.innerHTML).toContain('Checking site status');
    expect(stage.innerHTML).not.toContain('Backup site offline');
    vi.advanceTimersByTime(10000);
    expect(stage.innerHTML).not.toContain('Backup site offline');
    module.applyFailover(true);
    expect(stage).toBeNull();
    vi.advanceTimersByTime(10000);
    expect(stage).toBeNull();
    vi.useRealTimers(); vi.unstubAllGlobals();
  });
  it('only accepts a boolean setting', () => {
    expect(parseSiteConfig({failover:{active:true}})?.failover?.active).toBe(true);
    expect(parseSiteConfig({failover:{active:'true'}})?.failover).toBeUndefined();
  });
});

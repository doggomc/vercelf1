import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
const app=readFileSync(new URL('../src/app.ts',import.meta.url),'utf8');
const mv=readFileSync(new URL('../src/features/multiviewer.ts',import.meta.url),'utf8');
describe('auto discovery schedule',()=>{
  it('uses the backend schedule and does not poll legacy providers in auto mode',()=>{
    expect(app).toContain('autoStreamsActive && (controlUpdate || !document.hidden) && Date.now() >= autoNextCheckAt');
    expect(app).toContain('scheduleAutoCheck(true)');
    expect(app).toContain('autoEntries = keepPlaying ? autoEntries.filter');
    expect(app).toContain('window.nextCheckAt - window.serverTime');
    expect(app).toContain('autoNextCheckAt = Date.now() + (autoEntries.length ? 60_000 : 10_000)');
    expect(app).not.toContain('setTimeout(() => void refreshAutoStreams()');
    expect(app).not.toContain('}, WEELO_REFRESH_INTERVAL_MS)');
    expect(app).toContain("window.reason === 'schedule-unavailable'");
    expect(app).toContain('if (!document.hidden && !autoStreamsActive && sourceConfigKnown) void loadProviderHealth();');
    expect(app).toContain('if (autoStreamsActive) scheduleAutoCheck();');
  });
  it('refreshes on Force Live pushes even in background tabs and clears closed sources', () => {
    const source = app.slice(app.indexOf('function applyStreamWindow('), app.indexOf('function applyMaintenanceMode('));
    const auto = app.slice(app.indexOf('function scheduleAutoCheck('), app.indexOf('function applySourceConfig(payload)'));
    const updates = app.slice(app.indexOf('function connectSiteConfigEvents()'), app.indexOf('function bootstrapSiteConfig()'));
    expect(source).toContain('scheduleAutoCheck(true)');
    expect(auto).toContain('(controlUpdate || !document.hidden)');
    expect(auto).toContain('autoEntries = keepPlaying ? autoEntries.filter');
    expect(updates).not.toContain('if (document.hidden || siteConfigEventSource)');
    expect(auto).toContain('if (applyingSiteConfig) return;');
    expect(app).toContain('if (config.sources || config.streamWindow) scheduleAutoCheck(true)');
  });
  it('accepts only valid TimStreams players in the auto discovery response',()=>{
    const start=app.indexOf('      const hosts: Record<string, string[]> =',app.indexOf('async function refreshAutoStreams()'));
    const end=app.indexOf('      // Do not unmount',start);
    const block=app.slice(start,end);
    const rows=[
      {id:'auto-timstreams-0123456789abcdef',provider:'timstreams',label:'Sky Sports F1',url:'https://ehgembxe.cfd/sky-1'},
      {id:'auto-timstreams-0123456789abcdef',provider:'timstreams',label:'bad',url:'https://ehgembxe.cfd.evil.test/sky-1'},
      {id:'auto-timstreams-0123456789abcdef',provider:'timstreams',label:'bad',url:'https://ehgembxe.cfd/sky-1?x=1'},
      // The player host Google flags as deceptive is not one of ours.
      {id:'auto-timstreams-0123456789abcdef',provider:'timstreams',label:'bad',url:'https://shoewiki.click/sky-1'},
    ];
    const ctx:any={json:{streams:rows},URL};
    runInNewContext(ts.transpile(block+';globalThis.accepted=nextEntries;', {target:ts.ScriptTarget.ES2022}),ctx);
    expect(ctx.accepted).toHaveLength(1);
    expect(ctx.accepted[0].label).toBe('Sky Sports F1');
  });
  it('excludes retired ZLive embeds from Auto-Streams',()=>{
    const start=app.indexOf('      const hosts: Record<string, string[]> =',app.indexOf('async function refreshAutoStreams()'));
    const end=app.indexOf('      // Do not unmount',start);
    const rows=[
      {id:'auto-zlive-0123456789abcdef',provider:'zlive',label:'SuperSport Motorsport',url:'https://zlive.st/embed/auto-supersport-motorsport'},
      {id:'auto-zlive-0123456789abcdef',provider:'zlive',label:'bad',url:'https://zlive.st.evil.test/embed/auto-supersport-motorsport'},
      {id:'auto-zlive-0123456789abcdef',provider:'zlive',label:'bad',url:'https://zlive.st/embed/a?extra=1'},
    ];
    const ctx:any={json:{streams:rows},URL};
    runInNewContext(ts.transpile(app.slice(start,end)+';globalThis.accepted=nextEntries;', {target:ts.ScriptTarget.ES2022}),ctx);
    expect(ctx.accepted).toHaveLength(0);
  });
  it('shows RacingLap team-radio onboards in both language tabs without changing their metadata',()=>{
    const start=app.indexOf('const inTab = (s: StreamSource');
    const end=app.indexOf('\n',app.indexOf("(s.lang || 'en') ===",start));
    const block=app.slice(start,end);
    const ctx:any={sourceTab:'en'};
    runInNewContext(ts.transpile(block+';globalThis.inTab=inTab;', {target:ts.ScriptTarget.ES2022}),ctx);
    const onboard={managedAuto:true,autoProvider:'weelo',special:'onboard',lang:'other'};
    expect(ctx.inTab(onboard,'en')).toBe(true);
    expect(ctx.inTab(onboard,'other')).toBe(true);
    expect(onboard.lang).toBe('other');
    expect(ctx.inTab({managedAuto:true,autoProvider:'weelo',lang:'other'},'en')).toBe(false);
    expect(ctx.inTab({managedAuto:true,autoProvider:'embdlol',special:'onboard',lang:'other'},'en')).toBe(false);
  });
  it('keeps hidden manual feeds out of the multiviewer',()=>{
    expect(mv).toContain('(s.weelo || s.weellzUrls?.length) && !s.hidden');
  });
});

it('does not re-fetch or purge unrelated feeds when one auto source is hidden', () => {
  const app=readFileSync(new URL('../src/app.ts', import.meta.url), 'utf8');
  expect(app).toContain('const autoVisibilityEnabled = [...disabledAutoKeys].some(key => !nextDisabledAutoKeys.has(key))');
  expect(app).not.toContain('autoEntries = autoEntries.filter((entry: any) => !disabledAutoKeys.has(entry.controlKey))');
  expect(app).toContain('scheduleAutoCheck(wasActive !== autoStreamsActive || autoVisibilityEnabled)');
});

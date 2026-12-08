import { requestPlayerAutoplay } from '../src/features/player-autoplay';
import { isRacingLapReplay } from '../src/features/racinglap-intro';
import { describeReplayFeed } from '../src/lib/replay-feed-pill';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

class Element {
  tag: string; children: Element[] = []; parentElement: Element | null = null;
  dataset: Record<string,string> = {}; attrs: Record<string,string> = {}; classes = new Set<string>();
  styles: Record<string,string> = {};
  style = { setProperty: (key:string, value:string) => { this.styles[key] = value; }, getPropertyValue: (key:string) => this.styles[key] || '' };
  textContent = ''; hidden = false; className = ''; onclick: (event:any)=>void = () => {};
  isConnected = true;
  classList = {
    add: (name:string) => { this.classes.add(name); },
    remove: (name:string) => { this.classes.delete(name); },
    toggle: (name:string, on:boolean) => { if (on) this.classes.add(name); else this.classes.delete(name); },
    contains: (name:string) => this.classes.has(name),
  };
  constructor(tag = 'div') { this.tag = tag; }
  append(...nodes:Element[]) { for (const node of nodes) { node.parentElement = this; this.children.push(node); } }
  replaceChildren(...nodes:Element[]) { this.children.forEach(c=>{c.parentElement=null}); this.children=[]; this.append(...nodes); }
  remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(c=>c!==this); }
  setAttribute(key:string, value:string) { this.attrs[key] = value; }
  focus() {}
  querySelectorAll(selector:string): Element[] {
    const descendants = this.children.flatMap(c=>[c,...c.querySelectorAll('*')]);
    if (selector === '*') return descendants;
    if (selector === 'button[data-replay-session]') return descendants.filter(x=>x.tag==='button' && x.dataset.replaySession !== undefined);
    if (selector === 'button[data-replay-feed]') return descendants.filter(x=>x.tag==='button' && x.dataset.replayFeed !== undefined);
    if (selector === 'button[data-replay-series]') return descendants.filter(x=>x.tag==='button' && x.dataset.replaySeries !== undefined);
    if (selector.includes('button[aria-pressed="true"]')) return descendants.filter(x=>x.tag==='button' && x.attrs['aria-pressed']==='true');
    if (selector === 'iframe') return descendants.filter(x=>x.tag==='iframe');
    return [];
  }
  querySelector(selector:string) { return this.querySelectorAll(selector)[0] || null; }
}

describe('replay controls stability', () => {
  const run = (sources: {label:string;url:string}[], moreEvents: any[] = []) => {
    const source=readFileSync(new URL('../src/pages/replay-cockpit.ts', import.meta.url),'utf8');
    const code=source.slice(source.indexOf('function display('),source.indexOf("$('reloadFeedBtn')"));
    const s1={key:'race',name:'Race',replay:{sources}};
    const s2={key:'qual',name:'Qualifying',replay:{sources}};
    const e={id:'f1-2026',title:'Grand Prix',country:'Brazil',season:2026,round:1,series:'f1',circuit:'Test',sessions:[s1,s2]};
    const weekend={events:[e,...moreEvents]}; const nodes:Record<string,Element>={};
    const $=(id:string)=>nodes[id] ||= new Element();
    const controls=$('replayControls'), stage=$('stageBox'), tabs=$('seriesTabs');
    const context:any={event:e,session:s1,weekends:[weekend],sourceIndex:0,helpTimer:0,sessionControlsSignature:'',feedControlsSignature:'',feedButtons:null,
      seriesTabsSignature:'',seriesTab:null,seriesOrder:['f1','f2','f3','general','supercup'],
      sourceJellyModule:Promise.resolve({animateSourceJelly:()=>{}}), detectOkruFeeds:()=>{}, detectToken:0, feedPicked:false,
      seriesNames:{f1:'F1',f2:'F2',f3:'F3',general:'F1 Academy',supercup:'Supercup'}, weekendTitle:()=> 'Grand Prix', safeSource:(v:string)=>v,
      setCounterContext:()=>{}, requestPlayerAutoplay, isRacingLapReplay, describeReplayFeed, $, document:{getElementById:()=>null,querySelector:()=>null,createElement:(tag:string)=>new Element(tag)},
      window:{clearTimeout:()=>{},setTimeout:()=>1}, history:{replaceState:()=>{}}, URL, URLSearchParams };
    runInNewContext(ts.transpile(code,{target:ts.ScriptTarget.ES2022})+'\nglobalThis.display=display;',context);
    return { context, controls, stage, tabs };
  };
  const weellz=[{label:'F1 TV',url:'https://weellz.live/replay?id=one'}, {label:'International Feed',url:'https://weellz.live/replay?id=two'}];

  it('keeps the session and feed buttons in place when changing feed and ignores reselecting it', () => {
    const { context, controls, stage } = run(weellz);
    context.display();
    const sessions=controls.querySelectorAll('button[data-replay-session]');
    const feeds=controls.querySelectorAll('button[data-replay-feed]');
    const firstFrame=stage.querySelector('iframe');
    expect((firstFrame as any).src).toBe('https://weellz.live/replay?id=one&autoplay=1');
    feeds[1].onclick({detail:1});
    expect(controls.querySelectorAll('button[data-replay-session]')[0]).toBe(sessions[0]);
    expect(controls.querySelectorAll('button[data-replay-feed]')[1]).toBe(feeds[1]);
    expect(feeds[1].attrs['aria-pressed']).toBe('true');
    const secondFrame=stage.querySelector('iframe'); expect(secondFrame).not.toBe(firstFrame);
    feeds[1].onclick({detail:1}); expect(stage.querySelector('iframe')).toBe(secondFrame);
    sessions[1].onclick({detail:1});
    expect(controls.querySelectorAll('button[data-replay-session]')[1]).toBe(sessions[1]);
    expect(sessions[1].attrs['aria-pressed']).toBe('true');
  });

  it('leads with ok.ru, marks RacingLap as the backup and can redraw the controls without touching the player', () => {
    const sources=[{label:'F1TV 1080p',url:'https://ok.ru/videoembed/1?nochat=1'},{label:'SkySports',url:'https://ok.ru/videoembed/2?nochat=1'},{label:'RacingLap · International Feed',url:'https://weellz.live/replay?id=one'},{label:'RacingLap · F1 TV',url:'https://weellz.live/replay?id=two'}];
    const { context, controls, stage } = run(sources);
    context.display();
    const feeds=controls.querySelectorAll('button[data-replay-feed]');
    expect(feeds.map(b=>b.attrs['aria-label'])).toEqual(['OK.ru · F1 TV · 1080p','OK.ru · Sky Sports','RacingLap · International Feed · Backup','RacingLap · F1 TV · Backup']);
    expect(feeds[0].children.map(c=>[c.className,c.textContent])).toEqual([['src-pill-tag auto-provider-tag','OK.ru'],['src-pill-title','F1 TV'],['src-pill-sub','1080p']]);
    const frame=stage.querySelector('iframe');
    expect((frame as any).src).toBe('https://ok.ru/videoembed/1?nochat=1&autoplay=1');
    // ok.ru players detected later go in front of the feed the visitor picked, which keeps playing.
    sources.unshift({label:'OK.ru',url:'https://ok.ru/videoembed/3?nochat=1'});
    context.sourceIndex = 4;
    context.display(undefined, false, true);
    const redrawn=controls.querySelectorAll('button[data-replay-feed]');
    expect(stage.querySelector('iframe')).toBe(frame);
    expect(redrawn.map(b=>b.attrs['aria-label'])).toEqual(['OK.ru','OK.ru · F1 TV · 1080p','OK.ru · Sky Sports','RacingLap · International Feed · Backup','RacingLap · F1 TV · Backup']);
    expect(redrawn[4].attrs['aria-pressed']).toBe('true');
  });

  it('calls the feed group Stream sources and builds its pills like the main cockpit', () => {
    const { context, controls } = run(weellz);
    context.display();
    expect(controls.children.map(group => group.children[0].textContent)).toEqual(['F1 sessions', 'Stream sources']);
    expect(controls.children.map(group => group.children[1].className)).toEqual(['replay-buttons wsource-list is-sessions', 'replay-buttons wsource-list is-feeds']);
    const feeds=controls.querySelectorAll('button[data-replay-feed]');
    expect(feeds.map(b=>b.className)).toEqual(['chip src-pill','chip src-pill']);
    expect(feeds.map(b=>b.classList.contains('active'))).toEqual([true,false]);
    expect(feeds.map(b=>b.attrs['aria-label'])).toEqual(['RacingLap · F1 TV','RacingLap · International Feed']);
    expect(feeds[1].children.map(c=>c.className)).toEqual(['src-pill-tag auto-provider-tag','src-pill-title']);
    const sessions=controls.querySelectorAll('button[data-replay-session]');
    expect(sessions.map(b=>b.className)).toEqual(['chip','chip']);
    expect(sessions.map(b=>b.classList.contains('active'))).toEqual([true,false]);
  });

  it('offers only the series the weekend has, starts on the one being watched and follows the session', () => {
    const f2={id:'f2-2026',title:'Grand Prix',country:'Brazil',season:2026,round:1,series:'f2',circuit:'Test',sessions:[{key:'race',name:'Race',replay:{sources:[{label:'F2 TV',url:'https://ok.ru/videoembed/9?nochat=1'}]}}]};
    const { context, controls, stage, tabs } = run(weellz, [f2]);
    context.display();
    const chips=tabs.querySelectorAll('button[data-replay-series]');
    expect(chips.map(b=>b.textContent)).toEqual(['F1','F2']);
    expect(tabs.hidden).toBe(false);
    // Equal columns: the ink is one column wide and slides by whole columns.
    expect(tabs.styles['--series-count']).toBe('2');
    expect(tabs.styles['--series-index']).toBe('0');
    expect(chips.map(b=>b.attrs['aria-selected'])).toEqual(['true','false']);
    expect(chips.map(b=>b.classList.contains('active'))).toEqual([true,false]);
    expect(controls.querySelectorAll('button[data-replay-session]').map(b=>b.textContent)).toEqual(['Race','Qualifying']);
    // Switching the slider redraws the sessions and leaves the running player alone.
    const frame=stage.querySelector('iframe');
    chips[1].onclick({detail:1});
    const f2Sessions=controls.querySelectorAll('button[data-replay-session]');
    expect(f2Sessions.map(b=>b.textContent)).toEqual(['Race']);
    expect(stage.querySelector('iframe')).toBe(frame);
    expect(tabs.querySelectorAll('button[data-replay-series]')[1].attrs['aria-selected']).toBe('true');
    expect(tabs.styles['--series-index']).toBe('1');
    expect(controls.children.map(group => group.children[0].textContent)).toEqual(['F2 sessions', 'Stream sources']);
    // Choosing a session plays it, and the slider follows the series now being watched.
    f2Sessions[0].onclick({detail:1});
    expect((stage.querySelector('iframe') as any).src).toBe('https://ok.ru/videoembed/9?nochat=1&autoplay=1');
    expect(tabs.querySelectorAll('button[data-replay-series]').map(b=>b.attrs['aria-selected'])).toEqual(['false','true']);
  });
});

import { describe, it, expect } from 'vitest';
import { parseSiteConfig } from '../src/types/site-config';
import { applySourceConfig } from '../src/features/chips';
import type { StreamSource } from '../src/features/chip-types';

describe('managed cockpit sources', () => {
  it('validates custom links and bounds untrusted configuration', () => {
    const result = parseSiteConfig({ sources: { disabled: [], custom: [
      { id:'custom-valid', label:'Extra', url:'https://example.com/player', tab:'other' },
      { id:'custom-bad', label:'Bad', url:'http://example.com', tab:'en' },
      { id:'sky-uk', label:'Spoof', url:'https://example.com', tab:'en' },
      { id:'custom-credentials', label:'Bad', url:'https://user:pass@example.com', tab:'en' }
    ], order:['custom-valid','sky-uk','custom-valid'] } });
    expect(result?.sources?.custom).toEqual([{ id:'custom-valid', label:'Extra', url:'https://example.com/player', tab:'other' }]);
    expect(result?.sources?.order).toEqual(['custom-valid','sky-uk']);
  });
  it('adds, reorders, updates and removes sources without losing the selected feed', () => {
    const sources: StreamSource[] = [{id:'first',label:'First',links:[{url:'https://example.com/a'}]}, {id:'second',label:'Second',links:[{url:'https://example.com/b'}]}];
    let index=1, reloads=0, renders=0;
    const host = { sources, current:()=>index, setCurrent:(i:number)=>{index=i}, usable:(s:StreamSource|undefined)=>!!s&&!s.hidden, normalize:()=>{index=sources.findIndex(s=>!s.hidden)}, render:()=>{renders++}, reload:()=>{reloads++} };
    const custom={ id:'custom-managed-test', label:'Extra', url:'https://example.com/player', tab:'en' };
    applySourceConfig({ disabled:[], custom:[custom], order:['custom-managed-test','second','first'], overrides:{} },host);
    expect(sources.map(s=>s.id)).toEqual(['custom-managed-test','second','first']);
    expect(sources[index].id).toBe('second'); expect(reloads).toBe(0);
    applySourceConfig({ disabled:['second'], custom:[custom], order:['custom-managed-test','second','first'], overrides:{} },host);
    expect(sources[index].id).toBe('custom-managed-test'); expect(reloads).toBe(1);
    applySourceConfig({ disabled:['second'], custom:[{...custom,url:'https://example.com/new'}], order:['custom-managed-test','second','first'], overrides:{} },host);
    expect(reloads).toBe(2);
    applySourceConfig({ disabled:['second'], custom:[], order:[], overrides:{} },host);
    expect(sources[index].id).toBe('first'); expect(reloads).toBe(3); expect(renders).toBe(4);
  });
  it('switches to discovered feeds without losing manual settings', () => {
    const sources: StreamSource[] = [{id:'manual-one',label:'Manual',links:[{url:'https://example.com'}]}];
    let index=0;
    const host = { sources, current:()=>index, setCurrent:(i:number)=>{index=i}, usable:(s:StreamSource|undefined)=>!!s&&!s.hidden, normalize:()=>{index=sources.findIndex(s=>!s.hidden)}, render:()=>{}, reload:()=>{} };
    const config = {disabled:[], overrides:{'manual-one':{label:'Renamed'}}, custom:[{id:'custom-extra',label:'Extra',url:'https://example.com/x',tab:'en'}], order:[]};
    const item = {id:'auto-weelo-0123456789abcdef',label:'Feed',provider:'weelo',tag:'Live',url:'https://weellz.live/beta?stream=abc',tab:'en'};
    applySourceConfig({...config,autoStreams:true,autoEntries:[item]},host);
    expect(sources.filter(s=>!s.hidden).map(s=>s.id)).toEqual([item.id]);
    expect(sources[index].id).toBe(item.id);
    expect(sources[index].weelo).toBe('abc');
    applySourceConfig({...config,autoStreams:false},host);
    expect(sources.filter(s=>!s.hidden).map(s=>s.id)).toEqual(['manual-one','custom-extra']);
    expect(sources[0].label).toBe('Renamed');
    expect(parseSiteConfig({sources:{disabled:[],autoStreams:true}})?.sources?.autoStreams).toBe(true);
  });
});

it('honours disabled and removed WikiSport feeds while keeping enabled and custom sources', () => {
  const config = parseSiteConfig({sources:{disabled:['wikisport','wikisport-2'], removed:['wikisport-3','wikisport-4','wikisport-5'],custom:[{id:'custom-extra',label:'Extra',url:'https://example.com/player',tab:'en'}]}})!.sources!;
  const sources: StreamSource[] = ['wikisport','wikisport-2','wikisport-3','wikisport-4','wikisport-5','sky-uk'].map(id=>({id,label:id,links:[{url:'https://example.com'}]}));
  let index=0;
  const host = {sources,current:()=>index,setCurrent:(i:number)=>{index=i},usable:(s:StreamSource|undefined)=>!!s&&!s.hidden,normalize:()=>{index=sources.findIndex(s=>!s.hidden)},render:()=>{},reload:()=>{}};
  applySourceConfig(config,host);
  expect(sources.filter(s=>!s.hidden).map(s=>s.id)).toEqual(['sky-uk','custom-extra']);
  applySourceConfig({...config,disabled:['wikisport-2','wikisport-3','wikisport-4','wikisport-5']},host);
  expect(sources.find(s=>s.id==='wikisport')?.hidden).toBe(false);
});

it('shows normal StreamFree first followed by a direct sandboxed option', () => {
  const sources: StreamSource[] = [];
  let index=-1, reloads=0;
  const host = {sources,current:()=>index,setCurrent:(i:number)=>{index=i},usable:(s:StreamSource|undefined)=>!!s&&!s.hidden,normalize:()=>{index=sources.findIndex(s=>!s.hidden)},render:()=>{},reload:()=>{reloads++}};
  const item={id:'auto-strmfree-0123456789abcdef',label:'Sky Sports F1',provider:'strmfree',tag:'FHD',url:'https://strmfree.st/embed/racing/skyf11080p',tab:'en'};
  const config={autoStreams:true,relaysDisabled:true,disabled:[],autoEntries:[item]};
  applySourceConfig(config,host);
  expect(sources).toHaveLength(2);
  expect(sources[0]).toMatchObject({id:item.id,managedAuto:true,autoProvider:'strmfree',sandboxDirect:true,links:[{url:item.url}]});
  expect(sources[0].stripped).not.toBe(true);
  expect(sources[1]).toMatchObject({id:item.id+'-sandbox',stripped:true,sandboxDirect:true,links:[{url:item.url}]});
  const before=reloads;
  applySourceConfig({...config,order:[item.id]},host);
  expect(sources[index].id).toBe(item.id);
  expect(reloads).toBe(before);
});

it('puts EMB Sky first and keeps its SD channel as the chip\'s second quality', () => {
  const sources: StreamSource[] = []; let index=-1;
  const host={sources,current:()=>index,setCurrent:(i:number)=>{index=i},usable:(s:StreamSource|undefined)=>!!s,normalize:()=>{index=0},render:()=>{},reload:()=>{}};
  const emb = (n:number,label:string,extra:Record<string,unknown>={}) => ({id:`auto-embdlol-${n.toString(16).padStart(16,'0')}`,provider:'embdlol',label,url:`https://realembeds.xyz/embed/id-${n}`,tab:'en',...extra});
  const weelo = {id:'auto-weelo-0123456789abcdef',provider:'weelo',label:'International Feed',url:'https://weellz.live/beta?stream=abc',tab:'en'};
  /* The provider lists Sky's HD and SD channels at the end of its row; the backend sends one
     Sky row whose second quality is the SD channel. */
  applySourceConfig({autoStreams:true,autoEntries:[weelo,emb(1,'F1 · Sky NZ'),emb(2,'F1 · Fox Sports 506'),emb(3,'Sky Sports F1',{sdUrl:'https://realembeds.xyz/embed/id-sd'}),emb(4,'Apple TV'),emb(5,'F1 · German')]},host);
  expect(sources.map(s=>s.label)).toEqual(['International Feed','Sky Sports F1','F1 · Sky NZ','F1 · Fox Sports 506','Apple TV','F1 · German']);
  expect(sources[1].sdUrl).toBe('https://realembeds.xyz/embed/id-sd');
  /* A backend that still sends the two channels as separate rows: HD first, SD second, then the rest. */
  applySourceConfig({autoStreams:true,autoEntries:[emb(6,'F1 · Sky NZ'),emb(7,'F1-SkyGBSD'),emb(8,'F1SkyF1HD'),emb(9,'Apple TV')]},host);
  expect(sources.map(s=>s.label)).toEqual(['F1SkyF1HD','F1-SkyGBSD','F1 · Sky NZ','Apple TV']);
  /* Only the SD channel is listed: it is the Sky chip, and it still leads. */
  applySourceConfig({autoStreams:true,autoEntries:[emb(10,'F1 · Sky NZ'),emb(11,'F1-SkyGBSD',{quality:'SD'})]},host);
  expect(sources.map(s=>s.label)).toEqual(['F1-SkyGBSD','F1 · Sky NZ']);
});

it('keeps BinTV event session metadata for the cockpit session guard', () => {
  const sources: StreamSource[] = []; let index=-1;
  const host = {sources,current:()=>index,setCurrent:(i:number)=>{index=i},usable:(s:StreamSource|undefined)=>!!s,normalize:()=>{index=0},render:()=>{},reload:()=>{}};
  applySourceConfig({autoStreams:true,autoEntries:[{id:'auto-bintv-abcdef1234567890',provider:'bintv',label:'Apple TV',tag:'4K',url:'https://bintv-sources.pages.dev/?id=abc',eventSession:'Las Vegas Grand Prix - Race',tab:'en'}]},host);
  expect(sources[0].eventSession).toBe('Las Vegas Grand Prix - Race');
});

it('preserves RacingLap session information and direct same-feed backup players', () => {
  const sources: StreamSource[] = []; let index=-1;
  const host={sources,current:()=>index,setCurrent:(i:number)=>{index=i},usable:(s:StreamSource|undefined)=>!!s,normalize:()=>{index=0},render:()=>{},reload:()=>{}};
  const url='https://weellz.live/beta?stream=abc123';
  const backup='https://weellz.live/at?id=def456';
  applySourceConfig({autoStreams:true,autoEntries:[{id:'auto-weelo-abcdef1234567890',provider:'weelo',label:'International Feed',url,backups:[backup,'https://evil.test/at?id=abc','https://weellz.live/at?id=abc&extra=x'],eventSession:'Practice 1',eventStart:123456789,tab:'en'}]},host);
  expect(sources[0].eventSession).toBe('Practice 1');
  expect(sources[0].eventStart).toBe(123456789);
  expect(sources[0].links.map(link=>link.url)).toEqual([url,backup]);
});

it('pins manual StreamFree first even when an older saved order places it last', () => {
  const sources: StreamSource[] = [
    {id:'sky-strmfree',label:'Sky',stripped:true,sandboxDirect:true,links:[{provider:'strmfree',url:'https://strmfree.st/embed/racing/skyf11080p'}]},
    {id:'emb-one',label:'EMB',links:[{provider:'embdlol',url:'https://embdlol.st/embed/test'}]},
    {id:'ppv',label:'PPV',links:[{provider:'ppv',url:'https://example.test'}]},
  ];
  let current=1, reloads=0;
  const host={sources,current:()=>current,setCurrent:(i:number)=>{current=i},usable:(s:StreamSource|undefined)=>!!s&&!s.hidden,normalize:()=>{current=sources.findIndex(s=>!s.hidden)},render:()=>{},reload:()=>{reloads++}};
  applySourceConfig({autoStreams:false,disabled:[],order:['ppv','emb-one','sky-strmfree']},host);
  expect(sources.map(s=>s.id)).toEqual(['sky-strmfree','ppv','emb-one']);
  expect(sources[current].id).toBe('emb-one');
  expect(reloads).toBe(0);
});

it('places discovered Driver Tracker with onboard and pit-wall feeds', () => {
  const sources: StreamSource[]=[]; let index=-1;
  const host={sources,current:()=>index,setCurrent:(i:number)=>{index=i},usable:(s:StreamSource|undefined)=>!!s,normalize:()=>{index=0},render:()=>{},reload:()=>{}};
  applySourceConfig({autoStreams:true,autoEntries:[{id:'auto-weelo-abc123',provider:'weelo',label:'Driver Tracker',url:'https://weellz.live/beta?stream=tracker',tab:'en'}]},host);
  expect(sources[0].special).toBe('feed');
});


it('retains only validated SD alternatives for discovered feeds', () => {
  const sources: StreamSource[] = []; let index = -1;
  const host = {sources,current:()=>index,setCurrent:(i:number)=>{index=i},usable:(s:StreamSource|undefined)=>!!s,normalize:()=>{index=0},render:()=>{},reload:()=>{}};
  const item = {id:'auto-ppv-0123456789abcdef',provider:'ppv',label:'F1 Race',url:'https://taifood-blog.asia/embed/f1/race',sdUrl:'https://taifood-blog.asia/embed/f1/race_540p',tab:'en'};
  applySourceConfig({autoStreams:true,autoEntries:[item]},host);
  expect(sources[0].sdUrl).toBe(item.sdUrl);
  applySourceConfig({autoStreams:true,autoEntries:[{...item,sdUrl:'https://evil.test/embed/f1/race_540p'}]},host);
  expect(sources[0].sdUrl).toBeUndefined();
});

it('validates individual Auto-Streams visibility keys and keeps dynamic backups selectable', () => {
  const key = 'auto-0123456789abcdef0123456789abcdef';
  const parsed = parseSiteConfig({sources:{disabled:[],autoStreams:true,autoDisabled:[key,'bad']}});
  expect(parsed?.sources?.autoDisabled).toEqual([key]);
  const sources: StreamSource[] = []; let index=-1;
  const host={sources,current:()=>index,setCurrent:(i:number)=>{index=i},usable:(s:StreamSource|undefined)=>!!s,normalize:()=>{index=0},render:()=>{},reload:()=>{}};
  applySourceConfig({autoStreams:true,disabled:[],autoEntries:[{id:'auto-ehgembxe-abcdef1234567890',controlKey:key,provider:'ehgembxe',label:'EHG',url:'https://ehgembxe.cfd/f596f98r-7758',resolvePath:'ehgembxe/f596f98r-7758',tab:'en'}]},host);
  expect(sources[0].controlKey).toBe(key);
  expect(sources[0].links[0]).toMatchObject({addressing:'dynamic',url:'ehgembxe/f596f98r-7758'});
});

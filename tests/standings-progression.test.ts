import { afterEach, describe, expect, it, vi } from 'vitest';
import { SITE_SEASON } from '../src/config';
import { calculateProgression } from '../src/features/standings-progression';
import { chartMarkup } from '../src/features/progression-chart';

afterEach(() => { vi.unstubAllGlobals(); });

const drivers = [{points:'43',Driver:{driverId:'one',givenName:'First',familyName:'Driver',code:'ONE'},Constructors:[{name:'Mercedes'}]},{points:'28',Driver:{driverId:'two',givenName:'Second',familyName:'Driver',code:'TWO'},Constructors:[{name:'Mercedes'}]}];
const constructors = [{points:'71',Constructor:{constructorId:'merc',name:'Mercedes'}}];
const result=(driverId:string,points:number)=>({points:String(points),Driver:{driverId},Constructor:{constructorId:'merc'}});
const races=[{round:'1',Results:[result('one',25),result('two',18)]},{round:'2',Results:[result('one',10),result('two',10)]}];
const sprint=[{round:'2',SprintResults:[result('one',8)]}];
describe('points progression',()=>{
  it('adds sprint and grand prix points per round, preserving official order and dashed teammates',()=>{
    const data=calculateProgression(drivers,constructors,races,sprint,2);
    expect(data.rounds).toEqual([1,2]);expect(data.drivers.map(s=>s.values)).toEqual([[25,43],[18,28]]);
    expect(data.constructors[0].values).toEqual([43,71]);expect(data.drivers[1].dashed).toBe(true);
    const svg=chartMarkup(data.rounds,data.drivers,'Drivers: points progression');expect(svg).toContain('stroke-dasharray="6 5"');expect(svg).toContain('ONE');expect(svg).toContain('R2');
  });
  it('refuses mismatched or incomplete data rather than chart incorrect results',()=>{
    expect(()=>calculateProgression(drivers,constructors,races,[],2)).toThrow('not yet in sync');
    expect(()=>calculateProgression(drivers,constructors,races.slice(1),sprint,2)).toThrow('incomplete');
  });
  it('does not include a sprint from a future round',()=>{
    const extra=[...sprint,{round:'3',SprintResults:[result('one',8)]}];
    expect(calculateProgression(drivers,constructors,races,extra,2).drivers[0].values).toEqual([25,43]);
  });
});
describe('the season a chart is drawn for',()=>{
  it('is read from the site for every season the site has baked, and asks the feed for nothing',async()=>{
    const fetch=vi.fn(()=>{throw new Error('the feed was asked')});
    vi.stubGlobal('fetch',fetch);
    const {loadProgression}=await import('../src/features/standings-progression');
    /* 2020 is left out: Racing Point was docked 15 points after the season, so its results and
       the final standings do not add up and the chart refuses the season, as it always has. */
    for(const [season,rounds] of [[2015,19],[2018,21],[2021,22],[2024,24],[2025,24],[SITE_SEASON,23]] as const){
      const data=await loadProgression(season);
      expect(data.rounds,`${season} rounds`).toEqual(Array.from({length:rounds},(_,index)=>index+1));
      expect(data.drivers,`${season} drivers`).toHaveLength(6);
      expect(data.constructors,`${season} constructors`).toHaveLength(6);
      expect(data.drivers[0].values.at(-1),`${season} champion`).toBeGreaterThan(data.drivers[1].values.at(-1)!);
    }
    expect(fetch).not.toHaveBeenCalled();
  });
  it('is asked of the feed for a season the site has not baked, and says so when it has no standings',async()=>{
    const fetch=vi.fn(async(_url:string)=>new Response('{"MRData":{"StandingsTable":{"StandingsLists":[]}}}'));
    vi.stubGlobal('fetch',fetch);
    const {loadProgression}=await import('../src/features/standings-progression');
    await expect(loadProgression(SITE_SEASON+1)).rejects.toThrow('Standings are not yet available');
    expect(String(fetch.mock.calls[0][0])).toContain(`/${SITE_SEASON+1}/driverstandings/`);
  });
});

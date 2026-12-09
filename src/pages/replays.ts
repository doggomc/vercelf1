import { initShell } from '../ui/shell';
import '../viewer-counter';
// The calendar the site shows already ships with this page; the config chunk does not.
import { SCHEDULE_SEASON } from '../data/schedule';
import { CALENDAR_SERIES, fetchWeekends, flagFor, isRaceSession, onCalendar, replayHref, SERIES_ORDER, seriesNames, weekendTitle, type Weekend, type Event, type Session, type Series } from '../lib/replays-feed';
import { artFor } from '../lib/replay-art';
import { enhanceSelect } from '../ui/select';
initShell();
const grid = document.querySelector<HTMLElement>('#grid')!;
const featured = document.querySelector<HTMLElement>('#featured')!;
const summary = document.querySelector<HTMLElement>('#summary span:last-child')!;
const filters = document.querySelector<HTMLElement>('#filters')!;
const glider = document.querySelector<HTMLElement>('#tabsGlider')!;
const empty = document.querySelector<HTMLElement>('#empty')!;
const refresh = document.querySelector<HTMLButtonElement>('#refresh')!;
const seasonFilter = document.querySelector<HTMLSelectElement>('#seasonFilter')!;
// The season switcher is the branded dropdown the other season selectors use.
enhanceSelect(seasonFilter);
let weekends: Weekend[] = [];
const query = new URLSearchParams(location.search);
// A link from the player names the series it was playing, so the right tab opens.
let filter: string = SERIES_ORDER.includes(query.get('series') as Series) ? query.get('series')! : 'f1';
const requestedSeason = Number(query.get('season'));
// 2015 is the first season the archive holds.
let season = Number.isInteger(requestedSeason) && requestedSeason >= 2015 && requestedSeason <= 2100 ? requestedSeason : SCHEDULE_SEASON;
let loadFailed = false;
let types: Array<[string,string]> = [['f1','F1']];
function node<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] { const el = document.createElement(tag); el.className = className; el.textContent = text; return el; }
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let switchTimer = 0;
function glide() {
  const active = filters.querySelector<HTMLButtonElement>('.is-active');
  if (!active) return;
  glider.style.width = `${active.offsetWidth}px`;
  glider.style.transform = `translate3d(${active.offsetLeft}px, 0, 0)`;
  glider.style.opacity = '1';
  filters.classList.add('has-glider');
}
function selectFilter(next: string, focus = false) {
  if (next === filter) return;
  const previous = types.findIndex(([key]) => key === filter);
  const selected = types.findIndex(([key]) => key === next);
  if (selected < 0) return;
  filter = next;
  const buttons = [...filters.querySelectorAll<HTMLButtonElement>('button[data-series]')];
  for (const button of buttons) {
    const active = button.dataset.series === next;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-selected', String(active));
    button.tabIndex = active ? 0 : -1;
    if (active) {
      if (focus) button.focus({ preventScroll: true });
      const scroller = filters.parentElement!;
      const left = button.offsetLeft, right = left + button.offsetWidth;
      const current = scroller.scrollLeft, visible = scroller.clientWidth;
      if (left < current || right > current + visible) {
        scroller.scrollTo({ left: left < current ? left - 4 : right - visible + 4, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
      }
    }
  }
  glide();
  drawFeatured();
  window.clearTimeout(switchTimer);
  if (reducedMotion.matches) { grid.classList.remove('is-switching'); draw(); return; }
  grid.style.setProperty('--rp-direction', selected > previous ? '1' : '-1');
  grid.classList.add('is-switching');
  switchTimer = window.setTimeout(() => {
    draw();
    requestAnimationFrame(() => grid.classList.remove('is-switching'));
  }, 120);
}
/* Tabs for the series that have replays in the season shown; F1 stays the default. A season whose
   series has no race opens on the first one that has one. */
const hasRace = (w: Weekend, series?: string) => w.events.some(e => (!series || e.series === series) && e.sessions.some(s => isRaceSession(s.key)));
function setTypes() {
  const present = new Set(weekends.filter(w => w.season === season).flatMap(w => w.events.map(e => e.series)));
  const next = SERIES_ORDER.filter(s => present.has(s)).map(s => [s, seriesNames[s]] as [string,string]);
  const racing = new Set<string>(weekends.filter(w => w.season === season && hasRace(w)).flatMap(w => w.events.filter(e => e.sessions.some(s => isRaceSession(s.key))).map(e => e.series)));
  if (!next.some(([key]) => key === filter) || !racing.has(filter)) filter = next.find(([key]) => racing.has(key))?.[0] || next[0]?.[0] || 'f1';
  if (next.map(([key]) => key).join() !== types.map(([key]) => key).join()) { types = next.length ? next : [['f1','F1']]; drawFilters(); }
}
function drawFilters() {
  filters.querySelectorAll('button[data-series]').forEach(b => b.remove());
  types.forEach(([key,label]) => {
    const b=node('button','os-filter'+(key===filter?' is-active':''),label);
    b.type='button'; b.dataset.series=key; b.setAttribute('role','tab');
    b.setAttribute('aria-selected',String(key===filter)); b.tabIndex=key===filter?0:-1;
    b.addEventListener('click',()=>selectFilter(key)); filters.append(b);
  });
  requestAnimationFrame(glide);
}
filters.addEventListener('keydown', event => {
  if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
  event.preventDefault();
  const current = types.findIndex(([key]) => key === filter);
  const index = event.key === 'Home' ? 0 : event.key === 'End' ? types.length-1 : (current + (event.key === 'ArrowRight' ? 1 : -1) + types.length) % types.length;
  selectFilter(types[index][0], true);
});
function link(e: Event, s: Session, cls: string, label: string) { const a=node('a',cls,label); a.href=replayHref(e,s); return a; }
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const shortDay = (date: string) => `${MONTHS[Number(date.slice(5, 7)) - 1]} ${Number(date.slice(8, 10))}`;
/* A weekend on the F1 calendar, or a round of a series that keeps its own calendar, is numbered;
   a test or a season review is not. */
const numbered = (w: Weekend) => onCalendar(w) || w.events.every(e => !CALENDAR_SERIES.includes(e.series));
/* A weekend of its own has no circuit to name, so its days stand in for one. */
function dateSpan(w: Weekend): string {
  const dates = w.events.flatMap(e => e.sessions.map(s => s.startsAt)).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  if (!dates.length) return w.circuit;
  const first = shortDay(dates[0]), last = shortDay(dates[dates.length - 1]);
  return first === last ? first : `${first} – ${last}`;
}
function artImage(base: string, featured = false): HTMLImageElement {
  const img = document.createElement('img');
  img.src = `${base}-960.webp`;
  img.srcset = [640, 960, 1440].map(size => `${base}-${size}.webp ${size}w`).join(', ');
  img.sizes = featured ? '(max-width: 640px) 100vw, 70vw' : '(max-width: 640px) 100vw, (max-width: 1000px) 50vw, 33vw';
  img.alt = '';
  img.decoding = 'async';
  if (!featured) { img.loading = 'lazy'; img.className = 'rp-circuit'; }
  return img;
}
function draw() {
  grid.replaceChildren();
  if (loadFailed) { empty.hidden = false; empty.querySelector('h2')!.textContent = 'Replays unavailable'; empty.querySelector('p')!.textContent = 'Please check your connection and try refreshing.'; return; }
  empty.hidden=true; empty.querySelector('h2')!.textContent='No replays found'; empty.querySelector('p')!.textContent='Try another series or refresh to check again.';
  const list=weekends.filter(w=>w.season===season).map(w=>({...w,events:w.events.filter(e=>filter==='all'||e.series===filter)})).filter(w=>w.events.length);
  for (const [index,w] of list.entries()) {
    const card=node('article','rp-card'); card.id=`round-${w.season}-${w.round}`; card.style.setProperty('--stagger',`${Math.min(index,8)*35}ms`);
    const top=node('div','rp-card-top'); const tag=node('span','rp-round',numbered(w)?`ROUND ${String(w.round).padStart(2,'0')} · ${w.season}`:String(w.season)); top.append(tag);
    const code=flagFor(w.country); if(code){const img=document.createElement('img');img.src=`/assets/flags/${code}-40.png`;img.alt='';img.className='rp-flag';top.append(img);} card.append(top);
    const heading=node('div','rp-card-heading'); const text=node('div','');text.append(node('h3','',weekendTitle(w)),node('p','',onCalendar(w)?w.circuit:dateSpan(w)));heading.append(text);
    const art=artFor(w); if(art){heading.append(artImage(art));} card.append(heading);
    const groups=node('div','rp-sessions'); for(const e of w.events){const row=node('div','rp-series');row.append(node('span','rp-series-name',seriesNames[e.series]));const pills=node('div','rp-pills');for(const s of e.sessions) pills.append(link(e,s,'rp-pill',s.name));row.append(pills);groups.append(row);}card.append(groups);grid.append(card);
  }
  empty.hidden=list.length>0;
}
function drawFeatured() {
  featured.replaceChildren(); let latest: {w:Weekend;e:Event;s:Session}|null=null;
  for(const w of weekends.filter(w=>w.season===season)) for(const e of w.events) for(const s of e.sessions) if((filter === 'all' || e.series === filter) && (!latest || (Date.parse(s.replay.publishedAt || '') || 0) > (Date.parse(latest.s.replay.publishedAt || '') || 0))) latest={w,e,s};
  if(!latest)return; const {w,e,s}=latest;
  const hero=link(e,s,'rp-feature',''); const copy=node('div','rp-feature-copy');copy.append(node('span','rp-feature-label','●  JUST ADDED'),node('h2','',weekendTitle(w)),node('p','',`${seriesNames[e.series]} · ${s.name} · ${w.season}`),node('span','rp-watch','Watch replay  ↗'));hero.append(copy);
  const art=artFor(w); if(art){hero.append(artImage(art, true));}featured.append(hero);
}
async function load(){refresh.disabled=true;refresh.classList.add('is-spinning');try{weekends=await fetchWeekends();loadFailed=false;/* A season is listed only while it has a race to watch. */
const listed=weekends.filter(w=>hasRace(w));const seasons=[...new Set(listed.map(w=>w.season))].sort((a,b)=>b-a);if(!seasons.includes(season)) season=seasons[0];seasonFilter.replaceChildren(...seasons.map(y=>{const option=document.createElement('option');option.value=String(y);option.textContent=String(y);option.selected=y===season;return option;}));const count=listed.reduce((n,w)=>n+w.events.reduce((a,e)=>a+e.sessions.length,0),0);summary.textContent=`${listed.length} weekends · ${count} replays`;setTypes();drawFeatured();draw();const hash=location.hash;if (/^#round-\d{4}-\d+$/.test(hash)) document.getElementById(hash.slice(1))?.scrollIntoView({block:'start'});}catch{loadFailed=true;weekends=[];setTypes();featured.replaceChildren();summary.textContent='Unable to load replays';grid.replaceChildren();empty.hidden=false;empty.querySelector('h2')!.textContent='Replays unavailable';empty.querySelector('p')!.textContent='Please check your connection and try refreshing.';}finally{refresh.disabled=false;refresh.classList.remove('is-spinning');}}
seasonFilter.addEventListener('change',()=>{season=Number(seasonFilter.value);setTypes();drawFeatured();draw();});
refresh.addEventListener('click',load);window.addEventListener('resize',glide);drawFilters();load();
// Check for newly published sessions while the replay directory stays open.
window.setInterval(() => { if (!document.hidden && !refresh.disabled) void load(); }, 5 * 60_000);

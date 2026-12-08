import { isRacingLapReplay } from '../features/racinglap-intro';
import { requestPlayerAutoplay } from '../features/player-autoplay';
import '../interaction-guard';
import { initShell } from '../ui/shell';
import { initPageGate } from '../features/page-gate';
import '../viewer-counter';
import { setCounterContext } from '../features/counter-context';
import { mountCockpitViewerCount } from '../features/cockpit-viewers';
import { replayRailWidth } from '../features/replay-rail-layout';
import { fetchWeekends, safeSource, seriesNames, weekendTitle, type Weekend, type Event, type Session } from '../lib/replays-feed';
initShell({ nav:false, transitions:false });
mountCockpitViewerCount();
const gateReady = initPageGate();
const $ = (id:string) => document.getElementById(id)!;
// Match the Other Streams player exactly. Only use the unused space to its
// right; on tighter screens the controls remain in the document below it.
const rail = document.querySelector<HTMLElement>('.replay-rail')!;
const player = $('player');
const railContainer = $('watch');
// Both the theater and player have entrance transforms. Measuring while they
// are scaled down underestimates the player's final width and can overlap it.
let railReady = false;
function fitReplayRail() {
  if (!railReady) return;
  const width = replayRailWidth(player.getBoundingClientRect().right, railContainer.getBoundingClientRect().right, window.innerWidth);
  const beside = width > 0;
  rail.classList.toggle('is-beside', beside);
  if (beside) rail.style.setProperty('--rail-width', `${width}px`);
  else rail.style.removeProperty('--rail-width');
}
window.addEventListener('resize', fitReplayRail);
player.addEventListener('transitionend', fitReplayRail);
if ('ResizeObserver' in window) new ResizeObserver(fitReplayRail).observe(player);
// Leave the rail below the player until the 400ms entrance has settled.
window.setTimeout(() => { railReady = true; fitReplayRail(); }, 500);
let weekends: Weekend[]=[]; let event: Event | undefined; let session: Session | undefined; let sourceIndex=0;
let helpTimer=0;
let sessionControlsSignature = '';
let feedControlsSignature = '';
let feedButtons: HTMLDivElement | null = null;
let sourceJellyModule: Promise<typeof import('../features/source-jelly')> | undefined;
let okruModule: Promise<typeof import('../lib/okru-detect')> | undefined;
let detectToken = 0;
let feedPicked = false;
/** A session the index has no ok.ru player for asks fullraces for one and then leads with it. */
async function detectOkruFeeds(e: Event, s: Session, signal?: AbortSignal, silent = false) {
  if (s.replay.sources.some(source => new URL(source.url).hostname === 'ok.ru')) return;
  const token = ++detectToken;
  try {
    const { detectOkru } = await (okruModule ??= import('../lib/okru-detect'));
    const players = await detectOkru(e, s, signal);
    if (token !== detectToken || event?.id !== e.id || session?.key !== s.key) return;
    const found = players.filter(player => !s.replay.sources.some(source => source.url === player.url));
    if (!found.length) return;
    s.replay.sources.unshift(...found);
    if (silent) return;
    // A feed the visitor chose by hand stays, and keeps its place; otherwise ok.ru becomes the main player.
    if (feedPicked) { sourceIndex += found.length; display(undefined, false, true); } else { sourceIndex = 0; display('feed'); }
  } catch { /* RacingLap stays the player for this session. */ }
}
const params=new URLSearchParams(location.search);
function display(animateGroup?: 'session' | 'feed', restoreFocus = false, keepPlayer = false) {
  if (document.getElementById('partialOutageStage')) return;
  if(!event||!session)return;
  const sources=session.replay.sources.filter(s=>safeSource(s.url)); if(sourceIndex>=sources.length)sourceIndex=0;
  const source=sources[sourceIndex]; const url=source&&safeSource(source.url);
  const weekend=weekends.find(w=>w.events.some(e=>e.id===event!.id));
  setCounterContext({ kind:'replay', key:`${event.season}:${event.round}:${event.series}:${session.key}`.replace(/[^a-zA-Z0-9._:-]/g,'_').slice(0,100), label:`${event.season} ${event.title} · ${session.name}`.replace(/[\x00-\x1f<>]/g,'').slice(0,160) });
  const back = document.querySelector<HTMLAnchorElement>('#backStreamsBtn');
  if (back) back.href = `/replays?season=${event.season}&series=${event.series}#round-${event.season}-${event.round}`;
  $('watchSessionTitle').textContent=`${weekend ? weekendTitle(weekend) : event.title} · ${session.name}`;
  $('watchSessionCountdown').textContent=seriesNames[event.series]; $('watchSessionMeta').textContent=`${event.season} · ${event.circuit}`;
  $('loader').hidden=true; $('noStream').classList.remove('visible');
  // keepPlayer only redraws the controls: the player that is already running stays untouched.
  if(url&&!keepPlayer){window.clearTimeout(helpTimer); $('replayHelp').hidden=true;
    $('stageBox').querySelector('iframe')?.remove();
    const frame=document.createElement('iframe'); frame.src=requestPlayerAutoplay(url); frame.loading='eager';frame.title=`${event.country} Grand Prix ${session.name}`;frame.allow='autoplay; fullscreen; picture-in-picture; encrypted-media';frame.allowFullscreen=true;frame.referrerPolicy='origin';frame.className='is-ready';$('stageBox').append(frame); helpTimer=window.setTimeout(()=>{if(frame.isConnected&&!document.getElementById('partialOutageStage')) $('replayHelp').hidden=false;},12000);}
  const controls = $('replayControls');
  const makeGroup = (title: string) => {
    const div = document.createElement('div'); const h = document.createElement('h2'); h.textContent = title;
    const buttons = document.createElement('div'); buttons.className = 'replay-buttons';
    div.append(h, buttons); controls.append(div); return buttons;
  };
  const signature = JSON.stringify((weekend?.events || []).map(e => [e.id, e.series, e.sessions.map(s => [s.key, s.name])]));
  if (signature !== sessionControlsSignature || !feedButtons) {
    sessionControlsSignature = signature; feedControlsSignature = ''; feedButtons = null; controls.replaceChildren();
    for (const e of weekend?.events || []) {
      const buttons = makeGroup(`${seriesNames[e.series]} sessions`);
      for (const s of e.sessions) {
        const b = document.createElement('button'); b.type = 'button'; b.textContent = s.name;
        b.dataset.replayEvent = e.id; b.dataset.replaySession = s.key;
        b.onclick = (click) => {
          if (event?.id === e.id && session?.key === s.key) return;
          event = e; session = s; sourceIndex = 0; feedPicked = false;
          history.replaceState(null, '', `?${new URLSearchParams({ e: e.id, s: s.key })}`);
          display('session', click.detail === 0);
          void detectOkruFeeds(e, s);
        };
        buttons.append(b);
      }
    }
    feedButtons = makeGroup('Broadcast feed');
  }
  controls.querySelectorAll<HTMLButtonElement>('button[data-replay-session]').forEach(b => {
    b.setAttribute('aria-pressed', String(b.dataset.replayEvent === event!.id && b.dataset.replaySession === session!.key));
  });
  const feeds = feedButtons!;
  const feedSignature = JSON.stringify(sources.map(s => [s.label, s.url]));
  if (feedSignature !== feedControlsSignature) {
    feedControlsSignature = feedSignature; feeds.replaceChildren();
    sources.forEach((s, i) => {
      const b = document.createElement('button'); b.type = 'button';
      b.textContent = /^(?:RacingLap|Weellz)\s*·/i.test(s.label) ? s.label.trim() : /f1\s*tv/i.test(s.label) ? 'F1 TV' : /international feed/i.test(s.label) ? 'International Feed' : s.label?.trim() || `Feed ${i + 1}`;
      if (isRacingLapReplay(s.url) && sources.some(feed => new URL(feed.url).hostname === 'ok.ru')) b.textContent += ' · Backup';
      b.dataset.replayFeed = String(i);
      b.onclick = (click) => { if (sourceIndex === i) return; sourceIndex = i; feedPicked = true; display('feed', click.detail === 0); };
      feeds.append(b);
    });
  }
  feeds.querySelectorAll<HTMLButtonElement>('button[data-replay-feed]').forEach(b => {
    b.setAttribute('aria-pressed', String(b.dataset.replayFeed === String(sourceIndex)));
  });
  if (animateGroup) {
    const selected = animateGroup === 'feed' ? feeds.querySelector<HTMLButtonElement>('button[aria-pressed="true"]') : controls.querySelector<HTMLButtonElement>('.replay-buttons button[aria-pressed="true"]');
    if (selected) {
      if (restoreFocus) selected.focus({ preventScroll: true });
      void (sourceJellyModule ??= import('../features/source-jelly')).then(module => module.animateSourceJelly(selected)).catch(() => {});
    }
  }
}
$('reloadFeedBtn').addEventListener('click',()=>display());
$('nsRetryBtn').addEventListener('click',()=>location.reload());
const feedController=new AbortController();
const feedTimeout=window.setTimeout(()=>feedController.abort(),15000);
fetchWeekends(feedController.signal).then(async data=>{weekends=data;event=data.flatMap(w=>w.events).find(e=>e.id===params.get('e'));session=event?.sessions.find(s=>s.key===params.get('s'));if(!event||!session)throw Error('Not found');await gateReady;await detectOkruFeeds(event,session,feedController.signal,true);display();}).catch(()=>{$('loader').hidden=true;$('noStream').classList.add('visible');$('noStreamTitle').textContent='Replay unavailable';$('noStreamText').textContent='This session could not be loaded. Return to replays or try again.';}).finally(()=>window.clearTimeout(feedTimeout));

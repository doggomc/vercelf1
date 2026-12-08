import { isRacingLapReplay } from '../features/racinglap-intro';
import { requestPlayerAutoplay } from '../features/player-autoplay';
import '../interaction-guard';
import { initShell } from '../ui/shell';
import { initPageGate } from '../features/page-gate';
import '../viewer-counter';
import { setCounterContext } from '../features/counter-context';
import { mountCockpitViewerCount } from '../features/cockpit-viewers';
import { fetchWeekends, safeSource, seriesNames, weekendTitle, type Weekend, type Event, type Session, type Series } from '../lib/replays-feed';
import { describeReplayFeed } from '../lib/replay-feed-pill';
initShell({ nav:false, transitions:false });
mountCockpitViewerCount();
const gateReady = initPageGate();
const $ = (id:string) => document.getElementById(id)!;
// The sources bar is the replay rail. It stays closed until the Sources button opens it: beside
// the player, which shrinks to make room, or underneath it on a narrow screen.
const watch = $('watch');
const rail = $('replayRail');
const sourcesBtn = $('replaySourcesBtn');
const theaterBtn = $('theaterBtn');
const theaterSourcesBtn = $('theaterSourcesBtn');
const theaterFullBtn = $('theaterFullBtn');
const theaterCloseBtn = $('theaterCloseBtn');
let weekends: Weekend[]=[]; let event: Event | undefined; let session: Session | undefined; let sourceIndex=0;
let helpTimer=0;
let sessionControlsSignature = '';
let feedControlsSignature = '';
let seriesTabsSignature = '';
let feedButtons: HTMLDivElement | null = null;
let sourceJellyModule: Promise<typeof import('../features/source-jelly')> | undefined;
let okruModule: Promise<typeof import('../lib/okru-detect')> | undefined;
let detectToken = 0;
let feedPicked = false;
/** The series the sources bar shows. It starts on the series being watched and follows it. */
let seriesTab: Series | null = null;
let sourcesOpen = false;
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
const seriesOrder: Series[] = ['f1','f2','f3','general','supercup'];
function setSources(open: boolean) {
  sourcesOpen = open;
  rail.hidden = !open;
  watch.classList.toggle('has-sources', open);
  sourcesBtn.setAttribute('aria-expanded', String(open));
  theaterSourcesBtn.setAttribute('aria-expanded', String(open));
  theaterSourcesBtn.classList.toggle('is-open', open);
  theaterShowControls();
}

/* Theater mode is the main cockpit's: the watch section becomes a multiviewer with one tile, with
   the strip (Sources, full screen, close) on top and the sources bar as its drawer. The player keeps
   its place in the document, so entering and leaving never reloads the stream. */
const theater = { on: false, idle: 0 };
/* The multiviewer's own preference: a visitor who keeps its bar on screen keeps this one too. */
const theaterAutoHide = () => {
  try { return localStorage.getItem('freef1_mvx_auto_hide_v1') !== 'false'; } catch { return true; }
};
/** The strip comes back on any pointer or key activity and leaves again after a few idle seconds. */
function theaterShowControls() {
  window.clearTimeout(theater.idle);
  theater.idle = 0;
  watch.classList.remove('is-idle');
  if (!theater.on || !theaterAutoHide()) return;
  theater.idle = window.setTimeout(() => {
    theater.idle = 0;
    if (!theater.on || sourcesOpen || !theaterAutoHide()) return;
    /* Never remove the strip while a keyboard user is operating it. */
    const focused = document.activeElement as HTMLElement | null;
    if (focused && watch.contains(focused) && focused.matches(':focus-visible')) return;
    watch.classList.add('is-idle');
  }, 3500);
}
/** Full screen on the overlay itself. Where the browser has no Fullscreen API the button does nothing. */
function toggleTheaterFullscreen() {
  if (document.fullscreenElement) {
    const leaving = document.exitFullscreen?.();
    if (leaving) void leaving.catch(() => {});
  } else {
    const entering = watch.requestFullscreen?.();
    if (entering) void entering.catch(() => {});
  }
}
function syncTheaterFullscreen() {
  const isFs = Boolean(document.fullscreenElement);
  theaterFullBtn.classList.toggle('is-fullscreen', isFs);
  theaterFullBtn.title = isFs ? 'Exit full screen (F)' : 'Full screen (F)';
  theaterFullBtn.setAttribute('aria-label', isFs ? 'Exit full screen' : 'Full screen');
}
function setTheater(on: boolean) {
  if (on === theater.on) return;
  theater.on = on;
  /* The page is locked the way the multiviewer locks it, gutter included. */
  document.documentElement.classList.toggle('has-theater', on);
  watch.classList.toggle('mvx', on);
  theaterBtn.setAttribute('aria-pressed', String(on));
  /* The player fills the window in theater, so the sources bar starts closed either way. */
  setSources(false);
  if (on) {
    /* The section is the dialog while it covers the page. */
    watch.setAttribute('role', 'dialog');
    watch.setAttribute('aria-modal', 'true');
    watch.setAttribute('aria-label', 'Theater');
    theaterCloseBtn.focus({ preventScroll: true });
    theaterShowControls();
  } else {
    watch.removeAttribute('role');
    watch.removeAttribute('aria-modal');
    watch.removeAttribute('aria-label');
    window.clearTimeout(theater.idle);
    theater.idle = 0;
    watch.classList.remove('is-idle');
    if (document.fullscreenElement) { const leaving = document.exitFullscreen?.(); if (leaving) void leaving.catch(() => {}); }
    theaterBtn.focus({ preventScroll: true });
  }
}

function display(animateGroup?: 'session' | 'feed', restoreFocus = false, keepPlayer = false) {
  if (document.getElementById('partialOutageStage')) return;
  if(!event||!session)return;
  const sources=session.replay.sources.filter(s=>safeSource(s.url)); if(sourceIndex>=sources.length)sourceIndex=0;
  const source=sources[sourceIndex]; const url=source&&safeSource(source.url);
  const weekend=weekends.find(w=>w.events.some(e=>e.id===event!.id));
  setCounterContext({ kind:'replay', key:`${event.season}:${event.round}:${event.series}:${session.key}`.replace(/[^a-zA-Z0-9._:-]/g,'_').slice(0,100), label:`${event.season} ${event.title} · ${session.name}`.replace(/[\x00-\x1f<>]/g,'').slice(0,160) });
  const back = document.querySelector<HTMLAnchorElement>('#backStreamsBtn');
  if (back) back.href = `/replays?season=${event.season}&series=${event.series}#round-${event.season}-${event.round}`;
  const sessionTitle=`${weekend ? weekendTitle(weekend) : event.title} · ${session.name}`;
  $('watchSessionTitle').textContent=sessionTitle; $('theaterNow').textContent=sessionTitle;
  $('watchSessionCountdown').textContent=seriesNames[event.series]; $('watchSessionMeta').textContent=`${event.season} · ${event.circuit}`;
  $('loader').hidden=true; $('noStream').classList.remove('visible');
  // keepPlayer only redraws the controls: the player that is already running stays untouched.
  if(url&&!keepPlayer){window.clearTimeout(helpTimer); $('replayHelp').hidden=true;
    $('stageBox').querySelector('iframe')?.remove();
    const frame=document.createElement('iframe'); frame.src=requestPlayerAutoplay(url); frame.loading='eager';frame.title=`${event.country} Grand Prix ${session.name}`;frame.allow='autoplay; fullscreen; picture-in-picture; encrypted-media';frame.allowFullscreen=true;frame.referrerPolicy='origin';frame.className='is-ready';$('stageBox').append(frame); helpTimer=window.setTimeout(()=>{if(frame.isConnected&&!document.getElementById('partialOutageStage')) $('replayHelp').hidden=false;},12000);}
  const controls = $('replayControls');
  // The buttons are the main cockpit's source pills, class for class: chip in a wsource-list.
  const makeGroup = (title: string, kind: 'sessions' | 'feeds') => {
    const div = document.createElement('div'); const h = document.createElement('h2'); h.textContent = title;
    const buttons = document.createElement('div'); buttons.className = `replay-buttons wsource-list is-${kind}`;
    div.append(h, buttons); controls.append(div); return buttons;
  };
  // The slider holds only the series this weekend has, and never an All tab.
  const present = seriesOrder.filter(id => weekend?.events.some(e => e.series === id));
  if (!seriesTab || !present.includes(seriesTab)) seriesTab = event.series;
  const tabs = $('seriesTabs');
  const tabsSignature = JSON.stringify(present);
  if (tabsSignature !== seriesTabsSignature) {
    seriesTabsSignature = tabsSignature;
    tabs.hidden = !present.length;
    tabs.style.setProperty('--series-count', String(present.length));
    tabs.classList.toggle('is-dense', present.length >= 4);
    tabs.replaceChildren(...present.map(id => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.setAttribute('role', 'tab');
      b.dataset.replaySeries = id; b.textContent = seriesNames[id];
      // Switching a series redraws the sessions under it; the player is untouched.
      b.onclick = () => { if (seriesTab === id) return; seriesTab = id; display(undefined, false, true); };
      return b;
    }));
  }
  tabs.querySelectorAll<HTMLButtonElement>('button[data-replay-series]').forEach((b, i) => {
    const on = b.dataset.replaySeries === seriesTab;
    b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on));
    if (on) tabs.style.setProperty('--series-index', String(i));
  });
  const signature = JSON.stringify([seriesTab, (weekend?.events || []).map(e => [e.id, e.series, e.sessions.map(s => [s.key, s.name])])]);
  if (signature !== sessionControlsSignature || !feedButtons) {
    sessionControlsSignature = signature; feedControlsSignature = ''; feedButtons = null; controls.replaceChildren();
    for (const e of (weekend?.events || []).filter(e => e.series === seriesTab)) {
      const buttons = makeGroup(`${seriesNames[e.series]} sessions`, 'sessions');
      for (const s of e.sessions) {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'chip'; b.textContent = s.name;
        b.dataset.replayEvent = e.id; b.dataset.replaySession = s.key;
        b.onclick = (click) => {
          if (event?.id === e.id && session?.key === s.key) return;
          event = e; session = s; sourceIndex = 0; feedPicked = false; seriesTab = e.series;
          history.replaceState(null, '', `?${new URLSearchParams({ e: e.id, s: s.key })}`);
          display('session', click.detail === 0);
          void detectOkruFeeds(e, s);
        };
        buttons.append(b);
      }
    }
    feedButtons = makeGroup('Stream sources', 'feeds');
  }
  controls.querySelectorAll<HTMLButtonElement>('button[data-replay-session]').forEach(b => {
    const on = b.dataset.replayEvent === event!.id && b.dataset.replaySession === session!.key;
    b.setAttribute('aria-pressed', String(on)); b.classList.toggle('active', on);
  });
  const feeds = feedButtons!;
  const feedSignature = JSON.stringify(sources.map(s => [s.label, s.url]));
  if (feedSignature !== feedControlsSignature) {
    feedControlsSignature = feedSignature; feeds.replaceChildren();
    const hasOkru = sources.some(feed => new URL(feed.url).hostname === 'ok.ru');
    sources.forEach((s, i) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'chip src-pill';
      // The main cockpit's pill: a provider tag, the feed's own name and a quiet sub.
      const pill = describeReplayFeed(s.label, s.url, { backup: isRacingLapReplay(s.url) && hasOkru, fallback: `Feed ${i + 1}` });
      b.setAttribute('aria-label', pill.name);
      for (const [cls, text] of [['src-pill-tag auto-provider-tag', pill.provider], ['src-pill-title', pill.title], ['src-pill-sub', pill.sub]] as const) {
        if (!text) continue;
        const span = document.createElement('span'); span.className = cls; span.textContent = text; b.append(span);
      }
      b.dataset.replayFeed = String(i);
      b.onclick = (click) => { if (sourceIndex === i) return; sourceIndex = i; feedPicked = true; display('feed', click.detail === 0); };
      feeds.append(b);
    });
  }
  feeds.querySelectorAll<HTMLButtonElement>('button[data-replay-feed]').forEach(b => {
    const on = b.dataset.replayFeed === String(sourceIndex);
    b.setAttribute('aria-pressed', String(on)); b.classList.toggle('active', on);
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
$('replaySourcesBtn').addEventListener('click', () => setSources(!sourcesOpen));
$('theaterSourcesBtn').addEventListener('click', () => setSources(!sourcesOpen));
$('replayRailClose').addEventListener('click', () => { setSources(false); (theater.on ? theaterSourcesBtn : sourcesBtn).focus({ preventScroll: true }); });
$('theaterBtn').addEventListener('click', () => setTheater(!theater.on));
$('theaterFullBtn').addEventListener('click', toggleTheaterFullscreen);
$('theaterCloseBtn').addEventListener('click', () => setTheater(false));
for (const type of ['pointermove', 'pointerdown', 'touchstart', 'focusin'] as const) watch.addEventListener(type, theaterShowControls, { passive: true });
document.addEventListener('fullscreenchange', syncTheaterFullscreen);
document.addEventListener('keydown', (e) => {
  const field = (e.target as HTMLElement | null)?.closest?.('input, textarea, select');
  if (field) {
    if (e.key === 'Escape') (field as HTMLElement).blur();
    return;
  }
  if (e.key === 'Escape') {
    /* Escape backs out one step at a time: the sources bar first, then theater. */
    if (sourcesOpen) { setSources(false); return; }
    if (theater.on && !document.fullscreenElement) setTheater(false);
    return;
  }
  if (!theater.on) return;
  theaterShowControls();
  if (e.key === 'f' || e.key === 'F') toggleTheaterFullscreen();
});
syncTheaterFullscreen();
$('nsRetryBtn').addEventListener('click',()=>location.reload());
const feedController=new AbortController();
const feedTimeout=window.setTimeout(()=>feedController.abort(),15000);
fetchWeekends(feedController.signal).then(async data=>{weekends=data;event=data.flatMap(w=>w.events).find(e=>e.id===params.get('e'));session=event?.sessions.find(s=>s.key===params.get('s'));if(!event||!session)throw Error('Not found');await gateReady;await detectOkruFeeds(event,session,feedController.signal,true);display();}).catch(()=>{$('loader').hidden=true;$('noStream').classList.add('visible');$('noStreamTitle').textContent='Replay unavailable';$('noStreamText').textContent='This session could not be loaded. Return to replays or try again.';}).finally(()=>window.clearTimeout(feedTimeout));

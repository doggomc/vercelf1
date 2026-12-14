import { initShell } from '../ui/shell';
/* Every page except the cockpit carries the open-page counter in its header. */
import '../viewer-counter';
import { OPENF1_API } from '../config';
import { createRosterCache } from '../features/session-data-cache';
import { createOpenF1RateLimiter, openF1BundleFresh, openF1BundleSignature } from '../features/live-timing-cache';
import {
  extrapolatedRemainingMs, F1SignalRClient, formatRemainingMs, RC_FLAG_KINDS, rcMessageHtml,
  snapshotFromF1State, snapshotFromOpenF1,
  type OpenF1Bundle, type OpenF1Session, type TimingRow, type TimingSnapshot,
} from './live-timing-feed';

initShell();

const ROW_H = 44;
const COL_RACE = '40px minmax(158px, 1fr) 86px 80px 84px 84px 62px 62px 62px 68px 44px';
const COL_PRAC = '40px minmax(158px, 1fr) 86px 82px 80px 84px 62px 62px 62px 68px 48px';
const MIN_W_RACE = 828;
const MIN_W_PRAC = 834;

const HEAD_RACE = ['Pos', 'Driver', 'Gap', 'Interval', 'Last lap', 'Best lap', 'S1', 'S2', 'S3', 'Tyre', 'Pit'];
const HEAD_PRAC = ['Pos', 'Driver', 'Best lap', 'Gap', 'Interval', 'Last lap', 'S1', 'S2', 'S3', 'Tyre', 'Laps'];

const SVG_THERM = '<svg width="15" height="15" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M180,150.69V56A52,52,0,0,0,76,56v94.69a64,64,0,1,0,104,0ZM128,228a40,40,0,0,1-30.91-65.39,12,12,0,0,0,2.91-7.83V56a28,28,0,0,1,56,0v98.77a12,12,0,0,0,2.77,7.68A40,40,0,0,1,128,228Zm24-40a24,24,0,1,1-36-20.78V92a12,12,0,0,1,24,0v75.22A24,24,0,0,1,152,188Z"/></svg>';
const SVG_DROP = '<svg width="15" height="15" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M134.88,6.17a12,12,0,0,0-13.76,0,259,259,0,0,0-42.18,39C50.85,77.43,36,111.62,36,144a92,92,0,0,0,184,0C220,66.64,138.36,8.6,134.88,6.17ZM128,212a68.07,68.07,0,0,1-68-68c0-33.31,20-63.37,36.7-82.71A249.35,249.35,0,0,1,128,31.11a249.35,249.35,0,0,1,31.3,30.18C176,80.63,196,110.69,196,144A68.07,68.07,0,0,1,128,212Zm49.62-52.4a52,52,0,0,1-34,34,12.2,12.2,0,0,1-3.6.55,12,12,0,0,1-3.6-23.45,28,28,0,0,0,18.32-18.32,12,12,0,0,1,22.9,7.2Z"/></svg>';
const SVG_WIND = '<svg width="15" height="15" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M24,104a12,12,0,0,1,0-24h96a12,12,0,0,0,0-24,15.07,15.07,0,0,0-10.26,4.45,12,12,0,0,1-17-16.9A39.34,39.34,0,0,1,120,32a36,36,0,0,1,0,72ZM208,68a39.34,39.34,0,0,0-27.3,11.55,12,12,0,0,0,17,16.9A15.07,15.07,0,0,1,208,92a12,12,0,0,1,0,24H32a12,12,0,0,0,0,24H208a36,36,0,0,0,0-72Zm-56,84H40a12,12,0,0,0,0,24H152a12,12,0,0,1,0,24,15.11,15.11,0,0,1-10.27-4.45,12,12,0,1,0-17,16.9A39.34,39.34,0,0,0,152,224a36,36,0,0,0,0-72Z"/></svg>';
const SVG_RAIN = '<svg width="14" height="14" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M156,12A80.22,80.22,0,0,0,82.39,60.36,56.76,56.76,0,0,0,76,60a56,56,0,0,0,0,112h29.58L86,201.34a12,12,0,1,0,20,13.32L134.42,172H156a80,80,0,0,0,0-160Zm0,136H76a32,32,0,0,1,0-64h.28c-.11,1.1-.2,2.2-.26,3.3a12,12,0,1,0,24,1.39A56.06,56.06,0,1,1,156,148Zm.65,58.66-26.67,40a12,12,0,1,1-20-13.32l26.66-40a12,12,0,1,1,20,13.32Z"/></svg>';
const SVG_PLAY = '<svg width="13" height="13" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M240,128a15.74,15.74,0,0,1-7.6,13.51L88.32,229.65a16,16,0,0,1-16.2.3A15.86,15.86,0,0,1,64,216.13V39.87a15.86,15.86,0,0,1,8.12-13.82,16,16,0,0,1,16.2.3L232.4,114.49A15.74,15.74,0,0,1,240,128Z"/></svg>';
const SVG_PAUSE = '<svg width="13" height="13" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M216,48V208a16,16,0,0,1-16,16H160a16,16,0,0,1-16-16V48a16,16,0,0,1,16-16h40A16,16,0,0,1,216,48ZM96,32H56A16,16,0,0,0,40,48V208a16,16,0,0,0,16,16H96a16,16,0,0,0,16-16V48A16,16,0,0,0,96,32Z"/></svg>';

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;
const set = (id: string, text: string) => { const el = $(id); if (el && el.textContent !== text) el.textContent = text; };

const towerWrap = $('ltTowerWrap');
const towerEl = $('ltTower');
towerWrap?.addEventListener('scroll', () => {
  towerWrap.classList.toggle('is-scrolled', towerWrap.scrollLeft > 0);
}, { passive: true });

/* ═══════════════ TOWER DOM RECONCILER ═══════════════ */

type RowDom = {
  el: HTMLDivElement;
  pos: HTMLSpanElement;
  drv: HTMLAnchorElement;
  cells: HTMLSpanElement[];
  tyre: HTMLSpanElement;
  tail: HTMLSpanElement;
  lastPos: number | null;
  drvKey: string;
  tyreKey: string;
};

let builtMode: 'race' | 'prac' | null = null;
let rowsHost: HTMLDivElement | null = null;
const rowSwitchAnimations = new WeakMap<HTMLDivElement, Animation>();
const rowDomMap = new Map<string, RowDom>();

function ensureTowerShell(isRace: boolean): void {
  const mode = isRace ? 'race' : 'prac';
  if (builtMode === mode && rowsHost) return;
  if (!towerEl) return;
  builtMode = mode;
  rowDomMap.clear();
  const cols = isRace ? COL_RACE : COL_PRAC;
  const heads = isRace ? HEAD_RACE : HEAD_PRAC;
  towerEl.style.minWidth = `${isRace ? MIN_W_RACE : MIN_W_PRAC}px`;
  towerEl.innerHTML = `<div class="lt-tower-head" style="grid-template-columns:${cols}">${
    heads.map((h, i) =>
      `<span class="${i === 0 ? 'lt-pin' : i === 1 ? 'lt-pin lt-pin-2' : 'lt-cell-head'}">${esc(h)}</span>`,
    ).join('')
  }</div><div class="lt-tower-rows" id="ltTowerRows"></div>`;
  towerEl.removeAttribute('aria-busy');
  rowsHost = $('ltTowerRows') as HTMLDivElement | null;
}

function getOrCreateRow(row: TimingRow, isRace: boolean): RowDom {
  let rec = rowDomMap.get(row.num);
  const cols = isRace ? COL_RACE : COL_PRAC;
  if (!rec) {
    const el = document.createElement('div');
    el.className = 'lt-tower-row';
    el.style.gridTemplateColumns = cols;

    const pos = document.createElement('span');
    pos.className = 'lt-pin lt-pos num';

    const drv = document.createElement('a');
    drv.className = 'lt-pin lt-pin-2 lt-drv';

    const cells = Array.from({ length: 7 }, () => {
      const s = document.createElement('span');
      s.className = 'lt-cell num';
      return s;
    });

    const tyre = document.createElement('span');
    tyre.className = 'lt-cell lt-tyre-cell';

    const tail = document.createElement('span');
    tail.className = 'lt-cell num lt-tail';

    el.append(pos, drv, ...cells, tyre, tail);
    rowsHost?.append(el);
    rec = { el, pos, drv, cells, tyre, tail, lastPos: null, drvKey: '', tyreKey: '' };
    rowDomMap.set(row.num, rec);
  }
  const drvKey = `${row.teamColor}|${row.tla}|${row.lastName}|${row.driverHref}`;
  if (rec.drvKey !== drvKey) {
    rec.drvKey = drvKey;
    rec.drv.href = row.driverHref;
    rec.drv.innerHTML = `<span class="lt-tbar" style="background:${esc(row.teamColor)}"></span><span class="lt-tla">${esc(row.tla)}</span><span class="lt-lname">${esc(row.lastName)}</span>`;
  }
  return rec;
}

let timingMotion: (el: Element | null, enabled?: boolean) => void = () => {};
void import('../features/timing-change-motion').then(m => { timingMotion = m.timingChangeMotion; }).catch(() => {});
let weatherSignature = '';
let activeSnap: TimingSnapshot | null = null;
let activeSessionId = '';
let rcSig = '';
/* Which messages are already on the list, so only the ones that arrive get the entrance. */
const rcSeen = new Set<string>();
let radioSig = '';

function setStatusIndicator(text: string, mode: 'live' | 'idle' | 'connecting' | 'error'): void {
  set('ltStatus', text);
  const dot = $('ltDot');
  if (dot) dot.className = `lt-dot is-${mode}`;
}

function paintSnapshot(snap: TimingSnapshot): void {
  const hadSnapshot = Boolean(activeSnap);
  const sessionId = `${snap.source}:${snap.sessionKey ?? snap.sessionName}`;
  const sameSession = sessionId === activeSessionId;
  const animateSwitch = Boolean(activeSessionId) && !sameSession && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const previousPositions = new Map<string, number>();
  if (animateSwitch && rowsHost) {
    const top = rowsHost.getBoundingClientRect().top;
    for (const [num, dom] of rowDomMap) {
      if (dom.el.style.display !== 'none') previousPositions.set(num, dom.el.getBoundingClientRect().top - top);
      rowSwitchAnimations.get(dom.el)?.cancel();
    }
  }
  activeSessionId = sessionId;
  activeSnap = snap;
  setStatusIndicator(snap.statusText, snap.isLive ? 'live' : 'idle');
  const title = `${snap.meetingName}: ${snap.sessionName}`;
  if ($('ltTitle')?.textContent !== title) timingMotion($('ltTitle'), hadSnapshot);
  set('ltTitle', title);

  const trackEl = $('ltTrack');
  if (trackEl) trackEl.className = `lt-track ${snap.track.cls}`;
  if ($('ltTrackText')?.textContent !== snap.track.label) timingMotion(trackEl, hadSnapshot);
  set('ltTrackText', snap.track.label);
  if (!sameSession) timingMotion($('ltClock'), hadSnapshot);
  set('ltClockLabel', snap.clock.label);
  set('ltClock', snap.clock.value);

  const weatherEl = $('ltWeather');
  const nextWeatherSignature = JSON.stringify(snap.weather);
  if (weatherEl && weatherSignature !== nextWeatherSignature) {
    weatherSignature = nextWeatherSignature;
    timingMotion(weatherEl, hadSnapshot);
    if (snap.weather) {
      const w = snap.weather;
      weatherEl.innerHTML = `<span class="lt-w-item">${SVG_THERM}Air <b>${esc(w.air)}°</b></span>`
        + `<span class="lt-w-item">Track <b>${esc(w.track)}°</b></span>`
        + `<span class="lt-w-item">${SVG_DROP}${esc(w.humidity)}%</span>`
        + `<span class="lt-w-item">${SVG_WIND}${esc(w.wind)} m/s</span>`
        + (w.rain ? `<span class="lt-rain-chip">${SVG_RAIN}Rain</span>` : '');
    } else {
      weatherEl.innerHTML = '<span class="lt-muted">Weather at the track will appear here during sessions.</span>';
    }
  }

  /* Tower rows */
  if (snap.rows.length === 0) {
    if (towerEl) {
      builtMode = null;
      rowDomMap.clear();
      towerEl.style.minWidth = '';
      towerEl.removeAttribute('aria-busy');
      towerEl.innerHTML = '<p class="lt-empty">Waiting for cars to set times in this session…</p>';
    }
  } else {
    ensureTowerShell(snap.isRace);
    if (rowsHost) rowsHost.style.height = `${snap.rows.length * ROW_H}px`;
    const seen = new Set<string>();

    snap.rows.forEach((row, idx) => {
      seen.add(row.num);
      const dom = getOrCreateRow(row, snap.isRace);
      dom.el.style.display = '';
      const targetY = idx * ROW_H;
      dom.el.style.transform = `translateY(${targetY}px)`;
      if (animateSwitch && typeof dom.el.animate === 'function') {
        const previousY = previousPositions.get(row.num);
        const animation = dom.el.animate(
          previousY === undefined
            ? [{ transform: `translateY(${targetY + 10}px)`, opacity: 0 }, { transform: `translateY(${targetY}px)`, opacity: row.isOut ? .48 : 1 }]
            : Math.abs(previousY - targetY) < 1
              ? [{ opacity: .65 }, { opacity: row.isOut ? .48 : 1 }]
              : [{ transform: `translateY(${previousY}px)` }, { transform: `translateY(${targetY}px)` }],
          { duration: 550, easing: 'cubic-bezier(.22, 1, .36, 1)' },
        );
        rowSwitchAnimations.set(dom.el, animation);
      }
      const existingRow = dom.lastPos !== null;
      const numericPos = Number(row.pos);
      if (sameSession && Number.isFinite(numericPos) && dom.lastPos !== null && dom.lastPos !== numericPos) {
        dom.el.classList.remove('flash-up', 'flash-down');
        dom.el.classList.add(numericPos < dom.lastPos ? 'flash-up' : 'flash-down');
        window.setTimeout(() => dom.el.classList.remove('flash-up', 'flash-down'), 1400);
      } else if (!sameSession) {
        dom.el.classList.remove('flash-up', 'flash-down');
      }
      dom.lastPos = Number.isFinite(numericPos) ? numericPos : null;
      dom.el.classList.toggle('is-out', row.isOut);
      if (dom.pos.textContent !== row.pos) dom.pos.textContent = row.pos;

      row.cells.forEach((cell, cIdx) => {
        const span = dom.cells[cIdx];
        if (span.textContent !== cell.text) { span.textContent = cell.text; timingMotion(span, hadSnapshot && existingRow); }
        span.classList.toggle('t-fastest', cell.tone === 'fastest');
        span.classList.toggle('t-pb', cell.tone === 'pb');
      });

      const tyreKey = row.tyre ? `${row.tyre.code}:${row.tyre.age}` : '';
      if (dom.tyreKey !== tyreKey) {
        timingMotion(dom.tyre, hadSnapshot && Boolean(dom.tyreKey));
        dom.tyreKey = tyreKey;
        dom.tyre.innerHTML = row.tyre
          ? `<span class="lt-tyre-wrap"><span class="lt-tyre lt-tyre-${esc(row.tyre.code)}">${esc(row.tyre.code)}</span><span class="lt-tyre-age">${esc(row.tyre.age)}</span></span>`
          : '';
      }
      if (dom.tail.textContent !== row.tail) { dom.tail.textContent = row.tail; timingMotion(dom.tail, hadSnapshot && existingRow); }
    });

    for (const [num, dom] of rowDomMap) {
      if (!seen.has(num)) dom.el.style.display = 'none';
    }
  }

  /* Race control */
  set('ltRcCount', snap.raceControlTotal > 0 ? `${snap.raceControlTotal} messages` : '');
  const nextRcSig = `${snap.sessionKey ?? snap.sessionName}:${snap.raceControlTotal}:${snap.raceControl[0]?.message ?? ''}`;
  if (rcSig !== nextRcSig) {
    rcSig = nextRcSig;
    const rcList = $('ltRcList');
    if (rcList) {
      const seenNext = new Set<string>();
      rcList.innerHTML = snap.raceControl.length > 0
        ? snap.raceControl.map((m, i) => {
            const id = `${m.time}|${m.lap}|${m.message}`;
            const arrived = !rcSeen.has(id);
            seenNext.add(id);
            const cls = [`is-${m.kind}`, RC_FLAG_KINDS.has(m.kind) ? 'is-flag' : '', i === 0 ? 'is-latest' : '', arrived ? 'is-new' : '']
              .filter(Boolean).join(' ');
            return `<li class="lt-rc-item ${cls}" style="--i:${Math.min(i, 12)}">
              <div class="lt-rc-meta">
                <span class="lt-rc-kind">${esc(m.label)}</span>
                ${i === 0 ? '<span class="lt-rc-live">Latest</span>' : ''}
                <span class="lt-rc-when">${m.time ? `<span class="lt-rc-time">${esc(m.time)}</span>` : ''}${m.lap ? `<span class="lt-rc-lap">${esc(m.lap)}</span>` : ''}</span>
              </div>
              <p class="lt-rc-msg">${rcMessageHtml(m.message)}</p>
            </li>`;
          }).join('')
        : '<li class="lt-muted">No race-control messages recorded for this session.</li>';
      rcSeen.clear();
      seenNext.forEach((id) => rcSeen.add(id));
    }
  }

  /* Team radio */
  set('ltRadioCount', snap.radio.length > 0 ? `${snap.radio.length} clips` : '');
  const nextRadioSig = `${snap.sessionKey ?? snap.sessionName}:${snap.radio.length}:${snap.radio[0]?.url ?? ''}`;
  if (radioSig !== nextRadioSig) {
    radioSig = nextRadioSig;
    const radioList = $('ltRadioList');
    if (radioList) {
      timingMotion(radioList, hadSnapshot);
      radioList.innerHTML = snap.radio.length > 0
        ? snap.radio.map((c) => {
            const avatar = c.headshotUrl
              ? `<img class="lt-radio-face" src="${esc(c.headshotUrl)}" alt="" width="32" height="32" loading="lazy" decoding="async">`
              : `<span class="lt-radio-face lt-radio-face-text">${esc(c.tla)}</span>`;
            return `<li class="lt-radio-row" data-radio-row="${esc(c.url)}" style="--team:${esc(c.teamColor)}">
              <button class="lt-radio-btn" type="button" data-radio="${esc(c.url)}" aria-label="Play team radio from ${esc(c.fullName)}">
                <span class="lt-ico-play">${SVG_PLAY}</span>
                <span class="lt-ico-pause">${SVG_PAUSE}</span>
              </button>
              ${avatar}
              <span class="lt-radio-body">
                <span class="lt-radio-top">
                  <span class="lt-radio-who"><b>${esc(c.tla)}</b> <span>${esc(c.lastName)}</span></span>
                  <span class="lt-radio-when">${esc(c.time)}</span>
                </span>
                <span class="lt-radio-track" data-radio-seek="${esc(c.url)}" role="slider" aria-label="Seek radio clip" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" tabindex="-1">
                  <span class="lt-radio-fill"></span>
                </span>
                <span class="lt-radio-time num" data-radio-time></span>
              </span>
            </li>`;
          }).join('')
        : '<li class="lt-muted">No team-radio clips published for this session.</li>';
      /* Gracefully replace broken headshots with TLA badge without inline event handlers. */
      radioList.querySelectorAll<HTMLImageElement>('img.lt-radio-face').forEach((img) => {
        img.addEventListener('error', () => {
          const fallback = document.createElement('span');
          fallback.className = 'lt-radio-face lt-radio-face-text';
          fallback.textContent = img.closest('.lt-radio-row')?.querySelector('.lt-radio-who b')?.textContent ?? '';
          img.replaceWith(fallback);
        }, { once: true });
      });
      syncRadioDom();
    }
  }
}

/* ═══════════════ TEAM RADIO AUDIO PLAYER ═══════════════ */

const player: { audio: HTMLAudioElement | null; src: string; failedSrc: string } = {
  audio: null, src: '', failedSrc: '',
};

const fmtAudioSec = (sec: number) =>
  Number.isFinite(sec) && sec >= 0 ? `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}` : '';

function syncRadioDom(): void {
  const a = player.audio;
  document.querySelectorAll<HTMLElement>('[data-radio-row]').forEach((row) => {
    const url = row.dataset.radioRow ?? '';
    const isCurrent = Boolean(a && url === player.src);
    const isPlaying = Boolean(isCurrent && a && !a.paused && !a.ended);
    const prog = isCurrent && a && a.duration ? a.currentTime / a.duration : 0;
    row.classList.toggle('is-active', isCurrent);
    row.classList.toggle('is-playing', isPlaying);
    row.style.setProperty('--p', String(Math.max(0, Math.min(1, prog))));
    row.querySelector('[data-radio]')?.setAttribute('aria-label', isPlaying ? 'Pause team radio' : 'Play team radio');
    row.querySelector('[data-radio-seek]')?.setAttribute('aria-valuenow', String(Math.round(prog * 100)));
    const timeEl = row.querySelector<HTMLElement>('[data-radio-time]');
    if (timeEl) {
      if (url === player.failedSrc) {
        timeEl.textContent = 'Audio stream restricted by F1 CDN on this network';
      } else {
        timeEl.textContent = isCurrent && a && a.duration
          ? `${fmtAudioSec(a.currentTime)} / ${fmtAudioSec(a.duration)}`
          : '';
      }
    }
  });
}

function playRadio(url: string, seekRatio = 0): void {
  player.failedSrc = '';
  if (player.src !== url || !player.audio) {
    player.audio?.pause();
    const audio = new Audio(url);
    player.audio = audio;
    player.src = url;
    for (const ev of ['play', 'pause', 'timeupdate', 'loadedmetadata', 'ended', 'seeked']) {
      audio.addEventListener(ev, syncRadioDom);
    }
    audio.addEventListener('error', () => {
      player.failedSrc = url;
      syncRadioDom();
    });
    if (seekRatio > 0) {
      audio.addEventListener('loadedmetadata', () => {
        if (Number.isFinite(audio.duration)) audio.currentTime = seekRatio * audio.duration;
      }, { once: true });
    }
  } else if (seekRatio > 0 && Number.isFinite(player.audio.duration)) {
    player.audio.currentTime = seekRatio * player.audio.duration;
  }
  player.audio.play().catch(() => {
    player.failedSrc = url;
    syncRadioDom();
  });
  syncRadioDom();
}

document.addEventListener('click', (ev) => {
  const target = ev.target as HTMLElement | null;
  if (!target) return;
  const seek = target.closest<HTMLElement>('[data-radio-seek]');
  if (seek && seek.dataset.radioSeek) {
    const rect = seek.getBoundingClientRect();
    const ratio = Math.min(0.99, Math.max(0, (ev.clientX - rect.left) / Math.max(1, rect.width)));
    playRadio(seek.dataset.radioSeek, ratio);
    return;
  }
  const btn = target.closest<HTMLElement>('[data-radio]');
  if (!btn || !btn.dataset.radio) return;
  const a = player.audio;
  if (a && player.src === btn.dataset.radio && !a.paused && !a.ended) {
    a.pause();
  } else {
    playRadio(btn.dataset.radio);
  }
});

/* ═══════════════ DUAL TIMING DATA ORCHESTRATION ═══════════════ */

const f1Client = new F1SignalRClient();
let pinnedSessionKey: number | 'live' | null = null;
let weekendSessions: OpenF1Session[] = [];
const bundleCache = new Map<number, OpenF1Bundle>();
const loadRoster = createRosterCache<any>();
let lastOf1At = 0;
const of1RateLimiter = createOpenF1RateLimiter(2);

function fetchOpenF1<T = any[]>(path: string, params: Record<string, string | number>): Promise<T> {
  const qs = new URLSearchParams(
    Object.entries(params).map(([k, v]) => [k, String(v)]),
  ).toString();
  const url = `${OPENF1_API}/${path}?${qs}`;
  const run = async (): Promise<T> => {
    await of1RateLimiter.acquire();
    try {
      const wait = lastOf1At + 115 - Date.now();
      if (wait > 0) await new Promise((r) => window.setTimeout(r, wait));
      lastOf1At = Date.now();
      for (let attempt = 0; attempt < 2; attempt++) {
        const res = await fetch(url, { headers: { accept: 'application/json' } });
        if (res.status === 404) return [] as unknown as T;
        if (res.status === 429) {
          if (attempt === 0) {
            await new Promise((r) => window.setTimeout(r, 650));
            lastOf1At = Date.now();
            continue;
          }
          // A rate-limited endpoint must not reject the whole session bundle.
          return [] as unknown as T;
        }
        if (!res.ok) throw new Error(`OpenF1 ${path} HTTP ${res.status}`);
        const json = await res.json();
        if (json && typeof json === 'object' && !Array.isArray(json) && json.detail === 'No results found.') {
          return [] as unknown as T;
        }
        return json as T;
      }
      return [] as unknown as T;
    } finally {
      of1RateLimiter.release();
    }
  };
  return run();
}

function readCachedBundle(session: OpenF1Session): OpenF1Bundle | null {
  const sk = session.session_key;
  const memory = bundleCache.get(sk);
  if (memory) return memory;
  try {
    const raw = sessionStorage.getItem(`freef1_lt_v1_${sk}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OpenF1Bundle;
    if (!parsed || !Array.isArray(parsed.drivers) || !parsed.results?.length) return null;
    bundleCache.set(sk, parsed);
    return parsed;
  } catch { return null; }
}

function saveOpenF1Bundle(bundle: OpenF1Bundle): void {
  if (!bundle.results.length) return;
  bundleCache.set(bundle.session.session_key, bundle);
  try { sessionStorage.setItem(`freef1_lt_v1_${bundle.session.session_key}`, JSON.stringify(bundle)); } catch { /* ignore */ }
}

async function fetchOpenF1Bundle(session: OpenF1Session): Promise<OpenF1Bundle> {
  const sk = session.session_key;
  const [drivers, results, laps, stints, weather, raceControl, radio] = await Promise.all([
    loadRoster(sk, () => fetchOpenF1('drivers', { session_key: sk })),
    fetchOpenF1('session_result', { session_key: sk }),
    fetchOpenF1('laps', { session_key: sk }),
    fetchOpenF1('stints', { session_key: sk }),
    fetchOpenF1('weather', { session_key: sk }),
    fetchOpenF1('race_control', { session_key: sk }),
    fetchOpenF1('team_radio', { session_key: sk }),
  ]);

  let positions: any[] = [];
  let intervals: any[] = [];
  if (results.length === 0) {
    positions = await fetchOpenF1('position', { session_key: sk });
    if (session.session_type === 'Race' || /^Sprint$/i.test(session.session_name)) {
      intervals = await fetchOpenF1('intervals', { session_key: sk });
    }
  }

  const bundle: OpenF1Bundle = {
    at: Date.now(), session, drivers, results, laps, stints, positions, intervals, weather, raceControl, radio,
  };
  saveOpenF1Bundle(bundle);
  return bundle;
}

const revalidating = new Set<number>();
function revalidateOpenF1Bundle(session: OpenF1Session, cached: OpenF1Bundle): void {
  const sk = session.session_key;
  if (revalidating.has(sk)) return;
  revalidating.add(sk);
  void (async () => {
    try {
      const fresh = await fetchOpenF1Bundle(session);
      // An empty response is not authoritative enough to replace a saved classification.
      if (cached.results.length > 0 && fresh.results.length === 0) return;
      if (openF1BundleSignature(cached) === openF1BundleSignature(fresh)) {
        cached.at = fresh.at;
        saveOpenF1Bundle(cached);
        return;
      }
      if (pinnedSessionKey === sk) paintSnapshot(snapshotFromOpenF1(fresh));
    } catch { /* the saved bundle remains available */ }
    finally { revalidating.delete(sk); }
  })();
}

async function loadOpenF1Bundle(session: OpenF1Session, bypassCache = false): Promise<OpenF1Bundle> {
  if (!bypassCache) {
    const cached = readCachedBundle(session);
    if (cached) {
      // Show the saved result immediately, then check for changes in the background.
      if (!openF1BundleFresh(cached)) revalidateOpenF1Bundle(session, cached);
      return cached;
    }
  }
  return fetchOpenF1Bundle(session);
}

let sessionJelly: { sync: (instant?: boolean) => void } = { sync: () => {} };
void import('../features/session-jelly').then(({ createSessionJelly }) => {
  sessionJelly = createSessionJelly($('ltSessionTabs'));
  sessionJelly.sync(true);
}).catch(() => { /* the session selector remains usable if the motion chunk fails */ });
let sessionTabsSignature = '';
function renderSessionTabs(activeKey: number | 'live'): void {
  const bar = $('ltSessionsBar');
  const tabs = $('ltSessionTabs');
  if (!bar || !tabs) return;
  const hasLiveWs = Boolean(f1Client.state?.SessionInfo && (pinnedSessionKey === 'live' || snapshotFromF1State(f1Client.state)?.isLive));
  if (!weekendSessions.length && !hasLiveWs) {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  const signature = `${hasLiveWs}:${weekendSessions.map(s => `${s.session_key}:${s.session_name}`).join('|')}`;
  if (signature === sessionTabsSignature && tabs.childElementCount) {
    tabs.querySelectorAll<HTMLButtonElement>('[data-session-key]').forEach(button => {
      const active = button.dataset.sessionKey === String(activeKey);
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
    });
    sessionJelly.sync();
    return;
  }
  sessionTabsSignature = signature;
  const liveBtn = hasLiveWs
    ? `<button class="tab ${activeKey === 'live' ? 'active' : ''}" type="button" role="tab" aria-selected="${activeKey === 'live'}" data-session-key="live"><span class="jr-skin">Live feed</span></button>`
    : '';
  tabs.innerHTML = liveBtn + weekendSessions.map((s) => {
    const isSel = activeKey === s.session_key;
    return `<button class="tab ${isSel ? 'active' : ''}" type="button" role="tab" aria-selected="${isSel}" data-session-key="${s.session_key}"><span class="jr-skin">${esc(s.session_name)}</span></button>`;
  }).join('');
  tabs.querySelectorAll<HTMLButtonElement>('[data-session-key]').forEach(button => { button.tabIndex = button.classList.contains('active') ? 0 : -1; });
  sessionJelly.sync(true);
}

$('ltSessionTabs')?.addEventListener('click', (ev) => {
  const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-session-key]');
  if (!btn) return;
  const raw = btn.dataset.sessionKey;
  if (raw === 'live') {
    if (pinnedSessionKey === 'live') return;
    pinnedSessionKey = 'live';
    const wsSnap = snapshotFromF1State(f1Client.state);
    if (wsSnap) {
      renderSessionTabs('live');
      paintSnapshot(wsSnap);
    }
    return;
  }
  const key = Number(raw);
  const target = weekendSessions.find((s) => s.session_key === key);
  if (!target || (pinnedSessionKey === key && activeSnap?.source === 'openf1' && activeSnap.sessionKey === key)) return;
  pinnedSessionKey = key;
  renderSessionTabs(key);
  setStatusIndicator(`Loading ${target.session_name}…`, 'connecting');
  loadOpenF1Bundle(target).then((bundle) => {
    if (pinnedSessionKey === key) paintSnapshot(snapshotFromOpenF1(bundle));
  }).catch(() => {
    if (pinnedSessionKey === key) setStatusIndicator(`Could not load ${target.session_name}`, 'error');
  });
});

// Roving focus follows the tablist keyboard pattern and activates the chosen session.
$('ltSessionTabs')?.addEventListener('keydown', (event) => {
  const key = event.key;
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) return;
  const tabs = Array.from($('ltSessionTabs')?.querySelectorAll<HTMLButtonElement>('[data-session-key]:not(:disabled)') || []);
  if (!tabs.length) return;
  const current = tabs.indexOf(event.target as HTMLButtonElement);
  if (current < 0) return;
  const rtl = getComputedStyle($('ltSessionTabs')!).direction === 'rtl';
  const forward = key === 'ArrowDown' || (key === 'ArrowRight' && !rtl) || (key === 'ArrowLeft' && rtl);
  const next = key === 'Home' ? 0 : key === 'End' ? tabs.length - 1 : (current + (forward ? 1 : -1) + tabs.length) % tabs.length;
  event.preventDefault(); tabs[next].focus(); tabs[next].click(); sessionJelly.sync(true);
});

/* Wire official F1 SignalR Core push stream */
let f1PaintScheduled = false;
f1Client.addEventListener('update', () => {
  if (f1PaintScheduled) return;
  f1PaintScheduled = true;
  window.setTimeout(() => {
    f1PaintScheduled = false;
    const snap = snapshotFromF1State(f1Client.state);
    if (!snap) return;
    if (snap.isLive && pinnedSessionKey !== 'live') {
      // The real SignalR session always wins over the OpenF1 fallback while it is live.
      pinnedSessionKey = 'live';
    }
    if (pinnedSessionKey === 'live') {
      renderSessionTabs('live');
      paintSnapshot(snap);
    } else if (pinnedSessionKey === null && !activeSnap) {
      paintSnapshot(snap);
    }
  }, 220);
});

f1Client.addEventListener('status', (ev) => {
  const detail = (ev as CustomEvent<string>).detail;
  if (!activeSnap && detail === 'connecting') {
    setStatusIndicator('Connecting to live timing…', 'connecting');
  }
});

f1Client.start();

/* Bootstrap latest session + weekend session list from OpenF1 immediately so
   off-session visits and networks blocking livetiming.formula1.com get instant data. */
let livePollTimer: number | undefined;
let sessionBootstrapRetries = 0;

async function bootstrapOpenF1(): Promise<void> {
  try {
    const { fetchTimingSessions } = await import('../features/timing-sessions');
    const sessions = await fetchTimingSessions(params => fetchOpenF1<OpenF1Session[]>('sessions', params));
    if (!sessions.length) throw 0;
    weekendSessions = sessions;
    const latest = sessions[sessions.length - 1];
    if (pinnedSessionKey === 'live') { renderSessionTabs('live'); return; }
    // A retry must not undo a selection made while the requests were in flight.
    if (typeof pinnedSessionKey === 'number') { renderSessionTabs(pinnedSessionKey); return; }
    pinnedSessionKey = latest.session_key;
    renderSessionTabs(latest.session_key);

    const bundle = await loadOpenF1Bundle(latest);
    if (pinnedSessionKey === latest.session_key) {
      const snap = snapshotFromOpenF1(bundle);
      paintSnapshot(snap);

      /* If the session is currently live and SignalR is not delivering frames,
         poll OpenF1 every 12s while visible so the tower stays live everywhere. */
      clearInterval(livePollTimer);
      if (snap.isLive) {
        livePollTimer = window.setInterval(() => {
          if (document.hidden || pinnedSessionKey !== latest.session_key || f1Client.status === 'open') return;
          const previous = bundleCache.get(latest.session_key);
          loadOpenF1Bundle(latest, true).then((fresh) => {
            if (previous && openF1BundleSignature(previous) === openF1BundleSignature(fresh)) return;
            if (pinnedSessionKey === latest.session_key) paintSnapshot(snapshotFromOpenF1(fresh));
          }).catch(() => {});
        }, 12_000);
      }
    }
  } catch {
    if (sessionBootstrapRetries < 3) {
      sessionBootstrapRetries++;
      window.setTimeout(bootstrapOpenF1, 30_000);
    }
    if (!activeSnap) {
      setStatusIndicator('Live timing unavailable. Retrying…', 'error');
      if (towerEl) {
        towerEl.removeAttribute('aria-busy');
        towerEl.innerHTML = '<p class="lt-empty">The timing feed could not be reached right now. Refresh in a moment to try again.</p>';
      }
    }
  }
}

bootstrapOpenF1();

/* Tick live session clock once per second when visible. */
window.setInterval(() => {
  if (document.hidden || !activeSnap || !activeSnap.isLive) return;
  if (activeSnap.source === 'f1live') {
    const lapCount = f1Client.state?.LapCount;
    if (lapCount?.TotalLaps) {
      set('ltClockLabel', 'Lap');
      set('ltClock', `${lapCount.CurrentLap ?? 0}/${lapCount.TotalLaps}`);
      return;
    }
    const rem = extrapolatedRemainingMs(f1Client.state);
    if (rem !== null) {
      set('ltClockLabel', 'Remaining');
      set('ltClock', formatRemainingMs(rem));
    }
  }
}, 1000);

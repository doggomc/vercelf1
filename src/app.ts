import { isMobileDevice, showStreamfreeSource } from './lib/streamfree-visibility';
import { inScheduledSessionWindow } from './features/session-display-state';
import { isDirectStreamfreeSkyUrl } from './lib/direct-streamfree';
import { requestPlayerAutoplay } from './features/player-autoplay';
import { sourceChipDisplay, sourceSpecialBadge } from './features/auto-label';
import { syncSourceSelection, shouldRetrySelectedSource } from './features/source-selection';
import { setCounterContext } from './features/counter-context';
import { audience } from './features/page-gate';
import { applyFailover } from './features/failover';
import { isStreamRelayUrl } from './lib/stream-relays';
import { setupCustomSelects } from './ui/select';
import { sourceTier, sourceFallbackOrder } from './features/source-groups';
import { TEAM_LOGO, TEAM_HEX, TEAM_ALIAS, teams } from './data/teams';
import { NO_STREAM_MESSAGES, LOADER_LINES, BLOCKED_TITLE, BLOCKED_COPY_IOS, BLOCKED_COPY, HIJACK_TITLE, HIJACK_COPY } from './data/cockpit-messages';
import { BACKEND_API, SITE_CONFIG_CACHE_KEY, SITE_SEASON, OPENF1_API, JOLPI } from './config';
import type { ProviderHealthState, HealthDeps } from './features/provider-health';
/* A type-only import: the catalogue module itself stays in its lazy chunk. */
import type { TaifoodChannel } from './features/catalogues';
import { parseSiteConfig, type SiteConfig } from './types/site-config';
import { onIdle, onVisible, lazyButton } from './services/lazy';
import { store } from './services/storage';
import { fetchWithTimeout, fetchJson, readApiFallback } from './services/api';
import { $ } from './services/dom';
import { schedule, type RaceEvent, type Session } from './data/schedule';
import { calendar } from './services/weekend';
import { SPECIALS } from './data/feeds';
import { mapPool } from './services/pool';
import type { Catalogues } from './features/catalogues';
import { staleSession, canonicalSessionSlug, autoPpvMatchesSession, autoRacingLapMatchesSession } from './features/session-guard';
import { mountCockpitViewerCount } from './features/cockpit-viewers';
import { describeFeed, emptyMultiviewMessage, escapeText, feedIcon, renderAvatar, type FeedCategory } from './features/feed-meta';

/* Theater mode's state. It is declared before anything can repaint the source row or the header,
   so those can tell the theater when they do. */
const theater = { on: false, drawer: null as 'sources' | 'timing' | null, query: '', filter: 'all' as 'all' | FeedCategory, idle: 0 };
/* ═══════════════════════════════════════════════════════════════════════════
   FreeF1 - Formula 1 Live Companion
   Client Application Logic
   ═══════════════════════════════════════════════════════════════════════════ */

/* ═══════════════ 1. CONFIGURATION & CONSTANTS ═══════════════ */
const STREAM_API = BACKEND_API;
const SITE_CONFIG_CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const SITE_CONFIG_TIMEOUT_MS = 2500;
const SITE_CONFIG_FOCUS_COOLDOWN_MS = 5000;
const SITE_CONFIG_UPDATES_URL = `${BACKEND_API}/api/site/updates`;
let streamWindowState = { active: false, reason: '', startedAt: null, updatedAt: null };
/* `calendar` is everything the season has on track: the testing days, when it has any, come before round 1. */
/* A round is labelled by its number; the testing days have none. */
const roundLabel = (event: { round: number }) => (event.round ? `R${event.round}` : 'Testing');
let siteConfigEventSource = null;
let siteConfigVersion = '';
let siteConfigStreamVersion = '';

const NAV_TIMEOUT_MS = 9000;
const NAV_SOFT_MS = 4000;

const FOLLOW_KEY = 'freef1_following';
const RADIO_RC_STORE_KEY = 'freef1_radio_rc';

const IS_IOS = /ipad|iphone|ipod/i.test(navigator.userAgent) ||
  (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

const IFRAME_ALLOW = "autoplay *; encrypted-media *; fullscreen *; picture-in-picture *";

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const liteMotion = reduceMotion || matchMedia('(max-width: 760px)').matches || navigator.connection?.saveData;
if (liteMotion) document.documentElement.classList.add('lite-motion');

const scheduleAnimationFrame = window.requestAnimationFrame?.bind(window) ||
  ((callback) => window.setTimeout(callback, 0));
const contentFadeTokens = new WeakMap();
const CONTENT_FADE_MS = 180;

function fadeSwapContent(element, render, { animate = true } = {}) {
  if (typeof render !== 'function') return;
  if (!element) {
    render();
    return;
  }

  const token = (contentFadeTokens.get(element) || 0) + 1;
  contentFadeTokens.set(element, token);
  if (!animate || reduceMotion) {
    element.classList.remove('content-fade-target', 'content-fading-out');
    render();
    return;
  }

  element.classList.add('content-fade-target', 'content-fading-out');
  window.setTimeout(() => {
    if (contentFadeTokens.get(element) !== token || !element.isConnected) return;
    render();
    scheduleAnimationFrame(() => {
      if (contentFadeTokens.get(element) === token && element.isConnected) {
        element.classList.remove('content-fading-out');
      }
    });
  }, CONTENT_FADE_MS);
}

const BLOCKED_COPY_TEXT = IS_IOS ? BLOCKED_COPY_IOS : BLOCKED_COPY;

// Keep News data and rendering intact for admins, but hide its public view until re-enabled.
const PUBLIC_NEWS_ENABLED = false;
// Replays are parked while the embedded players are unreliable; the code stays for when they return.
const PUBLIC_REPLAYS_ENABLED = false;
/* The cockpit is its own document now. 'cockpit' is a real route with no in-page
   view element: registering it stops the router treating /cockpit as home. */
const VIEWS = { home: 'viewHome', cockpit: '', ...(PUBLIC_NEWS_ENABLED ? { news: 'viewNews' } : {}), ...(PUBLIC_REPLAYS_ENABLED ? { replays: 'viewReplays' } : {}), info: 'viewInfo', discord: 'viewDiscord' };
const ROUTES = ['home', 'cockpit', 'info', 'discord', ...(PUBLIC_NEWS_ENABLED ? ['news'] : []), ...(PUBLIC_REPLAYS_ENABLED ? ['replays'] : [])];
const VIEW_TITLES = { ...(PUBLIC_NEWS_ENABLED ? { news: 'News - FreeF1' } : {}), ...(PUBLIC_REPLAYS_ENABLED ? { replays: 'Race Replays - FreeF1' } : {}), info: 'Terms, Privacy & FAQ - FreeF1', discord: 'Discord - FreeF1' };
const VIEW_SWAP_MS = reduceMotion ? 0 : 260;

const INK_LIGHT = '#fff';
const INK_DARK = '#000';
const FREEF1_MARK = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M2 17.5L7.5 6.5h5.2l-2 4h4.6l-1.6 3.2H8.9l-1.7 3.8H2z" fill="#fff"/><path d="M14.5 6.5H22l-1.7 3.4h-7.5l1.7-3.4z" fill="#fff" opacity=".72"/></svg>';
/* ═══════════════ 2. SAFE STORAGE (never throws) ═══════════════ */
// Purge identifiers and count/token snapshots left by the retired visitor
// tracking implementation. New builds do not read, write, or transmit them.
['freef1_user_id', 'freef1_visitor_token', 'freef1_active_count'].forEach((key) => store.remove(key));

/* ═══════════════ 3. CORE UTILITIES & HELPERS ═══════════════ */


function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[char]));
}

const clockFormat = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false
});

const newsDateFormat = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric'
});

const radioRcTimeFmt = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false
});

function formatNewsDate(timestamp) {
  const date = new Date(Number(timestamp));
  return Number.isNaN(date.getTime()) ? '-' : newsDateFormat.format(date);
}


function fmtDob(dob) {
  if (!dob) return '-';
  const d = new Date(dob + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function ageFrom(dob) {
  if (!dob) return null;
  const b = new Date(dob + 'T00:00:00Z');
  if (Number.isNaN(b.getTime())) return null;
  const now = new Date();
  let age = now.getUTCFullYear() - b.getUTCFullYear();
  const m = now.getUTCMonth() - b.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < b.getUTCDate())) age--;
  return age;
}

function fmtPts(n) {
  return String(Math.round(Number(n || 0) * 10) / 10);
}

function hexFor(n) {
  for (const k in TEAM_HEX) {
    if ((n || '').includes(k)) return TEAM_HEX[k];
  }
  return 'var(--team)';
}

function shade(hex, p) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.max(0, (n >> 16) + p));
  const g = Math.min(255, Math.max(0, ((n >> 8) & 255) + p));
  const b = Math.min(255, Math.max(0, (n & 255) + p));
  return '#' + ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0');
}

function luma(hex) {
  const n = parseInt(hex.slice(1), 16);
  return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
}

function srgbChan(c) {
  c /= 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function relLuminance(r, g, b) {
  return 0.2126 * srgbChan(r) + 0.7152 * srgbChan(g) + 0.0722 * srgbChan(b);
}

function contrastRatio(l1, l2) {
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function inkOn(color) {
  const c = String(color || '').trim();
  let r, g, b;
  if (c[0] === '#') {
    const h = c.slice(1);
    const full = h.length === 3 ? h.split('').map((x) => x + x).join('') : h;
    if (!/^[0-9a-fA-F]{6}$/.test(full)) return 'var(--team-ink)';
    const n = parseInt(full, 16);
    r = (n >> 16) & 255;
    g = (n >> 8) & 255;
    b = n & 255;
  } else {
    const nums = c.match(/-?\d+(\.\d+)?/g);
    if (!nums || nums.length < 3) return 'var(--team-ink)';
    r = Number(nums[0]);
    g = Number(nums[1]);
    b = Number(nums[2]);
  }
  const L = relLuminance(r, g, b);
  return contrastRatio(L, 0) >= contrastRatio(L, 1) ? INK_DARK : INK_LIGHT;
}

function hex2rgb(hex) {
  hex = hex.replace('#', '');
  if (hex.length === 3) hex = [...hex].map((char) => char + char).join('');
  const value = parseInt(hex, 16);
  return [value >> 16, (value >> 8) & 255, value & 255];
}

function lockScroll(on) {
  /* Hiding the scrollbar used to narrow the page and shift everything sideways. Pad the body
     by exactly the channel we removed so opening a modal cannot move the layout. */
  if (on) {
    const gap = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = 'hidden';
    if (gap > 0) document.body.style.paddingRight = gap + 'px';
  } else {
    document.body.style.overflow = '';
    document.body.style.paddingRight = '';
  }
  scheduleMeasure();
}

let lastModalFocus = null;

function openModal(modal) {
  lastModalFocus = document.activeElement;
  modal.classList.add('open');
  lockScroll(true);
  requestAnimationFrame(() => {
    modal.querySelector('button:not(:disabled),select:not([tabindex="-1"])')?.focus();
  });
}

function closeModal(modal) {
  modal.classList.remove('open');
  if (!document.querySelector<HTMLElement>('.modal.open')) {
    lockScroll(false);
    if (lastModalFocus && typeof lastModalFocus.focus === 'function') {
      lastModalFocus.focus();
    }
    lastModalFocus = null;
  }
}

function trapModalFocus(event) {
  if (event.key !== 'Tab') return;
  const modal = document.querySelector<HTMLElement>('.modal.open');
  if (!modal) return;
  const focusable = [...modal.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not([tabindex="-1"]),[href],[tabindex]:not([tabindex="-1"]),textarea:not(:disabled)')]
    .filter((element) => !element.hidden && element.offsetParent !== null);
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function showToast(msg, type) {
  let t = document.getElementById('freef1Toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'freef1Toast';
    t.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:9999;display:flex;flex-direction:column;gap:8px;pointer-events:none';
    document.body.appendChild(t);
  }
  const el = document.createElement('div');
  const colors = {
    warning: '#ffb020',
    success: '#00d57e',
    error: '#e10600',
    info: '#60a5fa'
  };
  const bg = colors[type] || colors.info;
  el.style.cssText = `background:rgba(14,16,20,.95);border:1px solid ${bg}44;border-left:3px solid ${bg};border-radius:8px;padding:10px 16px;font-family:'JetBrains Mono',monospace;font-size:.7rem;color:#f1f4f8;box-shadow:0 4px 20px rgba(0,0,0,.5);animation:fadeUp .4s ease;pointer-events:auto;max-width:320px`;
  el.textContent = msg;
  t.appendChild(el);
  window.setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity .3s';
    window.setTimeout(() => el.remove(), 300);
  }, 4000);
}

/* ═══════════════ 5. SCHEDULE & SESSION DATA ═══════════════ */
function hoursSince(s: Session) {
  if (!s || !s.ts) return Infinity;
  return (Date.now() - s.ts) / 3600000;
}

function sessionDurationHours(s: Session) {
  if (s?.windowMs) return s.windowMs / 3600000;
  const key = `${s?.slug || ''} ${s?.name || ''}`.toLowerCase();
  if (/\bsprint[- ]qualif/.test(key) || key.includes('sprint-qualifying')) return 1.25;
  if (/\bsprint\b/.test(key) && !/qualif/.test(key)) return 1;
  if (/qualif/.test(key)) return 1.25;
  if (/\brace\b/.test(key)) return 5;
  return 1.25;
}

function isStreamAvailable(s: Session) {
  if (!s) return false;
  if (streamWindowState.active) return true;
  const d = hoursSince(s);
  return d >= -1 && d <= sessionDurationHours(s);
}

function isSessionEnded(s: Session) {
  if (!s) return false;
  // race overtime: keep live up to +1h after 5h window
  const extra = /\brace\b/i.test(`${s?.slug || ''} ${s?.name || ''}`) ? 1 : 0.25;
  return hoursSince(s) > sessionDurationHours(s) + extra;
}


function getCurrentLiveSession() {
  if (streamWindowState.active && currentEvent && currentSession) {
    return { event: currentEvent, session: currentSession, forced: true };
  }
  let best = null;
  let bestStart = -Infinity;
  for (const ev of calendar) {
    for (const s of ev.sessions) {
      if (!isStreamAvailable(s)) continue;
      if (s.ts >= bestStart) {
        bestStart = s.ts;
        best = { event: ev, session: s };
      }
    }
  }
  return best;
}

function pickDefault() {
  const live = getCurrentLiveSession();
  if (live) return { event: live.event, session: live.session };
  for (const ev of calendar) {
    const s = ev.sessions.find((x) => !isSessionEnded(x));
    if (s) return { event: ev, session: s };
  }
  const last = calendar.at(-1);
  return { event: last, session: last.sessions.at(-1) };
}

let cachedNextSession = null;

function getNextSession() {
  const now = Date.now();
  if (cachedNextSession && cachedNextSession.session.ts > now) return cachedNextSession;
  let next = null;
  let min = Infinity;
  for (const ev of calendar) {
    for (const s of ev.sessions) {
      const d = s.ts - now;
      if (d > 0 && d < min) {
        min = d;
        next = { event: ev, session: s };
      }
    }
  }
  cachedNextSession = next;
  return next;
}

/* ═══════════════ 6. STREAM SOURCES & PLAYER LOGIC ═══════════════ */
function kebab(value) {
  return (value || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}


/* The taifood embeds are addressed per round and per session:
   /embed/<event-name>---<session-name>-<provider id>. Both names are slugged the same way
   ("Mexico City Grand Prix" + "Practice 1" -> mexico-city-grand-prix---practice-1-31363),
   so each provider is just a fixed numeric id. */
/* taifood addresses are <event>---<session>-<id>. There is NO quality mark on the address: their
   resolver answers 200 for "…-race-31407" and 404 for "…-31407SD" and "…-31407SD1080pHD". The
   "_540p" suffix is the only variant that exists, and it is below our floor, so we never ask for it.
   The event is spelled as the schedule spells it; the alias is kept as a second candidate. */
const EVENT_ALIASES = { 'mexico-city': 'mexico' };
function taidCandidates(num) {
  const base = kebab(currentEvent?.name);
  /* Schedule spelling first, alias second — whichever their resolver accepts is the one that plays.
     Verified against their own /fetch: 'mexico-city-grand-prix---race-31407' answers 200 while
     'mexico---race-31407' and 'mexico-city---race-31407' both answer 404, so the long schedule
     spelling is correct and must stay first. */
  return [base, EVENT_ALIASES[base]].filter(Boolean)
    .map((event) => `https://taifood-blog.asia/embed/${event}---${kebab(currentSession?.name)}-${num}`);
}

/* taifood answers 200 with the same ~269 KB player shell for a valid id, an id from last round and a
   nonsense id alike, so nothing in the response separates a live address from a black frame — and a
   black frame commits a document, which makes the player's failover believe it succeeded. The only
   trustworthy statement of what exists is the list taifood publishes, so a taifood address that
   names an id that list does not carry is never offered: an honest 'no link upstream' beats a chip
   that looks connected and shows nothing. */
function taifoodPublishesId(url, catalogue: Record<string, TaifoodChannel[]>): boolean {
  const num = (String(url).match(/-(\d{4,7})(?:_\d+p)?$/) || [])[1];
  if (!num) return true;                 // the path form (/embed/f1/2026/<event>/<session>) carries no id
  return Object.values(catalogue || {}).some((rows) => (rows || []).some((row) => (String(row.uri).match(/-(\d{4,7})(?:_\d+p)?$/) || [])[1] === num));
}

function taifoodUsable(url: string, source: StreamSource): boolean {
  if (/540p/i.test(url)) return false;
  if (!/taifood-blog\.asia\/embed\//.test(url)) return true;
  if (!cataloguesReady) return true;     // before the list answers, judge nothing
  const list = catalogues.taifood || {};
  // The PPV chip's own address comes from the PPV feed, not from the substream channel list.
  if (source.id === 'ppv' || source.id === 'ppv-stripped' || (source.managedAuto && source.autoProvider === 'ppv')) return true;
  return taifoodPublishesId(url, list);
}

/* How well a taifood row fits a chip: 0 = the language the chip is for, 1 = an untagged row (the
   broadcaster's main feed — usable, but never preferred), -1 = another language, never offered.
   A chip names its language in taifood's own vocabulary ('italian', 'german', …) so no mapping
   table can drift; an English chip has no such name and matches on 'english'. */
function taifoodLangRank(rowLang: string | undefined, chip: StreamSource): number {
  const row = String(rowLang || '').toLowerCase();
  const wanted = String(chip.tfLang || (chip.lang === 'other' ? '' : 'english')).toLowerCase();
  if (!row) return 1;
  return row === wanted ? 0 : -1;
}

/* ═══ Link pools ═══
   A source is a POOL of links, not one address. Every entry carries the qualities it can serve so
   the player can stay at 720p or better; anything below 720p is never offered.
   addressing: 'fixed' = a stamped URL or a taifood id, 'dynamic' = a token minted per request
   (ehgembxe), never stored. */
type Addressing = 'fixed' | 'dynamic';

interface StreamLink {
  url?: string;
  taid?: number;
  ppv?: boolean;
  mark?: string;                // taifood quality suffix, e.g. 'SD1080pHD'
  provider: string;
  label?: string;               // only where it differs from the provider name
  addressing?: Addressing;      // defaults to 'fixed' (a stamped URL or a taifood id)
  quality?: number;             // omitted/ad 0 = unknown or adaptive, else vertical pixels
  rp?: ReferrerPolicy;
}

interface StreamSource {
  id: string;
  label: string;
  links: StreamLink[];
  rp?: ReferrerPolicy;
  embdlol?: string;             // catalogue channel name, when the pool is looked up
  gated?: boolean;              // the 4K chip: resolved server-side, plays through the nudge
  lang?: 'en' | 'other';        // which tab the chip belongs to
  special?: 'onboard' | 'data' | 'feed'; // drawn apart from the broadcaster chips
  stripped?: boolean;           // marks the user-facing Stripped badge
  sandboxDirect?: boolean;      // direct StreamFree iframe; never a Render relay
  weelo?: string;               // weelo stream id, when the pool is looked up there
  weellzUrls?: string[];        // live channel URLs synced from weellz.live (primary + backups)
  weellzPending?: boolean;      // true only while weellz.live marks the channel link pending
  taifood?: string;             // chip key in taifood's per-race list ('apple', 'sky', …)
  tfLang?: string;              // taifood's own name for the commentary language, e.g. 'italian'
  /* Race Control's own view of the chip: the shipped name and pool, and the live state. */
  base?: { label: string; links: StreamLink[] };
  hidden?: boolean;
  sdUrl?: string; quality?: 'SD';
  managedAuto?: boolean; autoProvider?: string; autoTag?: string; controlKey?: string; eventSession?: string; eventStart?: number; alwaysLive?: boolean;
  custom?: boolean;             // Race Control pasted an address: play it as given, never judge it
}

/* Minimum vertical resolution we will ever put on screen. */
const MIN_QUALITY = 720;

const EMBDLOL_EMBED = 'https://realembeds.xyz/embed/';
const EMBDLOL_LEGACY_EMBED = 'https://embdlol.st/embed/';

/* ═══ Provider catalogues ═══
   embdlol ids rotate and cdnlivetv publishes status, so both come from the lazy catalogue chunk. */
let catalogues: Catalogues = { embdlol: {}, cdnlive: {}, mirrors: {}, weelo: {}, taifood: {}, weeloEvents: {}, ppv: '', ppvSessions: {} };
/* Until the catalogue has answered once, an EMB chip has NO pool. Treating "not loaded yet" as
   "nothing upstream" is what made every EMB chip look dead on a cold click. */
let cataloguesReady = false;
/* Catalogues load on entry or an explicit source action, not on a recurring timer. */

async function loadCatalogues(): Promise<void> {
  const { loadCatalogues: load } = await import('./features/catalogues');
  catalogues = await load({ fetchWithTimeout, backend: STREAM_API });
  cataloguesReady = true;
  syncEmbSkySd();
  if (!autoStreamsActive) syncWeeloSourcesFromFeed();
}

async function ensureEmbOnly(): Promise<void> {
  const { ensureEmbCatalogue } = await import('./features/catalogues');
  catalogues = await ensureEmbCatalogue({ fetchWithTimeout, backend: STREAM_API });
  syncEmbSkySd();
}

/* Sky's SD channel (F1-SkyGBSD) is the HD chip's second quality, not a chip of its own: once the
   catalogue has named both, the chip grows the same HD / SD switch the automatic row uses. Only
   the direct player gets it — the stripped relay plays the HD feed — and never a chip Race
   Control has pointed at a pasted address. */
function syncEmbSkySd(): void {
  const sdId = catalogues.embdlol.skysd || '';
  const paired = /^[A-Za-z0-9_-]{1,100}$/.test(sdId) && Boolean(catalogues.embdlol.sky)
    && catalogues.embdlol.sky === catalogues.embdlol.fullhd1;
  for (const source of sources) {
    if (source.embdlol === 'fullhd1' && !source.managedAuto && !source.stripped && !source.custom) {
      source.sdUrl = paired ? EMBDLOL_EMBED + sdId : undefined;
    }
  }
}

function cdnLivePlayer(name: string): string {
  return `https://cdnlivetv.tv/api/v1/channels/player/?name=${encodeURIComponent(name)}&code=&user=cdnlivetv&plan=free`;
}

/* strmfree publishes the live mirrors of a channel at /api/v1/sources/<key>. They join the pool,
   so a mirror it starts publishing today plays without a redeploy. Under 720p is dropped. */
function mirrorLinks(key: string, quality: number): StreamLink[] {
  return (catalogues.mirrors[key] || []).filter((mirror) => mirror.quality === quality).map((mirror) => ({ provider: 'strmfree', quality, url: mirror.url }));
}

/* What plays on load and on "jump to live"; if Race Control disables it, the first enabled source. */
const DEFAULT_SOURCE_ID = "sky-strmfree";

/* The embdlol feeds we draw a chip for; labels and languages are keyed below.
   The order here is the row's order: Sky first, then the rest.
   EMB now publishes fixed channel names — F1SkyF1HD, F1-SkyGBSD, F1SkyNZ, F1-FOX506, F1-ATVP,
   F1-DEU, F1-ITA, F1-ESP — so the first four chips are keyed to those (fullhd1 is Sky's HD slot
   and fullhd3 its Apple TV slot, as before). Sky's SD channel is not a chip of its own: it is the
   HD chip's second quality, drawn as an HD / SD switch (see syncEmbSkySd). The older names still
   resolve through the same keys where they name the same feed; a feed EMB does not list is drawn
   dimmed, never dropped. */
const EMB_FEEDS = 'fullhd1,skynz,fox506,fullhd3,dazn,skyit,skyeventit,skyeventit2,skyde,world,german,spanish,italian'.split(',');
/* A feed may only fall back to another feed of its own language, never to English Sky. */
const EMB_LANG: Record<string, string> = { dazn: 'es', spanish: 'es', skyit: 'it', skyeventit: 'it', skyeventit2: 'it', italian: 'it', skyde: 'de', german: 'de' };

const EMB_LABELS: Record<string, string> = { skynz: 'F1 · Sky NZ', fox506: 'F1 · Fox Sports 506', skyit: 'Sky Italia', skyeventit: 'Sky Event IT', skyeventit2: 'Sky Event IT 2', skyde: 'Sky DE' };


/* ═══ Tabs ═══
   English is what a visitor lands on: the Sky feeds, the English-speaking broadcasters and the
   specials. Other is everything whose commentary is not English, plus the unlabelled mirrors that
   have no language to promise. All shows the row exactly as it was before the tabs existed. */
let sourceTab = 'en';

const SPECIAL_SOURCES: StreamSource[] = SPECIALS.map(([label, weelo, special, lang, id]): StreamSource => ({
  id,
  label,
  lang,
  special,
  weelo,
  links: [],
}));

const STRIPPED_SPECIAL_SOURCES: StreamSource[] = SPECIALS.map(([label, weelo, special, lang, id]): StreamSource => ({
  id: id.replace(/^weelo-/, 'weelo-stripped-'),
  label,
  lang,
  special,
  stripped: true,
  weelo,
  links: [],
}));

function ppvStrippedEmbedUrl(slug: string, host = 'taifood-blog.asia', apiBase = STREAM_API): string {
  const cleanSlug = String(slug || '').trim().replace(/^\/+|\/+$/g, '');
  if (!cleanSlug || /540p/i.test(cleanSlug) || !/^[A-Za-z0-9/_-]{3,160}$/.test(cleanSlug)) return '';
  const base = String(apiBase || '').replace(/\/+$/, '');
  const cleanHost = String(host || '').trim().toLowerCase().replace(/^www\./, '');
  const hostQuery = cleanHost && cleanHost !== 'taifood-blog.asia' ? `&host=${encodeURIComponent(cleanHost)}` : '';
  return `${base}/api/stream/ppv-embed?slug=${encodeURIComponent(cleanSlug)}${hostQuery}`;
}

function toStrippedPpvEmbedUrl(rawUrl: string, apiBase = STREAM_API): string {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol !== 'https:') return '';
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const match = parsed.pathname.match(/^\/embed\/([A-Za-z0-9/_-]{3,160})\/?$/);
    if (!match || /540p/i.test(match[1])) return '';
    return ppvStrippedEmbedUrl(match[1], host, apiBase);
  } catch {
    return '';
  }
}

/* ═══ The source list ═══
   Every link here was verified by probe: strmfree/streamfree pages answer 200 with a live player
   shell, cdnlivetv reports channel status, taifood ids come from the live manifests. Anything
   below 720p (taifood's _540p tier, embdlol's 720p German channel) is deliberately absent. */
const sources: StreamSource[] = [
  /* The StreamFree Sky player is a direct provider iframe without sandboxing.
     It never uses Render. */
  { id: "sky-strmfree", label: "Sky Sports F1 (StreamFree)", sandboxDirect: true, links: [
      { provider: 'strmfree', quality: 1080, url: 'https://strmfree.st/embed/racing/skyf11080p' },
      { provider: 'strmfree', quality: 1080, url: 'https://streamfree.top/embed/racing/skyf11080p' }
  ]},
  { id: "sky-strmfree-stripped", label: "Sky Sports F1 (StreamFree)", stripped: true, sandboxDirect: true, links: [
      { provider: 'strmfree', quality: 1080, url: 'https://strmfree.st/embed/racing/skyf11080p' },
      { provider: 'strmfree', quality: 1080, url: 'https://streamfree.top/embed/racing/skyf11080p' }
  ]},
  /* embdlol channels. Their ids rotate, so the address is resolved from the catalogue at play
     time and the pool is replaced with every F1 channel it lists (see linkPool). */
  /* embdlol feeds: a chip names the FEED; the catalogue says which channel carries it today. */
  ...EMB_FEEDS.map((embdlol) => ({ id: `emb-${embdlol}`, label: `${EMB_LABELS[embdlol] || embdlol.toUpperCase()} (EMB)`, embdlol, lang: (EMB_LANG[embdlol] ? 'other' : 'en') as StreamSource['lang'], links: [] })),
  { id: "emb-uhd", label: "F1 UHD 4K", gated: true, links: [] },
  /* Stripped (ad-free) counterparts of every EMB feed, relayed via /api/stream/embdlol-embed. */
  ...EMB_FEEDS.map((embdlol) => ({ id: `emb-stripped-${embdlol}`, label: `${EMB_LABELS[embdlol] || embdlol.toUpperCase()} (EMB)`, embdlol, stripped: true, lang: (EMB_LANG[embdlol] ? 'other' : 'en') as StreamSource['lang'], links: [] })),
  { id: "emb-stripped-uhd", label: "F1 UHD 4K", gated: true, stripped: true, links: [] },

  /* Works, but serves heavy advertising, so it sits below the EMB feeds. */
  { id: "sky-f1-uk", label: "Sky Sports F1 UK", rp: "unsafe-url", links: [
      /* The channel name is both the label and the address, so it is written once. */
      ...['Sky Sports F1 FHD UK', 'DAZN F1 FHD', 'Viaplay Sports 1 FHD UK', 'Viaplay Sports 2 FHD UK']
        .map((label) => ({ provider: 'cdnlivetv', label, quality: 1080, url: cdnLivePlayer(label) }))
  ]},

  /* ehgembxe mints a JWT per request via 302 → /play/<jwt>; the frontend asks our server for it.
     The token has a short life, so the link is re-resolved before every attempt. */
  { id: "ehgembxe", label: "Sky Sports F1 HD (EHG)", rp: "origin", links: [
      { provider: 'ehgembxe', label: 'dynamic', addressing: 'dynamic', quality: 1080, url: 'ehgembxe/f596f98r-7758' },
      { provider: 'ehgembxe', label: 'dynamic', addressing: 'dynamic', quality: 1080, url: 'ehgembxe/f596f98r-4089' },
      { provider: 'ehgembxe', label: 'dynamic', addressing: 'dynamic', quality: 1080, url: 'ehgembxe/f596f98r-5690' }
  ]},

  /* Onboards and the data channel: the specials block, right after the broadcast feeds. */
  ...SPECIAL_SOURCES,
  ...STRIPPED_SPECIAL_SOURCES,

  /* PPV streams built from https://api.ppv.st/api/streams (main HD feed + non-540p substreams).
     Fallback ids rotate per session, so the live PPV catalogue leads the pool and decides what exists;
     every 540p / SD variant is excluded. */
  { id: "ppv", label: "Sky Sports (PPV)", rp: "unsafe-url", links: [
      { provider: 'ppv', quality: 1080, ppv: true }
  ]},
  { id: "appletv", label: "AppleTV (PPV)", taifood: "apple", rp: "unsafe-url", links: [
      { provider: 'ppv', quality: 1080, taid: 31865 },
      { provider: 'ppv', quality: 1080, taid: 31854 }
  ]},
  { id: "dazn", tfLang: "spanish", label: "DAZN (PPV)", taifood: "dazn", lang: "other", rp: "unsafe-url", links: [
      { provider: 'ppv', quality: 1080, taid: 31867 },
      { provider: 'ppv', quality: 1080, taid: 31856 }
  ]},
  { id: "viaplay", tfLang: "dutch", label: "Viaplay (PPV)", taifood: "viaplay", lang: "other", rp: "unsafe-url", links: [
      { provider: 'ppv', quality: 1080, taid: 31871 },
      { provider: 'ppv', quality: 1080, taid: 31860 }
  ]},
  { id: "sky-italia", tfLang: "italian", label: "Sky Sport Italia (PPV)", taifood: "sky", lang: "other", rp: "unsafe-url", links: [
      { provider: 'ppv', quality: 1080, taid: 31869 },
      { provider: 'ppv', quality: 1080, taid: 31858 }
  ]},
  { id: "sky-de", tfLang: "german", label: "Sky Sport F1 DE (PPV)", taifood: "sky", lang: "other", rp: "unsafe-url", links: [
      { provider: 'ppv', quality: 1080, taid: 31868 },
      { provider: 'ppv', quality: 1080, taid: 31857 }
  ]},
  { id: "v-sport", tfLang: "swedish", label: "V Sport Motor SE (PPV)", taifood: "v", lang: "other", rp: "unsafe-url", links: [
      { provider: 'ppv', quality: 1080, taid: 31870 },
      { provider: 'ppv', quality: 1080, taid: 31859 }
  ]},
  /* Polish (Eleven) and Czech (Nova) PPV substreams. */
  { id: "eleven", tfLang: "polish", label: "Eleven Sports PL (PPV)", taifood: "eleven", lang: "other", rp: "unsafe-url", links: [
      { provider: 'ppv', quality: 1080, taid: 31873 },
      { provider: 'ppv', quality: 1080, taid: 31862 }
  ]},
  { id: "nova", tfLang: "czech", label: "Nova Sport CZ (PPV)", taifood: "nova", lang: "other", rp: "unsafe-url", links: [
      { provider: 'ppv', quality: 1080, taid: 31872 },
      { provider: 'ppv', quality: 1080, taid: 31861 }
  ]},

  /* Stripped (ad-free) counterparts of every PPV feed, relayed via /api/stream/ppv-embed with
     client-side 1080p segment fetching direct from tiktokcdn.com and edge-cached playlists. */
  { id: "ppv-stripped", label: "Sky Sports (PPV)", stripped: true, links: [
      { provider: 'ppv-stripped', quality: 1080, ppv: true }
  ]},
  { id: "appletv-stripped", label: "AppleTV (PPV)", taifood: "apple", stripped: true, links: [
      { provider: 'ppv-stripped', quality: 1080, taid: 31865 },
      { provider: 'ppv-stripped', quality: 1080, taid: 31854 }
  ]},
  { id: "dazn-stripped", tfLang: "spanish", label: "DAZN (PPV)", taifood: "dazn", lang: "other", stripped: true, links: [
      { provider: 'ppv-stripped', quality: 1080, taid: 31867 },
      { provider: 'ppv-stripped', quality: 1080, taid: 31856 }
  ]},
  { id: "viaplay-stripped", tfLang: "dutch", label: "Viaplay (PPV)", taifood: "viaplay", lang: "other", stripped: true, links: [
      { provider: 'ppv-stripped', quality: 1080, taid: 31871 },
      { provider: 'ppv-stripped', quality: 1080, taid: 31860 }
  ]},
  { id: "sky-italia-stripped", tfLang: "italian", label: "Sky Sport Italia (PPV)", taifood: "sky", lang: "other", stripped: true, links: [
      { provider: 'ppv-stripped', quality: 1080, taid: 31869 },
      { provider: 'ppv-stripped', quality: 1080, taid: 31858 }
  ]},
  { id: "sky-de-stripped", tfLang: "german", label: "Sky Sport F1 DE (PPV)", taifood: "sky", lang: "other", stripped: true, links: [
      { provider: 'ppv-stripped', quality: 1080, taid: 31868 },
      { provider: 'ppv-stripped', quality: 1080, taid: 31857 }
  ]},
  { id: "v-sport-stripped", tfLang: "swedish", label: "V Sport Motor SE (PPV)", taifood: "v", lang: "other", stripped: true, links: [
      { provider: 'ppv-stripped', quality: 1080, taid: 31870 },
      { provider: 'ppv-stripped', quality: 1080, taid: 31859 }
  ]},
  { id: "eleven-stripped", tfLang: "polish", label: "Eleven Sports PL (PPV)", taifood: "eleven", lang: "other", stripped: true, links: [
      { provider: 'ppv-stripped', quality: 1080, taid: 31873 },
      { provider: 'ppv-stripped', quality: 1080, taid: 31862 }
  ]},
  { id: "nova-stripped", tfLang: "czech", label: "Nova Sport CZ (PPV)", taifood: "nova", lang: "other", stripped: true, links: [
      { provider: 'ppv-stripped', quality: 1080, taid: 31872 },
      { provider: 'ppv-stripped', quality: 1080, taid: 31861 }
  ]},

  /* WikiSport supplies discovery only; each chip opens the provider iframe directly. */
  ...[1, 2, 3, 4, 5].map((number) => ({
    id: number === 1 ? 'wikisport' : `wikisport-${number}`,
    label: `WikiSport · Stream ${number}`,
    links: [{ provider: 'wikisport', addressing: 'dynamic' as const, url: `wikisport/${number}` }],
  })),

  { id: "westream", label: "WeStream F1", links: [
      { provider: 'westream', url: "https://westreamf1.com/westreamf1.php" }
  ]}
];

let multiViewerControl: any = null;
let autoStreamsActive = false;
let disabledAutoKeys = new Set<string>();
let relaysDisabled = false;
let sourceConfigKnown = false;
let disabledSourceIds = new Set<string>();
let autoWindowState: 'unknown' | 'active' | 'closed' | 'unavailable' = 'unknown';
let autoWindowStart: number | null = null;
/* A backend that names the focus session has already filtered its list to that session. */
let autoFocusKnown = false;
const mobileStreamfree = isMobileDevice(navigator.userAgent, navigator.platform, navigator.maxTouchPoints);
const sourceEnabled = (s) => sourceConfigKnown && Boolean(s) && !disabledSourceIds.has(s.id) && showStreamfreeSource(s, mobileStreamfree) && !(s.managedAuto && !!s.controlKey && disabledAutoKeys.has(s.controlKey)) && !(s.sandboxDirect && disabledSourceIds.has(s.id.replace(/-sandbox$/, ''))) && !(relaysDisabled && ((s.stripped && !s.sandboxDirect && s.id !== 'sky-strmfree') || s.links?.some(link => link.provider === 'custom' && isStreamRelayUrl(link.url)))) && (autoStreamsActive ? Boolean(s.managedAuto) && (autoFocusKnown || ((s.autoProvider !== 'ppv' || s.alwaysLive || autoPpvMatchesSession(s.eventSession || s.label, s.links?.[0]?.url, currentSession?.slug)) && (s.autoProvider !== 'bintv' || !s.eventSession || autoPpvMatchesSession(s.eventSession, '', currentSession?.slug)) && (s.autoProvider !== 'weelo' || autoRacingLapMatchesSession(s.eventSession, s.eventStart, currentSession?.slug, currentSession?.ts)))) : !s.managedAuto && !s.hidden);

/* ═══ Session key ═══
   Every source URL is derived from the live event + session, and the key is stamped onto feeds
   that cannot carry a session in their path. That way a browser can never reuse the previous
   session's player document, and a stale address is visible rather than silent. */
function sessionKey(event = currentEvent, session = currentSession): string {
  return `${SITE_SEASON}-${event?.slug || 'none'}-${session?.slug || 'none'}`;
}

/* Fixed-channel feeds ignore the key upstream, but a distinct address per session stops the
   iframe and any service worker from serving a cached document from the last session. */
function stampSession(url: string, key = sessionKey()): string {
  if (!url) return '';
  if (isStrippedEmbed(url)) return url;
  const hashIndex = url.indexOf('#');
  const hash = hashIndex >= 0 ? url.slice(hashIndex) : '';
  const base = hashIndex >= 0 ? url.slice(0, hashIndex) : url;
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}s=${encodeURIComponent(key)}${hash}`;
}

/* The main source, unless Race Control has switched it off - then the first enabled one. */
function preferredSourceIndex() {
  // In Auto-Streams mode built-ins are hidden; prefer the sandboxed Sky F1
  // entry if discovered, without overriding an already-selected usable feed.
  const automaticSky = sources.findIndex(s => s.managedAuto && s.autoProvider === 'strmfree' && s.sandboxDirect && !s.stripped && isDirectStreamfreeSkyUrl(s.links?.[0]?.url) && sourceEnabled(s));
  if (automaticSky >= 0) return automaticSky;
  const main = sources.findIndex((s) => s.id === DEFAULT_SOURCE_ID);
  if (main >= 0 && sourceEnabled(sources[main])) return main;
  return Math.max(0, sources.findIndex(sourceEnabled));
}

function normalizeCurrentSource() {
  if (currentSource >= 0 && currentSource < sources.length && sourceEnabled(sources[currentSource])) return;
  currentSource = preferredSourceIndex();
}

const eventSelect = $("eventSelect");
const sessionSelect = $("sessionSelect");
const linksEl = $("links");
let sourceJellyModule: Promise<typeof import('./features/source-jelly')> | undefined;
function bounceSelectedSource(restoreFocus = false): void {
  const selected = linksEl?.querySelector<HTMLButtonElement>('button.chip.active') || null;
  if (!selected) return;
  if (restoreFocus) selected.focus({ preventScroll: true });
  void (sourceJellyModule ??= import('./features/source-jelly')).then(module => module.animateSourceJelly(selected)).catch(() => {});
}
const playerEl = $("player");
/* The frame belongs inside the stage: appended to the card it rendered at the browser's default
   300x150 in the corner (the "very small window"). All mounting goes through this one element. */
const stageBox = playerEl?.querySelector(".wplayer-stage");
const loaderEl = $("loader");
const noStreamEl = $("noStream");
const badgeEl = $("badge");
const nsActionsEl = $("nsActions");
const nsStayBtn = $("nsStayBtn");
const noStreamTitleEl = $("noStreamTitle");
const noStreamTextEl = $("noStreamText");
const clockEl = $("clock");
const countdownEl = $("countdown");
const newsFeedEl = $("newsFeed");
const newsStatusEl = $("newsStatus");

const _def = pickDefault();
let currentEvent = _def.event;
let currentSession = _def.session;
/* One fresh mint per dynamic path per load, so an expired token cannot loop. */
const freshMints = new Set<string>();

let currentSource = sources.findIndex((s) => s.id === DEFAULT_SOURCE_ID);
/* Which chip's own feed is on screen (-1 while none is), and whether an automatic fallback
   has moved the selection since the visitor's last click. */
let playingSource = -1;
let fallbackMovedSelection = false;
let activeView = 'home';
let playerLoadToken = 0;
let sessionWindowBlocked = false;

/* Resolve a link to an absolute address for the current session, or '' when it cannot be served.
   This is the single place a source's address is decided. */
function resolveLink(link: StreamLink, key = sessionKey()): string {
  if (link.quality && link.quality < MIN_QUALITY) return '';
  if (link.taid) return taidCandidates(link.taid)[0];
  if (link.ppv) return `https://taifood-blog.asia/embed/f1/${SITE_SEASON}/${currentEvent.slug}/${currentSession.slug}`;
  /* A link Race Control typed is opened exactly as written: no session stamp on someone else's URL. */
  return link.url ? (link.provider === 'custom' ? link.url : stampSession(link.url, key)) : '';
}

/* Race Control pastes whatever the provider shows ("embdlol.st/?q=f1", no scheme and all). */
function customLink(raw: string): string {
  const u = raw.trim();
  return u ? (/^https?:\/\//i.test(u) ? u : 'https://' + u.replace(/^\/+/, '')) : '';
}

/* A pasted link plays as given: no 4K prompt, no waiting on a catalogue. */
const isCustom = (i = currentSource) => sources[i]?.links[0]?.provider === 'custom';

function weeloStrippedEmbedUrl(streamId: string, apiBase = STREAM_API): string {
  const base = String(apiBase || '').replace(/\/+$/, '');
  return `${base}/api/stream/weellz-embed?stream=${encodeURIComponent(streamId)}`;
}

function embdlolStrippedEmbedUrl(rawUrlOrId: string, apiBase = STREAM_API): string {
  const clean = String(rawUrlOrId || '').trim();
  if (!clean) return '';
  const match = clean.match(/\/embed\/([A-Za-z0-9_-]{4,80})(?:[/?#]|$)/i);
  const id = match ? match[1] : clean;
  if (!/^[A-Za-z0-9_-]{4,80}$/.test(id)) return '';
  const base = String(apiBase || '').replace(/\/+$/, '');
  return `${base}/api/stream/embdlol-embed?id=${encodeURIComponent(id)}`;
}

function toStrippedWeeloUrls(urls: string[], fallbackStream?: string): string[] {
  const out: string[] = [];
  const pushStream = (sid: string) => {
    const clean = sid.trim();
    if (!clean) return;
    const next = weeloStrippedEmbedUrl(clean);
    if (!out.includes(next)) out.push(next);
  };
  for (const raw of urls) {
    try {
      const parsed = new URL(raw, 'https://weellz.live');
      const sid = parsed.searchParams.get('stream') || '';
      if (sid) pushStream(sid);
    } catch (_) {}
  }
  if (!out.length && fallbackStream) pushStream(fallbackStream);
  return out;
}

function weeloSourceUrls(source: StreamSource): string[] {
  if (source.stripped) {
    if (source.weellzPending && (!source.weellzUrls || !source.weellzUrls.length)) return [];
    return toStrippedWeeloUrls(source.weellzUrls || [], source.weelo);
  }
  if (source.weellzUrls && source.weellzUrls.length) return source.weellzUrls;
  if (source.weelo) return [`https://weellz.live/beta?stream=${source.weelo}`];
  return [];
}

function weeloPillSignature(): string {
  return sources
    .filter((s) => s.special)
    .map((s) => `${s.id}|${s.label}|${s.stripped ? 1 : 0}|${s.hidden ? 1 : 0}|${specialDown(s) ? 1 : 0}|${s.weellzPending ? 1 : 0}`)
    .join(';');
}

/* Apply the latest links fetched from weellz.live onto the Weelo sources (regular + stripped) in memory.
   Preserves Race Control ids ('weelo-skyweelo', 'weelo-stripped-skyweelo', …) and custom overrides,
   and never touches #player directly. Returns true when visible pill state changed. */
function syncWeeloSourcesFromFeed(): boolean {
  const feed = catalogues.weellz;
  if (!feed) return false;
  const before = weeloPillSignature();

  const applyWeeloEntry = (target: StreamSource | undefined, entry: { stream?: string; urls?: string[]; pending?: boolean; label?: string }, updateLabel = false) => {
    if (!target || !entry) return;
    if (updateLabel && entry.label) {
      const hasCustomLabel = Boolean(target.base && target.label !== target.base.label);
      if (!hasCustomLabel) {
        target.label = entry.label;
        if (target.base) target.base.label = entry.label;
      }
    }
    if (entry.stream) target.weelo = entry.stream;
    if (Array.isArray(entry.urls) && entry.urls.length) {
      target.weellzUrls = entry.urls.slice();
      target.weellzPending = false;
    } else if (entry.pending) {
      target.weellzPending = true;
    }
  };

  const slotToSourceId: Record<string, string> = {
    skyweelo: 'weelo-skyweelo',
    intl: 'weelo-intl',
    f1tvworld: 'weelo-f1tvworld',
    shows: 'weelo-shows',
    drivers: 'weelo-drivers',
    data: 'weelo-data',
  };

  for (const [slot, sourceId] of Object.entries(slotToSourceId)) {
    const entry = (feed.slots as Record<string, any>)[slot];
    if (!entry) continue;
    applyWeeloEntry(sources.find((s) => s.id === sourceId), entry);
    applyWeeloEntry(sources.find((s) => s.id === sourceId.replace(/^weelo-/, 'weelo-stripped-')), entry);
  }

  /* Match weellz.live driver onboards onto the onboard chips (supporting rotated drivers). */
  const onboardTargets: { id: string; pattern: RegExp }[] = [
    { id: 'weelo-kimi', pattern: /\b(kimi|antonelli)\b/i },
    { id: 'weelo-charles', pattern: /\b(charles|leclerc)\b/i },
    { id: 'weelo-max', pattern: /\b(max|verstappen)\b/i },
  ];
  const remainingOnboards = Array.isArray(feed.onboards) ? feed.onboards.slice() : [];
  const unmatchedIds: string[] = [];

  for (const { id, pattern } of onboardTargets) {
    const target = sources.find((s) => s.id === id);
    if (!target) continue;
    const idx = remainingOnboards.findIndex((o) => pattern.test(o.label));
    if (idx >= 0) {
      const [entry] = remainingOnboards.splice(idx, 1);
      applyWeeloEntry(target, entry);
      applyWeeloEntry(sources.find((s) => s.id === id.replace(/^weelo-/, 'weelo-stripped-')), entry);
    } else {
      unmatchedIds.push(id);
    }
  }

  for (const id of unmatchedIds) {
    const entry = remainingOnboards.shift();
    if (!entry) break;
    applyWeeloEntry(sources.find((s) => s.id === id), entry, true);
    applyWeeloEntry(sources.find((s) => s.id === id.replace(/^weelo-/, 'weelo-stripped-')), entry, true);
  }

  for (const extra of remainingOnboards) {
    if (!extra.label || (!extra.stream && !extra.urls.length)) continue;
    const slug = extra.label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!slug) continue;
    const id = `weelo-onboard-${slug}`;
    let target = sources.find((s) => s.id === id);
    if (!target) {
      target = {
        id,
        label: extra.label,
        lang: 'en',
        special: 'onboard',
        weelo: extra.stream || undefined,
        weellzUrls: extra.urls.slice(),
        weellzPending: Boolean(extra.pending && !extra.urls.length),
        links: [],
      };
      const firstStrippedIdx = sources.findIndex((s) => s.special && s.stripped);
      if (firstStrippedIdx >= 0) sources.splice(firstStrippedIdx, 0, target);
      else sources.push(target);
    } else {
      applyWeeloEntry(target, extra);
    }

    const strippedId = `weelo-stripped-onboard-${slug}`;
    let strippedTarget = sources.find((s) => s.id === strippedId);
    if (!strippedTarget) {
      strippedTarget = {
        id: strippedId,
        label: extra.label,
        lang: 'en',
        special: 'onboard',
        stripped: true,
        weelo: extra.stream || undefined,
        weellzUrls: extra.urls.slice(),
        weellzPending: Boolean(extra.pending && !extra.urls.length),
        links: [],
      };
      let lastStrippedIdx = -1;
      for (let i = 0; i < sources.length; i++) {
        if (sources[i].special && sources[i].stripped) lastStrippedIdx = i;
      }
      if (lastStrippedIdx >= 0) sources.splice(lastStrippedIdx + 1, 0, strippedTarget);
      else sources.push(strippedTarget);
    } else {
      applyWeeloEntry(strippedTarget, extra);
    }
  }

  return weeloPillSignature() !== before;
}

const selectedQuality = new Map<string, 'HD' | 'SD'>();

function linkPool(index: number): string[] {
  const source = sources[index];
  if (!source || !sourceEnabled(source)) return [];
  if (source.sdUrl && selectedQuality.get(source.id) === 'SD') return /^https:\/\/realembeds\.xyz\/embed\/[A-Za-z0-9_-]{1,100}$/.test(source.sdUrl) ? [source.sdUrl, source.sdUrl.replace('https://realembeds.xyz/', 'https://embdlol.st/')] : [source.sdUrl];
  /* A pasted link is the feed; the catalogue below must not overwrite it. */
  const custom = source.links[0]?.provider === 'custom';
  source.custom = custom;
  const pasted = source.links.find((l) => l.provider === 'custom' && l.url);
  if (pasted) {
    // RacingLap's published backups are additional direct players for this same feed.
    if (source.managedAuto && ['weelo','embdlol'].includes(source.autoProvider || '')) return source.links.map(link => customLink(link.url || '')).filter(Boolean);
    const url = customLink(pasted.url!);
    return url ? [url] : [];
  }
  if (source.gated) {
    const rawUrl = resolveLink({ provider: 'embdlol', quality: 0, url: fourKUrl });
    const url = source.stripped ? embdlolStrippedEmbedUrl(rawUrl) : rawUrl;
    return url ? [url] : [];
  }
  const key = sessionKey();
  let links = source.links.slice();

  // Use only validated direct 1080p provider URLs for the Sky player.
  if (source.id === 'sky-strmfree' || source.id === 'sky-strmfree-stripped') {
    const direct = mirrorLinks('skyf1', 1080).filter(mirror => isDirectStreamfreeSkyUrl(mirror.url) && /\/skyf11080p\/?$/i.test(new URL(mirror.url).pathname));
    links = [...direct, ...links.filter(link => !direct.some(mirror => mirror.url === link.url))];
  }

  /* Weelo links are synced from weellz.live every 3 minutes (primary beta?stream=... plus any
     backup URLs like weellz.live/at?id=...). A custom link from Race Control (handled above) always wins. */
  if (source.weelo || source.weellzUrls?.length || source.weellzPending) {
    if (source.custom) return [];
    const urls = weeloSourceUrls(source);
    return urls.map((u) => stampSession(u, key));
  }

  if (source.embdlol) {
    /* embdlol publishes exactly the channels that exist right now, so the picker takes the id for
       THIS feed and matches nothing else. It used to take every feed sharing a language, which is
       why each English chip offered the same channel (whole block: the one English feed) and every
       Spanish/Italian/German chip offered nothing at all (no non-English feed is up). */
    /* Not loaded yet: leave the pool empty and say "waiting", never "unavailable". */
    const id = catalogues.embdlol[source.embdlol];
    if (!id && !cataloguesReady) return [];
    links = id
      ? [source.stripped
          ? { provider: 'embdlol-stripped', quality: 0, url: embdlolStrippedEmbedUrl(id) }
          : { provider: 'embdlol', quality: 0, url: EMBDLOL_EMBED + id }, ...(!source.stripped ? [{provider:'embdlol', quality:0, url:EMBDLOL_LEGACY_EMBED + id}] : [])]
      : [];
  }

  /* Best-known link first: a catalogue saying "online" beats a probe saying "live", and anything
     reported offline sinks to the end. Ordering only — no link is ever dropped for being dead. */
  links = links.slice().sort((a, b) => linkRank(a) - linkRank(b));

  const dynamic = links.filter((link) => link.addressing === 'dynamic');

  /* A taifood chip leads with the address the provider publishes for THIS race (it changes every
     weekend), then falls back to our id candidates. Provider's own list wins, ours is the parachute.
     Addresses naming a different session are skipped: taifood leaves the previous session in its
     list marked 'online', and that address renders black rather than failing visibly. */
  /* taifood lists every language of a broadcaster under one first word ('sky' holds English,
     German and Italian), so a chip is matched on broadcaster AND language: Sky Italia must never be
     handed the German address. A missing language means 'the broadcaster's untagged feed', which is
     what the Apple TV row is. */
  const live = source.taifood
    ? (catalogues.taifood[source.taifood] || [])
        .map((c) => ({ uri: c.uri, rank: taifoodLangRank(c.lang, source) }))
        .filter((entry) => entry.rank >= 0 && !staleSession(entry.uri, currentSession?.slug))
        /* The right language first; an untagged row is the broadcaster's main feed and is only a
           parachute, so no Italian chip can start on English audio. */
        .sort((a, b) => a.rank - b.rank)
        .map((entry) => entry.uri)
    : [];
  /* The main Sky Sports (PPV) chip resolves the session-matched HD stream from api.ppv.st/api/streams. */
  const ppvSessionUri = catalogues.ppvSessions?.[canonicalSessionSlug(currentSession?.slug)] || catalogues.ppv;
  if ((source.id === 'ppv' || source.id === 'ppv-stripped') && ppvSessionUri) live.unshift(ppvSessionUri);
  const rawPool = links.filter((link) => link.addressing !== 'dynamic')
    .flatMap((link) => (link.taid ? taidCandidates(link.taid) : [resolveLink(link, key)]))
    .filter((url) => Boolean(url) && taifoodUsable(url, source));
  if (live.length) rawPool.unshift(...live);
  const isStrippedPpv = Boolean(source.stripped && (source.id === 'ppv-stripped' || source.taifood));
  const pool = isStrippedPpv
    ? rawPool.map((url) => stampSession(toStrippedPpvEmbedUrl(url), key)).filter(Boolean)
    : rawPool;
  /* A dynamic link is only usable once its token is in hand. These tokens lapse and the provider
     then shows a "Link expired" page, so a stale one is refreshed before its address is offered. */
  for (const link of dynamic) {
    const ready = cachedDynamicUrl(link.url || '');
    if (ready) pool.push(link.url?.startsWith('wikisport/') ? ready : stampSession(ready, key));
    // Resolve on selection or fallback, not when merely drawing or inspecting a source.
  }

  const good = lastGoodLink[source.id];
  return good && pool.includes(good) ? [good, ...pool.filter((url) => url !== good)] : pool;
}

/* Warm a dynamic provider's token so the chip plays on first click. */
function prefetchDynamicLinks(index: number) {
  void Promise.all(missingTokens(index).map((link) => resolveDynamicLink(link.url as string)));
}

/* The dynamic links of a chip whose token is not in hand yet. */
const missingTokens = (index: number) =>
  (sources[index]?.links || []).filter((link) => link.addressing === 'dynamic' && link.url && !cachedDynamicUrl(link.url));

/* Anything derived from the previous session is dropped here: the 4K address, resolved dynamic
   tokens and the per-source "last good link". A new session can repoint a provider completely. */
function resetSessionState() {
  fourKUrl = '';
  fourKRequest++;
  for (const key of Object.keys(lastGoodLink)) delete lastGoodLink[key];
}

/* The link that last worked for a source, so a reload does not begin by retrying a dead address.
   Cleared on session change: a new session can repoint the provider entirely. */
const lastGoodLink: Record<string, string> = {};

function rememberGoodLink(sourceId: string, url: string) {
  lastGoodLink[sourceId] = url;
}


/* ═══ Provider health ═══
   The server probes each provider (catalogue status where it exists, a real document fetch where
   it does not). This only reorders and annotates; it never removes a source, because a probe
   failing is not the same as a feed being dead. Loaded lazily so it stays out of startup JS. */
const healthState: ProviderHealthState = { providers: {}, dynamic: {} };

function healthDeps(): HealthDeps {
  return { backend: STREAM_API, state: healthState, onChange: () => renderButtons(), fetchWithTimeout };
}

async function loadProviderHealth() {
  const module = await import('./features/provider-health');
  await module.loadProviderHealth(healthDeps());
}

/* Best-known link first: a catalogue saying "online" beats a probe saying "live". An offline
   report sinks to the end; no link is ever dropped for being dead. */
function linkRank(link: StreamLink): number {
  const catalogue = catalogues.cdnlive[link.label];
  const probe = linkHealthStatus(link);
  return catalogue === 'online' || (!catalogue && probe === 'live') ? 0 : catalogue || probe ? 2 : 1;
}

function linkHealthStatus(link: StreamLink): string {
  if (link.provider === 'cdnlivetv') return healthState.providers[`cdnlivetv:${link.label}`]?.status || '';
  const direct = healthState.providers[link.label || link.provider];
  return direct?.status || healthState.providers[link.provider]?.status || '';
}

/* Kept for the callers that only need one address (the header label, the override path). */
const buildUrl = (i) => linkPool(i)[0] || '';

const EMB_CLEAN_NAMES: Record<string, string> = {
  fullhd1: 'F1 HD 1',
  fullhd3: 'F1 HD 2',
  skynz: 'F1 · Sky NZ',
  fox506: 'F1 · Fox Sports 506',
  world: 'World Feed',
  dazn: 'DAZN',
  spanish: 'Spanish',
  skyit: 'Sky Italia',
  skyeventit: 'Sky Event IT',
  skyeventit2: 'Sky Event IT 2',
  italian: 'Italian',
  skyde: 'Sky DE',
  german: 'German',
};

const SOURCE_LANG_SHORT: Record<string, string> = {
  spanish: 'ES', dutch: 'NL', italian: 'IT', german: 'DE', swedish: 'SE', polish: 'PL', czech: 'CZ',
  es: 'ES', it: 'IT', de: 'DE',
};

function describeSourcePill(s: StreamSource): { title: string; sub: string; badge: string } {
  let raw = (s.label || '').trim();
  const subs: string[] = [];

  raw = raw.replace(/\s*\(([^)]+)\)\s*$/g, (_m, inner: string) => {
    const clean = inner.trim();
    subs.push(clean.toLowerCase() === 'weelo' ? 'Weelo' : clean);
    return '';
  }).trim();

  if (s.embdlol && raw.toUpperCase() === s.embdlol.toUpperCase() && EMB_CLEAN_NAMES[s.embdlol]) {
    raw = EMB_CLEAN_NAMES[s.embdlol];
  }

  let badge = '';
  if (s.gated || /\b(4K|UHD)\b/i.test(raw)) {
    badge = '4K';
    raw = raw.replace(/\s*\b4K\b\s*/gi, ' ').trim();
  }

  const langCode = (s.embdlol && EMB_LANG[s.embdlol] && SOURCE_LANG_SHORT[EMB_LANG[s.embdlol]])
    || (s.tfLang && SOURCE_LANG_SHORT[s.tfLang]) || '';
  if (langCode) {
    const trailing = new RegExp(`\\s+${langCode}$`, 'i');
    if (trailing.test(raw) && raw.split(/\s+/).length > 2) raw = raw.replace(trailing, '').trim();
    if (!subs.includes(langCode)) subs.unshift(langCode);
  } else if (/\s+UK$/i.test(raw)) {
    raw = raw.replace(/\s+UK$/i, '').trim();
    subs.unshift('UK');
  }

  return { title: raw || s.label || '-', sub: subs.join(' · '), badge };
}

const watchStartFmt = new Intl.DateTimeFormat(undefined, {
  weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
});

function setTextIfChanged(el: HTMLElement | null, value: string): void {
  if (el && el.textContent !== value) el.textContent = value;
}

function overrideHost(): string {
  try { return new URL(String(streamOverride.url || '')).hostname.replace(/^www\./, ''); }
  catch { return ''; }
}

function overrideDisplayName(): string {
  const label = String(streamOverride.label || '').replace(/[\x00-\x1f<>]/g, '').trim().slice(0, 80);
  return label || overrideHost() || 'Custom stream override';
}

function overrideDisplayMeta(): string {
  const host = overrideHost();
  return host ? `${host} · Race Control override` : 'Race Control override';
}

function updateWatchSessionState() {
  const dot = $('watchSessionDot');
  const badge = $('watchSessionBadge');
  const timer = $('watchSessionCountdown');
  const standbyCountdown = document.getElementById('standbyCountdown');
  const title = $('watchSessionTitle');
  const meta = $('watchSessionMeta');
  if (!title || !currentEvent || !currentSession) return;

  // The five-hour playback allowance is not a session-duration indicator.
  const isLive = streamOverride.active || inScheduledSessionWindow(currentSession, Date.now());
  const overrideName = streamOverride.active ? overrideDisplayName() : '';
  setCounterContext(isLive ? {
    kind: 'live',
    key: streamOverride.active
      ? `override:${overrideName.toLowerCase().replace(/[^a-z0-9._:-]+/g, '-').replace(/^-+|-+$/g, '')}`.slice(0, 100)
      : `${SITE_SEASON}:${currentEvent.round}:${currentSession.ts}`,
    label: streamOverride.active
      ? overrideName
      : `${SITE_SEASON} ${currentEvent.name} · ${currentSession.name}`.replace(/[\x00-\x1f<>]/g, '').slice(0, 160)
  } : null);
  const now = Date.now();
  // Keep the playback selection untouched: only the display advances to the
  // next scheduled session after the current session's estimated end.
  const upcoming = currentSession.ts > now
    ? { event: currentEvent, session: currentSession }
    : getNextSession();
  const diff = upcoming ? upcoming.session.ts - now : 0;
  if (standbyCountdown) standbyCountdown.hidden = isLive || !upcoming || diff <= 0;

  if (isLive) {
    if (dot) dot.className = 'watch-session-dot is-live';
    setTextIfChanged(badge, streamOverride.active ? 'Live now · Override' : `Live now · ${roundLabel(currentEvent)}`);
    setTextIfChanged(timer, streamOverride.active ? 'Override' : 'On air');
    setTextIfChanged(title, streamOverride.active ? overrideName : `${currentEvent.name} · ${currentSession.name}`);
    setTextIfChanged(meta, streamOverride.active ? overrideDisplayMeta() : `${currentEvent.locality}, ${currentEvent.country}`);
    return;
  }

  if (upcoming && diff > 0) {
    const totalSec = Math.floor(diff / 1000);
    const d = Math.floor(totalSec / 86400);
    const h = Math.floor((totalSec % 86400) / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const pad = (v: number) => String(v).padStart(2, '0');
    if (dot) dot.className = 'watch-session-dot is-next';
    setTextIfChanged(badge, `Up next · ${roundLabel(upcoming.event)}`);
    setTextIfChanged(timer, `${d > 0 ? `${pad(d)}:` : ''}${pad(h)}:${pad(m)}:${pad(s)}`);
    setTextIfChanged(title, `${upcoming.event.name} · ${upcoming.session.name}`);
    setTextIfChanged(meta, `${upcoming.event.locality}, ${upcoming.event.country} · ${watchStartFmt.format(upcoming.session.ts)}`);
    return;
  }

  if (dot) dot.className = 'watch-session-dot';
  setTextIfChanged(badge, 'Season complete');
  setTextIfChanged(timer, String(SITE_SEASON));
  setTextIfChanged(title, `${currentEvent.name} · ${currentSession.name}`);
  setTextIfChanged(meta, `${currentEvent.locality}, ${currentEvent.country}`);
}

/* True whenever a stream iframe or video is actively mounted on the stage without #noStream covering it.
   Background refreshes (3-min weellz.live sync, 30s session sync) must NEVER touch #player while true. */
function isStreamPlayingOnStage(): boolean {
  const media = stageBox?.querySelector('iframe, video');
  const noStreamShown = Boolean(noStreamEl?.classList.contains('visible'));
  return Boolean(media && media.isConnected && !noStreamShown);
}

function syncActiveSession() {
  const target = pickDefault();
  if (!target?.event || !target?.session) return;
  if (target.event.slug === currentEvent?.slug && target.session.slug === currentSession?.slug) return;
  currentEvent = target.event;
  currentSession = target.session;
  resetSessionState();
  normalizeCurrentSource();
  updateHeader();
  renderButtons({ quiet: true });
  /* Do not interrupt an already-playing stream (e.g. post-session coverage) on session rollover. */
  if (!isStreamPlayingOnStage()) load();
}

function updateHeader() {
  const parts = currentEvent.name.split(" ");
  /* "Bahrain Grand Prix" splits into place and series; "Pre-season testing" into what and what kind. */
  const isTesting = currentEvent.round === 0;
  const last = isTesting ? parts.slice(-1).join(" ") : parts.slice(-2).join(" ");
  const first = isTesting ? parts.slice(0, -1).join(" ") : parts.slice(0, -2).join(" ") || parts[0];
  const hasOverride = streamOverride.active && Boolean(streamOverride.url);
  const customName = hasOverride ? overrideDisplayName() : '';

  const heroTitle = $("heroTitle"), heroTitle2 = $("heroTitle2");
  const heroSession = $("heroSession"), heroRound = $("heroRound");
  const stageLabel = $("stageLabel"), sourceLabel = $("sourceLabel");

  if (heroTitle) heroTitle.textContent = hasOverride ? customName : first;
  if (heroTitle2) heroTitle2.textContent = hasOverride ? '' : last;
  if (activeView === 'home') {
    document.title = (hasOverride ? customName : currentEvent.name) + " - FreeF1";
    syncDocumentMeta('home');
  }
  if (heroSession) heroSession.textContent = hasOverride ? 'Race Control override' : currentSession.name + " · " + SITE_SEASON;

  const done = currentEvent.sessions.every(isSessionEnded);
  if (heroRound) {
    heroRound.textContent = hasOverride ? overrideDisplayMeta() : (isTesting ? '' : `Round ${currentEvent.round} · `) + `${currentEvent.locality}, ${currentEvent.country}` +
      (currentEvent.sprint ? " · Sprint Weekend" : "") + (done ? " · Completed" : "");
  }

  normalizeCurrentSource();
  const src = sources[currentSource] || { id: "none", label: "-", links: [] };
  if (stageLabel) stageLabel.textContent = hasOverride
    ? `freef1://override/${customName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'custom'}`
    : "freef1://live/" + currentEvent.slug + "/" + currentSession.slug + "/" + src.id;
  if (sourceLabel) {
    const display = displaySource(src);
    const parts = [hasOverride ? customName : display.title];
    if (!hasOverride && display.quality) parts.push(display.quality);
    if (!hasOverride && src.stripped) parts.push('Stripped');
    sourceLabel.textContent = parts.join(' · ');
  }
  if (badgeEl) badgeEl.style.display = hasOverride || isStreamAvailable(currentSession) ? "inline-flex" : "none";
  updateWatchSessionState();
  if (theater.on && theater.drawer === 'sources') renderTheaterSources();
  syncTheaterChrome();
}

/* ═══ 4K join nudge ═══
   The 4K chip is public: there is no membership gate, no /link code and no token. Clicking it
   offers a short "joining helps with session alerts" prompt, then plays the feed. The popup can
   be silenced with its own checkbox; the feed always continues either way. */
const FOURK_NUDGE_KEY = 'freef1_4k_nudge_off';
const MV_NUDGE_KEY = 'freef1_mv_nudge_off';
const DISCORD_INVITE = 'https://discord.gg/KYXHCAzhN4';
const joinNudgeOverlay = document.getElementById('joinNudge');
const joinNudgeDontShow = document.getElementById('joinNudgeDontShow') as HTMLInputElement | null;
const mvNudgeOverlay = document.getElementById('mvNudge');
const mvNudgeDontShow = document.getElementById('mvNudgeDontShow') as HTMLInputElement | null;

let fourKUrl = '';
let fourKRequest = 0;

const nudgeMuted = () => store.get(FOURK_NUDGE_KEY) === '1';
const setNudgeMuted = (muted: boolean) => { muted ? store.set(FOURK_NUDGE_KEY, '1') : store.remove(FOURK_NUDGE_KEY); };
const mvNudgeMuted = () => store.get(MV_NUDGE_KEY) === '1';
const setMvNudgeMuted = (muted: boolean) => { muted ? store.set(MV_NUDGE_KEY, '1') : store.remove(MV_NUDGE_KEY); };

/* The address is resolved server-side because the upstream channel id rotates. */
async function fetchFourKUrl(): Promise<string> {
  if (fourKUrl) return fourKUrl;
  const seq = ++fourKRequest;
  try {
    const response = await fetchWithTimeout(`${STREAM_API}/api/stream/uhd`, { cache: 'no-store', headers: { Accept: 'application/json' } }, 9000);
    const json = await response.json().catch(() => ({}));
    if (seq !== fourKRequest) return fourKUrl;
    if (!response.ok || !json?.url) return '';

    fourKUrl = String(json.url);
    return fourKUrl;
  } catch (_) {
    return '';
  }
}

/* 4K is a single HEVC rendition: no decoder means a black frame. The probe is a hint, never a gate —
   the chip always tries, since TV/console browsers decode HEVC in hardware. */
let hevcSupport: boolean | null = null;
function canPlayHevc(): boolean {
  if (hevcSupport !== null) return hevcSupport;
  try {
    const video = document.createElement('video');
    hevcSupport = video.canPlayType('video/mp4; codecs="hvc1.1.6.L153.B0"') !== '' ||
                  video.canPlayType('video/mp4; codecs="hev1.1.6.L153.B0"') !== '';
  } catch (_) {
    hevcSupport = false;
  }
  return hevcSupport;
}

const HEVC_WARNING = '4K is HEVC: if the picture stays black, watch in Safari.';

function closeJoinNudge() {
  if (joinNudgeOverlay) closeModal(joinNudgeOverlay);
}

function openJoinNudge(onContinue: () => void) {
  if (!joinNudgeOverlay) { onContinue(); return; }
  if (joinNudgeDontShow) joinNudgeDontShow.checked = false;
  openModal(joinNudgeOverlay);

  const continueBtn = document.getElementById('joinNudgeContinue');
  const joinBtn = document.getElementById('joinNudgeJoin');
  const closeBtn = document.getElementById('joinNudgeClose');
  const proceed = () => {
    if (joinNudgeDontShow?.checked) setNudgeMuted(true);
    closeJoinNudge();
    onContinue();
  };

  /* Replace the handlers with fresh closures so a second click never stacks up. */
  if (continueBtn) continueBtn.onclick = proceed;
  if (closeBtn) closeBtn.onclick = () => closeJoinNudge();
  if (joinBtn) joinBtn.onclick = () => {
    window.open(DISCORD_INVITE, '_blank', 'noopener');
    proceed();
  };
  if (joinNudgeOverlay) {
    joinNudgeOverlay.onclick = (event) => {
      if (event.target === joinNudgeOverlay) closeJoinNudge();
    };
  }
}

/* Clicking the 4K chip: nudge (once a click, unless silenced) → play. */
async function playFourK(targetIndex?: number) {
  const index = typeof targetIndex === 'number' && targetIndex >= 0
    ? targetIndex
    : sources.findIndex((source) => source.gated && !source.stripped);
  if (index < 0) return;
  // Select immediately and show the standard loading state while the rotating ID resolves.
  // Invalidate the old player so its delayed callbacks cannot bring it back.
  const selected = sources[index];
  const token = ++playerLoadToken;
  currentSource = index;
  fallbackMovedSelection = false;
  syncSourceSelection(linksEl, currentSource);
  bounceSelectedSource();
  updateHeader();
  hideNoStream();
  loaderEl?.classList.remove('hidden');
  setLoaderText('Loading channels…');
  playerEl?.querySelectorAll('iframe, video').forEach((element) => element.remove());
  setStreamOnScreen(false);
  const url = await fetchFourKUrl();
  if (token !== playerLoadToken || sources[currentSource] !== selected || !sourceEnabled(selected)) return;
  load();
  if (url && !canPlayHevc()) showToast(HEVC_WARNING, 'warning');
}

/* ehgembxe mints a JWT per request (302 → /play/<jwt>), so the address cannot be stored.
   The server does the hop; the lazy module below holds the result briefly. */
async function resolveDynamicLink(path: string): Promise<string> {
  return (await import('./features/provider-health')).resolveDynamicLink(healthDeps(), path);
}

function cachedDynamicUrl(path: string): string {
  const cached = healthState.dynamic[path];
  /* Same window as the token: an ehgembxe JWT is dead after ~15-30 seconds. */
  return cached && Date.now() - cached.at < 8_000 ? cached.url : '';
}

function chooseFourK(targetIndex?: number) {
  if (nudgeMuted()) { void playFourK(targetIndex); return; }
  openJoinNudge(() => { void playFourK(targetIndex); });
}

function closeMvNudge() {
  if (mvNudgeOverlay) closeModal(mvNudgeOverlay);
}

function openMvNudge(onContinue: () => void) {
  if (!mvNudgeOverlay) { onContinue(); return; }
  if (mvNudgeDontShow) mvNudgeDontShow.checked = false;
  openModal(mvNudgeOverlay);

  const continueBtn = document.getElementById('mvNudgeContinue');
  const joinBtn = document.getElementById('mvNudgeJoin');
  const closeBtn = document.getElementById('mvNudgeClose');
  const proceed = () => {
    if (mvNudgeDontShow?.checked) setMvNudgeMuted(true);
    closeMvNudge();
    onContinue();
  };

  if (continueBtn) continueBtn.onclick = proceed;
  if (closeBtn) closeBtn.onclick = () => closeMvNudge();
  if (joinBtn) joinBtn.onclick = (event) => {
    event.preventDefault();
    window.open(DISCORD_INVITE, '_blank', 'noopener');
    proceed();
  };
  mvNudgeOverlay.onclick = (event) => {
    if (event.target === mvNudgeOverlay) closeMvNudge();
  };
}

/* ═══ Reset ═══
   /?reset=discord forgets any legacy Discord link state; /?reset=all also drops the livery,
   saved preferences and cached API data. */
async function handleResetRequest() {
  let mode = '';
  try { mode = new URLSearchParams(location.search).get('reset') || ''; } catch (_) {}
  if (!mode) return;

  const clean = (() => {
    try {
      const url = new URL(location.href);
      url.searchParams.delete('reset');
      return url.pathname + (url.search || '') + url.hash;
    } catch (_) { return '/'; }
  })();

  try {
    if (mode === 'all') {
      Object.keys(localStorage).filter((key) => key.startsWith('freef1')).forEach((key) => localStorage.removeItem(key));
      sessionStorage.clear();
    } else {
      /* Leftover tokens from the retired Superlicense gate, plus the nudge opt-out. */
      localStorage.removeItem('freef1_dg_token');
      setNudgeMuted(false);
      setMvNudgeMuted(false);
    }
  } catch (_) {}

  location.replace(clean);
}

// RacingLap's onboard audio is described as 'Team Radio', not a language. Keep these
// cameras visible in both language tabs without asserting what language their radio uses.
const inTab = (s: StreamSource, tab = sourceTab) => tab === 'all' ||
  (s.managedAuto && s.autoProvider === 'weelo' && s.special === 'onboard') ||
  (s.lang || 'en') === (tab === 'en' ? 'en' : 'other');

/* weelo says 'online' or 'soon' for a feed worth opening; 'offline' and 'dark' are not. */
/* weelo's event feed names the live ids for the current race; its status map is a stale cache that
   says 'dark' for everything. The event feed wins when it knows the id. */
const isPasted = (s: StreamSource) => s?.links?.[0]?.provider === 'custom';

const specialState = (s: StreamSource) => {
  /* Derived from the links themselves, not from a flag set later: the chips are drawn before any
     pool is built, so a cached flag was still false when the row was painted and every pasted weelo
     chip came out marked dark. */
  if (isPasted(s)) return 'live';
  const known = s.weelo ? catalogues.weeloEvents[s.weelo] : undefined;
  if (known) return known.live ? 'live' : 'offline';
  return (s.weelo && catalogues.weelo[s.weelo]) || '';
};
const specialDown = (s: StreamSource) => /^(offline|dark)$/.test(specialState(s));
const isWeeloSourceLive = (s: StreamSource | undefined): boolean => {
  if (!s?.special) return false;
  if (isPasted(s)) return true;
  if (!weeloSourceUrls(s).length) return false;
  const st = specialState(s);
  return Boolean(st) && !specialDown(s);
};

/* Only relabel legacy slots when the catalogue identifies the actual broadcaster. */
function displaySource(s: StreamSource) {
  let embDisplayName = '';
  if (s.embdlol === 'fullhd1' && catalogues.embdlol.sky && catalogues.embdlol.sky === catalogues.embdlol.fullhd1) embDisplayName = 'Sky Sports F1';
  if (s.embdlol === 'fullhd3' && catalogues.embdlol.apple && catalogues.embdlol.apple === catalogues.embdlol.fullhd3) embDisplayName = 'Apple TV';
  return sourceChipDisplay({...s, embDisplayName});
}

/** Choosing a source, from the source row or from theater's source drawer. */
async function chooseSource(i: number, detail: number): Promise<void> {
  const s = sources[i];
  if (!s) return;
  const display = displaySource(s);
  const pill = describeSourcePill(s);
  audience.track('chip', `${display.provider}|${display.title}`);
  if (i === currentSource) {
    /* Already selected: a fallback moved the selection here, or this feed never came up.
       Retry it instead of dropping the click. */
    if (shouldRetrySelectedSource({ clicked: i, current: currentSource, playing: playingSource, onStage: isStreamPlayingOnStage(), fallbackMoved: fallbackMovedSelection })) {
      fallbackMovedSelection = false;
      bounceSelectedSource(detail === 0);
      load();
    }
    return;
  }
  if (!isPasted(s) && s.special && weeloSourceUrls(s).length === 0) {
    currentSource = i;
    fallbackMovedSelection = false;
    syncSourceSelection(linksEl, currentSource);
    bounceSelectedSource(detail === 0);
    updateHeader();
    if (!isStreamAvailable(currentSession)) {
      showNoStream({ blocked: false });
      return;
    }
    showNoStream({
      title: 'Link pending on weellz.live',
      text: `${pill.title} has not published its live stream link yet. Links refresh automatically every 3 minutes.`,
    });
    return;
  }
  /* The 4K chip asks once whether they want session alerts before playing. */
  if (s.gated && !isPasted(s) && !isCustom(i)) { chooseFourK(i); return; }
  currentSource = i;
  fallbackMovedSelection = false;
  syncSourceSelection(linksEl, currentSource);
  bounceSelectedSource(detail === 0);
  updateHeader();
  /* load() mints the token and opens the player in the same tick. Prefetching first would spend
     the credential before the iframe asked for it, and these tokens die in seconds. */
  load();
}

function renderTabBar() {
  /* Language tabs only: the multi-viewer is a button beside the player, in its own lazy chunk.
     The sliding ink under the active tab is a ::before on the bar, moved by :has() in CSS. */
  const tabs = ['English', 'Other', 'All'];
  $('feedTabs')?.replaceChildren(...tabs.map((label) => {
    const b = document.createElement('button');
    /* The state value is 'en', not the label: keying off the label made English filter as Other. */
    const id = label === 'English' ? 'en' : label.toLowerCase();
    b.type = 'button';
    b.className = 'chip' + (id === sourceTab ? ' active' : '');
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(id === sourceTab));
    b.textContent = label;
    /* Switching a tab redraws the row; the player is untouched. */
    b.onclick = () => {
      sourceTab = id;
      renderButtons();
    };
    return b;
  }));
}

function renderButtons({ quiet = false }: { quiet?: boolean } = {}) {
  if (!linksEl) return;
  linksEl.classList.toggle('is-quiet', quiet);
  linksEl.replaceChildren();
  normalizeCurrentSource();
  renderTabBar();

  const visible = sources.map((_s, i) => i).filter((i) => sourceEnabled(sources[i]) && inTab(sources[i]));
  const countEl = $('sourcesCount');
  if (countEl) countEl.textContent = `${visible.length} ${visible.length === 1 ? 'feed' : 'feeds'}`;
  if (!sourceConfigKnown) {
    const status = document.createElement('p');
    status.className = 'auto-stream-status';
    status.setAttribute('role', 'status');
    status.textContent = 'Checking available sources…';
    linksEl.appendChild(status);
  }
  if (autoStreamsActive && autoWindowState !== 'active') {
    const status = document.createElement('p');
    status.className = 'auto-stream-status';
    status.setAttribute('role', 'status');
    status.textContent = autoWindowState === 'closed'
      ? `Auto-Streams is paused outside race weekends.${autoWindowStart ? ` Next check starts ${new Date(autoWindowStart).toLocaleString()}.` : ''}`
      : autoWindowState === 'unavailable' ? 'Auto-Streams is temporarily unavailable. Retrying shortly.' : 'Checking the race-weekend schedule…';
    linksEl.appendChild(status);
  }

  const chipFor = (s: StreamSource, i: number) => {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.sourceIndex = String(i);
    const active = i === currentSource;
    const pill = describeSourcePill(s);
    const display = displaySource(s);
    b.className = "chip src-pill" + (active ? " active" : "") + (s.stripped ? " chip-stripped" : "");
    b.setAttribute("aria-pressed", String(active));
    if (s.gated && !canPlayHevc()) b.title = HEVC_WARNING;
    if (s.sandboxDirect && s.stripped) b.title = 'Works on mobile and some devices; does not work in Chrome on desktop.';
    /* Specials carry weelo's own state, so a chip that is standing by gets a subtle dim cue. */
    if (s.special) {
      b.className += ` chip-special chip-${s.special}`;
      if (specialDown(s)) b.className += ' is-down', b.title = `weellz.live: ${specialState(s) || 'standby'}`;
    } else if (s.embdlol && !s.custom && Object.keys(catalogues.embdlol).length > 0 && !catalogues.embdlol[s.embdlol]) {
      b.className += ' is-down';
      b.title = 'Not listed upstream for this session';
    }

    const providerTag = document.createElement('span');
    providerTag.className = 'src-pill-tag auto-provider-tag';
    providerTag.textContent = display.provider;
    b.appendChild(providerTag);
    const specialBadge = sourceSpecialBadge(s);
    if (specialBadge) {
      const specialTag = document.createElement('span');
      specialTag.className = `src-pill-tag src-pill-special is-${specialBadge}`;
      specialTag.textContent = specialBadge === 'data' ? 'DATA' : specialBadge === 'feed' ? 'FEED' : 'ONBD';
      b.appendChild(specialTag);
    }
    const titleSpan = document.createElement('span');
    titleSpan.className = 'src-pill-title';
    titleSpan.textContent = display.title;
    b.appendChild(titleSpan);
    if (display.is4k) {
      b.className += ' has-tag';
      const tag = document.createElement('span');
      tag.className = 'src-pill-tag is-4k';
      tag.textContent = '4K';
      b.appendChild(tag);
    }
    if (s.stripped) {
      const strippedTag = document.createElement('span');
      strippedTag.className = 'src-pill-tag is-stripped';
      strippedTag.textContent = 'Stripped';
      b.appendChild(strippedTag);
      if (s.sandboxDirect) {
        const notice = document.createElement('span');
        notice.className = 'src-pill-sub';
        notice.textContent = 'Mobile / some devices · not desktop Chrome';
        b.appendChild(notice);
      }
    }


    if (display.quality && !s.sdUrl) {
      const subSpan = document.createElement('span');
      subSpan.className = 'src-pill-sub';
      subSpan.textContent = display.quality;
      b.appendChild(subSpan);
    }

    b.onclick = (click) => { void chooseSource(i, click.detail); };
    return b;
  };

  const appendSource = (i: number) => {
    const source = sources[i];
    if (!source.sdUrl) { linksEl.appendChild(chipFor(source, i)); return; }
    const choice = document.createElement('div');
    choice.className = 'source-choice';
    choice.appendChild(chipFor(source, i));
    const group = document.createElement('span');
    group.className = 'source-quality-switch';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', `${displaySource(source).title} quality`);
    for (const quality of ['HD', 'SD'] as const) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = quality;
      button.setAttribute('aria-pressed', String((selectedQuality.get(source.id) || 'HD') === quality));
      button.onclick = () => {
        const changed = currentSource !== i || (selectedQuality.get(source.id) || 'HD') !== quality;
        selectedQuality.set(source.id, quality);
        if (!changed) return;
        currentSource = i;
        fallbackMovedSelection = false;
        renderButtons({quiet: true});
        updateHeader();
        load();
      };
      group.appendChild(button);
    }
    choice.appendChild(group);
    linksEl.appendChild(choice);
  };

  const main = visible.filter(i => !sources[i].special && sourceTier(sources[i]) === 'main');
  const specials = visible.filter(i => sources[i].special && sourceTier(sources[i]) === 'main');
  const custom = visible.filter(i => sourceTier(sources[i]) === 'custom');
  const backups = visible.filter(i => sourceTier(sources[i]) === 'backup');
  const addHeading = (text: string) => {
    const heading = document.createElement('div');
    heading.className = 'source-tier-heading';
    heading.textContent = text;
    linksEl.appendChild(heading);
  };
  if (main.length) {
    addHeading('Main streams');
    const providers = ['STREAMFREE', 'PPV', 'RACINGLAP', 'EMB', 'BINTV', 'TIMSTREAMS'];
    const remaining = main.slice();
    for (const provider of providers) {
      const group = remaining.filter(i => displaySource(sources[i]).provider === provider);
      if (!group.length) continue;
      const heading = document.createElement('div');
      heading.className = 'source-provider-heading';
      heading.textContent = provider === 'TIMSTREAMS' ? 'Timstreams' : provider;
      linksEl.appendChild(heading);
      group.forEach(appendSource);
      for (const i of group) remaining.splice(remaining.indexOf(i), 1);
    }
    remaining.forEach(appendSource);
  }
  if (specials.length) {
    const block = document.createElement('div');
    block.className = 'special-row';
    block.innerHTML = '<span class="special-head">Onboards &amp; pit wall</span>';
    specials.forEach(i => block.appendChild(chipFor(sources[i], i)));
    linksEl.appendChild(block);
  }
  if (custom.length) { addHeading('Custom streams'); custom.forEach(i => linksEl.appendChild(chipFor(sources[i], i))); }
  if (backups.length) { addHeading('Backup streams'); backups.forEach(i => linksEl.appendChild(chipFor(sources[i], i))); }
  if (theater.on && theater.drawer === 'sources') renderTheaterSources();
  syncTheaterChrome();
}

let multiviewer: Promise<any> | undefined;

/* Lazy: the grid, its button state and its own close control all live in one chunk, downloaded the
   first time somebody opens the grid (or straight away for a ?mv=1 address). */
function openMultiViewer() {
  // Multiview is an explicit user action, so allow it outside session windows.
  // The ordinary cockpit player remains subject to its existing playback gate.
  void (multiviewer ??= import('./features/multiviewer').then((m) => (multiViewerControl = m.init(featureContext)))).then((m) => {
    m?.show(true);
  });
}

function chooseMultiViewer() {
  const active = (featureContext as any).multiViewer;
  if (active?.isOpen?.()) {
    active.show(false);
    return;
  }
  if (mvNudgeMuted()) {
    openMultiViewer();
    return;
  }
  openMvNudge(() => {
    openMultiViewer();
  });
}

/* Clicking Multiview shows the beta/connection popup (unless muted) before opening the grid. */
$('mvToggle')?.addEventListener('click', chooseMultiViewer);

/* Theater mode: the window fills the viewport, the rail and sources step aside. Escape puts it back. */
// Load timing code and connect only when explicitly opened. The cockpit player is untouched.
const compactTimingToggle = $('compactTimingToggle');
let compactTimingController: { open(): void; close(): void } | null = null;
let compactTimingWanted = false;
async function setCompactTiming(open: boolean) {
  compactTimingWanted = open;
  const panel = $('compactTimingPanel'), rail = $('watchSide');
  if (panel) panel.hidden = !open;
  if (rail) rail.hidden = open;
  if (compactTimingToggle) compactTimingToggle.setAttribute('aria-pressed', String(open));
  try {
    if (!open) { compactTimingController?.close(); return; }
    try {
      const mod = await import('./features/compact-timing');
      if (!compactTimingWanted) return;
      compactTimingController ||= mod.createCompactTiming();
      compactTimingController.open();
    } catch {
      const status = $('compactTimingStatus');
      if (status) status.textContent = 'Live timing unavailable. Please try again.';
    }
  } finally {
    /* In theater it is the drawer, not the page's panel, that shows this state. */
    syncTheaterChrome();
  }
}
compactTimingToggle?.addEventListener('click', () => { void setCompactTiming(!compactTimingWanted); });
document.getElementById('sideTimingEnable')?.addEventListener('click', () => { void setCompactTiming(true); });
$('compactTimingClose')?.addEventListener('click', () => { void setCompactTiming(false); compactTimingToggle?.focus(); });

const theaterBtn = $('theaterBtn');
const watchEl = $('watch');

/* Theater mode: the watch section becomes a multiviewer with a single tile. It carries the
   multiviewer's own container, bar, tile and drawer classes and the live player is the tile.
   The player keeps its place in the document, so entering and leaving never reloads the stream.
   Four controls only: switch source, live timing, full screen and close. */

const theaterSourcesEl = $('theaterSources');
const theaterTimingEl = $('theaterTiming');
const theaterSourcesBtn = $('theaterSourcesBtn');
const theaterTimingBtn = $('theaterTimingBtn');
const theaterFullBtn = $('theaterFullBtn');
const theaterCloseBtn = $('theaterCloseBtn');
const theaterSearch = document.getElementById('theaterSearch') as HTMLInputElement | null;
const theaterSearchClear = $('theaterSearchClear');
const compactTimingPanel = $('compactTimingPanel');
const compactTimingStatus = $('compactTimingStatus');
const compactTimingScroll = compactTimingPanel?.querySelector<HTMLElement>('.compact-timing-scroll') ?? null;
const compactTimingMore = compactTimingPanel?.querySelector<HTMLElement>('.compact-timing-more') ?? null;

const timingNodes = () => [compactTimingStatus, compactTimingScroll, compactTimingMore].filter((node): node is HTMLElement => Boolean(node));

/* The multiviewer's own preference: a visitor who keeps its bar on screen keeps this one too. */
const theaterAutoHide = () => {
  try { return localStorage.getItem('freef1_mvx_auto_hide_v1') !== 'false'; } catch { return true; }
};

/** The bar comes back on any pointer or key activity and leaves again after a few idle seconds. */
function theaterShowControls() {
  window.clearTimeout(theater.idle);
  theater.idle = 0;
  watchEl?.classList.remove('is-idle');
  if (!theater.on || !theaterAutoHide()) return;
  theater.idle = window.setTimeout(() => {
    theater.idle = 0;
    if (!theater.on || theater.drawer || !theaterAutoHide()) return;
    /* Never remove the bar while a keyboard user is operating it. */
    const focused = document.activeElement as HTMLElement | null;
    if (focused && watchEl?.contains(focused) && focused.matches(':focus-visible')) return;
    watchEl?.classList.add('is-idle');
  }, 3500);
}

type TheaterFeed = ReturnType<typeof describeFeed> & { index: number; label: string; live: boolean; stripped: boolean };
/* The drawer's content is rebuilt only when it would look different, so a redraw of the page
   behind it cannot throw away the visitor's scroll position. */
let theaterListKey = '';

/** The source drawer: the multiviewer's "Add streams" library, row for row, holding every feed the
 *  cockpit offers. A row is a switch here: it puts that feed on the one tile and closes the drawer. */
function renderTheaterSources() {
  const list = $('theaterList');
  const filters = $('theaterFilters');
  if (!list || !filters) return;

  const feeds: TheaterFeed[] = sources.map((s, i) => ({ s, i }))
    .filter(({ s }) => sourceEnabled(s))
    .map(({ s, i }) => {
      const meta = describeFeed(s);
      /* Feeds the multiviewer's own library lists keep its naming to the letter. The rest — relays,
         PPV and custom feeds it never shows — are named the way the source row names them. */
      const own = s.weelo || s.weellzUrls?.length ? null : displaySource(s);
      /* The same stand-by cue the source row gives a chip that is not on air. */
      const down = s.special ? specialDown(s)
        : Boolean(s.embdlol && !s.custom && Object.keys(catalogues.embdlol).length > 0 && !catalogues.embdlol[s.embdlol]);
      return {
        ...meta,
        title: own?.title ?? meta.title,
        subtitle: own ? [own.provider, own.is4k ? '4K' : own.quality].filter(Boolean).join(' · ') || meta.subtitle : meta.subtitle,
        index: i,
        label: String(s.label || meta.title),
        live: !down,
        stripped: Boolean(s.stripped),
      };
    });

  const present = new Set(feeds.map((f) => f.category));
  const tabs: { id: 'all' | FeedCategory; label: string }[] = [{ id: 'all', label: 'All' }];
  if (present.has('broadcast')) tabs.push({ id: 'broadcast', label: 'Broadcast' });
  if (present.has('onboard')) tabs.push({ id: 'onboard', label: 'Onboards' });
  if (present.has('data')) tabs.push({ id: 'data', label: 'Data & timing' });
  if (!tabs.some((tab) => tab.id === theater.filter)) theater.filter = 'all';

  const key = JSON.stringify([theater.filter, theater.query, currentSource, feeds.map((f) => [f.index, f.title, f.subtitle, f.live, f.stripped])]);
  if (key === theaterListKey) return;
  theaterListKey = key;

  filters.innerHTML = tabs
    .map((tab) => `<button type="button" role="tab" aria-selected="${String(theater.filter === tab.id)}" data-theater-filter="${tab.id}">${escapeText(tab.label)}</button>`)
    .join('');

  const q = theater.query.trim().toLowerCase();
  const filtered = feeds.filter((f) => {
    if (theater.filter !== 'all' && f.category !== theater.filter) return false;
    if (!q) return true;
    return `${f.title} ${f.subtitle} ${f.label} ${f.category}`.toLowerCase().includes(q);
  });

  if (!filtered.length) {
    const text = !feeds.length
      ? emptyMultiviewMessage(sourceConfigKnown, autoStreamsActive, autoWindowState, autoWindowStart, Date.now(), 'theater')
      : q ? `Nothing found for “${theater.query.trim()}”.` : 'No streams available in this category.';
    list.innerHTML = `<p class="mvx-lib-empty">${escapeText(text)}</p>`;
    return;
  }

  const evName = currentEvent?.name
    ? `${currentEvent.name}${currentSession?.name ? ` · ${currentSession.name}` : ''}`
    : 'Formula 1 Championship';
  const anyLive = feeds.some((f) => f.live);

  const rowFor = (f: TheaterFeed, faceCard: boolean) => {
    const active = f.index === currentSource;
    const stateCls = `${active ? ' is-on is-in' : ''}${!f.live ? ' is-off' : ''}${f.stripped ? ' is-stripped' : ''}`;
    const statusText = active ? 'on screen' : f.live ? 'switch' : 'off air';
    const strippedBadge = f.stripped ? '<span class="mvx-feed-strip">Stripped</span>' : '';
    const mark = `<span class="mvx-feed-ic" aria-hidden="true">${feedIcon(active ? 'check' : 'plus')}</span>`;
    if (faceCard) {
      const surname = f.title.split(/\s+/).slice(-1)[0] || f.title;
      return `<li>
          <button type="button" class="mvx-feed mvx-feed-face mvx-lib-row${stateCls}" data-theater-source="${f.index}" aria-pressed="${String(active)}" title="${escapeText(f.title)}${f.stripped ? ' · Stripped' : ''}${!f.live ? ' · Off air' : ''}">
            ${renderAvatar(f, true)}
            <span class="mvx-feed-t">${escapeText(surname)}</span>
            ${strippedBadge}
            ${!f.live ? '<span class="mvx-feed-off">off air</span>' : ''}
            <span class="mvx-sr">${escapeText(f.label)}${f.stripped ? ' · Stripped' : ''} · ${statusText}</span>
            ${mark}
          </button>
        </li>`;
    }
    const sub = !f.live ? `${escapeText(f.subtitle)} · <span class="mvx-feed-off">off air</span>` : escapeText(f.subtitle);
    return `<li>
          <button type="button" class="mvx-feed mvx-lib-row${stateCls}" data-theater-source="${f.index}" aria-pressed="${String(active)}">
            ${renderAvatar(f, false)}
            <span class="mvx-feed-copy">
              <span class="mvx-feed-t">${escapeText(f.title)} ${strippedBadge}</span>
              <span class="mvx-feed-s">${sub}</span>
            </span>
            <span class="mvx-sr">${escapeText(f.label)}${f.stripped ? ' · Stripped' : ''} · ${statusText}</span>
            ${mark}
          </button>
        </li>`;
  };

  const groups = [
    { id: 'broadcast' as FeedCategory, label: 'Broadcast', items: filtered.filter((f) => f.category === 'broadcast') },
    { id: 'onboard' as FeedCategory, label: 'Onboard cameras', items: filtered.filter((f) => f.category === 'onboard') },
    { id: 'data' as FeedCategory, label: 'Data & timing', items: filtered.filter((f) => f.category === 'data') },
  ].filter((group) => group.items.length > 0);

  list.innerHTML = `
      <section class="mvx-lib-ev">
        <p class="mvx-lib-evh">
          <span class="mvx-series-chip">F1</span>
          <span class="mvx-lib-evname">${escapeText(evName)}</span>
          ${anyLive ? '<span class="mvx-live-dot" aria-hidden="true"></span>' : ''}
        </p>
        ${groups
          .map(
            (g) => `
          <p class="mvx-lib-gh">${escapeText(g.label)}</p>
          <ul class="${g.id === 'onboard' ? 'mvx-lib-faces' : 'mvx-lib-list'}">
            ${g.items.map((item) => rowFor(item, g.id === 'onboard')).join('')}
          </ul>
        `,
          )
          .join('')}
      </section>
    `;
}

/** Bar, buttons and drawers follow the state: which drawer is open, which feed is on. */
function syncTheaterChrome() {
  if (!theater.on) return;
  if (theater.drawer === 'sources') renderTheaterSources();
  const timing = theater.drawer === 'timing' && compactTimingWanted;
  if (theaterSourcesEl) theaterSourcesEl.hidden = theater.drawer !== 'sources';
  if (theaterTimingEl) theaterTimingEl.hidden = !timing;
  theaterSourcesBtn?.classList.toggle('is-open', theater.drawer === 'sources');
  theaterSourcesBtn?.setAttribute('aria-expanded', String(theater.drawer === 'sources'));
  theaterTimingBtn?.classList.toggle('is-open', timing);
  theaterTimingBtn?.setAttribute('aria-pressed', String(timing));
  const src = sources[currentSource];
  const now = $('theaterNow');
  if (src && now) {
    /* Named as the drawer names it, so the bar and the list never disagree. */
    const text = src.weelo || src.weellzUrls?.length ? describeFeed(src).title : displaySource(src).title;
    if (now.textContent !== text) now.textContent = text;
  }
}

function showTheaterDrawer(which: 'sources' | 'timing' | null) {
  theater.drawer = which;
  if (which === 'sources') {
    renderTheaterSources();
    /* As the multiviewer does: on a mouse or trackpad the search field is ready to type in. */
    if (window.matchMedia?.('(pointer: fine)').matches && !theater.query) {
      window.setTimeout(() => { if (theater.drawer === 'sources') theaterSearch?.focus({ preventScroll: true }); }, 40);
    }
  }
  syncTheaterChrome();
  theaterShowControls();
}

/** Full screen on the overlay itself. Where the browser has no Fullscreen API the button does nothing. */
function toggleTheaterFullscreen() {
  if (document.fullscreenElement) {
    leaveTheaterFullscreen();
  } else if (watchEl) {
    const entering = watchEl.requestFullscreen?.();
    if (entering) void entering.catch(() => {});
  }
}

function leaveTheaterFullscreen() {
  if (!document.fullscreenElement) return;
  const leaving = document.exitFullscreen?.();
  if (leaving) void leaving.catch(() => {});
}

function syncTheaterFullscreen() {
  if (!theaterFullBtn) return;
  const isFs = Boolean(document.fullscreenElement);
  theaterFullBtn.innerHTML = feedIcon(isFs ? 'minimize' : 'maximize');
  theaterFullBtn.title = isFs ? 'Exit full screen (F)' : 'Full screen (F)';
}

const setTheater = (on: boolean) => {
  if (on === theater.on) return;
  theater.on = on;
  document.body.classList.toggle('theater', on);
  /* The page is locked the way the multiviewer locks it, gutter included. */
  document.documentElement.classList.toggle('has-theater', on);
  watchEl?.classList.toggle('mvx', on);
  if (theaterBtn) theaterBtn.ariaPressed = String(on);
  if (on) {
    /* The section is the dialog while it covers the page. */
    watchEl?.setAttribute('role', 'dialog');
    watchEl?.setAttribute('aria-modal', 'true');
    watchEl?.setAttribute('aria-label', 'Theater');
    /* Timing stays as the visitor left it: open on the page, it opens here. */
    theater.drawer = compactTimingWanted ? 'timing' : null;
    /* The timing table moves into the drawer and back; nothing about it is rebuilt. */
    $('theaterTimingBody')?.append(...timingNodes());
    syncTheaterChrome();
    theaterCloseBtn?.focus({ preventScroll: true });
    theaterShowControls();
  } else {
    watchEl?.removeAttribute('role');
    watchEl?.removeAttribute('aria-modal');
    watchEl?.removeAttribute('aria-label');
    theater.drawer = null;
    window.clearTimeout(theater.idle);
    theater.idle = 0;
    watchEl?.classList.remove('is-idle');
    leaveTheaterFullscreen();
    compactTimingPanel?.append(...timingNodes());
    theaterBtn?.focus({ preventScroll: true });
  }
};

if (theaterBtn) theaterBtn.onclick = () => setTheater(!theater.on);
theaterSourcesBtn?.addEventListener('click', () => showTheaterDrawer(theater.drawer === 'sources' ? null : 'sources'));
$('theaterSourcesClose')?.addEventListener('click', () => showTheaterDrawer(null));
theaterTimingBtn?.addEventListener('click', () => {
  const open = !(theater.drawer === 'timing' && compactTimingWanted);
  theater.drawer = open ? 'timing' : null;
  void setCompactTiming(open);
});
$('theaterTimingClose')?.addEventListener('click', () => { theater.drawer = null; void setCompactTiming(false); });
theaterFullBtn?.addEventListener('click', toggleTheaterFullscreen);
theaterCloseBtn?.addEventListener('click', () => setTheater(false));
theaterSearch?.addEventListener('input', () => {
  theater.query = theaterSearch.value;
  if (theaterSearchClear) theaterSearchClear.hidden = !theater.query;
  renderTheaterSources();
});
theaterSearchClear?.addEventListener('click', () => {
  theater.query = '';
  if (theaterSearch) { theaterSearch.value = ''; theaterSearch.focus(); }
  theaterSearchClear.hidden = true;
  renderTheaterSources();
});
$('theaterFilters')?.addEventListener('click', (e) => {
  const tab = (e.target as HTMLElement | null)?.closest?.<HTMLElement>('[data-theater-filter]');
  if (!tab) return;
  theater.filter = tab.dataset.theaterFilter as 'all' | FeedCategory;
  renderTheaterSources();
  /* The tab was replaced by the redraw: keep the keyboard where the visitor left it. */
  $('theaterFilters')?.querySelector<HTMLElement>(`[data-theater-filter="${theater.filter}"]`)?.focus({ preventScroll: true });
});
$('theaterList')?.addEventListener('click', (e) => {
  const row = (e.target as HTMLElement | null)?.closest?.<HTMLElement>('[data-theater-source]');
  if (!row) return;
  void chooseSource(Number(row.dataset.theaterSource), 1);
  showTheaterDrawer(null);
});
for (const event of ['pointermove', 'pointerdown', 'touchstart', 'focusin'] as const) {
  watchEl?.addEventListener(event, theaterShowControls, { passive: true });
}
document.addEventListener('fullscreenchange', syncTheaterFullscreen);
document.addEventListener('keydown', (e) => {
  if (!theater.on) return;
  theaterShowControls();
  const field = (e.target as HTMLElement | null)?.closest?.('input, textarea, select');
  if (field) {
    if (e.key === 'Escape') (field as HTMLElement).blur();
    return;
  }
  if (e.key === 'Escape') {
    /* Escape backs out one step at a time, as it does in the multiviewer. */
    if (theater.drawer === 'sources') { showTheaterDrawer(null); return; }
    if (theater.drawer === 'timing') { theater.drawer = null; void setCompactTiming(false); return; }
    if (!document.fullscreenElement) setTheater(false);
    return;
  }
  if (e.key === 'f' || e.key === 'F') toggleTheaterFullscreen();
});
syncTheaterFullscreen();
/* The nav is hidden in theater, and the nav is where the connection count lives. The bar carries it. */
mountCockpitViewerCount();

/* A ?mv=1 address opens the grid once the first config has landed. */
setTimeout(() => location.search.includes('mv=1') && openMultiViewer(), 900);

let nsTimer = null;
let nsPaused = false;
let nsRunning = false;

function stopNS() {
  if (nsTimer) {
    clearTimeout(nsTimer);
    nsTimer = null;
  }
  nsRunning = false;
  // A blocked/offline status may replace a cycling message mid-fade.
  // Restore visibility so the new title and explanation cannot stay transparent.
  [noStreamTitleEl, noStreamTextEl].forEach((element) => {
    if (element) { element.style.opacity = '1'; element.style.transform = 'none'; }
  });
}

function startNS() {
  stopNS();
  nsPaused = false;
  nsRunning = true;
  const t = $("noStreamTitle");
  const x = $("noStreamText");
  const msgs = NO_STREAM_MESSAGES;
  let i = 0;
  if (t && x && msgs.length) {
    t.textContent = msgs[0].t;
    x.textContent = msgs[0].x;
    [t, x].forEach((e) => {
      e.style.opacity = "1";
      e.style.transform = "none";
    });
  }
  (function next() {
    if (!nsRunning) return;
    if (nsPaused) {
      nsTimer = window.setTimeout(next, 500);
      return;
    }
    if (t && x) {
      [t, x].forEach((e) => {
        e.style.opacity = "0";
        e.style.transform = "translateY(8px)";
      });
    }
    nsTimer = window.setTimeout(() => {
      if (!nsRunning) return;
      i = (i + 1) % msgs.length;
      if (t) t.textContent = msgs[i].t;
      if (x) x.textContent = msgs[i].x;
      if (t && x) {
        [t, x].forEach((e) => {
          e.style.opacity = "1";
          e.style.transform = "none";
        });
      }
      nsTimer = window.setTimeout(next, 5000);
    }, 1100);
  })();
}

noStreamEl?.addEventListener("mouseenter", () => { nsPaused = true; });
noStreamEl?.addEventListener("mouseleave", () => { nsPaused = false; });
document.addEventListener("visibilitychange", () => { nsPaused = document.hidden; });

nsActionsEl?.addEventListener("click", (e) => {
  if ((e.target as HTMLElement).id === "nsRetryBtn") {
    load();
  } else if ((e.target as HTMLElement).id === "nsNextBtn") {
    switchToNextSource();
  } else if ((e.target as HTMLElement).id === "nsStayBtn") {
    hideNoStream();
    setStreamOnScreen(true);
  }
});

function switchToNextSource() {
  const enabled = [];
  sources.forEach((s, i) => { if (sourceEnabled(s)) enabled.push(i); });
  if (enabled.length <= 1) return;
  const currIdx = enabled.indexOf(currentSource);
  const nextIdx = (currIdx + 1) % enabled.length;
  currentSource = enabled[nextIdx];
  fallbackMovedSelection = false;
  syncSourceSelection(linksEl, currentSource);
  updateHeader();
  load();
}

function showNoStream(opts: { blocked?: boolean; title?: string; text?: string; hijack?: boolean; keepFrame?: boolean } = {}) {
  /* Blocked is the default: the auto-cycling "no session" panel is the one case that opts out. */
  const blocked = opts.blocked !== false;
  const hijack = Boolean(opts && opts.hijack);
  loaderEl?.classList.add("hidden");
  noStreamEl?.classList.add("visible");
  if (nsActionsEl) nsActionsEl.hidden = !blocked;
  if (nsStayBtn) nsStayBtn.hidden = !hijack;
  setStreamOnScreen(false);
  if (!(opts && opts.keepFrame)) {
    playerEl?.querySelector("iframe")?.remove();
    playerEl?.querySelector("video")?.remove();
  }
  if (blocked) {
    stopNS();
    if (noStreamTitleEl) noStreamTitleEl.textContent = (opts && opts.title) || (hijack ? HIJACK_TITLE : BLOCKED_TITLE);
    if (noStreamTextEl) noStreamTextEl.textContent = (opts && opts.text) || (hijack ? HIJACK_COPY : BLOCKED_COPY_TEXT);
  } else {
    startNS();
  }
}

function hideNoStream() {
  noStreamEl?.classList.remove("visible");
  if (nsActionsEl) nsActionsEl.hidden = true;
  if (nsStayBtn) nsStayBtn.hidden = true;
  stopNS();
}

function setStreamOnScreen(on) {
  document.body.classList.toggle('has-stream', on);
  const card = $('nowPlayingCard');
  if (card) card.hidden = !on || !stageBox?.querySelector('iframe, video');
  // keep screen awake only while a stream is actually on-screen
  if(on) requestScreenWakeLock().catch(()=>{});
  else syncScreenWakeLock();
}

// ── Keep the display awake only while the main cockpit stream is visible.
var screenWakeLock = null;
var screenWakeFallbackVideo = null;
async function requestScreenWakeLock(){
  // Native Wake Lock (Chrome/Android, Safari 16.4+)
  try{
    if('wakeLock' in navigator){
      if(screenWakeLock && !screenWakeLock.released) return true;
      screenWakeLock = await navigator.wakeLock.request('screen');
      screenWakeLock.addEventListener('release', ()=>{ screenWakeLock = null; });
      // iOS/Safari drops lock on visibility hide — re-arm handled below
      return true;
    }
  }catch(_){}
  // iOS <16.4 fallback: silent looping video tricks WebKit into keeping screen on (NoSleep)
  try{
    if(!screenWakeFallbackVideo){
      const v = document.createElement('video');
      v.setAttribute('playsinline',''); v.setAttribute('webkit-playsinline','');
      v.muted = true; v.loop = true; v.playsInline = true; v.autoplay = true;
      v.style.cssText='position:fixed;top:-10px;left:-10px;width:1px;height:1px;opacity:0.01;pointer-events:none;';
      // 1px silent mp4 — tiny data-uri so it works offline
      v.src = 'data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAAIZnJlZQAAAu1tZGF0AAAAsAAAAEAGAEcEBwoAAAAPhYb+ABgAAAAEABAAAAAQABAAAAAQABAAAAAQABAAAAAQABAAAAAQABAAAAAQAAAAEAAAAP8AAP8A/wD/AP8A/wD/AP8A/wD/AP8A/wD/AP8A/wD/AP8A';
      document.body.appendChild(v);
      screenWakeFallbackVideo = v;
    }
    await screenWakeFallbackVideo.play().catch(()=>{});
    return true;
  }catch(_){ return false; }
}
function releaseScreenWakeLock(){
  try{ if(screenWakeLock && !screenWakeLock.released) screenWakeLock.release().catch(()=>{}); }catch(_){}
  screenWakeLock = null;
  try{ if(screenWakeFallbackVideo) screenWakeFallbackVideo.pause(); }catch(_){}
}
function syncScreenWakeLock(){
  const want = document.body.classList.contains('has-stream');
  if(want) requestScreenWakeLock().catch(()=>{}); else releaseScreenWakeLock();
}
document.addEventListener('visibilitychange', ()=>{
  if(document.visibilityState === 'visible') syncScreenWakeLock();
  else { /* Safari releases on hide — will re-request on show */ }
});
// Release events belong to the WakeLockSentinel, not navigator.wakeLock.
// Try immediately on load (will be blocked without gesture on most browsers — caught below)
// + re-try on the very first user tap/key anywhere so it IS active as soon as they interact,
// even before they hit Play. Once a stream is on, syncScreenWakeLock keeps it held.
window.setTimeout(()=>{ requestScreenWakeLock().catch(()=>{}); }, 800);
['click','touchstart','pointerdown','keydown','touchend'].forEach(ev=>{
  document.addEventListener(ev, ()=>{
    // if a stream is already on, this arms it; if not, it pre-warms so the next Play is instant
    requestScreenWakeLock().catch(()=>{});
  }, { once:true, passive:true, capture:true });
});

function setLoaderText(text) {
  const el = $("loaderText");
  if (el) el.textContent = text;
}

function iframeCommitted(f) {
  if (!f || !f.isConnected) return false;
  try {
    const href = f.contentWindow ? f.contentWindow.location.href : "";
    return href !== "" && href !== "about:blank";
  } catch (_) {
    return true;
  }
}

function isStrippedEmbed(url: string): boolean {
  return typeof url === 'string' && (
    url.includes('/api/stream/weellz-embed') ||
    url.includes('/api/stream/embdlol-embed') ||
    url.includes('/api/stream/strmfree-embed') ||
    url.includes('/api/stream/ppv-embed')
  );
}

/* A provider's anti-embed check can read an EMPTY referrer as "sandboxed": ehgembxe answers
   no-referrer with "Remove sandbox attributes on the iframe tag" and mounts no player, while the
   same token plays with an origin referrer (verified in a real browser, not headless). 'origin'
   sends only our domain — enough to look embedded, and no path or query ever leaves the site.
   Stripped weellz/embdlol embeds run inside an explicit sandbox with no-referrer so popup/navigation
   attempts are browser-blocked and direct HLS segment requests send no Referer. */
function makeStreamIframe(url, rp, sandboxDirect = false, directStripped = false) {
  const f = document.createElement("iframe");
  f.src = url;
  f.allow = IFRAME_ALLOW;
  f.setAttribute('allow', IFRAME_ALLOW);
  f.allowFullscreen = true;
  if (sandboxDirect) {
    // Only the explicitly selected stripped StreamFree variant is sandboxed.
    if (directStripped) f.setAttribute('sandbox', 'allow-scripts');
    f.setAttribute('scrolling', 'no');
    f.referrerPolicy = 'strict-origin-when-cross-origin';
  } else if (isStrippedEmbed(url)) {
    f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
    f.referrerPolicy = 'origin';
  } else {
    f.referrerPolicy = rp || "origin";
  }
  f.title = "Live stream";
  return f;
}

function watchFrameNavigation(f, token, isSettled) {
  let navs = 0;
  f.addEventListener("load", () => {
    if (token !== playerLoadToken || !isSettled()) return;
    navs++;
    if (navs === 1) return;
    showNoStream({ hijack: true, keepFrame: true });
  });
}

function attemptSource(token, order, idx, startedAt, linkIdx = 0, triedDynamic = new Set<number>()) {
  if (token !== playerLoadToken) return;
  if (idx >= order.length) return showNoStream({ text: BLOCKED_COPY });
  const sourceIndex = order[idx];
  const candidate = sources[sourceIndex];
  /* Never automatically fail over from another source onto an off-air Weelo feed; direct clicks (idx === 0) still open weellz.live's player. */
  if (idx > 0 && candidate?.special && !isCustom(sourceIndex) && specialDown(candidate)) {
    attemptSource(token, order, idx + 1, startedAt, 0, triedDynamic);
    return;
  }
  const pool = linkPool(sourceIndex);
  if (linkIdx >= pool.length) {
    const missing = !triedDynamic.has(sourceIndex) ? missingTokens(sourceIndex) : [];
    if (missing.length) {
      triedDynamic.add(sourceIndex);
      setLoaderText('Checking backup feed…');
      void Promise.all(missing.map(link => resolveDynamicLink(link.url as string))).then(() => {
        if (token === playerLoadToken) attemptSource(token, order, idx, startedAt, linkIdx, triedDynamic);
      });
      return;
    }
    /* A chip with nothing upstream says so instead of silently playing another provider. */
    if (!idx && !isCustom(sourceIndex) && (sources[sourceIndex].gated || sources[sourceIndex].embdlol || sources[sourceIndex].weelo)) return showNoStream({ title: 'No link upstream', text: 'This feed has no channel upstream right now.' });
    attemptSource(token, order, idx + 1, startedAt, 0, triedDynamic);
    return;
  }

  const targetUrl = pool[linkIdx];
  setLoaderText(!idx && !linkIdx ? "Establishing feed…" : idx === order.length - 1 && linkIdx === pool.length - 1 ? "Every feed is unreachable…" : "Switching link…");

  const f = makeStreamIframe(requestPlayerAutoplay(targetUrl), sources[sourceIndex].rp, Boolean(sources[sourceIndex].sandboxDirect), Boolean(sources[sourceIndex].sandboxDirect && sources[sourceIndex].stripped));
  let settled = false;

  const reveal = () => {
    const first = !settled;
    settled = true;
    if (currentSource !== sourceIndex) {
      currentSource = sourceIndex;
      fallbackMovedSelection = true;
      syncSourceSelection(linksEl, currentSource);
      updateHeader();
      if (first) audience.track('fallback');
    }
    playingSource = sourceIndex;
    if (first) {
      const shown = displaySource(sources[sourceIndex]);
      audience.track('play', `${shown.provider}|${shown.title}`);
    }
    rememberGoodLink(sources[sourceIndex].id, targetUrl);
    f.classList.add('loaded');
    setStreamOnScreen(true);
    requestScreenWakeLock().catch(()=>{});
    window.setTimeout(() => {
      if (token === playerLoadToken) loaderEl?.classList.add('hidden');
    }, 180);
  };

  /* A minted token can die between minting and the frame's request (ehgembxe's last ~15-30s), and
     the provider answers the dead one with a 403 "Link Expired" page. That is worth ONE fresh mint,
     not a jump to another provider: the address was right, only the credential aged out. */
  const dynamicPath = (sources[sourceIndex].links || []).find((link) => link.addressing === 'dynamic' && cachedDynamicUrl(link.url || '') === targetUrl)?.url;

  const advance = (removed = true) => {
    if (token !== playerLoadToken || settled) return;
    settled = true;
    if (removed) {
      const failed = displaySource(sources[sourceIndex]);
      audience.track('fail', `${failed.provider}|${failed.title}`);
      f.remove();
    }
    if (dynamicPath) {
      /* Drop the cached (now dead) credential so the next attempt mints a new one. */
      delete healthState.dynamic[dynamicPath];
      if (!freshMints.has(dynamicPath)) {
        freshMints.add(dynamicPath);
        attemptSource(token, order, idx, Date.now(), 0, triedDynamic);
        return;
      }
      freshMints.delete(dynamicPath);
    }
    attemptSource(token, order, idx, startedAt, linkIdx + 1, triedDynamic);
  };

  let loaded = false;

  f.onload = () => {
    loaded = true;
    if (iframeCommitted(f)) reveal();
  };
  f.onerror = () => advance();

  watchFrameNavigation(f, token, () => settled);

  /* A live provider answers in a second or two, so an address that has committed no document at all
     after 4s is dead and the next link is tried. A committed frame is kept even without a load
     event: ehgembxe's player runs a wasm challenge and never fires one, and discarding it there
     threw away a working feed. The 9s ceiling reveals whatever committed, else moves on. */
  window.setTimeout(() => {
    if (settled) return;
    if (!loaded && !iframeCommitted(f)) advance();
  }, NAV_SOFT_MS);
  window.setTimeout(() => {
    if (settled) return;
    if (f.isConnected && iframeCommitted(f)) {
      // Committed only at the ceiling: the feed started, but slowly.
      const slow = displaySource(sources[sourceIndex]);
      audience.track('slow', `${slow.provider}|${slow.title}`);
      reveal();
    } else advance();
  }, NAV_TIMEOUT_MS);

  stageBox?.appendChild(f);
  setStreamOnScreen(true);
}

function load() {
  const card = $('nowPlayingCard');
  if (card) card.hidden = true;
  const token = ++playerLoadToken;
  playingSource = -1;
  loaderEl?.classList.remove("hidden");
  hideNoStream();
  setLoaderText(LOADER_LINES[Math.floor(Math.random() * LOADER_LINES.length)]);
  playerEl?.querySelector("iframe")?.remove();
  playerEl?.querySelector("video")?.remove();

  const videoMime = streamOverride.type === 'webm' ? 'video/webm' : streamOverride.type === 'mp4' ? 'video/mp4' : '';
  if (streamOverride.active && streamOverride.url) {
    if (relaysDisabled && isStreamRelayUrl(streamOverride.url)) {
      showNoStream({ blocked: true, title: 'Stream relay disabled', text: 'Race Control has disabled relay playback.' });
      return;
    }
    const f = document.createElement(videoMime ? 'video' : 'iframe') as HTMLVideoElement & HTMLIFrameElement;
    if (videoMime) {
      f.controls = true;
      f.autoplay = true;
      f.playsInline = true;
      f.preload = 'metadata';
      f.setAttribute('playsinline', '');
      f.setAttribute('webkit-playsinline', '');
      f.setAttribute('x5-playsinline', '');
      f.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0';
      const s = document.createElement('source');
      s.src = streamOverride.url;
      s.type = videoMime;
      f.appendChild(s);
      f.oncanplay = () => {
        if (token === playerLoadToken) {
          loaderEl?.classList.add('hidden');
        }
      };
      f.onerror = () => {
        if (token === playerLoadToken) showNoStream({ text: BLOCKED_COPY });
      };
    } else {
      f.src = streamOverride.url;
      f.allow = IFRAME_ALLOW;
      f.setAttribute('allow', IFRAME_ALLOW);
      f.allowFullscreen = true;
      /* Same rule as a source iframe: an empty referrer can be read as a sandboxed frame. */
      f.referrerPolicy = 'origin';
      f.title = "Live stream";
      f.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0;opacity:0;transition:opacity .7s ease';
      f.onload = () => {
        if (token !== playerLoadToken || f.style.opacity === '1') return;
        if (!iframeCommitted(f)) return;
        f.style.opacity = '1';
        window.setTimeout(() => {
          if (token === playerLoadToken) loaderEl?.classList.add('hidden');
        }, 180);
      };
      {
        let settled = false;
        let navs = 0;
        const wasSettled = () => settled;
        const origLoad = f.onload;
        f.onload = (e) => {
          origLoad.call(f, e);
          if (f.style.opacity === '1') settled = true;
        };
        f.addEventListener("load", () => {
          if (token !== playerLoadToken || !wasSettled()) return;
          navs++;
          if (navs === 1) return;
          showNoStream({ hijack: true, keepFrame: true });
        });
      }
      window.setTimeout(() => {
        if (token !== playerLoadToken || !f.isConnected || f.style.opacity === '1') return;
        if (iframeCommitted(f)) {
          f.style.opacity = '1';
          loaderEl?.classList.add('hidden');
          return;
        }
        f.remove();
        showNoStream({ text: BLOCKED_COPY });
      }, NAV_TIMEOUT_MS);
    }
    stageBox?.appendChild(f);
    setStreamOnScreen(true);
    return;
  }

  // Auto-discovered URLs are represented internally as custom links, but they
  // must not bypass the session schedule. No ordinary source plays between
  // windows; Race Control's explicit stream override above remains available.
  if (!isStreamAvailable(currentSession)) {
    sessionWindowBlocked = true;
    showNoStream({ blocked: false });
    return;
  }
  sessionWindowBlocked = false;

  if (autoStreamsActive && !sources.some(sourceEnabled)) {
    showNoStream({ blocked: true, title: autoWindowState === 'closed' ? 'Auto-Streams paused' : 'No automatic streams available', text: autoWindowState === 'closed' ? 'Automatic discovery runs during race weekends. Your manual sources remain saved.' : 'No supported provider has published a Formula 1 feed yet. Auto-Streams will check again shortly.' });
    return;
  }
  const selectedSource = sources[currentSource];
  if (!isCustom()) {
    if (selectedSource?.embdlol && !catalogues.embdlol[selectedSource.embdlol] && !cataloguesReady) {
      setLoaderText('Loading channels…');
      return void ensureEmbOnly().then(() => {
        if (!catalogues.embdlol[selectedSource.embdlol!]) return loadCatalogues();
      }).then(() => token === playerLoadToken && load());
    }
    if (selectedSource?.special && !streamWindowState.active && !cataloguesReady) {
      setLoaderText('Checking live feeds…');
      return void refreshWeeloFeeds().then(() => token === playerLoadToken && load());
    }
  }
  const directWeeloSelected = isWeeloSourceLive(selectedSource);
  const directEmbSelected = Boolean(selectedSource?.embdlol && catalogues.embdlol[selectedSource.embdlol]);
  if (selectedSource?.special && !isCustom() && !streamWindowState.active && (specialDown(selectedSource) || (!isStreamAvailable(currentSession) && !directWeeloSelected))) {
    showNoStream({ blocked: false });
    return;
  }
  if (!isCustom() && !isStreamAvailable(currentSession) && !catalogues.weellz?.anyLive && !directWeeloSelected && !directEmbSelected) {
    showNoStream({ blocked: false });
    return;
  }

  normalizeCurrentSource();
  const order = sourceFallbackOrder(sources, currentSource);
  if (!order.length) {
    showNoStream({
      blocked: true,
      title: "Every feed is switched off",
      text: "Race control has disabled all stream sources. Nothing to play until one is re-enabled."
    });
    return;
  }
  /* An EMB chip waits only for the fast EMB catalogue; a pasted link never waits for anything. */
  if (sources[currentSource]?.embdlol && !catalogues.embdlol[sources[currentSource].embdlol!] && !cataloguesReady && !isCustom()) {
    setLoaderText('Loading channels…');
    return void ensureEmbOnly().then(() => {
      if (!catalogues.embdlol[sources[currentSource].embdlol!]) return loadCatalogues();
    }).then(() => token === playerLoadToken && load());
  }

  /* A dynamic provider has no address until its token is fetched, so fetch it first — otherwise the
     ladder skips the chip and plays a different provider. */
  const missing = missingTokens(currentSource);
  if (missing.length) {
    setLoaderText('Fetching a token…');
    return void Promise.all(missing.map((link) => resolveDynamicLink(link.url as string))).then((urls) => {
      if (token !== playerLoadToken) return;
      urls.some(Boolean) ? load() : attemptSource(token, order, 0, performance.now(), 0, new Set([currentSource]));
    });
  }
  attemptSource(token, order, 0, performance.now());
}

/* ═══════════════ 7. OPTIONAL RACE-CONTROL SNAPSHOT ═══════════════ */
/* Playback feeds and motorsport data are fetched directly by the browser.
   Race Control supplies compact config snapshots over a push-only update
   stream; if Render is unavailable the site continues with local defaults and
   its last saved snapshot. No visitor analytics, heartbeat, or polling. */
let streamOverride = { active: false, url: null, type: null, label: null };
let lastOverrideToastKey = '';

function updateOverridePill(override) {
  const pill = document.getElementById('overridePill');
  if (!pill) return;
  if (override && override.active) {
    pill.className = 'wplayer-live active';
    pill.textContent = `● Override · ${override.label || (override.type || 'custom').toUpperCase()}`;
  } else {
    const live = getCurrentLiveSession();
    pill.className = 'wplayer-live';
    pill.textContent = live ? 'Live' : 'No live session';
  }
}

function safeHttpsUrl(value) {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' ? url.href : null;
  } catch (_) {
    return null;
  }
}

function applyStreamOverride(override) {
  const url = safeHttpsUrl(override?.url);
  const next = {
    active: Boolean(override?.active && url),
    url,
    type: String(override?.type || 'custom').slice(0, 12),
    label: String(override?.label || '').replace(/[\x00-\x1f<>]/g, '').trim().slice(0, 80) || null
  };
  const prevActive = streamOverride.active;
  const changed = next.active !== streamOverride.active || next.url !== streamOverride.url || next.type !== streamOverride.type;
  streamOverride = next;
  updateOverridePill(streamOverride);
  updateHeader();
  if (!changed) return;

  const toastKey = streamOverride.active ? `${streamOverride.type}:${streamOverride.url}` : 'inactive';
  if (toastKey !== lastOverrideToastKey) {
    lastOverrideToastKey = toastKey;
    if (streamOverride.active) showToast(`Race Control override active · ${overrideDisplayName()}`, 'warning');
    else if (prevActive) showToast('Race Control override ended · normal feed restored.', 'success');
  }
  load();
}

function applyStreamWindow(payload) {
  const active = payload?.active === true;
  const next = {
    active,
    reason: active ? String(payload?.reason || '').slice(0, 120) : '',
    startedAt: active ? Number(payload?.startedAt) || Date.now() : null,
    updatedAt: Number(payload?.updatedAt) || null
  };
  const activeChanged = next.active !== streamWindowState.active;
  const detailsChanged = activeChanged || next.reason !== streamWindowState.reason || next.startedAt !== streamWindowState.startedAt;
  if (!detailsChanged) return;
  streamWindowState = next;
  // Force Live changes the server's discovery gate even outside race weekends.
  if (activeChanged && sourceConfigKnown && autoConfig && autoStreamsActive !== (autoConfig.autoStreams === true || next.active)) {
    // Force Live temporarily enables discovery even when manual mode was saved.
    applySourceConfig(autoConfig);
  } else if (activeChanged && autoStreamsActive) {
    autoEpoch++; autoNextCheckAt = 0; scheduleAutoCheck(true);
  }
  updateHeader();
  updateCurrentStreamButton();
  if (!activeChanged || streamOverride.active) return;
  const hasActiveMedia = Boolean(playerEl?.querySelector('iframe, video')) && !noStreamEl?.classList.contains('visible');
  if (next.active) {
    if (!hasActiveMedia) load();
    return;
  }
  const selectedSource = sources[currentSource];
  const directWeeloSelected = isWeeloSourceLive(selectedSource);
  const directEmbSelected = Boolean(selectedSource?.embdlol && catalogues.embdlol[selectedSource.embdlol]);
  const stillAllowed = selectedSource?.special && !isCustom()
    ? (!specialDown(selectedSource) && (isStreamAvailable(currentSession) || directWeeloSelected))
    : (isStreamAvailable(currentSession) || Boolean(catalogues.weellz?.anyLive) || directWeeloSelected || directEmbSelected);
  if (!hasActiveMedia || !stillAllowed) load();
}

function applyMaintenanceMode(state, { fresh = false } = {}) {
  // Cached state may be stale while Race Control is offline; only a live
  // snapshot can redirect a public session into maintenance.
  if (fresh && state?.active && !/^\/maintenance(?:\.html)?\/?$/.test(location.pathname)) {
    location.replace('/maintenance');
  }
}

/* Names, links and visibility live in features/chips.ts, fetched on the first snapshot. */
let autoConfig: any = null;
let applyingSiteConfig = false;
let autoEpoch = 0;
let autoApplyRevision = 0;
let relayPlaybackStopped = false;
let autoNextCheckAt = 0;
let autoEntries: any[] = [];
function paintAutoSourceConfig(startManual = false) {
  const payload = autoConfig;
  const revision = ++autoApplyRevision;
  void import('./features/chips').then(({ applySourceConfig: applyChips }) => {
    if (revision !== autoApplyRevision) return;
    applyChips({ ...payload, autoStreams: autoStreamsActive, autoEntries }, {
      sources, current: () => currentSource,
      setCurrent: (index) => { currentSource = index; },
      usable: (source) => Boolean(source) && sourceEnabled(source),
      normalize: normalizeCurrentSource,
      render: () => { renderButtons(); updateHeader(); }, reload: load
    });
    renderButtons({ quiet: true });
    multiViewerControl?.sync?.();
    const frame = stageBox?.querySelector('iframe');
    if (relaysDisabled && (relayPlaybackStopped || (frame && isStreamRelayUrl(frame.getAttribute('src'))))) { relayPlaybackStopped = false; load(); }
    if ((startManual && !autoStreamsActive || playerLoadToken === 0) && !stageBox?.querySelector('iframe, video') && !noStreamEl?.classList.contains('visible')) load();
  }).catch(() => {
    // A blocked or stale lazy chunk must not leave the startup spinner forever.
    // Do not disturb an already playing stream or a newer configuration.
    if (revision === autoApplyRevision && !stageBox?.querySelector('iframe, video') && !noStreamEl?.classList.contains('visible')) {
      showNoStream({ title: 'Sources unavailable', text: 'The source controls could not load. Refresh the page to try again.' });
    }
  });
}
function scheduleAutoCheck(controlUpdate = false) {
  if (applyingSiteConfig) return;
  if (autoStreamsActive && (controlUpdate || !document.hidden) && Date.now() >= autoNextCheckAt) {
    autoNextCheckAt = Infinity;
    void refreshAutoStreams(controlUpdate);
  }
}
async function refreshAutoStreams(controlUpdate = false) {
  if (!autoStreamsActive || (document.hidden && !controlUpdate)) return;
  const epoch = autoEpoch;
  // Also prevents repeated site-configuration updates from multiplying requests while one is pending.
  autoNextCheckAt = Infinity;
  try {
    // The backend answers from a ready-made snapshot and always revalidates, so an
    // unchanged poll is an empty 304. A control update forces revalidation too.
    const response = await fetchWithTimeout(`${STREAM_API}/api/stream/auto`, { headers: { Accept: 'application/json' }, ...(controlUpdate ? { cache: 'no-cache' } : {}) }, 35000);
    if (!response.ok) throw new Error('Auto-Streams unavailable');
    const json = await response.json();
    if (epoch !== autoEpoch || !autoStreamsActive) return;
    const window = json.window;
    if (!window || typeof window.active !== 'boolean' || !Number.isFinite(window.serverTime) || !Number.isFinite(window.nextCheckAt)) throw new Error('Race schedule unavailable');
    autoNextCheckAt = Date.now() + Math.max(10000, Math.min(12 * 60 * 60_000, window.nextCheckAt - window.serverTime));
    autoWindowState = window.active ? 'active' : window.reason === 'schedule-unavailable' ? 'unavailable' : 'closed';
    autoFocusKnown = Boolean(window.focusSession && typeof window.focusSession.slug === 'string' && window.focusSession.slug);
    autoWindowStart = Number.isFinite(window.start) ? window.start : null;
    if (window.active) {
      const hosts: Record<string, string[]> = { weelo: ['weellz.live'], ppv: ['taifood-blog.asia'], strmfree: ['strmfree.st', 'streamfree.top'], embdlol: ['realembeds.xyz', 'embdlol.st'], bintv: ['bintv-sources.pages.dev', 'bintvccs.pages.dev', 'bintvapps.pages.dev'], timstreams: ['ehgembxe.cfd', 'shoewiki.click', 'prodigyliquise.ddns.net'], cdnlive: ['cdnlivetv.tv'], wikisport: ['siempreon.shop', 'taifood-blog.asia', 'embedsports.me', 'tvpclive.com', 'thedaddy.li'], westream: ['westreamf1.com'], ehgembxe: ['ehgembxe.cfd'] };
      const nextEntries = (Array.isArray(json.streams) ? json.streams : []).slice(0, 200).filter((row: any) => {
        if (!row || !/^auto-(weelo|ppv|strmfree|embdlol|bintv|timstreams|cdnlive|wikisport|westream|ehgembxe)-[a-f0-9]{16}$/.test(row.id) || typeof row.label !== 'string' || !hosts[row.provider]) return false;
        try {
          const url = new URL(row.url);
          if (url.protocol !== 'https:' || url.username || url.password || url.port || !hosts[row.provider].includes(url.hostname)) return false;
          if (row.provider === 'bintv') {
            // BinTV's player wrapper only. The full watch page is never embedded.
            if (url.hostname === 'bintvccs.pages.dev' || url.hostname === 'bintvapps.pages.dev') return url.pathname === '/' && !url.hash && [...url.searchParams.keys()].every(k => k === 'src') && url.searchParams.getAll('src').length === 1 && /^[a-z0-9-]{1,150}$/.test(url.searchParams.get('src') || '');
            if (url.pathname !== '/' || url.hash || [...url.searchParams.keys()].some(k => k !== 'id') || url.searchParams.getAll('id').length !== 1) return false;
            const id = url.searchParams.get('id') || '';
            if (!/^[A-Za-z0-9_-]{1,4000}$/.test(id)) return false;
            const decoded = atob(id.replace(/-/g, '+').replace(/_/g, '/'));
            const player = new URL(decoded);
            if (player.protocol !== 'https:' || player.username || player.password || player.port || player.hash) return false;
            // BinTV's own player page for its feed sources carries one base64url payload.
            if (player.hostname === 'bintvccs.pages.dev' || player.hostname === 'bintvapps.pages.dev') return player.pathname === '/player/' && [...player.searchParams.keys()].every(k => k === 'd') && player.searchParams.getAll('d').length === 1 && /^[A-Za-z0-9_-]{1,3000}$/.test(player.searchParams.get('d') || '');
            return ['ehgembxe.cfd', 'shoewiki.click', 'prodigyliquise.ddns.net'].includes(player.hostname) && !player.search && /^\/bintv\/[a-z0-9-]{1,160}$/i.test(player.pathname);
          }
          if (row.provider === 'strmfree') return !url.search && !url.hash && /^\/embed\/[a-z0-9-]{1,40}\/[a-z0-9_%.-]{1,180}$/i.test(url.pathname) && !url.pathname.includes('..');
          if (row.provider === 'timstreams') return !url.search && !url.hash && /^\/[a-z0-9-]{1,160}$/i.test(url.pathname);
          if (row.provider === 'cdnlive') return url.pathname === '/api/v1/channels/player/' && ['Sky Sports F1 FHD UK', 'DAZN F1 FHD'].includes(url.searchParams.get('name') || '');
          if (row.provider === 'wikisport') return (url.hostname === 'siempreon.shop' && url.pathname === '/fslivepro.php') || (url.hostname === 'taifood-blog.asia' && /^\/embed\/[a-z0-9_/%-]+$/i.test(url.pathname)) || (url.hostname === 'embedsports.me' && /^\/streams\/[a-z0-9_-]+$/i.test(url.pathname)) || (url.hostname === 'tvpclive.com' && /^\/embed\/stream-[0-9]+\.php$/i.test(url.pathname)) || (url.hostname === 'thedaddy.li' && /^\/stream\/stream-[0-9]+\.php$/i.test(url.pathname));
          if (row.provider === 'westream') return url.href === 'https://westreamf1.com/westreamf1.php';
          if (row.provider === 'ehgembxe') return /^ehgembxe\/f596f98r-(?:7758|4089|5690)$/.test(row.resolvePath || '') && url.href === `https://ehgembxe.cfd/${row.resolvePath.slice('ehgembxe/'.length)}`;
          return true;
        } catch { return false; }
      });
      // Do not unmount an active player just because the provider's next listing changes or fails.
      const playing = sources[currentSource];
      const playingEntryId = playing?.sandboxDirect ? playing.id.replace(/-sandbox$/, '') : playing?.id;
      if (playing?.managedAuto && !['matchora','zlive'].includes(playing.autoProvider || '') && !(playing.controlKey && disabledAutoKeys.has(playing.controlKey)) && stageBox?.querySelector('iframe, video') && !nextEntries.some((entry: any) => entry.id === playingEntryId)) {
        const previous = autoEntries.find((entry: any) => entry.id === playingEntryId);
        if (previous) nextEntries.push(previous);
      }
      autoEntries = nextEntries;
    } else {
      // Closed discovery must remove stale chips immediately. Preserve only an
      // already-playing source that is still allowed by the session gate.
      const playing = sources[currentSource];
      const playingId = playing?.sandboxDirect ? playing.id.replace(/-sandbox$/, '') : playing?.id;
      const keepPlaying = playing?.managedAuto && !['matchora','zlive'].includes(playing.autoProvider || '') && isStreamAvailable(currentSession) && Boolean(stageBox?.querySelector('iframe, video'));
      autoEntries = keepPlaying ? autoEntries.filter((entry: any) => entry.id === playingId) : [];
    }
    // When the weekend closes, retain any already-open player; stop discovery without interrupting it.
    paintAutoSourceConfig();
    if (!autoEntries.length && !streamOverride.active && !stageBox?.querySelector('iframe, video') && noStreamEl?.classList.contains('visible')) load();
  } catch {
    if (epoch !== autoEpoch || !autoStreamsActive) return;
    // Nothing loaded yet: retry quickly instead of leaving the viewer waiting.
    autoNextCheckAt = Date.now() + (autoEntries.length ? 60_000 : 10_000);
    if (!autoEntries.length) autoWindowState = 'unavailable';
    renderButtons({ quiet: true });
    multiViewerControl?.sync?.();
    if (!autoEntries.length && !streamOverride.active && !stageBox?.querySelector('iframe, video') && noStreamEl?.classList.contains('visible')) load();
  }
}
function applySourceConfig(payload) {
  const wasActive = autoStreamsActive;
  const firstConfig = !sourceConfigKnown;
  sourceConfigKnown = true;
  autoConfig = payload;
  disabledSourceIds = new Set<string>(payload?.disabled || []);
  const nextDisabledAutoKeys = new Set<string>(payload?.autoDisabled || []);
  // Hiding a feed is local and must not trigger a provider refresh that can
  // replace unrelated sources. Only re-enabling may need a fresh server list.
  const autoVisibilityEnabled = [...disabledAutoKeys].some(key => !nextDisabledAutoKeys.has(key));
  disabledAutoKeys = nextDisabledAutoKeys;
  if (autoVisibilityEnabled) { autoEpoch++; autoNextCheckAt = 0; }
  const wasRelayDisabled = relaysDisabled;
  relaysDisabled = payload?.relaysDisabled === true;
  if (!wasRelayDisabled && relaysDisabled) {
    // Stop active relayed media immediately, including hidden/parked players.
    stageBox?.querySelectorAll('iframe').forEach(frame => { if (isStreamRelayUrl(frame.getAttribute('src'))) { relayPlaybackStopped = true; frame.src = 'about:blank'; } });
    multiViewerControl?.disableRelays?.();
  }
  autoStreamsActive = payload?.autoStreams === true || streamWindowState.active;
  if (wasActive !== autoStreamsActive) { autoEpoch++; autoNextCheckAt = 0; }
  // Hide newly disabled sources immediately, before the lazy catalogue module resolves.
  // Preserve the old selection until the catalogue applies, so it can stop/reload
  // a player whose source was disabled rather than silently leaving it playing.
  const previousSelection = currentSource;
  renderButtons({ quiet: true });
  currentSource = previousSelection;
  if (!autoStreamsActive) {
    autoEntries = []; autoWindowState = 'unknown'; autoWindowStart = null; autoFocusKnown = false;
    paintAutoSourceConfig(firstConfig);
    if (wasActive || firstConfig) {
      void loadCatalogues().then(() => { renderButtons({ quiet: true }); updateCurrentStreamButton(); });
      if (!document.hidden) void loadProviderHealth();
    }
    return;
  }
  paintAutoSourceConfig();
  scheduleAutoCheck(wasActive !== autoStreamsActive || autoVisibilityEnabled);
}

function applySiteConfig(input: unknown, { fresh = false } = {}) {
  const config = parseSiteConfig(input);
  if (!config) return;
  if (fresh && config.failover && applyFailover(config.failover.active)) return;
  // Apply relay safety first and coalesce the snapshot's related changes into
  // one discovery request instead of starting one per changed field.
  applyingSiteConfig = true;
  try {
    if (config.sources) applySourceConfig(config.sources);
    if (config.streamWindow) applyStreamWindow(config.streamWindow);
    if (config.streamOverride) applyStreamOverride(config.streamOverride);
    if (PUBLIC_NEWS_ENABLED && Array.isArray(config.news)) applyNewsUpdate(config.news, fresh);
    if (fresh) applyMaintenanceMode(config.maintenance, { fresh: true });
    if (config.pages) void import('./features/page-gate').then((m) => m.applyPageGate(config, { fresh: false }));
  } finally {
    applyingSiteConfig = false;
  }
  if (config.sources || config.streamWindow) scheduleAutoCheck(true);
}

let siteConfigRefreshPromise = null;
let lastSiteConfigRefreshAt = 0;

function acceptFreshSiteConfig(input: unknown) {
  const config = parseSiteConfig(input);
  if (!config) return false;
  siteConfigVersion = config.version || '';
  const saved = { savedAt: Date.now(), config };
  try { store.set(SITE_CONFIG_CACHE_KEY, JSON.stringify(saved)); } catch (_) {}
  applySiteConfig(config, { fresh: true });
  if (siteConfigEventSource && siteConfigVersion !== siteConfigStreamVersion) {
    // Reopen so the stream URL carries the version we hold now.
    siteConfigEventSource.close();
    siteConfigEventSource = null;
    connectSiteConfigEvents();
  }
  return true;
}

async function refreshSiteConfig({ force = false } = {}) {
  if (siteConfigRefreshPromise) return siteConfigRefreshPromise;
  const now = Date.now();
  if (!force && now - lastSiteConfigRefreshAt < SITE_CONFIG_FOCUS_COOLDOWN_MS) return false;
  lastSiteConfigRefreshAt = now;

  const pending = (async () => {
    try {
      const response = await fetchWithTimeout(`${STREAM_API}/api/site/config`, {
        cache: 'no-cache',
        credentials: 'omit',
        headers: { Accept: 'application/json' }
      }, SITE_CONFIG_TIMEOUT_MS);
      if (!response.ok) throw new Error(`Race Control returned ${response.status}`);
      acceptFreshSiteConfig(await response.json());
      return true;
    } catch (_) {
      // The site remains usable from its local/default data when the optional
      // Race Control service is offline; this fallback does not poll.
      updateNewsStatus(false);
      return false;
    }
  })();

  siteConfigRefreshPromise = pending;
  try {
    return await pending;
  } finally {
    if (siteConfigRefreshPromise === pending) siteConfigRefreshPromise = null;
  }
}

function connectSiteConfigEvents() {
  if (siteConfigEventSource) return;
  if (typeof window.EventSource !== 'function') {
    void refreshSiteConfig({ force: true });
    return;
  }

  try {
    // The stream URL carries the snapshot version we already hold; the backend
    // sends nothing while it still matches, so a reconnect costs almost no data.
    const stream = new window.EventSource(audience.withSummary(siteConfigVersion ? `${SITE_CONFIG_UPDATES_URL}?v=${encodeURIComponent(siteConfigVersion)}` : SITE_CONFIG_UPDATES_URL));
    siteConfigEventSource = stream;
    siteConfigStreamVersion = siteConfigVersion;
    stream.addEventListener('config', (event) => {
      try {
        acceptFreshSiteConfig(JSON.parse(event.data));
      } catch (_) {
        updateNewsStatus(false);
      }
    });
    stream.addEventListener('error', () => {
      // EventSource performs its own bounded reconnect. No heartbeat or
      // application-level polling is added while Race Control is unavailable.
      updateNewsStatus(false);
    });
  } catch (_) {
    siteConfigEventSource = null;
    void refreshSiteConfig({ force: true });
  }
}

function bootstrapSiteConfig() {
  let cached = null;
  try {
    const saved = JSON.parse(store.get(SITE_CONFIG_CACHE_KEY) || 'null');
    if (saved?.config && Number.isFinite(Number(saved.savedAt)) && Date.now() - Number(saved.savedAt) <= SITE_CONFIG_CACHE_MAX_AGE_MS) cached = saved;
  } catch (_) {}

  // Paint a local snapshot immediately, then use a single config-only stream
  // for the authoritative snapshot and subsequent Race Control edits.
  if (cached) {
    siteConfigVersion = typeof cached.config.version === 'string' ? cached.config.version : '';
    applySiteConfig(cached.config, { fresh: false });
  }
  connectSiteConfigEvents();
}

function refreshSiteConfigOnReturn() {
  if (document.hidden) return;
  if (typeof window.EventSource === 'function') connectSiteConfigEvents();
  else void refreshSiteConfig();
}

document.addEventListener('visibilitychange', refreshSiteConfigOnReturn, { passive: true });
window.addEventListener('focus', refreshSiteConfigOnReturn, { passive: true });
window.addEventListener('online', refreshSiteConfigOnReturn, { passive: true });

/* ═══════════════ 9. CLOCKS & COUNTDOWN ═══════════════ */
function updateCountdown() {
  if (!countdownEl) return;
  const live = getCurrentLiveSession();
  if (live && (live.forced || inScheduledSessionWindow(live.session, Date.now()))) {
    const startedAt = live.forced ? (streamWindowState.startedAt || Date.now()) : live.session.ts;
    const elapsed = Math.max(0, Date.now() - startedAt);
    const h = Math.floor(elapsed / 3600000);
    const m = Math.floor((elapsed % 3600000) / 60000);
    const s = Math.floor((elapsed % 60000) / 1000);
    const p = (v) => String(v).padStart(2, "0");
    countdownEl.textContent = `${live.event.name} ${live.session.name} · ${live.forced ? 'FORCED LIVE' : 'LIVE NOW'} (${h > 0 ? h + ':' : ''}${p(m)}:${p(s)})`;
    return;
  }
  const n = getNextSession();
  if (!n) {
    countdownEl.textContent = "No upcoming session";
    return;
  }
  const diff = n.session.ts - Date.now();
  if (diff <= 0) {
    countdownEl.textContent = `${n.event.name} ${n.session.name} · Lights out!`;
    return;
  }
  const T = Math.floor(diff / 1000);
  const d = Math.floor(T / 86400);
  const h = Math.floor((T % 86400) / 3600);
  const m = Math.floor((T % 3600) / 60);
  const s = T % 60;
  const p = (v) => String(v).padStart(2, "0");
  countdownEl.textContent = `${n.event.name} ${n.session.name} · ${d > 0 ? d + "d " : ""}${p(h)}:${p(m)}:${p(s)}`;
}

function updateClocks() {
  if (document.hidden) return;
  if (clockEl) clockEl.textContent = clockFormat.format(Date.now());
  updateCountdown();
  updateWatchSessionState();
}

/* ═══════════════ 10. CUSTOM ACCESSIBLE SELECT COMPONENTS ═══════════════ */
function populate() {
  syncActiveSession();
  updateWatchSessionState();
  updateCurrentStreamButton();
}

function updateSessions() {
  if (!sessionSelect) return;
  sessionSelect.innerHTML = "";
  currentEvent.sessions.forEach((s) => {
    const o = document.createElement("option");
    o.value = s.slug;
    o.textContent = s.name;
    if (s.slug === currentSession.slug) o.selected = true;
    if (isSessionEnded(s)) {
      o.disabled = true;
      o.textContent = s.name + " (ended)";
    }
    sessionSelect.appendChild(o);
  });
}

/* ═══════════════ 11. TICKER & SCROLL EFFECTS ═══════════════ */
(function initTicker() {
  const items = [
    "Live multi-source switching",
    "Zero ads · privacy-first",
    "Championship telemetry",
    "Session results archive",
    "12 team liveries",
    "Built for race weekends",
    "Every practice, quali & race"
  ];
  const html = [...items, ...items].map((t) => `<span>${t}</span>`).join("");
  const tickerTrack = $("tickerTrack");
  if (!tickerTrack) return;
  tickerTrack.innerHTML = html;
  // CSS handles the transform-only loop and reduced-motion behavior, avoiding
  // a per-frame JavaScript layout read.
})();

const navEl = $('nav');
const navToggle = $('navToggle');
const mobileMenu = $('mobileMenu');

function closeNav() {
  mobileMenu?.classList.remove('open');
  navToggle?.setAttribute('aria-expanded', 'false');
  navToggle?.setAttribute('aria-label', 'Open navigation');
}

navToggle?.addEventListener('click', () => {
  const open = !mobileMenu?.classList.contains('open');
  mobileMenu?.classList.toggle('open', open);
  navToggle.setAttribute('aria-expanded', String(open));
  navToggle.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
});

mobileMenu?.querySelectorAll<HTMLElement>('a').forEach((link) => link.addEventListener('click', closeNav));
document.addEventListener('click', (event) => {
  if (!navEl?.contains(event.target as Node)) closeNav();
});
addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeNav();
});

const revealEls = document.querySelectorAll<HTMLElement>('.rv');
if ('IntersectionObserver' in window) {
  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('in');
        io.unobserve(entry.target);
      }
    });
  }, { threshold: 0.1, rootMargin: '0px 0px -6% 0px' });
  revealEls.forEach((element) => io.observe(element));
} else {
  revealEls.forEach((element) => element.classList.add('in'));
}

const progressEl = $('progress');
const heroLayer = $('heroLayer');
const breakLayer = $('breakLayer');

/* Scroll metrics are cached, not measured.
   The previous version called document.documentElement.scrollHeight and
   getBoundingClientRect() inside every animation frame, which forces the browser to finish
   layout before it can answer - the classic cause of a hitch while scrolling. Page height and
   the break section's offset are now recomputed only when the document actually changes size
   (resize, route swap, content arriving), and every style write is skipped when unchanged. */
let pageHeight = 0;
let breakTop = 0;
let breakHeight = 0;
let lastProgress = -1;
let lastHeroY = -1;
let lastBreakY = -1;
let lastStuck = null;
let ticking = false;
let measureScheduled = false;

function measureLayout() {
  pageHeight = document.documentElement.scrollHeight;
  const breakHost = !liteMotion ? breakLayer?.parentElement : null;
  if (breakHost) {
    const rect = breakHost.getBoundingClientRect();
    breakTop = rect.top + scrollY;
    breakHeight = rect.height;
  } else {
    breakTop = 0;
    breakHeight = 0;
  }
}

function scheduleMeasure() {
  if (measureScheduled) return;
  measureScheduled = true;
  requestAnimationFrame(() => {
    measureScheduled = false;
    measureLayout();
    paintScroll();
  });
}

function paintScroll() {
  const y = scrollY;
  const height = innerHeight;
  const stuck = y > 40 || activeView !== 'home';
  if (stuck !== lastStuck) {
    navEl?.classList.toggle('stuck', stuck);
    lastStuck = stuck;
  }
  if (progressEl) {
    const progress = pageHeight > height ? Math.min(1, Math.max(0, y / (pageHeight - height))) : 0;
    if (progress !== lastProgress) {
      progressEl.style.transform = 'scaleX(' + progress + ')';
      lastProgress = progress;
    }
  }
  if (!liteMotion && heroLayer && y < height * 1.3) {
    if (y !== lastHeroY) {
      heroLayer.style.transform = `translate3d(0,${y * 0.38}px,0) scale(1.06)`;
      lastHeroY = y;
    }
  }
  if (breakHeight && !liteMotion) {
    const top = breakTop - y;
    if (top < height && top + breakHeight > 0) {
      const p = (height - top) / (height + breakHeight);
      const offset = Math.round((p - 0.5) * 90);
      if (offset !== lastBreakY) {
        breakLayer.style.transform = `translate3d(0,${offset}px,0) scale(1.1)`;
        lastBreakY = offset;
      }
    }
  }
}

function onScroll() {
  if (ticking || document.hidden) return;
  ticking = true;
  requestAnimationFrame(() => {
    paintScroll();
    ticking = false;
  });
}

addEventListener('scroll', onScroll, { passive: true });
addEventListener('resize', () => {
  if (innerWidth > 900) closeNav();
  scheduleMeasure();
}, { passive: true });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) scheduleMeasure();
});

/* Content arrives after load (grids, standings, news) and route swaps change page height, so
   re-measure when the body actually resizes instead of on every frame. */
if ('ResizeObserver' in window) {
  new ResizeObserver(scheduleMeasure).observe(document.body);
} else {
  addEventListener('load', scheduleMeasure, { once: true });
}
measureLayout();
paintScroll();

/* ═══════════════ 12. VIEWS & SPA ROUTER ═══════════════ */
let viewSwapTimer = null;

function routeFromPath(path) {
  const seg = (path || '/').replace(/^\/+|\/+$/g, '').replace(/\.html$/i, '').toLowerCase();
  return ROUTES.includes(seg) ? seg : 'home';
}

function revealNow(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>('.rv').forEach((el) => el.classList.add('in'));
}

function setActiveNav(route) {
  document.querySelectorAll<HTMLElement>('.nav-links a[data-route]').forEach((a) => {
    a.classList.toggle('current', a.dataset.route === route);
  });
  document.body.dataset.view = route;
}

function syncDocumentMeta(route) {
  const path = route === 'home' ? '/' : '/' + route;
  const baseOrigin = typeof location !== 'undefined' && /^https?:/i.test(location.protocol)
    ? location.origin
    : 'https://www.freef1.online';
  const url = baseOrigin + path;
  const canonical = document.querySelector('link[rel="canonical"]');
  if (canonical) canonical.setAttribute('href', url);
  const ogUrl = document.querySelector('meta[property="og:url"]');
  if (ogUrl) ogUrl.setAttribute('content', url);
  const ogTitle = document.querySelector('meta[property="og:title"]');
  const title = route === 'home' ? (streamOverride.active ? overrideDisplayName() : currentEvent.name) + ' - FreeF1' : (VIEW_TITLES[route] || document.title);
  if (ogTitle) ogTitle.setAttribute('content', title);
}

function showView(route, { push = true, scroll = true } = {}) {
  /* A route without an in-page view (the cockpit) is a page load, not a swap. */
  if (route === 'cockpit' || !VIEWS[route]) {
    setActiveNav(route);
    document.body.dataset.view = route;
    return;
  }
  const next = $(VIEWS[route]);
  const prev = $(VIEWS[activeView]);
  if (!next) return;
  const changed = route !== activeView;
  if (push) {
    const url = route === 'home' ? '/' : '/' + route;
    if (location.pathname !== url) history.pushState({ view: route }, '', url);
  }
  if (route === 'replays') loadReplays();
  document.title = route === 'home' ? (streamOverride.active ? overrideDisplayName() : currentEvent.name) + " - FreeF1" : VIEW_TITLES[route];
  syncDocumentMeta(route);
  setActiveNav(route);
  closeNav();
  if (!changed) {
    if (scroll) scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  activeView = route;
  clearTimeout(viewSwapTimer);
  const startVT = !reduceMotion && typeof (document as Document & { startViewTransition?: (cb: () => void) => unknown }).startViewTransition === 'function'
    ? (document as Document & { startViewTransition: (cb: () => void) => unknown }).startViewTransition.bind(document)
    : null;
  if (startVT) {
    startVT(() => {
      if (prev) {
        prev.hidden = true;
        prev.classList.remove('is-leaving', 'is-active');
      }
      next.hidden = false;
      if (scroll) scrollTo({ top: 0, behavior: 'instant' });
      next.classList.add('is-active');
      if (route !== 'home') revealNow(next);
      document.body.classList.remove('view-swapping');
      onScroll();
    });
    return;
  }
  document.body.classList.add('view-swapping');
  prev?.classList.add('is-leaving');
  prev?.classList.remove('is-active');

  viewSwapTimer = window.setTimeout(() => {
    if (prev) {
      prev.hidden = true;
      prev.classList.remove('is-leaving');
    }
    next.hidden = false;
    if (scroll) scrollTo({ top: 0, behavior: 'instant' });
    void next.offsetWidth;
    next.classList.add('is-active');
    if (route !== 'home') revealNow(next);
    document.body.classList.remove('view-swapping');
    onScroll();
  }, VIEW_SWAP_MS);
}

function navigate(route) {
  showView(route, { push: true, scroll: true });
}

document.addEventListener('click', (event) => {
  const a = (event.target as HTMLElement).closest<HTMLElement>('a[data-route]');
  if (!a) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
  event.preventDefault();
  navigate(a.dataset.route);
});

document.addEventListener('click', (event) => {
  const a = (event.target as HTMLElement).closest<HTMLElement>('a[href^="#"]');
  if (!a || activeView === 'home') return;
  const id = a.getAttribute('href').slice(1);
  const target = document.getElementById(id);
  if (!target) return;
  event.preventDefault();
  showView('home', { push: true, scroll: false });
  window.setTimeout(() => target.scrollIntoView({ behavior: reduceMotion ? 'instant' : 'smooth' }), VIEW_SWAP_MS + 40);
});

addEventListener('popstate', () => showView(routeFromPath(location.pathname), { push: false, scroll: true }));

(function initView() {
  const route = routeFromPath(location.pathname);
  /* A parked view (/replays) or any unknown path resolves to home; drop the dead URL too.
     /cockpit is its own document, so it keeps its URL. */
  const stray = route === 'home' && location.pathname.replace(/\/+$/, '') !== '' && !/\/cockpit\.html$/i.test(location.pathname);
  history.replaceState({ view: route }, '', stray ? '/' : location.pathname + location.search + location.hash);
  if (route === 'cockpit') {
    setActiveNav('cockpit');
    document.body.dataset.view = 'cockpit';
    return;
  }
  if (route === 'home') {
    setActiveNav('home');
    syncDocumentMeta('home');
    return;
  }
  const next = $(VIEWS[route]);
  const home = $(VIEWS.home);
  if (home) {
    home.hidden = true;
    home.classList.remove('is-active');
  }
  if (next) {
    next.hidden = false;
    next.classList.add('is-active');
  }
  activeView = route;
  if (next) revealNow(next);
  setActiveNav(route);
  document.title = VIEW_TITLES[route];
  syncDocumentMeta(route);
})();

/* ═══════════════ 13. ACCORDIONS & INFO TABS ═══════════════ */
/* Opening a row is now a class toggle. The height animation lives in CSS (grid-template-rows),
   so no scrollHeight is read and nothing has to be written inline. */
document.querySelectorAll<HTMLElement>('.acc-q').forEach((btn) => {
  if (!btn.hasAttribute('aria-expanded')) btn.setAttribute('aria-expanded', 'false');
  btn.addEventListener('click', () => {
    const item = btn.parentElement;
    const was = item?.classList.contains('active');
    item?.closest('.acc-wrap')?.querySelectorAll<HTMLElement>('.acc-item').forEach((i) => {
      i.classList.remove('active');
      i.querySelector<HTMLElement>('.acc-q')?.setAttribute('aria-expanded', 'false');
    });
    if (item && !was) {
      item.classList.add('active');
      btn.setAttribute('aria-expanded', 'true');
    }
    scheduleMeasure();
  });
});

function openPanel(id) {
  document.querySelectorAll<HTMLElement>('.panel').forEach((p) => p.classList.toggle('active', p.id === id));
  document.querySelectorAll<HTMLElement>('#infoTabs [role="tab"]').forEach((t) => {
    const active = t.dataset.panel === id;
    t.classList.toggle('active', active);
    t.setAttribute('aria-selected', String(active));
  });
}

document.querySelectorAll<HTMLElement>('#infoTabs [role="tab"]').forEach((t) => {
  t.addEventListener('click', () => openPanel(t.dataset.panel));
});

document.querySelectorAll<HTMLElement>('[role="tablist"]').forEach((tabList) => {
  tabList.addEventListener('keydown', (event: KeyboardEvent) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const tabs = [...tabList.querySelectorAll<HTMLElement>('[role="tab"]')];
    const current = tabs.indexOf(document.activeElement as HTMLElement);
    if (current < 0) return;
    event.preventDefault();
    const next = event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? tabs.length - 1
        : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    tabs[next].focus();
  });
});

document.querySelectorAll<HTMLElement>('.foot-links button[data-panel]').forEach((b) => {
  b.addEventListener('click', () => {
    openPanel(b.dataset.panel);
    navigate('info');
  });
});

/* ═══════════════ 20. NEWS FEED VIEW ═══════════════ */

function newsFromPayload(payload) {
  if (Array.isArray(payload)) return payload;
  return Array.isArray(payload?.news) ? payload.news : Array.isArray(payload?.items) ? payload.items : [];
}

function updateNewsStatus(online) {
  if (!newsStatusEl) return;
  newsStatusEl.textContent = online ? 'NEWS · LIVE' : 'NEWS · OFFLINE';
  newsStatusEl.classList.toggle('is-live', online);
  newsStatusEl.classList.toggle('is-offline', !online);
}

function renderNews(items) {
  if (!newsFeedEl) return;
  const list = newsFromPayload(items).filter((item) => item && item.title && item.body).slice(0, 8);
  if (!list.length) {
    newsFeedEl.innerHTML = '<div class="state">No news updates yet. Check back soon.</div>';
    return;
  }
  const fragment = document.createDocumentFragment();
  list.forEach((item, index) => {
    const article = document.createElement('article');
    article.className = 'news-item';
    article.style.animation = `fadeUp .55s var(--ease) ${index * 55}ms both`;
    article.innerHTML = `<div class="news-meta"><span class="news-tag">${escapeHtml(item.tag || 'Race Control')}</span><time class="news-date" datetime="${escapeHtml(new Date(Number(item.createdAt) || Date.now()).toISOString())}">${escapeHtml(formatNewsDate(item.createdAt))}</time></div>
      <h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.body)}</p>`;
    fragment.appendChild(article);
  });
  newsFeedEl.replaceChildren(fragment);
}

let lastNewsSignature = null;
function applyNewsUpdate(payload, online = true) {
  const list = newsFromPayload(payload).filter((item) => item && item.title && item.body).slice(0, 8);
  const signature = JSON.stringify(list.map((item) => [
    String(item.id || ''), String(item.title), String(item.body), String(item.tag || ''),
    Number(item.createdAt) || null, Number(item.updatedAt) || null
  ]));
  // A Force Live, source, or maintenance edit also carries the public news
  // array. Leave the existing DOM untouched unless its visible content changed.
  if (signature !== lastNewsSignature) {
    renderNews(list);
    lastNewsSignature = signature;
  }
  updateNewsStatus(online);
}

function updateCurrentStreamButton() {
  const live = getCurrentLiveSession();
  const btn = $("currentStreamBtn");
  const lbl = btn?.querySelector("span");
  if (!btn || !lbl) return;
  if (live) {
    btn.removeAttribute("aria-disabled");
    lbl.textContent = `Live now · ${live.session.name}`;
  } else {
    btn.setAttribute("aria-disabled", "true");
    lbl.textContent = "No live session";
  }
  if (!streamOverride.active) updateOverridePill(streamOverride);
}

$("currentStreamBtn")?.addEventListener("click", () => {
  const live = getCurrentLiveSession();
  if (!live) return;
  currentEvent = live.event;
  currentSession = live.session;
  resetSessionState();
  currentSource = preferredSourceIndex();
  updateSessions();
  updateHeader();
  renderButtons();
  load();
  updateCurrentStreamButton();
  document.getElementById('watch')?.scrollIntoView({ behavior: 'smooth' });
});

eventSelect?.addEventListener("change", () => {
  const ev = calendar.find((e) => e.slug === eventSelect.value);
  if (!ev || ev.sessions.every(isSessionEnded)) return;
  currentEvent = ev;
  currentSession = ev.sessions.find((s) => !isSessionEnded(s)) || ev.sessions[0];
  resetSessionState();
  currentSource = preferredSourceIndex();
  updateSessions();
  updateHeader();
  renderButtons();
  load();
  updateCurrentStreamButton();
});

sessionSelect?.addEventListener("change", () => {
  const s = currentEvent.sessions.find((s) => s.slug === sessionSelect.value);
  if (!s || isSessionEnded(s)) return;
  currentSession = s;
  resetSessionState();
  currentSource = preferredSourceIndex();
  updateHeader();
  renderButtons();
  load();
});

/* ═══════════════ 21. TEAM LIVERY SYSTEM ═══════════════ */
const tOverlay = $("teamSelectOverlay");
const tGrid = $("teamGrid");

/* ═══ Custom livery ═══
   Stored as freef1_team = 'custom' plus the chosen hex in freef1_team_color, so a custom
   shade survives reloads the same way a team does. Any #rgb / #rrggbb is accepted; a 3-digit
   code is expanded so the whole app gets a value CSS can mix. */
const CUSTOM_TEAM_ID = 'custom';
const CUSTOM_COLOR_KEY = 'freef1_team_color';
const CUSTOM_DEFAULT = '#E10600';

function normaliseHex(value) {
  const raw = String(value || '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(raw)) return '#' + raw.split('').map((c) => c + c).join('').toUpperCase();
  if (/^[0-9a-f]{6}$/i.test(raw)) return '#' + raw.toUpperCase();
  return null;
}

function customColor() {
  return normaliseHex(store.get(CUSTOM_COLOR_KEY)) || CUSTOM_DEFAULT;
}

function applyCustomColor(hex, { persist = true } = {}) {
  const clean = normaliseHex(hex);
  if (!clean) return false;
  if (persist) {
    store.set(CUSTOM_COLOR_KEY, clean);
    store.set('freef1_team', CUSTOM_TEAM_ID);
  }
  applyTeamTheme(CUSTOM_TEAM_ID, clean);
  paintCustomCard();
  syncColorInputs(clean);
  return true;
}

/* Keep the picker and the hex field showing the colour that is actually applied. Skipped while
   the field has focus so it does not fight somebody mid-type. */
function syncColorInputs(hex: string) {
  const picker = $('liveryColorPicker');
  const field = $('liveryColorHex');
  if (picker) picker.value = hex;
  if (field && document.activeElement !== field) {
    field.value = hex;
    field.classList.remove('is-invalid');
  }
}

/* Repaint just the "Own colour" swatch card — used while the picker is being dragged, so the
   card never lags behind the value the cockpit is already showing. */
function paintCustomCard() {
  const hex = customColor();
  const card = tGrid?.querySelector<HTMLElement>(`.tcard[data-team="${CUSTOM_TEAM_ID}"]`);
  if (!card) return;
  card.style.setProperty('--tc', hex);
  const badge = card.querySelector<HTMLElement>('.tbadge');
  if (badge) {
    badge.style.background = `linear-gradient(140deg,${hex},${shade(hex, -50)})`;
    badge.style.color = inkOn(hex);
  }
}

function paintTheme(color) {
  const rs = document.documentElement.style;
  rs.setProperty('--team', color);
  rs.setProperty('--team-2', shade(color, 36));
  rs.setProperty('--team-ink', inkOn(color));
  rs.setProperty('--red-glow', color + '70');
  dispatchEvent(new CustomEvent('freef1themechange', { detail: { color } }));
}

function applyTeamTheme(id, overrideColor?: string) {
  if (id === CUSTOM_TEAM_ID) {
    paintTheme(overrideColor || customColor());
  } else {
    const t = teams.find((x) => x.id === id) || teams[0];
    paintTheme(t.color);
  }
  document.querySelectorAll<HTMLElement>('.tcard').forEach((c) => c.classList.toggle('on', c.dataset.team === id));
}

function teamBadge(t) {
  const light = luma(t.color) > 0.7;
  const fill = light
    ? 'linear-gradient(140deg,#1c1e24,#0b0c0f)'
    : `linear-gradient(140deg,${t.color},${shade(t.color, -50)})`;
  const ring = light
    ? `box-shadow:inset 0 0 0 1.5px ${t.color},0 8px 20px -8px rgba(0,0,0,.8);`
    : '';
  if (!t.logo) {
    return `<div class="tbadge mark" style="background:${fill};${ring}color:${t.text}">${FREEF1_MARK}</div>`;
  }
  const s1 = TEAM_LOGO(t.logo, 48);
  const s2 = TEAM_LOGO(t.logo, 96);
  return `<div class="tbadge has-logo" style="background:${fill};${ring}color:${light ? '#fff' : t.text}">
    <img src="${s1}" srcset="${s1} 1x, ${s2} 2x" width="48" height="48" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">
    <span class="tabbr" aria-hidden="true">${t.abbr}</span></div>`;
}

function renderTeamGrid() {
  if (!tGrid) return;
  tGrid.innerHTML = '';
  teams.forEach((t) => {
    const c = document.createElement('div');
    c.className = 'tcard';
    c.dataset.team = t.id;
    c.setAttribute('role', 'button');
    c.tabIndex = 0;
    c.setAttribute('aria-label', `Choose ${t.name} livery`);
    c.style.setProperty('--tc', t.color);
    c.innerHTML = `${teamBadge(t)}<div class="tname">${t.name}</div><div class="tick">✓</div>`;
    c.querySelector<HTMLElement>('.tbadge img')?.addEventListener('error', (event) => {
      const badge = (event.target as HTMLElement).parentElement;
      badge.classList.remove('has-logo');
      (event.target as HTMLElement).remove();
    }, { once: true });
    const choose = () => {
      applyTeamTheme(t.id);
      store.set('freef1_team', t.id);
    };
    c.addEventListener('click', choose);
    c.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        choose();
      }
    });
    tGrid.appendChild(c);
  });

  /* Own-colour card sits last and mirrors the team cards, so choosing it feels identical. */
  const hex = customColor();
  const custom = document.createElement('div');
  custom.className = 'tcard tcard-custom';
  custom.dataset.team = CUSTOM_TEAM_ID;
  custom.setAttribute('role', 'button');
  custom.tabIndex = 0;
  custom.setAttribute('aria-label', 'Use your own livery colour');
  custom.style.setProperty('--tc', hex);
  custom.innerHTML = `<div class="tbadge mark" style="background:linear-gradient(140deg,${hex},${shade(hex, -50)});color:${inkOn(hex)}">${FREEF1_MARK}</div>` +
    '<div class="tname">Own colour</div><div class="tick">✓</div>';
  const chooseCustom = () => {
    applyCustomColor(customColor());
    syncLiveryInputs();
  };
  custom.addEventListener('click', chooseCustom);
  custom.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      chooseCustom();
    }
  });
  tGrid.appendChild(custom);
}

/* ═══ Custom livery controls ═══ */
const liveryPicker = $('liveryColorPicker');
const liveryHex = $('liveryColorHex');
const liveryApply = $('liveryColorApply');
const liverySwatches = $('liverySwatches');
const LIVERY_SWATCHES = ['#E10600', '#00D2BE', '#1E41FF', '#FF8000', '#B4A07A', '#C6FF00', '#FF0080', '#F5F6F7'];

function syncLiveryInputs() {
  const hex = customColor();
  if (liveryPicker) liveryPicker.value = hex;
  if (liveryHex && document.activeElement !== liveryHex) liveryHex.value = hex;
  if (liveryHex) liveryHex.classList.remove('is-invalid');
  paintCustomCard();
  document.querySelectorAll<HTMLElement>('.tcard').forEach((c) => c.classList.toggle('on', c.dataset.team === store.get('freef1_team')));
}

if (liverySwatches) {
  LIVERY_SWATCHES.forEach((value) => {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'lc-swatch';
    dot.style.setProperty('--sw', value);
    dot.setAttribute('aria-label', `Use ${value}`);
    dot.addEventListener('click', () => applyCustomColor(value));
    liverySwatches.appendChild(dot);
  });
}

liveryPicker?.addEventListener('input', () => {
  /* Live preview while dragging the picker; committed on change. */
  if (liveryHex) liveryHex.value = liveryPicker.value.toUpperCase();
  applyTeamTheme(CUSTOM_TEAM_ID, liveryPicker.value);
  paintCustomCard();
});
liveryPicker?.addEventListener('change', () => applyCustomColor(liveryPicker.value));

liveryHex?.addEventListener('input', () => {
  const clean = normaliseHex(liveryHex.value);
  liveryHex.classList.toggle('is-invalid', !clean && liveryHex.value.trim().length > 1);
  if (clean) { applyTeamTheme(CUSTOM_TEAM_ID, clean); paintCustomCard(); }
});
const commitHex = () => {
  const clean = normaliseHex(liveryHex?.value);
  if (clean) applyCustomColor(clean);
  else syncLiveryInputs();
};
liveryHex?.addEventListener('change', commitHex);
liveryHex?.addEventListener('blur', commitHex);
liveryHex?.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    commitHex();
  }
});
liveryApply?.addEventListener('click', () => {
  const clean = normaliseHex(liveryHex?.value) || customColor();
  applyCustomColor(clean);
  if (liveryPicker) liveryPicker.value = clean;
  if (liveryHex) liveryHex.value = clean;
});

$("teamSelectBtn")?.addEventListener('click', () => {
  openModal(tOverlay);
  renderTeamGrid();
  applyTeamTheme(store.get('freef1_team') || 'default');
  syncLiveryInputs();
});
$("teamSelectClose")?.addEventListener('click', () => closeModal(tOverlay));

[$("sessionsOverlay"), $("raceTimesOverlay"), tOverlay].forEach((m) => {
  m?.addEventListener('click', (e) => {
    if (e.target === m) closeModal(m);
  });
});

addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const modal = document.querySelector<HTMLElement>('.modal.open');
    if (modal) closeModal(modal);
    return;
  }
  trapModalFocus(e);
});

/* ═══════════════ 23. APPLICATION INITIALIZATION ═══════════════ */
// Apply stored team livery
applyTeamTheme(store.get('freef1_team') || 'default');

/* Fetch fresh Weelo channel links when explicitly needed.
   CRITICAL: Never reload, unmount, or touch #player while a stream is actively on stage. */
async function refreshWeeloFeeds(): Promise<void> {
  if (autoStreamsActive) return;
  try {
    const { refreshWeeloCatalogues } = await import('./features/catalogues');
    catalogues = await refreshWeeloCatalogues({ fetchWithTimeout, backend: STREAM_API });
    cataloguesReady = true;
    const pillsChanged = !autoStreamsActive && syncWeeloSourcesFromFeed();
    if (pillsChanged) {
      renderButtons({ quiet: true });
      updateCurrentStreamButton();
    }
    /* Continuous playback guarantee: never touch #player while a stream is on screen or mounting. */
    if (isStreamPlayingOnStage() || stageBox?.querySelector('iframe, video')) return;

    const selected = sources[currentSource];
    const weeloReady = isWeeloSourceLive(selected);
    const canAutoStart = selected?.special ? (streamWindowState.active || weeloReady) : (isStreamAvailable(currentSession) || Boolean(catalogues.weellz?.anyLive));
    if (canAutoStart && noStreamEl?.classList.contains('visible') && nsRunning) {
      load();
    }
  } catch {
    /* Network hiccup during background refresh: keep existing links & playback untouched. */
  }
}

// Defer full catalogue & advisory health sync briefly so the primary video stream gets 100% network priority on boot.
window.setTimeout(() => {
  if (autoStreamsActive || !sourceConfigKnown) return;
  void loadCatalogues().then(() => {
    renderButtons({ quiet: true });
    updateCurrentStreamButton();
    const embReady = Boolean(sources[currentSource]?.embdlol && catalogues.embdlol[sources[currentSource].embdlol!]);
    if (!isStreamPlayingOnStage() && !stageBox?.querySelector('iframe, video') && (catalogues.weellz?.anyLive || embReady) && noStreamEl?.classList.contains('visible') && nsRunning) {
      load();
    }
  });
}, 250);
window.setTimeout(() => {
  if (!document.hidden && !autoStreamsActive && sourceConfigKnown) void loadProviderHealth();
}, 1500);
window.setInterval(() => {
  if (!document.hidden && !autoStreamsActive && sourceConfigKnown && !isStreamPlayingOnStage()) void loadProviderHealth();
}, 15 * 60_000);

// If Race Control is unreachable and no cached config exists, retain the manual-mode offline fallback.
window.setTimeout(() => {
  if (sourceConfigKnown || autoStreamsActive) return;
  sourceConfigKnown = true;
  renderButtons({ quiet: true });
  void loadCatalogues().then(() => { renderButtons({ quiet: true }); updateCurrentStreamButton(); });
  if (!document.hidden) void loadProviderHealth();
  if (!stageBox?.querySelector('iframe, video')) load();
}, 8000);

// The 4K address is resolved on first click; nothing here talks to Discord.
void handleResetRequest();

// Initial controls & player setup
populate();
updateHeader();
renderButtons();
// Wait for Race Control before opening any default player; auto mode may be paused.
setupCustomSelects();
updateClocks();
updateOverridePill(streamOverride);
bootstrapSiteConfig();
// Close an already-mounted player when its scheduled window ends, then reopen
// when the next one starts. Discovery continues; explicit Race Control overrides
// keep their existing behavior. Invalidating via load() also cancels pending mints.
function syncSessionPlaybackWindow() {
  const allowed = streamOverride.active || isStreamAvailable(currentSession);
  if (!allowed) {
    if (!sessionWindowBlocked || stageBox?.querySelector('iframe, video')) load();
  } else if (sessionWindowBlocked && sourceConfigKnown) {
    sessionWindowBlocked = false;
    load();
  }
}

// Background intervals
window.setInterval(() => {
  if (!document.hidden) updateClocks();
}, 1000);

window.setInterval(() => {
  syncActiveSession();
  syncSessionPlaybackWindow();
  if (!document.hidden) {
    updateCurrentStreamButton();
    if (autoStreamsActive) scheduleAutoCheck();
  }
}, 30000);

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    syncActiveSession();
    syncSessionPlaybackWindow();
    updateClocks();
    updateCurrentStreamButton();
    if (autoStreamsActive) scheduleAutoCheck();
  }
}, { passive: true });


// Read-only feature dependencies; mutable values are live getters, not stale snapshots.
export const featureContext = {
  fetchJson,
  JOLPI,
  SITE_SEASON,
  hexFor,
  escapeHtml,
  readApiFallback,
  fadeSwapContent,
  inkOn,
  store,
  FOLLOW_KEY,
  TEAM_ALIAS,
  teams,
  mapPool,
  schedule,
  fmtPts,
  ageFrom,
  TEAM_LOGO,
  fmtDob,
  applyTeamTheme,
  closeModal,
  openModal,
  fetchWithTimeout,
  scheduleAnimationFrame,
  RADIO_RC_STORE_KEY,
  OPENF1_API,
  radioRcTimeFmt,
  showToast,
  liteMotion,
  hex2rgb,
  get currentEvent() { return currentEvent; },
  get currentSession() { return currentSession; },
  sources,
  get relaysDisabled() { return relaysDisabled; },
  get sourceConfigKnown() { return sourceConfigKnown; },
  get autoStreamsActive() { return autoStreamsActive; },
  get autoWindowState() { return autoWindowState; },
  get autoWindowStart() { return autoWindowStart; },
  get currentSource() { return currentSource; },
  get activeView() { return activeView; },
  isStreamAvailable,
  get disabledSources() { return new Set(sources.filter((s) => s.hidden).map((s) => s.id)); },
  specialState,
  renderButtons,
  isSpecialDown: specialDown,
  buildUrl,
  /* Leaving the grid asks for the top stream again: the source row can change while the grid is
     up, and the player must come back on whatever it points at now. */
  reloadTop: (index: number) => {
    const at = index >= 0 && sources[index] && sourceEnabled(sources[index]) ? index : sources.findIndex((s) => sourceEnabled(s));
    if (at < 0) return;
    currentSource = at;
    fallbackMovedSelection = false;
    renderButtons();
    updateHeader();
    load();
  },
  BACKEND_API,
};
export type FeatureContext = typeof featureContext;

/* The Grid and Driver Standings moved to /drivers and /standings, so the cockpit no
   longer downloads the championship chunk: its standings list, driver grid and the
   profile sheet it opened all live on those pages now. */
/* Replays are a separate, lazily-loaded chunk: the index is ~40 KB gzipped and only matters to
   someone who opens the view. */
let replaysLoaded = false;
function loadReplays() {
  if (replaysLoaded) return;
  replaysLoaded = true;
  void import('./features/replays').then((m) => m.init(featureContext)).catch(() => { replaysLoaded = false; });
}
if (routeFromPath(location.pathname) === 'replays') loadReplays();
lazyButton('sessionsBtn', () => import('./features/results').then(m => m.init(featureContext)));
lazyButton('raceTimesBtn', () => import('./features/race-times').then(m => m.init(featureContext)));
const loadRadio = (() => {
  let task: Promise<unknown> | undefined;
  return () => task ??= import('./features/radio').then(m => m.init(featureContext)).catch(error => { task = undefined; throw error; });
})();
lazyButton('radioRcBtn', loadRadio);
lazyButton('copyDiagnosticsBtn', () => import('./features/diagnostics').then(m => m.init(featureContext)));
if (!liteMotion) onIdle(() => import('./features/canvas').then(m => m.init(featureContext)));

/* The rail's Championship card links straight to /standings; nothing to scroll to. */

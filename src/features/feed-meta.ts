/* How a cockpit source is presented in a feed list. The multiviewer's "Add streams" library and
   the cockpit's theater source drawer both read from here, so a feed is named, described,
   grouped and badged identically in the two places. */

import { DRIVER_PORTRAIT, headshot } from '../data/driver-portraits';

export type FeedCategory = 'broadcast' | 'onboard' | 'data';
export type BadgeKind = 'driver' | 'f1' | 'sky' | 'tracker' | 'data' | 'tv';

export interface FeedMeta {
  title: string;
  subtitle: string;
  category: FeedCategory;
  driverKey: string | null;
  badgeKind: BadgeKind;
}

export function emptyMultiviewMessage(configKnown: boolean, autoEnabled: boolean, state: string, start: number | null, now = Date.now(), feeds = 'Multiview'): string {
  if (!configKnown) return 'Checking Auto-Streams status…';
  if (!autoEnabled) return 'Auto-Streams is disabled. The restart time is not available.';
  if (state === 'closed') {
    if (start && Number.isFinite(start) && start > now) {
      const date = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(start);
      return `Auto-Streams is paused. Scheduled to resume ${date}.`;
    }
    return 'Auto-Streams is paused. The next start time is not available yet.';
  }
  if (state === 'unknown') return 'Checking when Auto-Streams will be available…';
  if (state === 'unavailable') return 'Auto-Streams is unavailable. The schedule or stream providers could not be loaded.';
  return `Auto-Streams is enabled, but no supported ${feeds} feeds are available right now.`;
}

const DRIVER_MATCHERS: [string, RegExp][] = [
  ['antonelli', /\b(antonelli|kimi)\b/i],
  ['russell', /\b(russell|george)\b/i],
  ['leclerc', /\b(leclerc|charles)\b/i],
  ['hamilton', /\b(hamilton|lewis)\b/i],
  ['norris', /\b(norris|lando)\b/i],
  ['piastri', /\b(piastri|oscar)\b/i],
  ['verstappen', /\b(verstappen|max)\b/i],
  ['hadjar', /\b(hadjar|isack)\b/i],
  ['lawson', /\b(lawson|liam)\b/i],
  ['lindblad', /\b(lindblad|arvid)\b/i],
  ['tsunoda', /\b(tsunoda|yuki)\b/i],
  ['gasly', /\b(gasly|pierre)\b/i],
  ['colapinto', /\b(colapinto|franco)\b/i],
  ['ocon', /\b(ocon|esteban)\b/i],
  ['bearman', /\b(bearman|ollie|oliver)\b/i],
  ['hirakawa', /\b(hirakawa|ryo)\b/i],
  ['hulkenberg', /\b(hulkenberg|hülkenberg|nico)\b/i],
  ['bortoleto', /\b(bortoleto|gabriel)\b/i],
  ['sainz', /\b(sainz|carlos)\b/i],
  ['albon', /\b(albon|alex|alexander)\b/i],
  ['alonso', /\b(alonso|fernando)\b/i],
  ['stroll', /\b(stroll|lance)\b/i],
  ['perez', /\b(perez|pérez|checo|sergio)\b/i],
  ['bottas', /\b(bottas|valtteri)\b/i],
];

export function describeFeed(source: { id?: string; label: string; special?: string; stripped?: boolean }): FeedMeta {
  const raw = String(source.label || '').trim();
  const low = raw.toLowerCase();
  const withStripped = (sub: string) => (source.stripped ? `${sub} · Stripped` : sub);

  if (/drivers?\s*track|driver\s*tracker|pit\s*lane|tracker/i.test(raw) || source.id === 'weelo-drivers' || source.id === 'weelo-stripped-drivers') {
    return {
      title: /drivers?\s*track$/i.test(raw) ? 'Driver Tracker' : raw,
      subtitle: withStripped('Live GPS map'),
      category: 'data',
      driverKey: null,
      badgeKind: 'tracker',
    };
  }

  if (/data\s*channel|telemetry|timing/i.test(raw) || source.id === 'weelo-data' || source.id === 'weelo-stripped-data' || source.special === 'data') {
    return {
      title: 'Data Channel',
      subtitle: withStripped('Live timing & sectors'),
      category: 'data',
      driverKey: null,
      badgeKind: 'data',
    };
  }

  for (const [key, rx] of DRIVER_MATCHERS) {
    if (rx.test(raw) && DRIVER_PORTRAIT[key]) {
      const cleanName = raw.replace(/\s*\((onboard|weelo)\)\s*/ig, '').trim();
      return {
        title: cleanName,
        subtitle: withStripped('Onboard'),
        category: 'onboard',
        driverKey: key,
        badgeKind: 'driver',
      };
    }
  }

  if (source.special === 'onboard') {
    return {
      title: raw.replace(/\s*\((onboard|weelo)\)\s*/ig, '').trim() || raw,
      subtitle: withStripped('Onboard'),
      category: 'onboard',
      driverKey: null,
      badgeKind: 'tv',
    };
  }

  if (low.includes('sky sports')) {
    return {
      title: 'Sky Sports F1',
      subtitle: withStripped('UK · English'),
      category: 'broadcast',
      driverKey: null,
      badgeKind: 'sky',
    };
  }

  if (low.includes('international feed')) {
    return {
      title: 'International Feed',
      subtitle: withStripped('Multi-audio'),
      category: 'broadcast',
      driverKey: null,
      badgeKind: 'f1',
    };
  }

  if (low.includes('f1 tv') && low.includes('world')) {
    return {
      title: 'F1 TV Live',
      subtitle: withStripped('F1 Live · English'),
      category: 'broadcast',
      driverKey: null,
      badgeKind: 'f1',
    };
  }

  if (low.includes('f1 tv') && low.includes('show')) {
    return {
      title: 'F1 TV Shows',
      subtitle: withStripped('Pre & post-session'),
      category: 'broadcast',
      driverKey: null,
      badgeKind: 'f1',
    };
  }

  return {
    title: raw.replace(/\s*\(weelo\)\s*/ig, '').trim() || raw,
    subtitle: withStripped('Live broadcast'),
    category: 'broadcast',
    driverKey: null,
    badgeKind: low.includes('f1') ? 'f1' : 'tv',
  };
}

export const feedIcon = (name: string) => {
  const paths: Record<string, string> = {
    grid: '<path d="M100,36H56A20,20,0,0,0,36,56v44a20,20,0,0,0,20,20h44a20,20,0,0,0,20-20V56A20,20,0,0,0,100,36ZM96,96H60V60H96ZM200,36H156a20,20,0,0,0-20,20v44a20,20,0,0,0,20,20h44a20,20,0,0,0,20-20V56A20,20,0,0,0,200,36Zm-4,60H160V60h36Zm-96,40H56a20,20,0,0,0-20,20v44a20,20,0,0,0,20,20h44a20,20,0,0,0,20-20V156A20,20,0,0,0,100,136Zm-4,60H60V160H96Zm104-60H156a20,20,0,0,0-20,20v44a20,20,0,0,0,20,20h44a20,20,0,0,0,20-20V156A20,20,0,0,0,200,136Zm-4,60H160V160h36Z"/>',
    focus: '<path d="M220,48V96a12,12,0,0,1-24,0V77l-39.51,39.52a12,12,0,0,1-17-17L179,60H160a12,12,0,0,1,0-24h48A12,12,0,0,1,220,48ZM99.51,139.51,60,179V160a12,12,0,0,0-24,0v48a12,12,0,0,0,12,12H96a12,12,0,0,0,0-24H77l39.52-39.51a12,12,0,0,0-17-17Z"/>',
    mosaic: '<path d="M32 40h120v112H32zM168 40h56v48h-56zM168 104h56v48h-56zM32 168h56v48H32zM104 168h48v48h-48zM168 168h56v48h-56z"/>',
    strip: '<path d="M32 36h192v124H32zM32 176h56v44H32zM100 176h56v44h-56zM168 176h56v44h-56z"/>',
    plus: '<path d="M228,128a12,12,0,0,1-12,12H140v76a12,12,0,0,1-24,0V140H40a12,12,0,0,1,0-24h76V40a12,12,0,0,1,24,0v76h76A12,12,0,0,1,228,128Z"/>',
    maximize: '<path d="M220,48V88a12,12,0,0,1-24,0V60H168a12,12,0,0,1,0-24h40A12,12,0,0,1,220,48ZM88,196H60V168a12,12,0,0,0-24,0v40a12,12,0,0,0,12,12H88a12,12,0,0,0,0-24Zm120-40a12,12,0,0,0-12,12v28H168a12,12,0,0,0,0,24h40a12,12,0,0,0,12-12V168A12,12,0,0,0,208,156ZM88,36H48A12,12,0,0,0,36,48V88a12,12,0,0,0,24,0V60H88a12,12,0,0,0,0-24Z"/>',
    minimize: '<path d="M148,96V48a12,12,0,0,1,24,0V84h36a12,12,0,0,1,0,24H160A12,12,0,0,1,148,96ZM96,148H48a12,12,0,0,0,0,24H84v36a12,12,0,0,0,24,0V160A12,12,0,0,0,96,148Zm112,0H160a12,12,0,0,0-12,12v48a12,12,0,0,0,24,0V172h36a12,12,0,0,0,0-24ZM96,36A12,12,0,0,0,84,48V84H48a12,12,0,0,0,0,24H96a12,12,0,0,0,12-12V48A12,12,0,0,0,96,36Z"/>',
    close: '<path d="M208.49,191.51a12,12,0,0,1-17,17L128,145,64.49,208.49a12,12,0,0,1-17-17L111,128,47.51,64.49a12,12,0,0,1,17-17L128,111l63.51-63.52a12,12,0,0,1,17,17L145,128Z"/>',
    volume: '<path d="M168,32V224a8,8,0,0,1-12.91,6.31L85.25,176H40a16,16,0,0,1-16-16V96A16,16,0,0,1,40,80H85.25l69.84-54.31A8,8,0,0,1,168,32Zm32,64a8,8,0,0,0-8,8v48a8,8,0,0,0,16,0V104A8,8,0,0,0,200,96Zm32-16a8,8,0,0,0-8,8v80a8,8,0,0,0,16,0V88A8,8,0,0,0,232,80Z"/>',
    muted: '<path d="M221.92,210.62a8,8,0,1,1-11.84,10.76L168,175.09v48.6a8.29,8.29,0,0,1-3.91,7.18,8,8,0,0,1-9-.56L85.25,176H40a16,16,0,0,1-16-16V96A16,16,0,0,1,40,80H81.55L50.08,45.38A8,8,0,0,1,61.92,34.62ZM200.53,160a8.17,8.17,0,0,0,7.47-8.25V104.27A8.17,8.17,0,0,0,200.53,96a8,8,0,0,0-8.53,8v48A8,8,0,0,0,200.53,160ZM161,119.87a4,4,0,0,0,7-2.7V32.24a8.25,8.25,0,0,0-2.88-6.39,8,8,0,0,0-10-.16L111.83,59.33a4,4,0,0,0-.5,5.85ZM231.47,80A8.17,8.17,0,0,0,224,88.27v79.46a8.17,8.17,0,0,0,7.47,8.25,8,8,0,0,0,8.53-8V88A8,8,0,0,0,231.47,80Z"/>',
    check: '<path d="M232.49,80.49l-128,128a12,12,0,0,1-17,0l-56-56a12,12,0,1,1,17-17L96,183,215.51,63.51a12,12,0,0,1,17,17Z"/>',
    search: '<path d="M232.49,215.51,185,168a92.12,92.12,0,1,0-17,17l47.53,47.54a12,12,0,0,0,17-17ZM44,112a68,68,0,1,1,68,68A68.07,68.07,0,0,1,44,112Z"/>',
    tracker: '<path d="M200,164a36.07,36.07,0,0,0-33.94,24H72a28,28,0,0,1,0-56h96a44,44,0,0,0,0-88H72a12,12,0,0,0,0,24h96a20,20,0,0,1,0,40H72a52,52,0,0,0,0,104h94.06A36,36,0,1,0,200,164Zm0,48a12,12,0,1,1,12-12A12,12,0,0,1,200,212Z"/>',
    data: '<path d="M236,208a12,12,0,0,1-12,12H32a12,12,0,0,1-12-12V48a12,12,0,0,1,24,0v99l43.51-43.52a12,12,0,0,1,17,0L128,127l43-43H160a12,12,0,0,1,0-24h40a12,12,0,0,1,12,12v40a12,12,0,0,1-24,0V101l-51.51,51.52a12,12,0,0,1-17,0L96,129,44,181v15H224A12,12,0,0,1,236,208Z"/>',
    tv: '<path d="M216,64H147.31l34.35-34.34a8,8,0,1,0-11.32-11.32L128,60.69,85.66,18.34A8,8,0,0,0,74.34,29.66L108.69,64H40A24,24,0,0,0,16,88V200a24,24,0,0,0,24,24H216a24,24,0,0,0,24-24V88A24,24,0,0,0,216,64Zm8,136a8,8,0,0,1-8,8H40a8,8,0,0,1-8-8V88a8,8,0,0,1,8-8H216a8,8,0,0,1,8,8Z"/>',
  };
  return `<svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true">${paths[name] || ''}</svg>`;
};

export function renderAvatar(stream: FeedMeta, large = false): string {
  const sz = large ? ' is-lg' : '';
  if (stream.badgeKind === 'driver' && stream.driverKey) {
    const url = headshot(stream.driverKey, 96);
    const initials = stream.title
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('');
    return `<span class="mvx-avatar mvx-avatar-driver${sz}" aria-hidden="true"><b class="mvx-avatar-init">${escapeText(initials)}</b><img src="${url}" alt="" decoding="async"></span>`;
  }
  if (stream.badgeKind === 'f1') {
    return `<span class="mvx-avatar mvx-avatar-logo${sz}" aria-hidden="true"><svg viewBox="0 0 40 20" fill="none"><path d="M4 15.5 9.2 5h8.2l-1.9 3.6h-3.8l-.8 1.5h3.5l-1.7 3.2h-3.5l-1.1 2.2H4Zm14.2 0L23.4 5h8.5l-1.8 3.6h-4.9l-3.4 6.9h-3.6ZM31.4 15.5l5.2-10.5H40l-5.2 10.5h-3.4Z" fill="#E10600"/></svg></span>`;
  }
  if (stream.badgeKind === 'sky') {
    return `<span class="mvx-avatar mvx-avatar-logo is-sky${sz}" aria-hidden="true"><b>SKY</b><i>F1</i></span>`;
  }
  if (stream.badgeKind === 'tracker') {
    return `<span class="mvx-avatar mvx-avatar-icon is-tracker${sz}" aria-hidden="true">${feedIcon('tracker')}</span>`;
  }
  if (stream.badgeKind === 'data') {
    return `<span class="mvx-avatar mvx-avatar-icon is-data${sz}" aria-hidden="true">${feedIcon('data')}</span>`;
  }
  return `<span class="mvx-avatar mvx-avatar-icon${sz}" aria-hidden="true">${feedIcon('tv')}</span>`;
}

export function escapeText(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

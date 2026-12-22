/* The public main-site hostnames eligible for an explicit failover handoff. */
const MAIN_HOSTS = new Set(['freef1.online', 'www.freef1.online']);
const MAIN_ORIGIN = 'https://www.freef1.online';
const BACKUP_HOST = 'backup.freef1.online';
const BACKUP_ORIGIN = `https://${BACKUP_HOST}`;

/** Only the main site's own hostnames redirect, and only on a fresh live snapshot. */
export function failoverDestination(hostname: string, active: boolean, pathname: string, search = '', hash = ''): string | null {
  if (!MAIN_HOSTS.has(hostname.toLowerCase()) || !active) return null;
  const query = new URLSearchParams(search);
  query.set('__ff_handoff', '1');
  return `${BACKUP_ORIGIN}${pathname.startsWith('/') ? pathname : '/'}?${query.toString()}${hash}`;
}

let backupStatus: boolean | null = null;
// A redirected visitor can arrive before the backup backend receives the same
// push. Keep the neutral screen until activation is confirmed rather than flashing stale standby.
const isHandoff = typeof location !== 'undefined' && location.hostname.toLowerCase() === BACKUP_HOST && new URLSearchParams(location.search).get('__ff_handoff') === '1';
let handoffPending = isHandoff;
if (isHandoff && typeof history !== 'undefined') {
  const query = new URLSearchParams(location.search);
  query.delete('__ff_handoff');
  const remaining = query.toString();
  history.replaceState(history.state, '', `${location.pathname}${remaining ? `?${remaining}` : ''}${location.hash}`);
}

// Mobile browsers can let the real page scroll (rubber-band/momentum overscroll) behind a
// `position: fixed` overlay for a frame or two, briefly revealing content underneath. Locking
// the background scroll entirely — the same technique used for modals in app.ts — is the only
// reliable way to keep the takeover gate fully opaque on mobile, regardless of that quirk.
function setBackupGateScrollLock(active: boolean): void {
  const root = typeof document !== 'undefined' ? document.documentElement : undefined;
  const body = typeof document !== 'undefined' ? document.body : undefined;
  root?.classList?.[active ? 'add' : 'remove']('outage-locked');
  body?.classList?.[active ? 'add' : 'remove']('outage-locked');
  if (active && typeof window !== 'undefined') window.scrollTo?.(0, 0);
}

function renderBackupGate(status: boolean | null): void {
  if (typeof document === 'undefined' || typeof location === 'undefined' || location.hostname.toLowerCase() !== BACKUP_HOST) return;
  let stage = document.getElementById('backupOfflineStage');
  if (status === true) { handoffPending = false; stage?.remove(); setBackupGateScrollLock(false); return; }
  if (status === false && handoffPending) status = null;
  if (!document.body) return;
  setBackupGateScrollLock(true);
  if (!stage) {
    void import('../styles/outage.css');
    stage = document.createElement('section');
    stage.id = 'backupOfflineStage';
    stage.className = 'outage-stage';
    stage.setAttribute('role', 'region');
    stage.setAttribute('aria-labelledby', 'backupOfflineTitle');
    stage.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#0e0f11;overflow:auto;min-height:100svh;';
    document.body.appendChild(stage);
  }
  stage.innerHTML = status === null
    ? `<div class="outage-card"><h1 class="outage-title" id="backupOfflineTitle">Checking site status…</h1><p class="outage-copy">Connecting to Race Control.</p></div>`
    : `<div class="outage-card"><div class="outage-pill"><span class="outage-dot" aria-hidden="true"></span><span>Backup site · Standby</span></div><h1 class="outage-title" id="backupOfflineTitle">Backup site offline</h1><p class="outage-lead">The main site appears to be online.</p><p class="outage-copy">This backup site is available when Race Control activates it.</p><div class="outage-actions"><a class="outage-btn outage-btn-primary" href="${MAIN_ORIGIN}/">Go to main site</a><a class="outage-btn" href="https://discord.gg/KYXHCAzhN4" target="_blank" rel="noopener noreferrer">Discord</a></div></div>`;
}

export function initializeBackupGate(): void {
  renderBackupGate(backupStatus);
}

// Until fresh status arrives, show a neutral check rather than a false standby notice.
if (typeof document !== 'undefined') {
  if (document.body) initializeBackupGate();
  else document.addEventListener('DOMContentLoaded', initializeBackupGate, { once: true });
}

export function applyFailover(active: boolean): boolean {
  if (typeof location === 'undefined') return false;
  if (location.hostname.toLowerCase() === BACKUP_HOST) {
    backupStatus = active;
    renderBackupGate(active);
  }
  const target = failoverDestination(location.hostname, active, location.pathname, location.search, location.hash);
  if (!target) return false;
  location.replace(target);
  return true;
}

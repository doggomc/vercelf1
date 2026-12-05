/* Anonymous audience totals, carried on connections the page already has.
 *
 * Nothing here opens a request, sets a timer or stores anything. Two things
 * already leave the page: the live-update stream it opens to the backend, and
 * the viewer-counter socket. The page's own summary (page, screen class,
 * language) rides on the first as a short `a=` parameter. What happens in the page (chips clicked, feeds that
 * played, failed or started slowly, time on page) is counted in memory and
 * handed to the counter socket in a few small messages, and only once the
 * counter says it accepts them. Only counts and feed names travel: no
 * identifier, cookie or per-visitor record.
 *
 * The counter script hands over its socket with a `freef1:events` event and
 * asks for a last hand-over with `freef1:flush` before it closes it.
 */

const MAX_MESSAGE_CHARS = 900;
const MAX_KEYS = 40;
const MAX_COUNT = 100;
const MAX_SECONDS = 43_200;
const MIN_SEND_GAP_MS = 15 * 60 * 1000;
const MIN_BANKED_SECONDS = 60;
const MAX_SENDS = 5;
const MAX_FINAL_SENDS = 1;
const OPEN = 1; // WebSocket.OPEN

export function screenClass(width: number): string {
  return width < 768 ? 'mobile' : width < 1100 ? 'tablet' : 'desktop';
}

/** base64url of a small ASCII JSON value, safe in a URL. */
export function encodeSummary(value: unknown): string {
  return btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const view = (() => {
  if (typeof document === 'undefined' || typeof window === 'undefined') return null;
  const page = String(document.body?.dataset?.page || 'other').toLowerCase();
  const language = String((typeof navigator !== 'undefined' && navigator.language) || 'en').slice(0, 2).toLowerCase();
  return {
    p: /^[a-z0-9-]{1,32}$/.test(page) ? page : 'other',
    s: screenClass(window.innerWidth),
    l: /^[a-z]{2}$/.test(language) ? language : 'en'
  };
})();

const pending = new Map<string, number>();
let socket: WebSocket | null = null;
let sends = 0;
let lastSentAt = Date.now();
let markedAt = Date.now();
let banked = 0;
let visible = typeof document !== 'undefined' && document.visibilityState !== 'hidden';

/** Add the time the page has been visible since the last mark. */
function bank(): void {
  const now = Date.now();
  if (visible) banked = Math.min(MAX_SECONDS, banked + Math.max(0, Math.round((now - markedAt) / 1000)));
  markedAt = now;
}

function send(final = false): void {
  if (!socket || socket.readyState !== OPEN) return;
  if (sends >= MAX_SENDS + (final ? MAX_FINAL_SENDS : 0)) return;
  bank();
  if (!pending.size && banked < (final ? 1 : MIN_BANKED_SECONDS)) return;
  const message: { type: string; e?: Record<string, number>; t?: number } = { type: 'events' };
  if (pending.size) message.e = Object.fromEntries(pending);
  if (banked) message.t = banked;
  let text = JSON.stringify(message);
  while (text.length > MAX_MESSAGE_CHARS && pending.size > 1) {
    const dropped = [...pending.keys()].pop() as string;
    pending.delete(dropped);
    delete (message.e as Record<string, number>)[dropped];
    text = JSON.stringify(message);
  }
  if (text.length > MAX_MESSAGE_CHARS) return;
  pending.clear();
  banked = 0;
  sends += 1;
  lastSentAt = Date.now();
  try { socket.send(text); } catch (_) { /* the socket is gone; these counts are lost */ }
}

/** Count something that happened in the page. The label is a provider and feed name, never a person. */
export function track(type: string, label = ''): void {
  const clean = String(label).replace(/[^A-Za-z0-9 ._|-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 64);
  const key = /^[a-z]{1,12}$/.test(type) && clean ? `${type}:${clean}` : type;
  if (!pending.has(key) && pending.size >= MAX_KEYS) return;
  pending.set(key, Math.min(MAX_COUNT, (pending.get(key) || 0) + 1));
  if (socket && Date.now() - lastSentAt >= MIN_SEND_GAP_MS) send();
}

/** The page's own summary for the stream it is about to open: `a=<base64url>`. */
export function withSummary(url: string): string {
  if (!view) return url;
  return `${url}${url.includes('?') ? '&' : '?'}a=${encodeSummary({ v: 1, ...view })}`;
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('freef1:events', (event) => {
    socket = (event as CustomEvent<WebSocket>).detail || null;
    if (pending.size) send();
  });
  // The page is going away: the last chance to hand over what is pending.
  window.addEventListener('freef1:flush', () => send(true));
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => {
    bank();
    visible = document.visibilityState !== 'hidden';
    if (!visible) send();
  });
}

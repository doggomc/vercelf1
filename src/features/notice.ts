import '../styles/notice.css';
import { BACKEND_API } from '../config';

/** A native modal gives the notice keyboard focus management and Escape-to-close. */
export function showNotice(key: string): void {
  try { if (localStorage.getItem(key) === 'seen') return; } catch { try { if (sessionStorage.getItem(key) === 'seen') return; } catch { /* storage unavailable */ } }
  if (document.getElementById('strippedNotice')) return;
  const dialog = document.createElement('dialog');
  dialog.id = 'strippedNotice';
  dialog.className = 'notice-dialog';
  dialog.setAttribute('aria-labelledby', 'strippedNoticeTitle');
  dialog.setAttribute('aria-describedby', 'strippedNoticeCopy');
  dialog.innerHTML = `<div class="outage-card notice-card">
    <h1 class="outage-title" id="strippedNoticeTitle">Notice</h1>
    <p class="outage-lead">Stripped streams disabled until further notice.</p>
    <p class="outage-copy" id="strippedNoticeCopy">We've been experiencing issues with the bandwidth and request limits of free providers. We make 0 revenue from the site and can't keep the site running with the stripped streams.</p>
    <div class="outage-actions">
      <a class="outage-btn outage-btn-primary" href="https://discord.gg/KYXHCAzhN4" target="_blank" rel="noopener noreferrer"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 2.9c-.2.4-.4.9-.6 1.3a18.3 18.3 0 0 0-5.5 0c-.2-.4-.4-.9-.6-1.3A19.7 19.7 0 0 0 3.7 4.4C.5 9-.3 13.6.1 18.1a19.9 19.9 0 0 0 6 3c.5-.6.9-1.3 1.2-2-.7-.2-1.3-.5-1.9-.9l.4-.3c3.9 1.8 8.2 1.8 12.1 0l.4.3c-.6.4-1.2.7-1.9.9.4.7.8 1.4 1.2 2a19.8 19.8 0 0 0 6-3c.5-5.2-.8-9.7-3.3-13.7zM8 15.3c-1.2 0-2.2-1.1-2.2-2.4S6.8 10.5 8 10.5s2.2 1.1 2.2 2.4-1 2.4-2.2 2.4zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4z"/></svg><span>Discord</span></a>
      <button class="outage-btn notice-close" type="button" autofocus>Close</button>
    </div>
  </div>`;
  const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  dialog.querySelector('button')?.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { dialog.remove(); if (previouslyFocused?.isConnected) previouslyFocused.focus(); }, { once: true });
  document.body.appendChild(dialog);
  try {
    dialog.showModal();
    try { localStorage.setItem(key, 'seen'); } catch { try { sessionStorage.setItem(key, 'seen'); } catch { /* no persistence available */ } }
  } catch { dialog.remove(); }
}

/* ── Temporary site notice with the shared "Please Continue" counter ── */

const SUPPORT_MESSAGE = "Hi. Thank you so much for using my site, I really appreciate everyone. I don't know if I will continue this in 2027. If this message gets enough support, I just may. Thanks again";
const SUPPORT_ENDPOINT = `${BACKEND_API}/api/notice/support`;
const SUPPORT_TOKEN_KEY = 'freef1_notice_support_token_v1';
const THANK_YOU_MS = 1400;
/** "Proceed" only becomes available after this long, so the message is read first. */
const PROCEED_DELAY_MS = 5000;

function markNotice(key: string, state: string): void {
  try { localStorage.setItem(key, state); return; } catch { /* storage unavailable */ }
  try { sessionStorage.setItem(key, state); } catch { /* storage unavailable */ }
}

function noticeWasShown(key: string): boolean {
  try { return Boolean(localStorage.getItem(key)); } catch { try { return Boolean(sessionStorage.getItem(key)); } catch { return false; } }
}

/** One random token per browser: the backend counts each token once. */
function supportToken(): string {
  const random = (): string => {
    try {
      const bytes = crypto.getRandomValues(new Uint8Array(18));
      return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    } catch {
      return `${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    }
  };
  try {
    const existing = localStorage.getItem(SUPPORT_TOKEN_KEY);
    if (existing && /^[A-Za-z0-9_-]{16,64}$/.test(existing)) return existing;
    const token = random();
    localStorage.setItem(SUPPORT_TOKEN_KEY, token);
    return token;
  } catch { return random(); }
}

async function readSupportCount(): Promise<number | null> {
  try {
    const response = await fetch(SUPPORT_ENDPOINT, { cache: 'no-store', credentials: 'omit' });
    if (!response.ok) return null;
    const data = await response.json();
    return Number.isSafeInteger(data?.count) && data.count >= 0 ? data.count : null;
  } catch { return null; }
}

async function sendSupport(token: string): Promise<{ count: number | null; counted: boolean }> {
  try {
    const response = await fetch(`${SUPPORT_ENDPOINT}?t=${encodeURIComponent(token)}`, { method: 'POST', cache: 'no-store', credentials: 'omit' });
    if (!response.ok) return { count: null, counted: false };
    const data = await response.json();
    return { count: Number.isSafeInteger(data?.count) && data.count >= 0 ? data.count : null, counted: data?.counted === true };
  } catch { return { count: null, counted: false }; }
}

export function showSupportNotice(key: string): void {
  if (document.getElementById('supportNotice') || noticeWasShown(key)) return;
  const dialog = document.createElement('dialog');
  dialog.id = 'supportNotice';
  dialog.className = 'notice-dialog';
  // Focusable itself, so opening the dialog announces the heading and the
  // message instead of landing on a button that a stray Enter would press.
  dialog.tabIndex = -1;
  dialog.setAttribute('aria-labelledby', 'supportNoticeTitle');
  dialog.setAttribute('aria-describedby', 'supportNoticeMessage');
  dialog.innerHTML = `<div class="outage-card notice-card">
    <h1 class="outage-title" id="supportNoticeTitle">Notice</h1>
    <p class="outage-lead notice-message" id="supportNoticeMessage">${SUPPORT_MESSAGE}</p>
    <div class="outage-actions">
      <button class="outage-btn outage-btn-primary notice-support" type="button"><span class="notice-support-label">Please Continue</span><span class="notice-support-count" aria-live="polite" hidden></span></button>
      <button class="outage-btn notice-close" type="button" disabled><span class="notice-close-label">Proceed</span><span class="notice-close-countdown" aria-hidden="true">${Math.round(PROCEED_DELAY_MS / 1000)}s</span></button>
    </div>
  </div>`;
  const supportButton = dialog.querySelector<HTMLButtonElement>('.notice-support');
  const supportLabel = dialog.querySelector<HTMLElement>('.notice-support-label');
  const supportCount = dialog.querySelector<HTMLElement>('.notice-support-count');
  const proceedButton = dialog.querySelector<HTMLButtonElement>('.notice-close');
  const countdown = dialog.querySelector<HTMLElement>('.notice-close-countdown');
  const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  let count: number | null = null;
  let supported = false;
  let locked = true;
  let timer = 0;
  const unlock = (): void => {
    locked = false;
    window.clearInterval(timer);
    if (proceedButton) proceedButton.disabled = false;
    if (countdown) countdown.hidden = true;
  };
  const paint = (): void => {
    if (!supportCount) return;
    if (count === null) { supportCount.hidden = true; return; }
    const text = count.toLocaleString('en-US');
    supportCount.hidden = false;
    supportCount.textContent = text;
    supportCount.setAttribute('aria-label', `${text} people have asked you to continue`);
  };
  dialog.addEventListener('close', () => {
    window.clearInterval(timer);
    dialog.remove();
    if (previouslyFocused?.isConnected) previouslyFocused.focus();
  }, { once: true });
  // Escape must not skip the wait either.
  dialog.addEventListener('cancel', (event) => { if (locked) event.preventDefault(); });
  proceedButton?.addEventListener('click', () => { if (!locked) dialog.close(); });
  supportButton?.addEventListener('click', async () => {
    if (supported || !supportButton || !supportLabel) return;
    supported = true;
    markNotice(key, 'supported');
    supportButton.disabled = true;
    supportButton.classList.add('is-thanked');
    supportLabel.textContent = 'Thank you';
    if (count !== null) { count += 1; paint(); }
    const result = await sendSupport(supportToken());
    if (result.count !== null) { count = result.count; paint(); }
    window.setTimeout(() => dialog.close(), THANK_YOU_MS);
  });
  document.body.appendChild(dialog);
  try { dialog.showModal(); } catch { dialog.remove(); return; }
  // Browsers otherwise land on the first button, where a stray Enter would vote.
  dialog.focus();
  // Shown once: recorded the moment it is on screen, so a reload cannot bring it back.
  markNotice(key, 'seen');
  const deadline = Date.now() + PROCEED_DELAY_MS;
  let shown = 0;
  timer = window.setInterval(() => {
    const left = Math.ceil((deadline - Date.now()) / 1000);
    if (left <= 0) { unlock(); return; }
    if (left !== shown) { shown = left; if (countdown) countdown.textContent = `${left}s`; }
  }, 200);
  paint();
  void readSupportCount().then((value) => { if (value !== null) { count = value; paint(); } });
}

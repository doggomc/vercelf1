export const INACTIVITY_LIMIT_MS = 8 * 60 * 60 * 1000;
export const INACTIVITY_COUNTDOWN_SECONDS = 20;
const REDIRECT_URL = 'https://google.com';
const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'scroll', 'touchstart', 'click', 'input', 'change'];

/** Keep the public site available to people, not unattended automated sessions. */
export function initInactivityCheck(): () => void {
  if (typeof document === 'undefined' || typeof window === 'undefined' || !document.body) return () => {};
  if (window.location.hostname.toLowerCase() === 'backup.freef1.online') return () => {};

  let lastActivity = Date.now();
  let inactivityTimer: ReturnType<typeof setTimeout> | null = null;
  let countdownTimer: ReturnType<typeof setInterval> | null = null;
  let dialog: HTMLDialogElement | null = null;
  let previousFocus: HTMLElement | null = null;

  const clearInactivityTimer = () => {
    if (inactivityTimer !== null) clearTimeout(inactivityTimer);
    inactivityTimer = null;
  };
  const clearCountdownTimer = () => {
    if (countdownTimer !== null) clearInterval(countdownTimer);
    countdownTimer = null;
  };
  const schedule = () => {
    clearInactivityTimer();
    const remaining = Math.max(0, INACTIVITY_LIMIT_MS - (Date.now() - lastActivity));
    inactivityTimer = setTimeout(open, remaining);
  };
  const onActivity = () => {
    if (dialog) return;
    const now = Date.now();
    // High-frequency pointer movement must not create a new timer for every event.
    if (now - lastActivity < 1000) return;
    lastActivity = now;
    schedule();
  };
  const onVisibilityChange = () => {
    if (document.visibilityState !== 'visible' || dialog) return;
    if (Date.now() - lastActivity >= INACTIVITY_LIMIT_MS) open();
    else schedule();
  };

  function open(): void {
    if (dialog) return;
    clearInactivityTimer();
    previousFocus = document.activeElement && typeof (document.activeElement as HTMLElement).focus === 'function'
      ? document.activeElement as HTMLElement
      : null;

    dialog = document.createElement('dialog');
    dialog.id = 'inactivityCheck';
    dialog.className = 'notice-dialog inactivity-dialog';
    dialog.setAttribute('aria-labelledby', 'inactivityTitle');
    dialog.setAttribute('aria-describedby', 'inactivityDescription inactivityCopy');
    dialog.setAttribute('aria-modal', 'true');

    const card = document.createElement('div');
    card.className = 'outage-card notice-card';

    const title = document.createElement('h1');
    title.id = 'inactivityTitle';
    title.className = 'outage-title';
    title.textContent = 'Still active';

    const description = document.createElement('p');
    description.id = 'inactivityDescription';
    description.className = 'outage-lead';
    description.textContent = 'We want to confirm you’re still using the site.';

    const copy = document.createElement('p');
    copy.id = 'inactivityCopy';
    copy.className = 'outage-copy';
    copy.textContent = 'This quick check helps us reduce automated traffic.';

    const actions = document.createElement('div');
    actions.className = 'outage-actions';
    const continueButton = document.createElement('button');
    continueButton.type = 'button';
    continueButton.className = 'outage-btn outage-btn-primary inactivity-continue';
    continueButton.autofocus = true;
    const continueLabel = document.createElement('span');
    continueLabel.textContent = 'Continue';
    const countdown = document.createElement('span');
    countdown.className = 'notice-close-countdown';
    countdown.setAttribute('aria-live', 'polite');
    countdown.textContent = `${INACTIVITY_COUNTDOWN_SECONDS}s`;
    continueButton.append(continueLabel, countdown);
    actions.append(continueButton);

    const note = document.createElement('div');
    note.className = 'outage-foot';
    note.textContent = 'Click Continue to keep using FreeF1.';
    card.append(title, description, copy, actions, note);
    dialog.append(card);

    const close = () => { if (dialog?.open) dialog.close(); };
    continueButton.addEventListener('click', close);
    // This check is intentional: Escape must not bypass the confirmation.
    dialog.addEventListener('cancel', event => event.preventDefault());
    dialog.addEventListener('close', () => {
      clearCountdownTimer();
      dialog?.remove();
      dialog = null;
      lastActivity = Date.now();
      schedule();
      if (previousFocus?.isConnected && typeof previousFocus.focus === 'function') previousFocus.focus();
    }, { once: true });

    document.body.append(dialog);
    try {
      dialog.showModal();
      continueButton.focus();
    } catch {
      dialog.remove();
      dialog = null;
      schedule();
      return;
    }

    let remaining = INACTIVITY_COUNTDOWN_SECONDS;
    countdownTimer = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearCountdownTimer();
        window.location.replace(REDIRECT_URL);
      } else countdown.textContent = `${remaining}s`;
    }, 1000);
  }

  for (const eventName of ACTIVITY_EVENTS) document.addEventListener(eventName, onActivity, { passive: true });
  document.addEventListener('visibilitychange', onVisibilityChange);
  schedule();

  return () => {
    clearInactivityTimer();
    clearCountdownTimer();
    for (const eventName of ACTIVITY_EVENTS) document.removeEventListener(eventName, onActivity);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    if (dialog) {
      dialog.remove();
      dialog = null;
    }
  };
}

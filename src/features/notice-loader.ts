const NOTICE_KEY = 'freef1_notice_support_2027_v1';
/** Temporary: the notice stops by itself after this date. */
const NOTICE_UNTIL = Date.parse('2026-12-19T23:59:59Z');
let started = false;
/** Check before loading the optional popup, so returning visitors fetch nothing for it.
 *  Only called while SITE_NOTICE_ENABLED in ../ui/shell is true. */
export function initNotice(): void {
  if (started || typeof document === 'undefined') return;
  started = true;
  if (Date.now() > NOTICE_UNTIL) return;
  // One time only: any earlier showing, dismissed or voted, keeps it away for good.
  try { if (localStorage.getItem(NOTICE_KEY)) return; } catch { try { if (sessionStorage.getItem(NOTICE_KEY)) return; } catch { /* storage unavailable */ } }
  const show = () => { void import('./notice').then(m => m.showSupportNotice(NOTICE_KEY)).catch(() => { started = false; }); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show, { once: true }); else show();
}

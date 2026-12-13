import { resultCacheFresh } from './session-data-cache';
import type { OpenF1Bundle } from '../pages/live-timing-feed';

/** Recent classifications refresh hourly; older ones still revalidate daily. */
export function openF1BundleFresh(bundle: OpenF1Bundle, now = Date.now()): boolean {
  return resultCacheFresh(bundle.at, bundle.session.date_start, now);
}

/** Compare the payload, not the fetch time, so unchanged responses do not repaint. */
export function openF1BundleSignature(bundle: OpenF1Bundle): string {
  const { at: _at, ...payload } = bundle;
  return JSON.stringify(payload);
}

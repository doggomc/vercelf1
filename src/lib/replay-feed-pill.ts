/** Display only: how a replay feed reads on its pill. The main cockpit's source pills are a provider
 *  tag, the feed's own name and a quiet sub, so a replay feed's label is split the same way. Nothing
 *  here decides which feed plays. */
export type ReplayFeedPill = { provider: string; title: string; sub: string; name: string };

const QUALITY = /\b(2160p|1440p|1080p|720p|540p|480p)\b/i;

/** `name` is the whole feed in words, for the button's accessible name. */
export function describeReplayFeed(label: string, url: string, options: { backup?: boolean; fallback?: string } = {}): ReplayFeedPill {
  let host = '';
  try { host = new URL(url).hostname; } catch { /* an address that will not parse names no provider */ }
  const provider = host === 'ok.ru' ? 'OK.ru' : host === 'weellz.live' ? 'RacingLap'
    : /^(?:filemoon\.(?:to|sx)|bysesukior\.com|bysesayeveum\.com)$/.test(host) ? 'FileMoon'
    : host === 'vkvideo.ru' || host === 'vk.com' ? 'VK' : '';
  // The RacingLap feeds carry their provider in the label: "RacingLap · International Feed".
  let title = String(label || '').replace(/\s+/g, ' ').trim().replace(/^(?:RacingLap|Weellz)\s*·\s*/i, '').trim();
  const subs: string[] = [];
  const quality = title.match(QUALITY);
  if (quality) { subs.push(quality[1].toLowerCase()); title = title.replace(quality[0], ' ').replace(/\s+/g, ' ').trim(); }
  // The caption above an ok.ru player reads "F1TV" or "SkySports"; the cockpit spells them out.
  if (/^f1\s*tv$/i.test(title)) title = 'F1 TV';
  else if (/^sky\s*sports$/i.test(title)) title = 'Sky Sports';
  else if (/^international feed$/i.test(title)) title = 'International Feed';
  if (!title && !provider) title = options.fallback || '';
  if (title === provider) title = '';
  if (options.backup) subs.push('Backup');
  return { provider, title, sub: subs.join(' · '), name: [provider, title, ...subs].filter(Boolean).join(' · ') };
}

/** Mirror the hidden shared counter into every visible cockpit control that shows it. */
export function mountCockpitViewerCount(): void {
  const source = document.getElementById('viewerCount');
  if (!source) return;
  const targets = [['theaterOnline', 'theaterOnlineCount'], ['theaterBarOnline', 'theaterBarOnlineCount']]
    .map(([badgeId, countId]) => [document.getElementById(badgeId), document.getElementById(countId)] as const)
    .filter((pair): pair is readonly [HTMLElement, HTMLElement] => Boolean(pair[0] && pair[1]));
  if (!targets.length) return;
  const sync = () => {
    const text = (source.textContent || '').trim();
    for (const [badge, count] of targets) {
      if (text && text !== '—') {
        count.textContent = text;
        badge.hidden = false;
      } else {
        badge.hidden = true;
      }
    }
  };
  sync();
  new MutationObserver(sync).observe(source, { childList: true, characterData: true, subtree: true });
}

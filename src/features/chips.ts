/* Race Control's per-chip name and link.
   Loaded the first time a site snapshot arrives, so the editing path costs the startup bundle
   nothing: most visitors never see a snapshot field they would use. */
import type { StreamSource } from './chip-types';
import { validSdUrl } from './source-quality';
import { isStreamRelayUrl } from '../lib/stream-relays';
import { isDirectStreamfreeSkyUrl } from '../lib/direct-streamfree';

export interface ChipOverrides { [id: string]: { label?: string; url?: string } }
let previousSignature = '';
const defaultOrder = new WeakMap<StreamSource[], string[]>();

/* A custom address replaces the chip's pool outright; clearing the field brings the pool straight
   back. The shipped name and links are remembered the first time a chip is touched. */
export function setChip(source: StreamSource, custom: { label?: string; url?: string } = {}) {
  source.base ||= { label: source.label, links: source.links };
  source.label = custom.label || source.base.label;
  source.links = custom.url ? [{ provider: 'custom', quality: 0, url: custom.url }] : source.base.links;
}

function isRacingLapBackup(value: unknown): value is string {
  try {
    if (typeof value !== 'string' || value.length > 512) return false;
    const u = new URL(value);
    const key = u.pathname === '/beta' ? 'stream' : u.pathname === '/at' ? 'id' : '';
    return u.protocol === 'https:' && u.hostname === 'weellz.live' && !u.username && !u.password && !u.port && !u.hash && !!key && [...u.searchParams.keys()].every(k => k === key) && u.searchParams.getAll(key).length === 1 && /^[A-Za-z0-9_-]{3,180}$/.test(u.searchParams.get(key) || '');
  } catch { return false; }
}

/* 0 = Sky's HD feed, 1 = Sky's SD feed, 2 = every other EMB channel. Matches the provider's raw
   channel names (F1SkyF1HD, F1-SkyGBSD, skyf1, skyf1sd) and the names the chips are drawn with. */
function embSkyRank(source: StreamSource): number {
  const flat = String(source.label || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (source.quality === 'SD' || /^(?:f1)?sky[a-z0-9]*sd$/.test(flat)) return 1;
  return /^(?:f1)?sky(?:sports)?f1(?:hd)?$/.test(flat) ? 0 : 2;
}

/* Keep the last applied overrides here, so app.ts does not need a variable for them. */
export function applySourceConfig(payload: any, host: {
  sources: StreamSource[];
  current: () => number;
  setCurrent: (index: number) => void;
  usable: (source: StreamSource | undefined) => boolean;
  normalize: () => void;
  render: () => void;
  reload: () => void;
}) {
  const signature = JSON.stringify({ disabled: payload?.disabled || [], autoDisabled: payload?.autoDisabled || [], overrides: payload?.overrides || {}, custom: payload?.custom || [], order: payload?.order || [], autoStreams: payload?.autoStreams === true, relaysDisabled: payload?.relaysDisabled === true, autoEntries: payload?.autoEntries || [] });
  if (signature === previousSignature) return;
  previousSignature = signature;
  const previous = host.sources[host.current()];
  const previousId = previous?.id;
  const previousUrl = previous?.links?.[0]?.provider === 'custom' ? previous.links[0].url : '';
  const builtins = host.sources.filter(source => !source.managedCustom && !source.managedAuto);
  if (!defaultOrder.has(host.sources)) defaultOrder.set(host.sources, builtins.map(source => source.id));
  const custom: StreamSource[] = (Array.isArray(payload?.custom) ? payload.custom : []).map((item: any) => ({
    id: item.id, label: item.label, lang: item.tab === 'other' ? 'other' : 'en',
    managedCustom: true, links: [{ provider: 'custom', quality: 0, url: item.url }]
  }));
  const disabled = new Set<string>(Array.isArray(payload?.disabled) ? payload.disabled : []);
  const overrides: ChipOverrides = payload?.overrides || {};
  builtins.forEach(source => {
    const override = overrides[source.id];
    // A control-plane override must not turn the direct stripped Sky source into a relay.
    setChip(source, ['sky-strmfree','sky-strmfree-stripped'].includes(source.id) && override?.url && !isDirectStreamfreeSkyUrl(override.url) ? {...override, url: undefined} : override);
    const relayOverride = source.links.some(link => link.provider === 'custom' && isStreamRelayUrl(link.url));
    source.hidden = payload?.autoStreams === true || disabled.has(source.id) ||
      (payload?.relaysDisabled === true && ((source.stripped && !source.sandboxDirect) || relayOverride));
  });
  custom.forEach(source => { source.hidden = payload?.autoStreams === true || disabled.has(source.id) || (payload?.relaysDisabled === true && source.links.some(link => isStreamRelayUrl(link.url))); });
  const automatic: StreamSource[] = payload?.autoStreams && Array.isArray(payload?.autoEntries) ? payload.autoEntries.flatMap((item: any) => {
    const original: StreamSource = {
    id: item.id, label: item.label, lang: item.tab === 'other' ? 'other' : 'en',
    managedAuto: true, autoProvider: item.provider, autoTag: item.tag, controlKey: typeof item.controlKey === 'string' && /^auto-[a-f0-9]{32}$/.test(item.controlKey) ? item.controlKey : undefined,
    sdUrl: validSdUrl(item.provider, item.url, item.sdUrl) || undefined, quality: item.quality === 'SD' ? 'SD' : undefined,
    eventSession: ['bintv','weelo','ppv'].includes(item.provider) && typeof item.eventSession === 'string' ? item.eventSession.slice(0,120) : undefined,
    alwaysLive: item.provider === 'ppv' && item.alwaysLive === true,
    eventStart: item.provider === 'weelo' && Number.isFinite(item.eventStart) ? item.eventStart : undefined,
    weelo: item.provider === 'weelo' ? new URL(item.url).searchParams.get('stream') || undefined : undefined,
    special: ['weelo','embdlol'].includes(item.provider) && /^(?:f1)?driver[\s_-]*tracker$/i.test(item.label) ? 'feed' : ['onboard', 'data', 'feed'].includes(item.special) ? item.special : undefined,
    links: [ ...(item.provider === 'ehgembxe' && /^ehgembxe\/f596f98r-(?:7758|4089|5690)$/.test(item.resolvePath || '') ? [{provider:'ehgembxe', addressing:'dynamic' as const, quality:0, url:item.resolvePath}] : [{ provider: 'custom', quality: 0, url: item.url }]), ...(item.provider === 'embdlol' && /^https:\/\/realembeds\.xyz\/embed\/[A-Za-z0-9_-]{1,100}$/.test(item.url) ? [{provider:'custom', quality:0, url:item.url.replace('https://realembeds.xyz/', 'https://embdlol.st/')}] : []), ...(item.provider === 'weelo' && Array.isArray(item.backups) ? item.backups.filter((url: unknown) => isRacingLapBackup(url)).slice(0,5).map((url: string) => ({ provider: 'custom', quality: 0, url })) : [])]
    };
    // Keep the direct StreamFree player unsandboxed, without marking it stripped.
    // Keep the original ID so Race Control ordering and disabled settings still apply.
    if (item.provider === 'strmfree') return [{...original, sandboxDirect: true}, {...original, id: `${item.id}-sandbox`, sandboxDirect: true, stripped: true}];
    return [original];
  }) : [];
  /* EMB's Sky feeds lead its group: HD first, SD second, then every other channel in the order the
     provider lists them. The provider listed the two at the end of the row, SD before HD. */
  const embSlots = automatic.map((source, index) => (source.autoProvider === 'embdlol' ? index : -1)).filter((index) => index >= 0);
  const embOrdered = embSlots.map((index) => automatic[index]).sort((a, b) => embSkyRank(a) - embSkyRank(b));
  embSlots.forEach((slot, position) => { automatic[slot] = embOrdered[position]; });
  const combined = [...builtins, ...custom, ...automatic];
  const rank = new Map<string, number>((Array.isArray(payload?.order) ? payload.order : []).map((id: string, i: number) => [id, i]));
  const baseline = new Map((defaultOrder.get(host.sources) || []).map((id, index) => [id, index]));
  // The manual Sky StreamFree is the main source, even if an older saved
  // Race Control order predates it. Preserve the order of all other sources.
  const mainRank = (source: StreamSource) => payload?.autoStreams ? (source.autoProvider === 'strmfree' ? (source.stripped ? 1 : 0) : 2) : source.id === 'sky-strmfree' ? 0 : source.id === 'sky-strmfree-stripped' ? 1 : 2;
  combined.sort((a,b) => mainRank(a) - mainRank(b) || (rank.get(a.id) ?? 1e6) - (rank.get(b.id) ?? 1e6) || (baseline.get(a.id) ?? 1e6) - (baseline.get(b.id) ?? 1e6));
  host.sources.splice(0, host.sources.length, ...combined);
  const index = combined.findIndex(source => source.id === previousId);
  host.setCurrent(index);
  const selected = combined[index];
  const stillUsable = host.usable(selected);
  if (!stillUsable) host.normalize();
  host.render();
  const selectedUrl = selected?.links?.[0]?.provider === 'custom' ? selected.links[0].url : '';
  if (!stillUsable || previousUrl !== selectedUrl) host.reload();
}

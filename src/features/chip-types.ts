/* The chip shape the lazy override module edits. Kept apart so chips.ts does not pull in app.ts. */
export interface StreamLink { provider?: string; label?: string; quality?: number; url?: string; taid?: number; mark?: string; addressing?: string; ppv?: boolean; }
export interface StreamSource {
  id: string; label: string; links: StreamLink[]; embdlol?: string; weelo?: string;
  weellzUrls?: string[]; weellzPending?: boolean;
  special?: 'onboard' | 'data' | 'feed'; lang?: 'en' | 'other'; gated?: boolean;
  stripped?: boolean; sandboxDirect?: boolean;
  base?: { label: string; links: StreamLink[] };
  hidden?: boolean;
  /* Race Control pasted an address for this chip; it is played exactly as given. */
  custom?: boolean;
  managedCustom?: boolean;
  sdUrl?: string; quality?: 'SD';
  managedAuto?: boolean; autoProvider?: string; autoTag?: string; controlKey?: string; eventSession?: string; eventStart?: number; alwaysLive?: boolean;
}

/* One slug rule for the whole site: /drivers/<slug>/ on a card, the standings
   table and a profile URL must all agree, so it lives in exactly one place. */
export const slugify = (value: string) => value.toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Timing feeds shorten a few names ("Kimi Antonelli"); the profile page is published under the
 *  full name the championship feed gives ("Andrea Kimi Antonelli"), so the short form maps here
 *  and every link lands on a page that exists. */
const DRIVER_SLUG_ALIASES: Record<string, string> = { 'kimi-antonelli': 'andrea-kimi-antonelli' };
export const driverSlugFromName = (first: string, last: string) => {
  const slug = slugify(`${first} ${last}`);
  return DRIVER_SLUG_ALIASES[slug] ?? slug;
};

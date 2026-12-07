/* The nationality→flag map for the grid the site shows. The grid, a profile and a team page draw
   it, so it lives on its own and no page pays for another's tables. The nationalities of earlier
   seasons' tables are in past-driver-flags.ts, which only the season switcher loads. */

/** Flag code for a driver, keyed by the nationality string the API returns. */
export const NATIONALITY_FLAG: Record<string, string> = {
  Italian: 'it', British: 'gb', Monegasque: 'mc', Dutch: 'nl', Australian: 'au',
  French: 'fr', 'New Zealander': 'nz', Argentine: 'ar', German: 'de', Brazilian: 'br',
  Spanish: 'es', Thai: 'th', Japanese: 'jp', Canadian: 'ca', Finnish: 'fi',
  Mexican: 'mx',
};

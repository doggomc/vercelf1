/* The nationalities that appear in a championship table of an earlier season but not on the grid
   today, so the Drivers page's season switcher can flag those drivers too. Kept out of
   driver-flags.ts on purpose: that map sits in the chunk every page with a flag loads, and the
   Schedule page must not pay for drivers it never shows. */
import { NATIONALITY_FLAG } from './driver-flags';

export const PAST_NATIONALITY_FLAG: Record<string, string> = {
  American: 'us', Austrian: 'at', Belgian: 'be', Chinese: 'cn', Colombian: 'co', Danish: 'dk',
  Indian: 'in', Indonesian: 'id', Polish: 'pl', Portuguese: 'pt', Russian: 'ru', Swedish: 'se',
  Swiss: 'ch', Venezuelan: 've',
};

/** The flag code for a nationality in any season the site shows, or '' when it has none. */
export const nationalityFlag = (nationality?: string): string =>
  NATIONALITY_FLAG[nationality ?? ''] ?? PAST_NATIONALITY_FLAG[nationality ?? ''] ?? '';

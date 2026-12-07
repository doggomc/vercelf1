/* Which seasons the site offers, for every page with a season switcher. Kept free of calendars and
   of the season loader so the Drivers page can offer the same list as the Schedule page without
   pulling the Schedule page's data in with it. */
import { SITE_SEASON } from '../config';

/** The oldest season the switchers offer. */
export const FIRST_SEASON = 2015;

/** Every season a switcher offers, newest first: the season on show, then the past ones. */
export const seasonOptions = (current: number = SITE_SEASON): number[] =>
  Array.from({ length: current - FIRST_SEASON + 1 }, (_, index) => current - index);

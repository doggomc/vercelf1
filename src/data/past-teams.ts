/* The constructors of the seasons before the one on show that are not on its grid, in the
   colour they raced in. The grid's own colours live in schedule-format.ts and are tried first,
   so a past winner of a team that is still racing keeps that team's colour.

   Keys are Jolpica's constructor names, the ones src/data/past-winners.ts and the result tables
   carry. A constructor that is not listed gets the neutral grey rather than an invented hue. */
import { winnerTeamColor } from '../pages/schedule-format';

const PAST_TEAM_COLORS: Record<string, string> = {
  'Alfa Romeo': '#B1202A',
  AlphaTauri: '#3B4A6B',
  'Force India': '#F596C8',
  'Lotus F1': '#C9A227',
  Manor: '#E65525',
  /* The team carried both names in 2015 and 2016. */
  'Manor Marussia': '#D4001A',
  Marussia: '#D4001A',
  'Racing Point': '#F596C8',
  RB: '#6692FF',
  Renault: '#FFD500',
  'Toro Rosso': '#1E5BC6',
};
/** The colour of a constructor's bar in a result row, a winner card or a past season's chip. */
export const constructorColor = (name?: string) => (name && PAST_TEAM_COLORS[name]) || winnerTeamColor(name);

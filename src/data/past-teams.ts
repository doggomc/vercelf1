/* The constructors of the seasons before the one on show that are not on its grid, in the
   colour they raced in. The grid's own colours live in schedule-format.ts and are tried first,
   so a past winner of a team that is still racing keeps that team's colour.

   Keys are Jolpica's constructor names, the ones src/data/past-winners.ts and the result tables
   carry. A constructor that is not listed gets the neutral grey rather than an invented hue. */
import { winnerTeamColor } from '../pages/schedule-format';

const PAST_TEAM_COLORS: Record<string, string> = {
  'Alfa Romeo': '#B1202A',
  AlphaTauri: '#3B4A6B',
  'BMW Sauber': '#0066B1',
  Brawn: '#B5D43C',
  Caterham: '#0A5C36',
  'Force India': '#F596C8',
  Honda: '#F2F2F2',
  HRT: '#B8B8B8',
  Lotus: '#0B6B3A',
  'Lotus F1': '#C9A227',
  Manor: '#E65525',
  /* The team carried both names in 2015 and 2016. */
  'Manor Marussia': '#D4001A',
  Marussia: '#D4001A',
  Midland: '#B3B3B3',
  /* Midland's 2006 car, under its two names that year. */
  MF1: '#B3B3B3',
  'Spyker MF1': '#B3B3B3',
  'Racing Point': '#F596C8',
  RB: '#6692FF',
  Renault: '#FFD500',
  Spyker: '#F26F21',
  'Super Aguri': '#D5002B',
  'Toro Rosso': '#1E5BC6',
  Toyota: '#CC0000',
  Virgin: '#C8102E',
};

/** The colour of a constructor's bar in a result row, a winner card or a past season's chip. */
export const constructorColor = (name?: string) => (name && PAST_TEAM_COLORS[name]) || winnerTeamColor(name);

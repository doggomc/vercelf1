/* The colour each constructor wears, keyed by the name the feeds use (both spellings where they
   differ). Its own module so a page that only needs a colour does not carry the portrait map or
   the CDN builders beside it. */
export const TEAM_HEX: Record<string, string> = {
  'McLaren': '#FF8000', 'Ferrari': '#DC0000', 'Red Bull': '#1E41FF', 'Mercedes': '#00D2BE',
  'Williams': '#005AFF', 'Aston Martin': '#006F62', 'Alpine F1 Team': '#FF0080', 'Alpine': '#FF0080',
  'Haas F1 Team': '#B6BABD', 'Haas': '#B6BABD', 'Audi': '#E62213', 'Sauber': '#00E701',
  'RB F1 Team': '#6692FF', 'Racing Bulls': '#6692FF', 'Cadillac F1 Team': '#B4A07A', 'Cadillac': '#B4A07A',
};

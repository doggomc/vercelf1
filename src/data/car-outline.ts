/* The car of a season that has not raced yet. The library's folder for such a season holds the
   car of the season before, so a page that took its car from there would be showing another's
   car as this season's. A grey outline of a car stands in instead, drawn in the proportions of
   the renders it replaces so a card and a profile hold their shape, with a stroke that keeps its
   width at every size. */
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 106" fill="none" stroke="#8b8f97" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">'
  + '<style>path,circle{vector-effect:non-scaling-stroke}</style>'
  /* Engine cover and airbox, cockpit, chassis down to the front wheel. */
  + '<path d="M96 43C130 34 170 20 196 10c8-3 16 0 22 6l18 18c10 6 32 8 48 2l86 18"/>'
  /* Floor and sidepod. */
  + '<path d="M106 96h260"/><path d="M132 96V72q0-12 14-12h146l44 36"/>'
  /* Halo. */
  + '<path d="M236 36q26-18 56 0"/>'
  /* Nose and front wing. */
  + '<path d="M429 64l40 18q8 4 5 9"/><path d="M430 92h48v8h-48z"/>'
  /* Rear wing. */
  + '<path d="M10 16h36v30H10z"/><path d="M28 46l18 9"/>'
  /* Wheels. */
  + '<circle cx="74" cy="70" r="30"/><circle cx="74" cy="70" r="12"/>'
  + '<circle cx="398" cy="70" r="30"/><circle cx="398" cy="70" r="12"/>'
  + '</svg>';

export const CAR_OUTLINE = `data:image/svg+xml,${encodeURIComponent(svg)}`;

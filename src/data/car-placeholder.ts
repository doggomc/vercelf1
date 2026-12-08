/* The car of a season that has not raced yet. The library's folder for such a season holds the
   car of the season before, so a page that took its car from there would be showing another's
   car as this season's. A solid grey car in the shape of the renders it replaces stands in
   instead, at the two widths the site serves those renders at. scripts/car-placeholder.py writes
   the two files from a render of the season on show. */
export const CAR_PLACEHOLDER = '/assets/car-placeholder-960.webp';
export const CAR_PLACEHOLDER_SMALL = '/assets/car-placeholder-480.webp';
export const CAR_PLACEHOLDER_SRCSET = `${CAR_PLACEHOLDER_SMALL} 480w, ${CAR_PLACEHOLDER} 960w`;

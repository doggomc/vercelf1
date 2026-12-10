/* The 2026 season's cars, from the library's own renders: the season became a past season before
   the site had a credited photograph of each car, and the drivers page's car strip shows these
   until it has. Generated folders from src/data/past-team-seasons.json; 2015-2025 keep their
   photographs (src/data/past-photos.ts, written by scripts/past-photos.py). */
export const PAST_CAR_CDN: Record<number, Record<string, [string, string]>> = {
  2026: {
    alpine: ["Alpine 2026 car", "alpine"],
    aston_martin: ["Aston Martin 2026 car", "astonmartin"],
    audi: ["Audi 2026 car", "audi"],
    cadillac: ["Cadillac 2026 car", "cadillac"],
    ferrari: ["Ferrari 2026 car", "ferrari"],
    haas: ["Haas 2026 car", "haasf1team"],
    mclaren: ["McLaren 2026 car", "mclaren"],
    mercedes: ["Mercedes 2026 car", "mercedes"],
    rb: ["Racing Bulls 2026 car", "racingbulls"],
    red_bull: ["Red Bull Racing 2026 car", "redbullracing"],
    williams: ["Williams 2026 car", "williams"],
  },
};

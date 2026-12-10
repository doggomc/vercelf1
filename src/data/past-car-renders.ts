/* The official car render of a constructor in a past season, for the two past seasons the
   library has them for. The same file rule as the season on show, with that season's year; the
   seasons before them have a photograph of the car instead. */
import { cdnImage } from './cdn-local';

const RENDER_SLUG: Record<number, Record<string, string>> = {
  2024: {
    red_bull: 'redbullracing', ferrari: 'ferrari', mercedes: 'mercedes', mclaren: 'mclaren', williams: 'williams',
    aston_martin: 'astonmartin', alpine: 'alpine', haas: 'haas', rb: 'rb', sauber: 'kicksauber', kick_sauber: 'kicksauber',
  },
  2025: {
    red_bull: 'redbullracing', ferrari: 'ferrari', mercedes: 'mercedes', mclaren: 'mclaren', williams: 'williams',
    aston_martin: 'astonmartin', alpine: 'alpine', haas: 'haas', rb: 'racingbulls', racing_bulls: 'racingbulls',
    sauber: 'kicksauber', kick_sauber: 'kicksauber',
  },
};

/** The address of that render, or '' when the season has none. */
export const pastCarRender = (season: number, constructorId: string | null | undefined): string => {
  const slug = constructorId ? RENDER_SLUG[season]?.[constructorId] : undefined;
  return slug ? cdnImage(`https://media.formula1.com/image/upload/c_lfill,w_500/q_auto/v1740000001/common/f1/${season}/${slug}/${season}${slug}carright.webp`) : '';
};

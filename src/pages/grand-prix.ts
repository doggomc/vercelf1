import { initShell } from '../ui/shell';
import '../viewer-counter';
import { JOLPI, SITE_SEASON } from '../config';
import { flagHtml } from '../data/flags';
import { schedule, type RaceEvent } from '../data/schedule';
import { loadSchedules, scheduleFor, SEASONS } from '../data/schedules';
import { hasPortrait, headshot, portrait } from '../data/driver-portraits';
import { circuitCoords } from '../data/circuit-coords';
import { constructorColor } from '../data/past-teams';
import { driverProfileHref } from '../data/profiles';
import { VECTOR_FLAGS } from '../data/vector-flags';
import { loadStandings } from './driver-standings';

import { displayRoundName, grandPrixSlug, esc, formatWeekendRange, grandPrixHref, roundFlagCode, winnerTeamName } from './schedule-format';
import { FIRST_SEASON, loadSeason } from './schedule-seasons';

initShell();
type Entry = { position?: string; positionText?: string; grid?: string; points?: string; status?: string; Q1?: string; Q2?: string; Q3?: string; Time?: {time?: string}; Driver?: {driverId?: string; givenName?: string; familyName?: string}; Constructor?: {name?: string} };
type ResponseData = { MRData?: { RaceTable?: { Races?: Array<{Results?: Entry[]; QualifyingResults?: Entry[]; SprintResults?: Entry[]}> } } };
type Daily = { time?: string[]; temperature_2m_max?: number[]; temperature_2m_min?: number[]; precipitation_probability_max?: number[]; precipitation_sum?: number[] };
type Conditions = { current?: {time?: string; temperature_2m?: number; apparent_temperature?: number; relative_humidity_2m?: number; weather_code?: number; wind_speed_10m?: number}; daily?: Daily };
type Weekend = { event: RaceEvent; events: RaceEvent[]; flagCode: string; api: boolean };
const $ = (id: string) => document.getElementById(id);
const set = (id: string, value: string) => { const node = $(id); if (node) node.textContent = value; };
const [gpYear, slug] = location.pathname.split('/').filter(Boolean).slice(1);
const season = Number(gpYear);

/** The round at this address in a calendar the site holds. */
function fromCalendar(events: RaceEvent[]): Weekend | undefined {
  const event = events.find(item => grandPrixSlug(item) === slug);
  return event ? { event, events, flagCode: roundFlagCode(event.round, event.season), api: false } : undefined;
}

/** Any season the switcher offers: the one on show, another the site has a calendar file for,
 *  or a past season read from Jolpica, exactly as the switcher reads it. */
async function resolveWeekend(): Promise<Weekend | undefined> {
  if (gpYear === String(SITE_SEASON)) return fromCalendar(schedule);
  /* The season on show is read from the calendar already in the bundle; a season still to come
     and any other the site holds a calendar file for is loaded on demand. The upper bound is
     the newest calendar the site has, not the season on show: 2027's pages are published as soon
     as its calendar exists, and a visitor opening one should get the weekend, not a 404. Its
     results stay empty until bakedRound() has something or the API answers. */
  const newest = Math.max(SITE_SEASON, ...SEASONS);
  if (!Number.isInteger(season) || season < FIRST_SEASON || season > newest) return undefined;
  if (SEASONS.includes(season)) {
    await loadSchedules([season]);
    return fromCalendar(scheduleFor(season));
  }
  const view = await loadSeason(season);
  const event = view.events.find(item => grandPrixSlug(item) === slug);
  return event ? { event, events: view.events, flagCode: view.flags[event.round - 1] ?? '', api: true } : undefined;
}

function notFound(where: string): void {
  document.title = 'Grand Prix not found — FreeF1';
  set('gpTitle', 'Grand Prix not found'); set('gpLocation', where);
  document.querySelector('.gp-layout')?.setAttribute('hidden', '');
  const robots = document.createElement('meta'); robots.name = 'robots'; robots.content = 'noindex'; document.head.append(robots);
}

/** The °C / °F switch, shared by the two kinds of weather panel. */
function unitSwitch(read: () => 'c' | 'f', write: (unit: 'c' | 'f') => void, paint: () => void): void {
  document.querySelectorAll<HTMLButtonElement>('[data-weather-unit]').forEach(button => button.addEventListener('click', () => {
    write(button.dataset.weatherUnit === 'f' ? 'f' : 'c');
    document.querySelectorAll<HTMLButtonElement>('[data-weather-unit]').forEach(item => item.setAttribute('aria-pressed', String(item.dataset.weatherUnit === read())));
    paint();
  }));
}

const dayLabel = (day: string) => new Intl.DateTimeFormat(undefined, {weekday:'short',timeZone:'UTC'}).format(new Date(`${day}T12:00:00Z`));
const round1 = (value: number) => Math.round(value * 10) / 10;

/** What the weather was like near the circuit over a past weekend, from Open-Meteo's archive. */
function archiveWeather(event: RaceEvent): void {
  const node = $('gpWeather'); if (!node) return;
  const coords = circuitCoords(event);
  if (!coords) { node.textContent = 'Weather records are unavailable for this circuit.'; return; }
  const [latitude, longitude] = coords;
  const isoDay = (ts: number) => new Date(ts).toISOString().slice(0, 10);
  const start = isoDay(event.sessions[0].ts), end = isoDay(event.sessions[event.sessions.length - 1].ts);
  const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${latitude}&longitude=${longitude}&start_date=${start}&end_date=${end}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto`;
  void fetch(url, { signal: AbortSignal.timeout(10000) }).then(response => {
    if (!response.ok) throw new Error('Weather unavailable');
    return response.json() as Promise<Conditions>;
  }).then(data => {
    const days = (data.daily?.time ?? []).map((day, i) => ({
      day, high: data.daily?.temperature_2m_max?.[i], low: data.daily?.temperature_2m_min?.[i], rain: data.daily?.precipitation_sum?.[i],
    })).filter(entry => Number.isFinite(entry.high) && Number.isFinite(entry.low));
    if (!days.length) throw new Error('Weather unavailable');
    let unit: 'c' | 'f' = 'c';
    const temperature = (n: number) => `${Math.round(unit === 'f' ? n * 9 / 5 + 32 : n)}°`;
    const raceDay = days[days.length - 1];
    const paint = () => {
      /* The race day's high is the headline, as the current temperature is on the season on show. */
      node.innerHTML = `<p class="gp-weather-temp">${temperature(raceDay.high!)}<small>${unit.toUpperCase()}</small></p><p>Race day · high ${temperature(raceDay.high!)} / low ${temperature(raceDay.low!)}</p><div class="gp-weather-days">${days.map(entry => `<div><span>${esc(dayLabel(entry.day))}</span><b>${temperature(entry.high!)} <em>/ ${temperature(entry.low!)}</em></b><small>${Number.isFinite(entry.rain) && entry.rain! > 0 ? `${round1(entry.rain!)} mm rain` : 'Dry'}</small></div>`).join('')}</div>`;
    };
    paint();
    unitSwitch(() => unit, next => { unit = next; }, paint);
  }).catch(() => { node.textContent = 'Weather records are unavailable right now.'; });
}

/** Current conditions and a three-day forecast near the circuit of the season on show. */
function forecastWeather(event: RaceEvent): void {
  const weatherNode = $('gpWeather');
  // One on-demand weather request per page load, never a background poll. The
  // coordinates are the circuit vicinity and not a race-weekend forecast.
  const coords = circuitCoords(event);
  if (!coords || !weatherNode) { if (weatherNode) weatherNode.textContent = 'Weather is unavailable for this circuit.'; return; }
  const [latitude, longitude] = coords;
  const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=3&timezone=auto`;
  void fetch(weatherUrl, { signal: AbortSignal.timeout(10000) }).then(response => {
    if (!response.ok) throw new Error('Weather unavailable');
    return response.json() as Promise<Conditions>;
  }).then(data => {
    const c = data.current;
    if (!c || !Number.isFinite(c.temperature_2m) || !Number.isFinite(c.wind_speed_10m)) throw new Error('Weather unavailable');
    const code = c.weather_code ?? -1;
    const condition = code === 0 ? 'Clear' : code <= 3 && code >= 0 ? 'Partly cloudy' : code === 45 || code === 48 ? 'Fog' : code >= 51 && code <= 67 ? 'Rain or drizzle' : code >= 71 && code <= 77 ? 'Snow' : code >= 80 && code <= 82 ? 'Rain showers' : code >= 95 ? 'Thunderstorm' : 'Current conditions';
    const time = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(c.time ?? '') ? c.time!.replace('T',' ') : '';
    let unit: 'c' | 'f' = 'c';
    const temperature = (n: number) => `${Math.round(unit === 'f' ? n * 9 / 5 + 32 : n)}°`;
    const paintWeather = () => {
      const days = (data.daily?.time ?? []).slice(0,3).map((day,i) => {
        const high = data.daily?.temperature_2m_max?.[i], low = data.daily?.temperature_2m_min?.[i], rain = data.daily?.precipitation_probability_max?.[i];
        if (!Number.isFinite(high) || !Number.isFinite(low)) return '';
        return `<div><span>${esc(dayLabel(day))}</span><b>${temperature(high!)} <em>/ ${temperature(low!)}</em></b>${Number.isFinite(rain) ? `<small>${Math.round(rain!)}% rain</small>` : ''}</div>`;
      }).join('');
      weatherNode.innerHTML = `<p class="gp-weather-temp">${temperature(c.temperature_2m!)}<small>${unit.toUpperCase()}</small></p><p>${esc(condition)}${Number.isFinite(c.apparent_temperature) ? ` · feels ${temperature(c.apparent_temperature!)}` : ''}</p><p>Wind ${Math.round(c.wind_speed_10m!)} km/h${Number.isFinite(c.relative_humidity_2m) ? ` · ${Math.round(c.relative_humidity_2m!)}% humidity` : ''}</p>${days ? `<div class="gp-weather-days">${days}</div>` : ''}${time ? `<p class="gp-weather-observed">Updated ${esc(time)} · circuit local time</p>` : ''}`;
    };
    paintWeather();
    unitSwitch(() => unit, next => { unit = next; }, paintWeather);
  }).catch(() => { weatherNode.textContent = 'Weather is unavailable right now.'; });
}

/** A driver's cell: the team ribbon, the portrait when there is one, the name and the team.
 *  A driver the build wrote no page for in that season is plain text rather than a link to a 404. */
function driverCell(label: string, driverId: string | null, team: string | undefined, className: 'gp-result-driver' | 'gp-champ-driver', href: string | null, photo: string): string {
  const picture = photo ? `<img src="${esc(photo)}" alt="" width="32" height="32" loading="lazy" decoding="async">` : '';
  const inner = `<span class="${className === 'gp-result-driver' ? 'gp-result-ribbon' : 'team-bar'}" style="--team:${esc(constructorColor(team))}"${className === 'gp-result-driver' ? ' aria-hidden="true"' : ''}></span>${picture}<span><b>${esc(label)}</b><small>${esc(winnerTeamName(team ?? ''))}</small></span>`;
  return href ? `<a class="${className}" href="${esc(href)}">${inner}</a>` : `<span class="${className}">${inner}</span>`;
}

async function paint({ event, events, flagCode, api }: Weekend): Promise<void> {
  const year = event.season;
  const past = year !== SITE_SEASON;
  /* A past weekend's drivers have a page for that season, so the names in its tables link there;
     the season on show links the profiles the build wrote. */
  const pastLinks = past ? await import('../data/past-driver-seasons').catch(() => null) : null;
  const driverHref = (full: string): string | null => (past ? pastLinks?.pastDriverHref(full, year) ?? null : driverProfileHref(full));
  /* A past season's tables carry that season's own pictures: the official shot of the year (the
     head of it when the season's shot is a studio portrait), then the site's own photograph.
     They live with the other past-season pictures, so they are fetched with them. The season on
     show keeps the head shot it has always used. */
  const pastPortraits = past ? import('../data/past-portraits').then(module => module.pastPortraitOf).catch(() => null) : null;
  const pastPhotos = past ? import('../data/past-photos').then(module => module.pastDriverPhoto).catch(() => null) : null;
  const shots = new Map<string, string>();
  const cellPhoto = async (driverId: string | null): Promise<string> => {
    if (!driverId) return '';
    if (!past) return hasPortrait(driverId) ? headshot(driverId, 64) : '';
    if (!shots.has(driverId)) {
      const [portraitOf, photoOf] = await Promise.all([pastPortraits, pastPhotos]);
      const shot = portraitOf?.(driverId, year, 320) ?? null;
      shots.set(driverId, shot?.head || shot?.src || photoOf?.(driverId) || '');
    }
    return shots.get(driverId)!;
  };
  const name = displayRoundName(event);
  /* A season read from Jolpica has sessions with a date and no time: its days are the circuit's own. */
  const zone = api ? 'UTC' : undefined;
  const first = event.sessions[0], last = event.sessions[event.sessions.length - 1];
  /* A weekend that is over and is not the season on show shows the weather it had, not today's. */
  const over = past && last.ts < Date.now();
  document.title = `${name} ${year} — Schedule and results | FreeF1`;
  set('gpCrumb', name);
  set('gpRound', `Round ${event.round} · ${formatWeekendRange(first.ts, last.ts, zone)} ${year}${event.sprint ? ' · SPRINT WEEKEND' : ''}`);
  const title = $('gpTitle');
  if (title) title.innerHTML = `${VECTOR_FLAGS.includes(flagCode) ? `<img class="gp-flag" src="/assets/flags/vector/${flagCode}.svg" alt="" width="44" height="32" decoding="async">` : flagHtml(flagCode, 'gp-flag')}<span>${esc(name)} <span class="gp-year">${year}</span></span>`;
  const race = event.sessions.find(session => session.slug === 'race');
  const finished = Boolean(race && Date.now() >= race.ts + 2.5 * 3600000);
  const statusBadge = $('gpStatus'); if (statusBadge) statusBadge.innerHTML = finished ? '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 8 3 3 7-7"/></svg>Completed' : 'Upcoming';
  set('gpLocation', `${event.circuit}, ${event.locality}, ${event.country}. ${api || over ? 'Session times and results.' : 'Session times, weather and results.'}`);
  set('gpWeatherTitle', over ? 'Weather that weekend' : `Weather in ${event.locality}`); set('gpWeatherLocation', event.locality);
  const weatherSource = document.querySelector('.gp-weather-source');
  if (weatherSource && over) weatherSource.textContent = 'Daily high, low and rainfall near the circuit over the weekend · Open-Meteo';
  /* Back to the season this weekend belongs to, not to the season on show. */
  if (past) document.querySelectorAll<HTMLAnchorElement>('.crumbs a[href="/schedule"], .gp-return').forEach(link => { link.href = `/schedule?season=${year}`; });
  for (const [id, round] of [['gpPrevious',event.round-1],['gpNext',event.round+1]] as const) {
    const other = events.find(item => item.round === round); const link = $(id) as HTMLAnchorElement | null;
    if (other && link) { link.href = grandPrixHref(other); link.innerHTML = `<small>Round ${other.round}</small><b>${id === 'gpPrevious' ? '← ' : ''}${esc(displayRoundName(other))}${id === 'gpNext' ? ' →' : ''}</b>`; link.hidden = false; }
  }
  const note = document.querySelector('.gp-standings-note');
  if (note && past) note.textContent = `${year} standings`;
  if (past) document.querySelector('.gp-all-standings')?.setAttribute('hidden', '');
  void loadStandings(year).then(async ({ rows }) => {
    const target = $('gpChampionship'); if (!target) return;
    const top = rows.slice(0, 8);
    const photos = await Promise.all(top.map(row => cellPhoto(row.Driver.driverId)));
    target.innerHTML = `<div class="table-wrap"><table class="gp-champ-table"><thead><tr><th>Pos</th><th>Driver</th><th>Pts</th></tr></thead><tbody>${top.map((row, index) => {
      const team = row.Constructors?.[0]?.name ?? '';
      const full = `${row.Driver.givenName} ${row.Driver.familyName}`;
      return `<tr><td>${esc(row.position)}</td><td>${driverCell(row.Driver.familyName, row.Driver.driverId, team, 'gp-champ-driver', driverHref(full), photos[index])}</td><td>${esc(row.points)}</td></tr>`;
    }).join('')}</tbody></table></div>`;
  }).catch(() => { set('gpChampionship', 'Standings are unavailable right now.'); });
  const sessionList = $('gpSessions');
  const timed = new Intl.DateTimeFormat(undefined, {weekday:'short', day:'numeric', month:'short', hour:'2-digit', minute:'2-digit'});
  const untimed = new Intl.DateTimeFormat(undefined, {weekday:'short', day:'numeric', month:'short', timeZone:'UTC'});
  if (sessionList) sessionList.innerHTML = event.sessions.map(session => {
    const date = session.start.length > 10 ? timed.format(session.ts) : `${untimed.format(session.ts)} · time not listed`;
    const status = Date.now() >= session.ts + 2.5 * 3600000 ? '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m3 8 3 3 7-7"/></svg> Done' : Date.now() < session.ts ? 'Upcoming' : 'Started';
    return `<li><span class="gp-session-copy"><span class="gp-session-name">${esc(session.name)}</span><time datetime="${esc(session.start)}">${esc(date)}</time></span><span class="gp-session-status">${status}</span></li>`;
  }).join('');
  const sprint = event.sessions.find(item => item.slug === 'sprint');
  if (sprint) $('gpSprintSection')?.removeAttribute('hidden');
  if (over) archiveWeather(event); else forecastWeather(event);
  const renderResults = async (id: string, kind: 'results' | 'qualifying' | 'sprint', start: number | undefined) => {
    const node = $(id); if (!node) return;
    if (!start || Date.now() < start) { node.textContent = 'Results will appear when this session has taken place.'; return; }
    try {
      /* Every season the site has finished is baked in; a season that is not is asked for. */
      const { bakedRound } = await import('../data/baked-seasons');
      let rows: Entry[] | null | undefined = await bakedRound(year, event.round, kind);
      if (!rows) {
        const response = await fetch(`${JOLPI}/${year}/${event.round}/${kind}.json?limit=100`, {headers:{accept:'application/json'}, signal:AbortSignal.timeout(12000)});
        if (!response.ok) throw new Error('unavailable');
        const data = await response.json() as ResponseData;
        const race = data.MRData?.RaceTable?.Races?.[0];
        rows = kind === 'qualifying' ? race?.QualifyingResults : kind === 'sprint' ? race?.SprintResults : race?.Results;
      }
      if (!Array.isArray(rows) || !rows.length) { node.textContent = 'Results are not available yet.'; return; }
      if (kind === 'results') {
        const first = rows.find(row => row.position === '1');
        if (first?.Driver?.givenName && first.Driver.familyName) {
          const full = `${first.Driver.givenName} ${first.Driver.familyName}`; const winner = $('gpWinner') as HTMLAnchorElement | null;
          const href = driverHref(full); const id = first.Driver.driverId ?? null;
          /* A past winner's picture lives with the other past-season pictures, so it is fetched
             with them: the official cut-out of that season, the head of it when the season's
             picture is a studio portrait, then the site's own photograph, and the CDN portrait
             of the season on show for a winner none of those has. */
          const shot = year === SITE_SEASON ? null : await import('../data/past-portraits').then(module => module.pastPortraitOf(id, year, 320)).catch(() => null);
          const past = shot || year === SITE_SEASON ? null : await import('../data/past-photos').then(module => module.pastDriverPhoto(id)).catch(() => null);
          const src = shot ? (shot.kind === 'studio' ? shot.head : shot.src) : past ?? (hasPortrait(id) ? portrait(id, 320) : null);
          if (winner) { if (href) winner.href = href; else winner.removeAttribute('href'); winner.style.setProperty('--team', constructorColor(first.Constructor?.name)); winner.classList.toggle('is-text', !src); winner.hidden = false; }
          const portraitNode = $('gpWinnerImage') as HTMLImageElement | null;
          if (portraitNode) { portraitNode.hidden = !src; portraitNode.classList.toggle('is-photo', Boolean(past)); portraitNode.classList.toggle('is-square', Boolean(shot?.square)); if (src) { portraitNode.src = src; portraitNode.alt = ''; } }
          set('gpWinnerName', full); set('gpWinnerTeam', winnerTeamName(first.Constructor?.name ?? '')); set('gpWinnerTime', first.Time?.time ?? '');
        }
      }
      const quali = kind === 'qualifying';
      const headers = quali ? ['Pos','Driver','Q1','Q2','Q3'] : ['Pos','Driver','Grid','Time / status','Pts'];
      const photos = await Promise.all(rows.map(row => cellPhoto(row.Driver?.driverId ?? null)));
      const html = rows.map((row, index) => {
        const driver = row.Driver; const full = `${driver?.givenName ?? ''} ${driver?.familyName ?? ''}`.trim();
        const driverHtml = full ? driverCell(full, driver?.driverId ?? null, row.Constructor?.name, 'gp-result-driver', driverHref(full), photos[index]) : '—';
        const position = row.positionText && !/^\d+$/.test(row.positionText) ? row.positionText : row.position ?? '—';
        const values = quali ? [row.Q1 || '—', row.Q2 || '—', row.Q3 || '—'] : [row.grid === '0' ? 'PL' : row.grid || '—', row.Time?.time || row.status || '—', row.points ?? '—'];
        return `<tr><td>${esc(position)}</td><td>${driverHtml}</td>${values.map(value => `<td class="gp-result-number">${esc(value)}</td>`).join('')}</tr>`;
      }).join('');
      node.innerHTML = `<p class="gp-scroll-hint">Scroll sideways to see the full table →</p><div class="table-wrap" tabindex="0" aria-label="${esc(quali ? 'Qualifying' : 'Results')} table, scroll sideways"><table class="tbl gp-table"><thead><tr>${headers.map((header,i)=>`<th scope="col"${i >= 2 ? ' class="gp-result-number"' : ''}>${esc(header)}</th>`).join('')}</tr></thead><tbody>${html}</tbody></table></div>`;
    } catch { node.textContent = 'Results are unavailable right now. Please try again later.'; }
  };
  void renderResults('gpRaceResults', 'results', event.sessions.find(s => s.slug === 'race')?.ts);
  void renderResults('gpQualiResults', 'qualifying', event.sessions.find(s => s.slug === 'qualifying')?.ts);
  if (sprint) void renderResults('gpSprintResults', 'sprint', sprint.ts);
}

/* The season on show is painted at once from the calendar the page already carries; any other
   season is fetched first. */
if (gpYear === String(SITE_SEASON)) {
  const weekend = fromCalendar(schedule);
  if (weekend) void paint(weekend); else notFound('Choose a race from the schedule.');
} else {
  void resolveWeekend()
    .then(weekend => { if (weekend) void paint(weekend); else notFound('Choose a race from the schedule.'); })
    .catch(() => notFound('This season could not be loaded — please try again.'));
}

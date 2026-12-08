import { initShell } from '../ui/shell';
/* Every page except the cockpit carries the open-page counter in its header. */
import '../viewer-counter';

/* The list is a few hundred rows, so it is fetched once the page is up rather than shipped in
   the page's own bundle. */
initShell();

const esc = (value: string) => value.replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] as string));
const link = (href: string | undefined, text: string) =>
  href ? `<a href="${esc(href)}" rel="noopener noreferrer" target="_blank">${esc(text)}</a>` : esc(text);

type Credit = { label: string; author: string; authorUrl?: string; licence: string; licenceUrl?: string; source: string };

const table = (what: string, credits: Credit[]) => `<div class="table-wrap" tabindex="0" aria-label="${what} photographs, scroll sideways"><table class="tbl credits-table"><thead><tr><th>${what}</th><th>Author</th><th>Licence</th><th>Source</th></tr></thead><tbody>${credits.map(credit => `<tr><td>${esc(credit.label)}</td><td>${link(credit.authorUrl, credit.author)}</td><td>${link(credit.licenceUrl, credit.licence)}</td><td>${link(credit.source, 'Commons')}</td></tr>`).join('')}</tbody></table></div>`;

void Promise.all([import('../data/past-photo-credits'), import('../data/replay-venue-credits')]).then(([past, venues]) => {
  const sections: [string, string, Credit[]][] = [
    ['creditDrivers', 'Driver', past.PAST_DRIVER_CREDITS],
    ['creditCars', 'Car', past.PAST_CAR_CREDITS],
    ['creditVenues', 'Venue', venues.REPLAY_VENUE_CREDITS],
  ];
  for (const [id, what, credits] of sections) {
    const node = document.getElementById(id);
    if (node) { node.innerHTML = table(what, credits); node.removeAttribute('role'); }
  }
}).catch(() => {
  for (const id of ['creditDrivers', 'creditCars', 'creditVenues']) {
    const node = document.getElementById(id);
    if (node) node.textContent = 'The credits could not be loaded — please refresh.';
  }
});

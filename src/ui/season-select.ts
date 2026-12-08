/* The season switchers of the public pages — the driver page, the team page, the drivers grid, the
   teams grid, the schedule and the standings — as the branded dropdown. Imported for its effect alone: each
   page's own script fills the native select and listens for its `change`, and this only replaces
   what the visitor sees.
   It is a chunk of its own, so no page carries the dropdown before it is asked for. */
import { enhanceSelect } from './select';

for (const id of ['drSeason', 'dpSeason', 'tpSeason', 'tmSeason', 'scSeason', 'stSeason']) {
  const select = document.getElementById(id);
  if (select) enhanceSelect(select as HTMLSelectElement);
}

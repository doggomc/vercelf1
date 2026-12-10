import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { RC_FLAG_KINDS, rcKind, rcKindLabel, rcMessageHtml } from '../src/pages/live-timing-feed';

const rc = (message: string, flag: string | null = null, category: string | null = null) => rcKind(flag, category, message);

const message = (kind: string, label: string, text: string, time = '02:38 PM') => ({ time, lap: 'Lap 58', kind, label, message: text });
const snap = (raceControl: ReturnType<typeof message>[]) => ({ sessionKey: 1, raceControlTotal: raceControl.length, raceControl });

/** The page's race-control block, run against a list element that only records its markup. */
function renderer() {
  const source = readFileSync(new URL('../src/pages/live-timing.ts', import.meta.url), 'utf8');
  const block = source.slice(source.indexOf('  /* Race control */'), source.indexOf('  /* Team radio */'));
  const list = { innerHTML: '' };
  const context: any = {
    $: (id: string) => (id === 'ltRcList' ? list : null),
    set: () => {},
    // The page's own esc(): a label with an ampersand in it must reach the list as text.
    esc: (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string)),
    RC_FLAG_KINDS, rcMessageHtml,
  };
  runInNewContext(ts.transpile(`let rcSig = ''; const rcSeen = new Set(); function paint(snap) {\n${block}\n}`, { target: ts.ScriptTarget.ES2022 }), context);
  return { paint: context.paint as (snapshot: ReturnType<typeof snap>) => void, classes: () => [...list.innerHTML.matchAll(/<li class="([^"]+)"/g)].map(([, cls]) => cls), html: () => list.innerHTML };
}

describe('race control messages', () => {
  it('lights the newest message and only lets a message that has just arrived slide in', () => {
    const { paint, classes, html } = renderer();
    const flag = message('black-white', 'Black & white', 'BLACK AND WHITE FLAG FOR CAR 63 (RUS)');
    const limits = message('track-limits', 'Track limits', 'CAR 1 (NOR) TIME DELETED - TRACK LIMITS', '02:37 PM');
    paint(snap([flag, limits]));
    expect(classes()).toEqual([
      'lt-rc-item is-black-white is-flag is-latest is-new',
      'lt-rc-item is-track-limits is-new',
    ]);
    expect(html()).toContain('<span class="lt-rc-kind">Black &amp; white</span>');
    expect(html()).toContain('<span class="lt-rc-live">Latest</span>');
    expect(html()).toContain('<span class="lt-rc-car">NOR</span>');

    // One more message on top: it arrives, the others stay as they were.
    const penalty = message('penalty', 'Penalty', 'FIA STEWARDS - 5 SECOND TIME PENALTY FOR CAR 1 (NOR)', '02:39 PM');
    paint(snap([penalty, flag, limits]));
    expect(classes()).toEqual([
      'lt-rc-item is-penalty is-latest is-new',
      'lt-rc-item is-black-white is-flag',
      'lt-rc-item is-track-limits',
    ]);

    // Nothing new: the list is not redrawn at all, so nothing gets a second entrance.
    const drawn = html();
    paint(snap([penalty, flag, limits]));
    expect(html()).toBe(drawn);
    expect(classes().filter((cls) => cls.includes('is-new'))).toEqual(['lt-rc-item is-penalty is-latest is-new']);

    paint(snap([]));
    expect(html()).toBe('<li class="lt-muted">No race-control messages recorded for this session.</li>');
  });

  it('reads what a message is about from its flag, its category and its text', () => {
    expect(rc('RED FLAG')).toBe('red-flag');
    expect(rc('CHEQUERED FLAG')).toBe('chequered');
    expect(rc('SAFETY CAR DEPLOYED')).toBe('safety-car');
    expect(rc('VIRTUAL SAFETY CAR DEPLOYED')).toBe('vsc');
    expect(rc('', null, 'SafetyCar')).toBe('safety-car');
    expect(rc('YELLOW FLAG IN TRACK SECTOR 3', 'YELLOW')).toBe('yellow-flag');
    expect(rc('', 'DOUBLE YELLOW')).toBe('double-yellow');
    expect(rc('WAVED BLUE FLAG FOR CAR 55 (SAI) TIMED AT 18:29:29')).toBe('blue-flag');
    expect(rc('GREEN LIGHT - PIT EXIT OPEN', 'GREEN')).toBe('green-flag');
    expect(rc('TRACK CLEAR')).toBe('track-clear');
    expect(rc('BLACK AND WHITE FLAG FOR CAR 63 (RUS) - TRACK LIMITS')).toBe('black-white');
    expect(rc('BLACK FLAG FOR CAR 5 (BOT)')).toBe('black-flag');
    expect(rc('FIA STEWARDS: TURN 6 INCIDENT INVOLVING CAR 1 (NOR) UNDER INVESTIGATION')).toBe('stewards');
    expect(rc('FIA STEWARDS - 5 SECOND TIME PENALTY FOR CAR 1 (NOR)')).toBe('penalty');
    expect(rc('CAR 1 (NOR) TIME 1:30.111 DELETED - TRACK LIMITS AT TURN 7 LAP 57 18:28:59')).toBe('track-limits');
    expect(rc('CAR 1 (NOR) TIME 1:30.111 DELETED - IMPEDING')).toBe('lap-deleted');
    expect(rc('DRS ENABLED')).toBe('drs');
    expect(rc('ALL PASS HOLDERS MAY ACCESS THE PIT LANE')).toBe('pit-lane');
    expect(rc('SESSION FINISHED')).toBe('session');
    expect(rc('SOMETHING NOBODY HAS THOUGHT OF')).toBe('other');
  });

  it('names every kind, and the flag kinds are the ones drawn as a flag', () => {
    const kinds = ['red-flag', 'safety-car', 'vsc', 'double-yellow', 'yellow-flag', 'green-flag', 'blue-flag',
      'chequered', 'black-white', 'black-flag', 'black-orange', 'track-clear', 'penalty', 'stewards', 'drs',
      'track-limits', 'lap-deleted', 'pit-lane', 'weather', 'incident', 'session', 'other'] as const;
    for (const kind of kinds) expect(rcKindLabel(kind)).toBeTruthy();
    expect([...RC_FLAG_KINDS].sort()).toEqual(['black-flag', 'black-orange', 'black-white', 'blue-flag',
      'chequered', 'double-yellow', 'green-flag', 'red-flag', 'yellow-flag']);
  });

  /* The panel sat apart from the rest of the site: fourteen accent colours, glowing dots, a
     timeline rail, warning stripes and a sweeping highlight. It is a log a visitor scans during a
     session, so every kind still names a colour, but only the kinds that stop or marshal the
     session are allowed to paint one onto the row. */
  it('keeps the neutral kinds neutral and never tints a whole card', () => {
    const css = readFileSync(new URL('../src/styles/layout.css', import.meta.url), 'utf8');
    const block = css.slice(css.indexOf('.lt-rc-list {'), css.indexOf('.lt-radio-row {'));
    for (const gone of ['.lt-rc-node', '.lt-rc-card', 'ltRcSweep', 'ltRcPing', 'ltRcBlink', 'repeating-linear-gradient']) {
      expect(block, `${gone} should be gone`).not.toContain(gone);
    }
    // The row is the card: same surface and border as the radio row.
    expect(block).toMatch(/\.lt-rc-item \{[^}]*background: rgba\(255,255,255,\.035\)/);
    expect(block).toMatch(/\.lt-rc-item \{[^}]*border: 1px solid var\(--line\)/);
  });

  it('gives every kind its colour in the stylesheet and draws the message with it', () => {
    const css = readFileSync(new URL('../src/styles/layout.css', import.meta.url), 'utf8');
    const page = readFileSync(new URL('../src/pages/live-timing.ts', import.meta.url), 'utf8');
    // The selector lists of the rules that give a stop its colour.
    const colourRules = [...css.matchAll(/([^{}]+)\{[^{}]*--rc:[^{}]*\}/g)].map(([, selectors]) => selectors);
    for (const kind of ['red-flag', 'safety-car', 'vsc', 'double-yellow', 'yellow-flag', 'green-flag', 'blue-flag',
      'chequered', 'black-white', 'black-flag', 'black-orange', 'track-clear', 'penalty', 'stewards', 'drs',
      'track-limits', 'lap-deleted', 'pit-lane', 'weather', 'incident', 'session']) {
      expect(colourRules.some((selectors) => selectors.includes(`.lt-rc-item.is-${kind}`)), kind).toBe(true);
    }
    expect(page).toContain('`is-${m.kind}`');
    expect(page).toContain("RC_FLAG_KINDS.has(m.kind) ? 'is-flag' : ''");
    expect(page).toContain('rcMessageHtml(m.message)');
  });

  it('keeps a message as text and only picks out the car and the timestamp', () => {
    expect(rcMessageHtml('BLACK AND WHITE FLAG FOR CAR 63 (RUS) - TRACK LIMITS'))
      .toBe('BLACK AND WHITE FLAG FOR CAR 63 <span class="lt-rc-car">RUS</span> - TRACK LIMITS');
    expect(rcMessageHtml('SESSION FINISHED (18:31:00)'))
      .toBe('SESSION FINISHED <span class="lt-rc-stamp">18:31:00</span>');
    expect(rcMessageHtml('<img src=x onerror="alert(1)"> & \'')).toBe('&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;');
    expect(rcMessageHtml('<b>CAR 1 (NOR)</b>')).toBe('&lt;b&gt;CAR 1 <span class="lt-rc-car">NOR</span>&lt;/b&gt;');
    expect(rcMessageHtml('CAR 1234 (ABCD)')).toBe('CAR 1234 (ABCD)');
    expect(rcMessageHtml('')).toBe('');
  });
});

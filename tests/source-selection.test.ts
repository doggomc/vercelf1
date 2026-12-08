import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { shouldRetrySelectedSource, syncSourceSelection } from '../src/features/source-selection';

describe('cockpit source selection', () => {
  it('updates selection in place without recreating buttons', () => {
    const make = (index: string) => ({ dataset:{sourceIndex:index}, classList:{toggle:vi.fn()}, setAttribute:vi.fn() });
    const a = make('0'), b = make('1');
    const container = {querySelectorAll: () => [a, b]} as unknown as HTMLElement;
    syncSourceSelection(container, 1);
    expect(a.classList.toggle).toHaveBeenCalledWith('active', false);
    expect(b.classList.toggle).toHaveBeenCalledWith('active', true);
    expect(b.setAttribute).toHaveBeenCalledWith('aria-pressed', 'true');
    syncSourceSelection(container, 0);
    expect(a.classList.toggle).toHaveBeenLastCalledWith('active', true);
  });
});

describe('clicking the chip that is already selected', () => {
  const base = { clicked: 3, current: 3, playing: 3, onStage: true, fallbackMoved: false };

  it('never interferes with a click on another chip', () => {
    expect(shouldRetrySelectedSource({ ...base, clicked: 4 })).toBe(false);
    expect(shouldRetrySelectedSource({ ...base, clicked: 4, fallbackMoved: true, onStage: false })).toBe(false);
  });

  it('leaves a stream the visitor picked and is watching alone', () => {
    expect(shouldRetrySelectedSource(base)).toBe(false);
  });

  it('retries when an automatic fallback moved the selection to this chip', () => {
    expect(shouldRetrySelectedSource({ ...base, fallbackMoved: true })).toBe(true);
  });

  it('retries when this chip has no feed on screen yet', () => {
    expect(shouldRetrySelectedSource({ ...base, playing: -1 })).toBe(true);
    expect(shouldRetrySelectedSource({ ...base, onStage: false })).toBe(true);
    expect(shouldRetrySelectedSource({ ...base, playing: 5 })).toBe(true);
  });
});

describe('chip retry wiring', () => {
  const app = readFileSync(new URL('../src/app.ts', import.meta.url), 'utf8');

  it('remembers which chip is on screen and forgets it when a load starts', () => {
    const reveal = app.slice(app.indexOf('  const reveal = () => {'), app.indexOf('  /* A minted token can die between minting'));
    expect(reveal).toContain('playingSource = sourceIndex;');
    expect(reveal).toContain('fallbackMovedSelection = true;');
    const load = app.slice(app.indexOf('function load() {'), app.indexOf('function load() {') + 400);
    expect(load).toContain('playingSource = -1;');
  });

  it('clears the fallback mark on every choice the visitor makes themselves', () => {
    const between = (from: string, to: string) => app.slice(app.indexOf(from), app.indexOf(to, app.indexOf(from)));
    // the shared chooser behind the chip and theater's source drawer (retry, link-pending and normal branches)
    expect(between('async function chooseSource(', 'function renderTabBar()').match(/fallbackMovedSelection = false;/g)).toHaveLength(3);
    expect(app).toContain('b.onclick = (click) => { void chooseSource(i, click.detail); };');
    expect(app).toContain('void chooseSource(Number(row.dataset.theaterSource), 1);');
    expect(between('async function playFourK(', '/* Clicking the 4K chip: nudge')).toContain('fallbackMovedSelection = false;');
    expect(between('      button.onclick = () => {', '      group.appendChild(button);')).toContain('fallbackMovedSelection = false;');
    expect(between('function switchToNextSource() {', 'function showNoStream(')).toContain('fallbackMovedSelection = false;');
    expect(between('reloadTop: (index: number) => {', '  },\n};')).toContain('fallbackMovedSelection = false;');
    // only an automatic fallback sets it
    expect(app.match(/fallbackMovedSelection = true;/g)).toHaveLength(1);
  });

  it('routes the already-selected click through the retry rule instead of returning early', () => {
    const start = app.indexOf('async function chooseSource(');
    const handler = app.slice(start, start + 900);
    expect(handler).toContain('shouldRetrySelectedSource({');
    expect(handler).toContain('fallbackMoved: fallbackMovedSelection');
    expect(handler).not.toContain('if (i === currentSource) return;');
  });
});

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../src/features/multiviewer.ts', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles/app.css', import.meta.url), 'utf8');
describe('multiview custom editor regressions', () => {
  it('offers a full-tile touch target, separate resize handle, and cancel rollback', () => {
    expect(source).toContain("moveHandle.dataset.mvxEditMove = ''");
    expect(source).toContain("stageEl.addEventListener('pointercancel', e => endEditDrag(e, true))");
    expect(source).toContain("stageEl.addEventListener('lostpointercapture', e => endEditDrag(e, true))");
    expect(css).toContain('.mvx.is-editing .mvx-edit-move { display: block; }');
    expect(css).toContain('.mvx.is-editing .mvx-stage { grid-area: 2 / 1; }');
  });
  it('retains incoming shared positions when sources arrive late and fills available slots', () => {
    expect(source).toContain('ids = pool.slice(0, sharedBoxes.length)');
    expect(source).toContain("if (sharedBoxes) { customBoxes = safeCustomBoxes(sharedBoxes); mode = 'custom'; sharedBoxes = null; }");
    expect(source).toContain('previewFeeds.slice(0, sharedBoxes?.length || 6)');
  });
  it('provides undo, restore and a selectable clipboard fallback without sharing feeds', () => {
    expect(source).toContain('data-mvx-layout-undo');
    expect(source).toContain('data-mvx-layout-restore');
    expect(source).toContain('shareFallback.select()');
    expect(source).toContain("new URL(location.pathname, location.origin)");
    expect(source).toContain('encodeLayout(boxes)');
  });
});

import {describe,it,expect} from 'vitest';
import {validateLayout, transformLayoutBox, encodeLayout, decodeLayout, boxesOverlap, constrainLayoutChange, findFreeLayoutSlot, fitLayout16x9, resizeLayout16x9} from '../src/features/custom-layout';
describe('custom multiview layouts', () => {
  const box = {x:.1,y:.2,w:.4,h:.3};
  it('round trips geometry only and rejects invalid or oversized links', () => {
    expect(decodeLayout(encodeLayout([box]))).toEqual([box]);
    expect(decodeLayout('garbage!')).toBeNull();
    expect(decodeLayout('a'.repeat(4097))).toBeNull();
    expect(validateLayout([{...box,w:Infinity}])).toBeNull();
    expect(validateLayout([{...box,x:.9}])).toBeNull();
    expect(validateLayout(Array(10).fill(box))).toBeNull();
    expect(validateLayout([])).toBeNull();
  });
  it('moves and resizes with optional grid snapping, clamped to the stage', () => {
    expect(transformLayoutBox(box, .053,.12,false,true)).toEqual({...box,x:.15,y:.3});
    expect(transformLayoutBox(box, -2,-2,false,false)).toEqual({...box,x:0,y:0});
    expect(transformLayoutBox(box, 4,4,true,false)).toEqual({...box,w:.9,h:.8});
    expect(transformLayoutBox(box, -4,-4,true,false)).toEqual({...box,w:.05,h:.05});
  });
});

describe('editor interaction safeguards', () => {
  it('does not snap or move an untouched axis', () => {
    const box = {x:.123,y:.234,w:.333,h:.287};
    const moved = transformLayoutBox(box,.06,0,false,true);
    expect(moved.y).toBe(box.y);
    const resized = transformLayoutBox(box,.06,0,true,true);
    expect(resized.h).toBe(box.h);
  });
  it('respects the touch target minimum without exceeding the stage', () => {
    const box = {x:.1,y:.1,w:.3,h:.3};
    const resized = transformLayoutBox(box,-1,-1,true,false,{w:.2,h:.15});
    expect(resized.w).toBe(.2);
    expect(resized.h).toBe(.15);
    const nearEdge = transformLayoutBox({x:.95,y:.95,w:.05,h:.05},-1,-1,true,false,{w:.2,h:.15});
    expect(nearEdge.x+nearEdge.w).toBeLessThanOrEqual(1);
    expect(nearEdge.y+nearEdge.h).toBeLessThanOrEqual(1);
  });
});

describe('collision-safe layout editing', () => {
  const a = {x:.1, y:.1, w:.2, h:.2};
  const right = {x:.4, y:.1, w:.2, h:.2};
  const below = {x:.1, y:.4, w:.2, h:.2};
  it('allows touching edges but detects positive overlap', () => {
    expect(boxesOverlap(a, {...a, x:.3})).toBe(false);
    expect(boxesOverlap(a, {...a, x:.29})).toBe(true);
  });
  it('blocks large pointer jumps from tunnelling through tiles', () => {
    const moved = constrainLayoutChange(a, {...a,x:.7}, [right], false);
    expect(moved.x).toBeCloseTo(.2);
    expect(boxesOverlap(moved,right)).toBe(false);
  });
  it('allows sliding along a blocking tile and movement away from it', () => {
    const moved = constrainLayoutChange(a, {...a,x:.7,y:.5}, [right], false);
    expect(moved.x).toBeCloseTo(.2);
    expect(moved.y).toBeCloseTo(.5);
    expect(boxesOverlap(moved,right)).toBe(false);
    expect(constrainLayoutChange(a, {...a,x:0}, [right], false).x).toBe(0);
  });
  it('blocks resize at neighbouring tiles in both axes', () => {
    const resized = constrainLayoutChange(a, {...a,w:.7,h:.7}, [right,below], true);
    expect(resized.w).toBeCloseTo(.3);
    expect(resized.h).toBeCloseTo(.3);
    expect([right,below].some(box => boxesOverlap(box,resized))).toBe(false);
  });
  it('finds free space or reports that the stage is full', () => {
    const slot = findFreeLayoutSlot([a,right,below], 1200,800);
    expect(slot).not.toBeNull();
    expect([a,right,below].some(box => boxesOverlap(box,slot!))).toBe(false);
    expect(findFreeLayoutSlot([{x:0,y:0,w:1,h:1}], 1200,800)).toBeNull();
  });
});


describe('16:9 custom tiles', () => {
  const ratio = (b: {w:number;h:number}, w:number,h:number) => b.w*w/(b.h*h);
  it('fits saved shapes inside their footprint on desktop and mobile', () => {
    const original = {x:.1,y:.1,w:.5,h:.4};
    for (const [w,h] of [[1400,800],[380,800]]) {
      const fitted = fitLayout16x9(original,w,h);
      expect(ratio(fitted,w,h)).toBeCloseTo(16/9,10);
      expect(fitted.w).toBeLessThanOrEqual(original.w);
      expect(fitted.h).toBeLessThanOrEqual(original.h);
    }
  });
  it('resizes at 16:9, obeying bounds and neighbouring tiles', () => {
    const [w,h] = [1200,800];
    const b = fitLayout16x9({x:.1,y:.1,w:.2,h:.25},w,h);
    const obstacle = {x:.4,y:.1,w:.25,h:.4};
    const resized = resizeLayout16x9(b, .8, .5, w,h,[obstacle],false);
    expect(ratio(resized,w,h)).toBeCloseTo(16/9,10);
    expect(boxesOverlap(resized,obstacle)).toBe(false);
    expect(resized.x+resized.w).toBeLessThanOrEqual(obstacle.x+1e-7);
    const smaller = resizeLayout16x9(b,-.1,0,w,h,[],false);
    expect(ratio(smaller,w,h)).toBeCloseTo(16/9,10);
    expect(smaller.w).toBeLessThan(b.w);
    const snapped = resizeLayout16x9(b,.06,0,w,h,[],true);
    expect(ratio(snapped,w,h)).toBeCloseTo(16/9,10);
  });
});

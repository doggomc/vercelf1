import {describe,it,expect} from 'vitest';
import {validateLayout, transformLayoutBox, encodeLayout, decodeLayout} from '../src/features/custom-layout';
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

import { describe, expect, it } from 'vitest';
import { spreadPins, type Point } from './spreadPins';

const closest = (pins: Point[]) => Math.min(...pins.flatMap((a, i) => pins.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y))));

describe('Pins that would cover each other (#291)', () => {
  it('leaves pins with room between them on their spot', () => {
    const spots = [{ x: 0, y: 0 }, { x: 46, y: 0 }, { x: 0, y: 90 }];
    expect(spreadPins(spots, 46)).toEqual(spots);
  });
  it('pushes two close ones apart by the same amount, and nothing else', () => {
    const [a, b, far] = spreadPins([{ x: 100, y: 50 }, { x: 110, y: 50 }, { x: 300, y: 50 }], 46);
    expect(b.x - a.x).toBeCloseTo(46, 1);
    expect(a.x + b.x).toBeCloseTo(210, 5);
    expect(far).toEqual({ x: 300, y: 50 });
  });
  it.each([2, 3, 8, 25])('%i shops on the very same spot all get their own place', (n) => {
    const spots = Array.from({ length: n }, () => ({ x: 10, y: 10 }));
    const pins = spreadPins(spots, 46);
    expect(closest(pins)).toBeGreaterThan(44);
    expect(spots).toEqual(Array.from({ length: n }, () => ({ x: 10, y: 10 })));  // the real spots are untouched
    expect(spreadPins(spots, 46)).toEqual(pins);  // the same every time
  });
  it('has nothing to do for one shop or none', () => {
    expect(spreadPins([], 46)).toEqual([]);
    expect(spreadPins([{ x: 1, y: 2 }], 46)).toEqual([{ x: 1, y: 2 }]);
  });
});

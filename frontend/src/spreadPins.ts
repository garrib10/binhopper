export interface Point { x: number; y: number }

/** Pins drawn where nothing covers anything: any two closer than `gap` px are pushed apart, half
 *  each, until they aren't. The rest stay on their spot. Same input, same answer (#291). */
export function spreadPins(spots: Point[], gap: number): Point[] {
  const pins = spots.map((p) => ({ ...p }));
  for (let round = 0; round < 200; round++) {
    let moved = false;
    for (let i = 0; i < pins.length; i++) for (let j = i + 1; j < pins.length; j++) {
      const [a, b] = [pins[i], pins[j]];
      let [dx, dy] = [b.x - a.x, b.y - a.y];
      let apart = Math.hypot(dx, dy);
      if (apart >= gap - 0.01) continue;
      // On the very same spot there's no direction to push in: fan out by number.
      if (apart < 0.01) { const turn = i + j * 2.4; [dx, dy, apart] = [Math.cos(turn), Math.sin(turn), 1]; }
      const push = (gap - Math.hypot(b.x - a.x, b.y - a.y)) / 2 + 0.01;
      a.x -= dx / apart * push; a.y -= dy / apart * push;
      b.x += dx / apart * push; b.y += dy / apart * push;
      moved = true;
    }
    if (!moved) break;
  }
  return pins;
}

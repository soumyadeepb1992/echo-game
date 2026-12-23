import { describe, expect, it } from 'vitest';
import menuCave from '../../src/levels/menu-cave.json';
import { parseLevel } from '../../src/sim/level';
import { Simulation } from '../../src/sim/simulation';
import { validateLevel } from '../../src/sim/validate';

describe('the start screen cave', () => {
  const level = parseLevel(menuCave);

  it('is a valid level', () => {
    expect(validateLevel(level)).toEqual([]);
  });

  it('never catches the player hiding in the alcove, however often it pings', () => {
    const sim = new Simulation(level, 'menu');
    sim.player.x = 8.5;
    sim.player.y = 13.5;
    let alerted = 0;
    for (let tick = 0; tick < 60 * 120; tick++) {
      const ping = tick % 220 === 40 ? { charge: tick % 440 === 40 ? 1 : 0 } : undefined;
      for (const e of sim.step({ moveX: 0, moveY: 0, ping })) {
        if (e.type === 'creature-alerted') alerted++;
      }
      expect(sim.status).toBe('playing');
    }
    expect(alerted).toBeGreaterThan(0); // it does come to look
  });
});

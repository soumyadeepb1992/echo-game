import { describe, expect, it } from 'vitest';
import { LEVELS } from '../../src/levels';
import { ZONE_MUSIC } from '../../src/services/audio';
import { directionWord, edgePoint } from '../../src/game/ui/SoundCues';

describe('sound cues (spec 9)', () => {
  const rect = { left: 0, top: 0, right: 100, bottom: 200 };

  it('put no arc on a sound that is on screen', () => {
    expect(edgePoint({ x: 50, y: 100 }, { x: 70, y: 150 }, rect)).toBeNull();
  });

  it('put the arc where the line to the sound leaves the screen', () => {
    const right = edgePoint({ x: 50, y: 100 }, { x: 250, y: 100 }, rect);
    expect(right).toMatchObject({ x: 100, y: 100 });
    const up = edgePoint({ x: 50, y: 100 }, { x: 50, y: -300 }, rect);
    expect(up).toMatchObject({ x: 50, y: 0 });
    const corner = edgePoint({ x: 50, y: 100 }, { x: 150, y: 300 }, rect);
    expect(corner?.x).toBeCloseTo(100);
    expect(corner?.y).toBeCloseTo(200);
  });

  it('name the direction of a sound', () => {
    expect(directionWord(-5, 0)).toBe('left');
    expect(directionWord(4, 1)).toBe('right');
    expect(directionWord(0.5, -6)).toBe('above');
    expect(directionWord(0, 6)).toBe('below');
    expect(directionWord(0.5, 0.5)).toBe('close');
  });
});

describe('zone music (spec 8)', () => {
  it('exists for every zone with levels, and phone speakers can play it', () => {
    for (const l of LEVELS) {
      const zone = Number(/^z(\d+)-/.exec(l.data.id)?.[1]);
      expect(ZONE_MUSIC[zone], l.data.id).toBeDefined();
    }
    for (const z of Object.values(ZONE_MUSIC)) {
      const lowest = Math.min(...z.chords) + Math.min(...z.voicing);
      expect(z.root * Math.pow(2, lowest / 12)).toBeGreaterThan(150);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { daylightAt } from './dayCycle';

describe('dia e noite pelo horário real', () => {
  it('meio-dia é dia cheio, meia-noite é noite, entardecer é laranja', () => {
    expect(daylightAt(12)).toMatchObject({ light: 1, phase: 'dia' });
    expect(daylightAt(0)).toMatchObject({ light: 0, phase: 'madrugada' });
    expect(daylightAt(22).phase).toBe('noite');
    const dusk = daylightAt(18);
    expect(dusk.phase).toBe('entardecer');
    expect(dusk.light).toBeGreaterThan(0);
    expect(dusk.light).toBeLessThan(1);
    expect(dusk.glow).toBeGreaterThan(0.8);
    expect(daylightAt(12).glow).toBe(0);
  });

  it('a luz sobe de manhã e desce à tarde sem saltos', () => {
    let prev = daylightAt(4).light;
    for (let h = 4; h <= 7; h += 0.25) {
      const l = daylightAt(h).light;
      expect(l).toBeGreaterThanOrEqual(prev);
      prev = l;
    }
    for (let h = 16.5; h <= 19.5; h += 0.25) {
      const l = daylightAt(h).light;
      expect(l).toBeLessThanOrEqual(prev + 1e-9);
      prev = l;
    }
  });
});

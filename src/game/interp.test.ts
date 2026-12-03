import { describe, expect, it } from 'vitest';
import { createArena, IDLE_INPUT, step } from '../domain/arena';
import { monsterFromQuest } from '../domain/monsters';
import { SEED_CHARACTERS, SEED_QUESTS } from '../domain/seed';
import { snapshot, withLerp } from './interp';

describe('interpolação do desenho', () => {
  it('desenha entre o passo anterior e o atual e devolve as posições reais', () => {
    const s = createArena({ character: SEED_CHARACTERS[0]!, level: 1, monster: monsterFromQuest(SEED_QUESTS[0]!), seed: 1, practice: true });
    const before = { x: s.hero.x, y: s.hero.y };
    const prev = snapshot(s);
    for (let i = 0; i < 6; i++) step(s, { ...IDLE_INPUT, move: { x: 1, y: 0 } }, 1 / 60);
    const after = { x: s.hero.x, y: s.hero.y };
    expect(after.x).toBeGreaterThan(before.x);
    let drawnX = 0;
    withLerp(s, prev, 0.5, () => (drawnX = s.hero.x));
    expect(drawnX).toBeCloseTo((before.x + after.x) / 2, 5);
    expect(s.hero.x).toBe(after.x);
  });

  it('salto grande (reaparecer) não desliza pela arena', () => {
    const s = createArena({ character: SEED_CHARACTERS[0]!, level: 1, monster: monsterFromQuest(SEED_QUESTS[0]!), seed: 1, practice: true });
    const prev = snapshot(s);
    s.hero.x += 5;
    let drawnX = 0;
    withLerp(s, prev, 0.5, () => (drawnX = s.hero.x));
    expect(drawnX).toBe(s.hero.x);
  });
});

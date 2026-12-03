import { describe, expect, it } from 'vitest';
import { buyGear, describeBonus, EMPTY_GEAR, equipGear, GEAR, GEAR_LIST, GEAR_SLOTS, gearBonus, gearOfSlot } from './gear';
import { RARITY_ORDER } from './weapons';

describe('equipamentos', () => {
  it('cada espaço tem todas as raridades; a raridade acima custa mais e dá pelo menos tantos bônus', () => {
    for (const slot of GEAR_SLOTS) {
      const list = gearOfSlot(slot);
      expect(new Set(list.map((g) => g.rarity))).toEqual(new Set(RARITY_ORDER));
      for (let i = 1; i < RARITY_ORDER.length; i++) {
        const lower = list.filter((g) => g.rarity === RARITY_ORDER[i - 1]);
        const upper = list.filter((g) => g.rarity === RARITY_ORDER[i]);
        expect(Math.min(...upper.map((g) => g.price))).toBeGreaterThan(Math.max(...lower.map((g) => g.price)));
        expect(Math.min(...upper.map((g) => describeBonus(g.bonus).length))).toBeGreaterThanOrEqual(Math.max(...lower.map((g) => describeBonus(g.bonus).length)));
      }
    }
    for (const g of GEAR_LIST) expect(GEAR[g.id]).toBe(g);
  });

  it('bônus modestos: o melhor de cada espaço somado não passa de limites seguros', () => {
    const keys = ['hp', 'mana', 'manaRegen', 'armor', 'crit', 'attackSpeed', 'speed', 'power'] as const;
    const best = Object.fromEntries(keys.map((k) => [k, GEAR_SLOTS.reduce((sum, slot) => sum + Math.max(0, ...gearOfSlot(slot).map((g) => g.bonus[k] ?? 0)), 0)])) as Record<(typeof keys)[number], number>;
    expect(best.armor).toBeLessThanOrEqual(0.3 + 1e-9);
    expect(best.crit).toBeLessThanOrEqual(0.15 + 1e-9);
    expect(best.attackSpeed).toBeLessThanOrEqual(0.15 + 1e-9);
    expect(best.speed).toBeLessThanOrEqual(0.15 + 1e-9);
    expect(best.hp).toBeLessThanOrEqual(120 + 1e-9);
    expect(best.power).toBeLessThanOrEqual(0.3 + 1e-9);
  });

  it('comprar exige moedas e não compra a mesma peça duas vezes', () => {
    expect(buyGear(EMPTY_GEAR, 10, 'capuz_plantao')).toBeNull();
    const r = buyGear(EMPTY_GEAR, 50, 'capuz_plantao')!;
    expect(r.cost).toBe(GEAR.capuz_plantao.price);
    expect(r.set.owned).toEqual(['capuz_plantao']);
    expect(buyGear(r.set, 999, 'capuz_plantao')).toBeNull();
  });

  it('só equipa peça que tem e no espaço certo; dá para tirar', () => {
    const owned = { owned: ['anel_token' as const], equipped: {} };
    expect(equipGear(owned, 'anel', 'sinete_root')).toBeNull();
    expect(equipGear(owned, 'elmo', 'anel_token')).toBeNull();
    const on = equipGear(owned, 'anel', 'anel_token')!;
    expect(gearBonus(on.equipped).crit).toBeCloseTo(GEAR.anel_token.bonus.crit!);
    const off = equipGear(on, 'anel', null)!;
    expect(off.equipped.anel).toBeUndefined();
    expect(gearBonus(off.equipped).crit).toBe(0);
  });

  it('peça em espaço errado (dado salvo estragado) não conta', () => {
    expect(gearBonus({ elmo: 'anel_token' }).crit).toBe(0);
  });
});

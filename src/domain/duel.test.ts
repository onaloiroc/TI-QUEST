import { describe, expect, it } from 'vitest';
import { IDLE_INPUT, RULES, type ArenaInput } from './arena';
import { CLASS_DUEL_DAMAGE, createDuel, DUEL, DUEL_TIERS, HOUSE_CHAMPIONS, stepDuel, think, TIER_INFO, type DuelState, type DuelTier } from './duel';
import { bestMedal, duelBattleId, duelRecord, medalCount, medalKey, newMedals, rankedLeft } from './duelBoard';
import { powersOf } from './powers';
import type { ClassId } from './types';

const DT = 1 / 60;
const champ = (id: ClassId) => HOUSE_CHAMPIONS.find((c) => c.classId === id)!;
const make = (a: ClassId, b: ClassId, tier: DuelTier = 'veterana', seed = 7) => createDuel({ me: champ(a), foe: champ(b), tier, seed });
const idle = (o: Partial<ArenaInput> = {}): ArenaInput => ({ ...IDLE_INPUT, ...o });

/** Coloca os dois frente a frente, a `gap` casas. */
function faceOff(d: DuelState, gap: number) {
  d.a.hero.x = d.a.w / 2 - gap / 2;
  d.b.hero.x = d.a.w / 2 + gap / 2;
  d.a.hero.y = d.b.hero.y = d.a.h / 2;
}
const aimFoe = (d: DuelState) => ({ x: d.b.hero.x, y: d.b.hero.y });

/** Sombra contra sombra até o fim. */
function fight(d: DuelState, tierA: DuelTier, seed: number) {
  const brain = { ...d.brain, skill: TIER_INFO[tierA].skill, rng: seed * 77 + 5, seen: new Map(), foeVel: { x: 0, y: 0 } };
  while (!d.over) stepDuel(d, think(d.a, d.b, brain, DT), DT);
  return d.over;
}

describe('motor do duelo', () => {
  it('nivela os dois: mesmo nível, arma comum, todos os poderes e nada de monstro', () => {
    const d = make('arquimago', 'cavaleiro_hardware');
    for (const [s, id] of [[d.a, 'arquimago'], [d.b, 'cavaleiro_hardware']] as const) {
      expect(s.hero.weapon.rarity).toBe('comum');
      expect(s.hero.powerIds).toHaveLength(powersOf(id).length);
      expect(s.enemies).toHaveLength(1);
      expect(s.enemies[0]!.rival).toBe(true);
    }
  });

  it('o golpe de um tira vida do outro, e o número mostrado é o dano de verdade', () => {
    const d = make('cavaleiro_hardware', 'arquimago');
    faceOff(d, 1.2);
    let shown = 0;
    for (let i = 0; i < 90; i++) {
      const { mine } = stepDuel(d, idle({ aim: aimFoe(d), attack: true }), DT, idle());
      for (const e of mine) if (e.t === 'hit' && e.target === 'enemy') shown += e.amount;
    }
    const lost = d.b.hero.maxHp - d.b.hero.hp;
    expect(lost).toBeGreaterThan(0);
    expect(Math.abs(shown - lost)).toBeLessThanOrEqual(5);
    expect(d.a.hero.hp).toBe(d.a.hero.maxHp);
    expect(d.a.enemies[0]!.hp).toBe(d.b.hero.hp);
  });

  it('rolar por dentro do golpe evita o dano e o efeito', () => {
    const d = make('cavaleiro_hardware', 'arquimago');
    faceOff(d, 1.1);
    const hp = d.b.hero.hp;
    let dodged = false;
    for (let i = 0; i < 40; i++) {
      d.b.hero.stamina = d.b.hero.maxStamina;
      d.b.hero.rollCd = 0;
      const { foe } = stepDuel(d, idle({ aim: aimFoe(d), attack: i < 5 }), DT, idle({ dodge: true, move: { x: 0, y: 1 } }));
      d.b.hero.x = d.a.hero.x + 1.1;
      d.b.hero.y = d.a.hero.y;
      dodged ||= foe.some((e) => e.t === 'perfect');
    }
    expect(dodged).toBe(true);
    expect(d.b.hero.hp).toBe(hp);
  });

  it('o escudo segura o golpe antes da vida', () => {
    const d = make('cavaleiro_hardware', 'arquimago');
    faceOff(d, 1.2);
    d.b.hero.shield = d.b.hero.shieldMax = 1000;
    d.b.hero.shieldUntil = 99;
    for (let i = 0; i < 60; i++) stepDuel(d, idle({ aim: aimFoe(d), attack: true }), DT, idle());
    expect(d.b.hero.hp).toBe(d.b.hero.maxHp);
    expect(d.b.hero.shield).toBeLessThan(1000);
  });

  it('atordoamento pega no outro herói e não emenda um no outro', () => {
    const d = make('cavaleiro_hardware', 'arquimago');
    faceOff(d, 1.2);
    const stuns: number[] = [];
    let before = 0;
    for (let i = 0; i < 60 * 20 && !d.over; i++) {
      d.a.hero.mana = d.a.hero.maxMana;
      for (const id of d.a.hero.powerIds) d.a.hero.cooldowns[id] = 0;
      d.b.hero.hp = d.b.hero.maxHp;
      stepDuel(d, idle({ aim: aimFoe(d), cast: d.a.hero.powerIds[i % 4]! }), DT, idle());
      d.a.hero.x = d.b.hero.x - 1.2;
      d.a.hero.y = d.b.hero.y;
      if (d.b.hero.stunUntil > before) { stuns.push(d.b.t); before = d.b.hero.stunUntil; }
    }
    expect(stuns.length).toBeGreaterThan(1);
    for (let i = 1; i < stuns.length; i++) expect(stuns[i]! - stuns[i - 1]!).toBeGreaterThanOrEqual(DUEL.stunGuard);
  });

  it('todo poder de toda classe roda contra o rival sem quebrar a vida de ninguém', () => {
    for (const c of HOUSE_CHAMPIONS) for (const p of powersOf(c.classId)) {
      const d = createDuel({ me: c, foe: champ('arquimago'), tier: 'aprendiz', seed: 3 });
      faceOff(d, 1.4);
      stepDuel(d, idle({ aim: aimFoe(d), cast: p.id }), DT, idle());
      for (let i = 0; i < 150; i++) stepDuel(d, idle({ aim: aimFoe(d) }), DT, idle());
      for (const s of [d.a, d.b]) {
        expect(Number.isFinite(s.hero.hp), p.id).toBe(true);
        expect(s.hero.hp).toBeLessThanOrEqual(s.hero.maxHp);
      }
      expect(d.b.hero.hp, p.id).toBeGreaterThan(d.b.hero.maxHp * 0.4);
    }
  });

  it('acaba no tempo com quem tem mais vida, e parado dos dois lados é empate', () => {
    const d = make('arquimago', 'arquimago');
    d.a.t = d.b.t = DUEL.roundTime - DT;
    d.b.hero.hp -= 10;
    stepDuel(d, idle(), DT, idle());
    expect(d.over).toEqual({ winner: 'a', by: 'time' });
    const e = make('arquimago', 'arquimago');
    e.a.t = e.b.t = DUEL.roundTime - DT;
    stepDuel(e, idle(), DT, idle());
    expect(e.over?.winner).toBe('draw');
  });

  it('é determinístico: mesma semente, mesma luta', () => {
    const run = () => { const d = make('cacador_bugs', 'druida_redes', 'lendaria', 42); fight(d, 'veterana', 9); return [d.a.t, d.a.hero.hp, d.b.hero.hp]; };
    expect(run()).toEqual(run());
  });

  it('nenhuma classe manda nas outras, e a rodada não é relâmpago nem arrastada', () => {
    const wins = new Map<string, number>();
    let time = 0;
    let n = 0;
    HOUSE_CHAMPIONS.forEach((a, i) => HOUSE_CHAMPIONS.forEach((b, j) => {
      if (i === j) return;
      const d = createDuel({ me: a, foe: b, tier: 'veterana', seed: 500 + i * 10 + j });
      const o = fight(d, 'veterana', i * 31 + j);
      const w = o.winner === 'a' ? a : o.winner === 'b' ? b : null;
      if (w) wins.set(w.classId, (wins.get(w.classId) ?? 0) + 1);
      time += d.a.t;
      n++;
    }));
    for (const id of Object.keys(CLASS_DUEL_DAMAGE)) {
      const rate = (wins.get(id) ?? 0) / 18;
      expect(rate, id).toBeGreaterThan(0.15);
      expect(rate, id).toBeLessThan(0.85);
    }
    expect(time / n).toBeGreaterThan(20);
    expect(time / n).toBeLessThan(50);
  }, 30000);

  it('a sombra Lendária luta melhor que a Aprendiz', () => {
    let won = 0;
    for (let i = 0; i < 20; i++) {
      const d = createDuel({ me: HOUSE_CHAMPIONS[i % 10]!, foe: HOUSE_CHAMPIONS[(i * 3 + 1) % 10]!, tier: 'aprendiz', seed: i + 1 });
      if (fight(d, 'lendaria', i).winner === 'a') won++;
    }
    expect(won).toBeGreaterThanOrEqual(14);
  }, 30000);

  it('a esquiva custa o mesmo fôlego dos dois lados', () => {
    const d = make('arquimago', 'arquimago');
    const full = d.b.hero.stamina;
    stepDuel(d, idle(), DT, idle({ dodge: true, move: { x: 1, y: 0 } }));
    expect(d.b.hero.stamina).toBeLessThanOrEqual(full - RULES.rollStamina + 1);
  });
});

describe('placar do duelo', () => {
  const b = (result: 'WON' | 'LOST' | 'FLED', o: { day?: string; practice?: boolean; who?: string; quest?: string } = {}) =>
    ({ characterId: o.who ?? 'eu', questId: o.quest ?? duelBattleId('x', 'veterana'), result, practice: o.practice ?? false, at: `${o.day ?? '2026-12-22'}T12:00:00.000Z` });

  it('conta só os meus duelos valendo e respeita o limite do dia', () => {
    const list = [b('WON'), b('LOST'), b('FLED'), b('WON', { practice: true }), b('WON', { who: 'outro' }), b('WON', { quest: 'q1' }), b('WON', { day: '2026-12-21' })];
    expect(rankedLeft(list, 'eu', '2026-12-22')).toBe(DUEL.dailyRanked - 3);
    expect(duelRecord(list, 'eu')).toEqual({ wins: 2, losses: 1, streak: 1 });
    expect(rankedLeft(Array.from({ length: 9 }, () => b('LOST')), 'eu', '2026-12-22')).toBe(0);
  });

  it('vencer a sombra mais forte vale as medalhas de baixo, uma vez só', () => {
    expect(newMedals({}, 'eu', 'arquimago', 'lendaria')).toEqual(DUEL_TIERS);
    const days = { [`eu:${medalKey('arquimago', 'aprendiz')}`]: '2026-12-22', [`eu2:${medalKey('arquimago', 'lendaria')}`]: '2026-12-22' };
    expect(newMedals(days, 'eu', 'arquimago', 'veterana')).toEqual(['veterana']);
    expect(newMedals(days, 'eu', 'arquimago', 'aprendiz')).toEqual([]);
    expect(bestMedal(days, 'eu', 'arquimago')).toBe('aprendiz');
    expect(bestMedal(days, 'eu', 'druida_redes')).toBeNull();
    expect(medalCount(days, 'eu')).toBe(1);
  });
});

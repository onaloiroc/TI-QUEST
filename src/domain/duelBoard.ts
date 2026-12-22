/**
 * Placar dos duelos (T150): o que fica guardado e o que ele vale. Só enfeite: medalha e título.
 *
 * Nada de campo novo nos dados salvos. O histórico vai em `battles` (como as lutas da Torre) e a medalha em
 * `rewardDays`, que é um mapa de "chave do herói → dia" sem limite de tamanho: `battles` guarda só as 200 últimas, e
 * medalha ganha não pode sumir porque a pessoa jogou muito depois.
 */
import { DUEL, DUEL_TIERS, type DuelTier } from './duel';
import type { ClassId } from './types';

type Battle = { characterId: string; questId: string; result: 'WON' | 'LOST' | 'FLED'; practice: boolean; at: string };

const PREFIX = 'duelo:';
export const duelBattleId = (foeId: string, tier: DuelTier) => `${PREFIX}${tier}:${foeId}`;
/** Chave da medalha dentro de `rewardDays`, sem o id do herói (quem grava é `claimDailyReward`). */
export const medalKey = (classId: ClassId, tier: DuelTier) => `medalha-duelo:${classId}:${tier}`;

/** Duelos de hoje que ainda entram no placar. */
export function rankedLeft(battles: Battle[], characterId: string, day: string): number {
  const used = battles.filter((b) => b.characterId === characterId && !b.practice && b.questId.startsWith(PREFIX) && b.at.slice(0, 10) === day).length;
  return Math.max(0, DUEL.dailyRanked - used);
}

/** Vitórias, derrotas e sequência atual. Fuga gasta o duelo do dia e quebra a sequência, mas não conta como derrota. */
export function duelRecord(battles: Battle[], characterId: string) {
  const mine = battles.filter((b) => b.characterId === characterId && !b.practice && b.questId.startsWith(PREFIX));
  let streak = 0;
  for (let i = mine.length - 1; i >= 0 && mine[i]!.result === 'WON'; i--) streak++;
  return { wins: mine.filter((b) => b.result === 'WON').length, losses: mine.filter((b) => b.result === 'LOST').length, streak };
}

type Days = Record<string, string>;
export const hasMedal = (days: Days, characterId: string, classId: ClassId, tier: DuelTier) => !!days[`${characterId}:${medalKey(classId, tier)}`];

/** Melhor medalha contra uma classe (ou null). */
export function bestMedal(days: Days, characterId: string, classId: ClassId): DuelTier | null {
  return [...DUEL_TIERS].reverse().find((t) => hasMedal(days, characterId, classId, t)) ?? null;
}

/** Medalhas novas de uma vitória: vencer a sombra Lendária vale também as de baixo. */
export function newMedals(days: Days, characterId: string, classId: ClassId, tier: DuelTier): DuelTier[] {
  return DUEL_TIERS.slice(0, DUEL_TIERS.indexOf(tier) + 1).filter((t) => !hasMedal(days, characterId, classId, t));
}

export function medalCount(days: Days, characterId: string): number {
  return Object.keys(days).filter((k) => k.startsWith(`${characterId}:medalha-duelo:`)).length;
}

/** Títulos por número de medalhas (30 no total: dez classes, três sombras). */
export const DUEL_TITLES = [
  { medals: 1, title: 'Desafiante da Arena' },
  { medals: 5, title: 'Duelista da Guilda' },
  { medals: 10, title: 'Caça-Sombras' },
  { medals: 20, title: 'Campeão da Arena' },
  { medals: 30, title: 'Lenda dos Duelos' },
] as const;

/**
 * Combate em tempo real na arena (PvE): o herói anda livremente, ataca à vontade gastando mana,
 * usa poderes com recarga e bebe poções. O monstro do chamado avisa os golpes no chão antes de bater.
 *
 * Regras do produto (GDD §5): a batalha é recreativa. Vencer não dá XP e perder não tira nada.
 * Moedas e itens são do jogo e nunca viram XP nem avaliação.
 *
 * O motor é puro (sem React nem canvas) e determinístico: a aleatoriedade vem de uma semente no estado.
 * `step` avança a simulação em `dt` segundos e devolve os eventos (para efeitos visuais e sons).
 * Por desempenho, `step` altera o estado recebido.
 */
import { CLASSES } from './classes';
import { combatStats, totalAttrs, type CombatAttrs } from './attributes';
import { scaleEffect, skillCooldownMult, skillManaMult } from './skills';
import { isUnlocked, powerById, powersOf, type Power, type PowerEffect } from './powers';
import { ITEMS, STARTER_WALLET, type Inventory, type ItemId, type Loot } from './items';
import { HUNT_RULES } from './skills';
import { ARCHETYPES } from './monsters';
import type { Monster, MonsterArchetype } from './monsters';
import type { AttributeId, Character, ClassId, Element, Weapon, WeaponId } from './types';
import { equippedWeapon, weaponStats, type Rarity } from './weapons';

export type Vec = { x: number; y: number };

/** Tamanho da arena em casas. */
export const ARENA = { w: 18, h: 11 } as const;
/** Tamanho do mapa de caça. */
export const HUNT_MAP = { w: 34, h: 22 } as const;

/** Números do combate [PROPOSTO — balancear no piloto]. */
export const RULES = {
  heroHp: 100,
  heroHpPerLevel: 12,
  heroMana: 100,
  heroManaPerLevel: 6,
  manaRegen: 2.5,
  basicManaCost: 2,
  heroSpeed: 4.2,
  heroRadius: 0.35,
  critChance: 0.05,
  critMult: 2,
  weaknessMult: 1.5,
  markMult: 1.25,
  itemCooldown: 1,
  minionEvery: 6,
  minionMax: 5,
  minionHp: 45,
  minionDamage: 9,
  criticalEvery: 11,
  criticalMult: 2.5,
  timeLimit: 300,
  /** Invulnerabilidade depois de levar um golpe (s). */
  hurtInvuln: 0.45,
  hurtKnock: 5,
  /** Esquiva: duração, velocidade, janela de invulnerabilidade e recarga (s). */
  rollTime: 0.3,
  rollSpeed: 10.5,
  rollInvulnFrom: 0.03,
  rollInvulnTo: 0.26,
  rollCooldown: 0.85,
  /** Vigor (barra da esquiva): cada esquiva gasta; volta sozinho depois de uma pausa curta. */
  staminaMax: 100,
  rollStamina: 34,
  staminaRegen: 26,
  staminaDelay: 0.6,
  perfectStamina: 18,
  perfectMana: 8,
  perfectWindow: 1.6,
  /** Golpe final do combo devolve mana. */
  finisherMana: 5,
  /** Velocidade de andar enquanto ataca ou conjura. */
  attackMoveMult: 0.5,
  /** Comando guardado durante o golpe ou a esquiva (s). */
  bufferTime: 0.15,
  /** Aviso antes de um lacaio nascer (s). */
  spawnWarn: 0.8,
  /** Folga de alcance do golpe corpo a corpo: o alvo pode ter se mexido durante o preparo da arma (casas). */
  meleeLenience: 0.25,
} as const;

/** Combo do ataque básico: 3 golpes, o último é o finalizador. */
export const COMBO = [
  { mult: 1, angle: 100, reach: 0, next: 0.85 },
  { mult: 1.15, angle: 120, reach: 0.1, next: 0.85 },
  { mult: 1.9, angle: 170, reach: 0.35, next: 1.35 },
] as const;
/** Tempo para emendar o próximo golpe do combo depois do intervalo da arma (s). */
export const COMBO_WINDOW = 0.6;

/** Atributo que fortalece cada elemento. */
export const ELEMENT_ATTRIBUTE: Record<Element, AttributeId> = {
  arcano: 'automacao',
  luz: 'infraestrutura',
  natureza: 'infraestrutura',
  engenho: 'desenvolvimento',
  sabedoria: 'diagnostico',
};

/* ───────────────────────── tipos ───────────────────────── */

export type Dir = 'up' | 'down' | 'left' | 'right';

type Buff = { until: number; damage?: number; speed?: number; attackSpeed?: number; crit?: number; armor?: number; /** Poder que deu o reforço (visual). */ src?: string };

export type HeroState = {
  id: string;
  name: string;
  classId: ClassId;
  level: number;
  weapon: Weapon & { rarity: Rarity; favorite: boolean; epic: boolean };
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  mana: number;
  maxMana: number;
  shield: number;
  shieldUntil: number;
  /** Quem deu o escudo (id do poder, 'espada' do golpe final épico) e o valor inicial: só para o visual. */
  shieldSrc: string;
  shieldMax: number;
  reflect: number;
  aim: Vec;
  dir: Dir;
  moving: boolean;
  attackCd: number;
  itemCd: number;
  /** Animação atual (para o desenho). */
  anim: { name: 'attack' | 'cast' | 'hurt' | 'roll' | 'none'; start: number; dur: number; /** Instante do contato do golpe. */ hit?: number };
  /** Invulnerável até (s). */
  invulnUntil: number;
  /** Empurrão recebido (casas/s), decai rápido. */
  kb: Vec;
  /** Esquiva em andamento. */
  roll: null | { start: number; dir: Vec; perfect: boolean };
  rollCd: number;
  /** Vigor da esquiva e quando ele volta a encher (tiredShown: já avisou que acabou). */
  tiredShown?: boolean;
  stamina: number;
  maxStamina: number;
  staminaAt: number;
  /** Depois de uma esquiva perfeita, o próximo ataque básico é crítico garantido. */
  perfectUntil: number;
  combo: { step: number; until: number };
  /** Golpe preparado: o dano (ou o projétil) sai em `at`, quando a arma encosta. A esquiva cancela. */
  pendingAttack: null | { at: number; step: number; crit: boolean };
  /** Poção sendo bebida (só para o desenho). */
  drink: null | { id: ItemId; start: number };
  /** Comando apertado durante um golpe/esquiva, executado assim que possível. */
  buffer: null | { kind: 'cast' | 'dodge'; id?: string; until: number };
  cooldowns: Record<string, number>;
  buffs: Buff[];
  hots: { perSec: number; until: number }[];
  stunUntil: number;
  slowUntil: number;
  slowMult: number;
  powerIds: string[];
  items: Inventory;
  /** Multiplicador do ataque básico (atributo da arma + nível). */
  basicMult: number;
  /** Multiplicador de dano, cura e escudo dos poderes (Inteligência + nível). */
  powerMult: number;
  critBonus: number;
  attackSpeedMult: number;
  rollCdMult: number;
  damageReduction: number;
  /** Nível de cada habilidade (1–10). */
  skillLevels: Record<string, number>;
  speedMult: number;
  /** Bônus de saque raro (insígnias). */
  lootLuck: number;
  /** Mana recuperada por segundo (regra base + equipamentos). */
  manaRegen: number;
};

export type EnemyState = {
  id: string;
  /** boss = chamado na Torre; elite = monstro forte da caça (ou chamado no mapa); minion/common = monstros fracos. */
  kind: 'boss' | 'minion' | 'elite' | 'common';
  /** Ritmo (1 = normal; menor = ataca mais vezes e prepara o golpe mais rápido). */
  pace: number;
  /** Missão (chamado) que este monstro representa, na caça. */
  questId?: string;
  /** Campo dos Chamados: XP que o chamado vale ao ser derrotado e etiqueta sobre o monstro. */
  xp?: number;
  label?: string;
  /** Na caça, os monstros só perseguem quando o herói chega perto ou ataca. */
  aggro: boolean;
  wander: Vec;
  archetype: MonsterArchetype;
  x: number;
  y: number;
  r: number;
  hp: number;
  maxHp: number;
  damage: number;
  speed: number;
  state: 'chase' | 'windup' | 'recover';
  stateT: number;
  attack: EnemyAttack | null;
  lastPattern: string | null;
  /** Dano contínuo acumulado para mostrar em números (a cada ~0,4 s). */
  dotAcc: number;
  dotShowAt: number;
  attackCd: number;
  criticalT: number;
  specialT: number;
  kb: Vec;
  stunUntil: number;
  slowUntil: number;
  slowMult: number;
  markUntil: number;
  dots: { dps: number; until: number }[];
  hitFlash: number;
};

/** Formas dos avisos no chão. `safe` = arena inteira, menos os círculos seguros. */
export type Shape =
  | { shape: 'circle'; x: number; y: number; r: number }
  | { shape: 'cone'; x: number; y: number; dir: Vec; range: number; angle: number }
  | { shape: 'line'; x: number; y: number; dir: Vec; length: number; width: number }
  | { shape: 'ring'; x: number; y: number; r0: number; r1: number }
  | { shape: 'safe'; safes: { x: number; y: number; r: number }[] };

export type EnemyAttack = {
  pattern: string;
  name: string;
  /** melee/heavy: dano na área; ranged: dispara projéteis; charge: o monstro avança pela linha. */
  kind: 'melee' | 'heavy' | 'ranged' | 'charge';
  shapes: Shape[];
  mult: number;
  total: number;
  critical: boolean;
};

export function inShape(sh: Shape, p: Vec, pad = 0): boolean {
  switch (sh.shape) {
    case 'circle':
      return Math.hypot(p.x - sh.x, p.y - sh.y) <= sh.r + pad;
    case 'ring': {
      const d = Math.hypot(p.x - sh.x, p.y - sh.y);
      return d >= sh.r0 - pad && d <= sh.r1 + pad;
    }
    case 'cone': {
      const v = { x: p.x - sh.x, y: p.y - sh.y };
      const l = Math.hypot(v.x, v.y);
      if (l > sh.range + pad) return false;
      if (l < 0.5) return true;
      return (v.x * sh.dir.x + v.y * sh.dir.y) / l >= Math.cos(((sh.angle / 2) * Math.PI) / 180);
    }
    case 'line': {
      const v = { x: p.x - sh.x, y: p.y - sh.y };
      const along = v.x * sh.dir.x + v.y * sh.dir.y;
      const across = Math.abs(-v.x * sh.dir.y + v.y * sh.dir.x);
      return along >= -pad && along <= sh.length + pad && across <= sh.width / 2 + pad;
    }
    case 'safe':
      return !sh.safes.some((c) => Math.hypot(p.x - c.x, p.y - c.y) <= c.r - pad);
  }
}

export type Projectile = {
  id: number;
  owner: 'hero' | 'enemy';
  kind: string;
  color: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  damage: number;
  element: Element | null;
  pierce: boolean;
  homing: boolean;
  hit: string[];
  explode?: number;
  dot?: { dps: number; secs: number };
  slow?: { mult: number; secs: number };
  root?: number;
  mark?: number;
  /** Finalizador do combo à distância (empurra e devolve mana). */
  finisher?: boolean;
  /** Crítico garantido (contra-ataque da esquiva perfeita). */
  crit?: boolean;
  /** Ricochetes restantes (Livro épico). */
  bounce?: number;
};

export type Zone = { id: number; x: number; y: number; r: number; until: number; start: number; dps: number; follow: boolean; slow?: { mult: number; secs: number }; pull?: number; heal?: number; color: string; kind: string };
export type Strike = { at: number; x: number; y: number; r: number; damage: number; stun?: number; slow?: { mult: number; secs: number }; color: string; /** Poder que lançou (visual). */ src?: string };
export type Summon = { id: number; kind: 'automato' | 'golem' | 'espirito'; x: number; y: number; until: number; damage: number; every: number; range: number; cd: number; color: string; dir: Dir };
export type Pickup = { id: number; x: number; y: number; kind: 'gold' | ItemId; amount: number; born: number };

export type ArenaEvent =
  | { t: 'hit'; x: number; y: number; amount: number; target: 'enemy' | 'hero'; crit?: boolean; weak?: boolean; absorbed?: number; dot?: boolean }
  /** Golpe ou disparo no instante do impacto (depois do preparo da arma). */
  | { t: 'attack'; x: number; y: number; dir: Vec; melee: boolean; color: string; reach: number; step: number; weapon: WeaponId; hit: boolean }
  | { t: 'hitstop'; secs: number; scale: number }
  | { t: 'roll'; x: number; y: number; dir: Vec }
  /** Tentou esquivar sem vigor. */
  | { t: 'tired'; x: number; y: number }
  | { t: 'perfect'; x: number; y: number }
  | { t: 'spawnWarn'; x: number; y: number }
  | { t: 'telegraph'; name: string; critical: boolean }
  | { t: 'skillPoint'; x: number; y: number; amount: number; lucky: boolean }
  | { t: 'ticketXp'; x: number; y: number; amount: number; questId: string }
  | { t: 'cast'; powerId: string; x: number; y: number; tx: number; ty: number; color: string }
  | { t: 'nova'; x: number; y: number; r: number; color: string; /** Poder ou monstro de origem (visual). */ src?: string }
  | { t: 'cone'; x: number; y: number; dir: Vec; range: number; angle: number; color: string; src?: string }
  | { t: 'explode'; x: number; y: number; r: number; color: string; /** Projétil que explodiu (frasco: respingos e cacos). */ kind?: string }
  | { t: 'strike'; x: number; y: number; r: number; color: string; src?: string }
  | { t: 'dash'; x: number; y: number; tx: number; ty: number; color: string }
  | { t: 'heal'; x: number; y: number; amount: number; src?: string }
  | { t: 'mana'; x: number; y: number; amount: number }
  | { t: 'shield'; x: number; y: number; amount: number; src: string }
  /** O escudo segurou um golpe (absorbed) ou acabou de quebrar (broken). */
  | { t: 'shieldHit'; x: number; y: number; absorbed: number; broken: boolean; src: string }
  /** Golpe corpo a corpo de monstro no instante do impacto, com as formas do aviso (ossos, pedras, gelo... no visual). */
  | { t: 'eruption'; x: number; y: number; arch: string; boss: boolean; pattern: string; critical: boolean; shapes: Shape[] }
  | { t: 'summon'; x: number; y: number; kind: Summon['kind'] }
  | { t: 'death'; x: number; y: number; boss: boolean }
  | { t: 'spawn'; x: number; y: number }
  | { t: 'blink'; x: number; y: number; tx: number; ty: number }
  | { t: 'pickup'; x: number; y: number; kind: Pickup['kind']; amount: number }
  | { t: 'item'; id: ItemId; x: number; y: number }
  | { t: 'stun'; x: number; y: number }
  | { t: 'warn'; text: string }
  | { t: 'end'; result: 'won' | 'lost' };

export type ArenaPhase = 'fight' | 'won' | 'lost';

export type HuntState = {
  /** Pontos de habilidade que ainda podem ser ganhos hoje (limite diário). */
  capLeft: number;
  /** Barra para o próximo ponto (0–1). */
  progress: number;
  /** Pontos ganhos nesta caçada. */
  earned: number;
  kills: { common: number; elite: number; ticket: number };
  /** Chamados (missões) derrotados nesta caçada que dão recompensa hoje. */
  ticketKills: string[];
  /** Chamados que ainda podem dar recompensa hoje. */
  rewardable: string[];
  /** Campo dos Chamados: só os chamados fechados da pessoa (valem XP); vence ao derrotar todos. */
  field?: { total: number };
  respawnT: number;
  eliteT: number;
};

export type ArenaState = {
  /** 'boss' = monstro de um chamado na Torre; 'hunt' = mapa de caça. */
  mode: 'boss' | 'hunt';
  w: number;
  h: number;
  hunt?: HuntState;
  t: number;
  rng: number;
  nextId: number;
  phase: ArenaPhase;
  practice: boolean;
  hero: HeroState;
  enemies: EnemyState[];
  projectiles: Projectile[];
  zones: Zone[];
  strikes: Strike[];
  summons: Summon[];
  pickups: Pickup[];
  minionT: number;
  /** Lacaios avisados no chão, nascendo em `at`. */
  spawns: { x: number; y: number; at: number }[];
  kills: number;
  /** Moedas e itens recolhidos nesta luta. */
  loot: Loot;
  /** Itens gastos nesta luta (para descontar da bolsa). */
  used: Partial<Inventory>;
  warnT: number;
  /** Última direção de movimento (usada pelo Salto Elástico). */
  lastMove?: Vec;
  events: ArenaEvent[];
};

export type ArenaInput = {
  /** Direção desejada (−1..1 em cada eixo). */
  move: Vec;
  /** Ponto mirado na arena (mouse) ou null para mirar no inimigo mais próximo. */
  aim: Vec | null;
  attack: boolean;
  /** Esquivar (vale no passo em que foi apertado). */
  dodge?: boolean;
  cast: string | null;
  item: ItemId | null;
};

export const IDLE_INPUT: ArenaInput = { move: { x: 0, y: 0 }, aim: null, attack: false, dodge: false, cast: null, item: null };

/* ───────────────────────── criação ───────────────────────── */

export function heroMaxHp(level: number) {
  return RULES.heroHp + RULES.heroHpPerLevel * (Math.max(1, level) - 1);
}
export function heroMaxMana(level: number) {
  return RULES.heroMana + RULES.heroManaPerLevel * (Math.max(1, level) - 1);
}

/** Bônus que vêm de fora do motor: insígnias (domain/exams) e equipamentos (domain/gear). */
export type ExtraBonus = {
  critBonus?: number; damageReduction?: number; speed?: number; lootLuck?: number;
  hp?: number; mana?: number; manaRegen?: number; attackSpeed?: number; power?: number;
};

/** Soma bônus extras (ex.: insígnias + equipamentos). */
export function mergeExtra(...list: (ExtraBonus | undefined)[]): ExtraBonus {
  const out: Required<ExtraBonus> = { critBonus: 0, damageReduction: 0, speed: 0, lootLuck: 0, hp: 0, mana: 0, manaRegen: 0, attackSpeed: 0, power: 0 };
  for (const e of list) if (e) for (const k of Object.keys(out) as (keyof ExtraBonus)[]) out[k] += e[k] ?? 0;
  return out;
}

export function createArena(opts: {
  character: Character; level: number; monster: Monster; items?: Inventory; seed?: number; practice?: boolean;
  /** Raridade de cada arma do herói (o que não estiver aqui é comum). */
  weaponRarity?: Partial<Record<WeaponId, Rarity>>;
  /** Pontos distribuídos nos atributos de combate (somados à base da classe). */
  allocated?: Partial<CombatAttrs>;
  /** Nível de cada habilidade (1–10). */
  skillLevels?: Record<string, number>;
  /** Bônus fixos extras (insígnias e equipamentos), em fração; vida, mana e mana/s em valor absoluto. */
  extra?: ExtraBonus;
}): ArenaState {
  const { character, level, monster, practice = false } = opts;
  const cls = CLASSES[character.classId];
  const wid = equippedWeapon(character.classId, character.weapon);
  const cs = combatStats(totalAttrs(character.classId, opts.allocated), wid);
  const lvlMult = 1 + (Math.max(1, level) - 1) * 0.05;
  const ex = opts.extra ?? {};
  const maxHp = heroMaxHp(level) + cs.bonusHp + Math.round(ex.hp ?? 0);
  const maxMana = heroMaxMana(level) + cs.bonusMana + Math.round(ex.mana ?? 0);
  void cls;
  const boss = makeEnemy('boss', monster.archetype, ARENA.w * 0.75, ARENA.h / 2, monster.maxHp, monster.damage, 'boss');
  boss.pace = monster.pace ?? 1;
  return {
    mode: 'boss',
    w: ARENA.w,
    h: ARENA.h,
    t: 0,
    rng: (opts.seed ?? 1) >>> 0,
    nextId: 1,
    phase: 'fight',
    practice,
    hero: {
      id: character.id,
      name: character.employeeDisplayName,
      classId: character.classId,
      level,
      weapon: weaponStats(character.classId, wid, opts.weaponRarity?.[wid] ?? 'comum'),
      x: ARENA.w * 0.22,
      y: ARENA.h / 2,
      hp: maxHp,
      maxHp,
      mana: maxMana,
      maxMana,
      shield: 0,
      shieldUntil: 0,
      shieldSrc: '',
      shieldMax: 0,
      reflect: 0,
      aim: { x: 1, y: 0 },
      dir: 'right',
      moving: false,
      attackCd: 0,
      itemCd: 0,
      anim: { name: 'none', start: 0, dur: 0 },
      invulnUntil: 0,
      kb: { x: 0, y: 0 },
      roll: null,
      rollCd: 0,
      stamina: RULES.staminaMax,
      maxStamina: RULES.staminaMax,
      staminaAt: 0,
      perfectUntil: 0,
      combo: { step: 0, until: 0 },
      pendingAttack: null,
      drink: null,
      buffer: null,
      cooldowns: {},
      buffs: [],
      hots: [],
      stunUntil: 0,
      slowUntil: 0,
      slowMult: 1,
      powerIds: powersOf(character.classId).filter((p) => practice || isUnlocked(p, level)).map((p) => p.id),
      items: { ...(opts.items ?? STARTER_WALLET.items) },
      basicMult: cs.basicMult * lvlMult,
      powerMult: cs.powerMult * lvlMult * (1 + (ex.power ?? 0)),
      critBonus: cs.critBonus + (ex.critBonus ?? 0),
      attackSpeedMult: cs.attackSpeed * (1 + (ex.attackSpeed ?? 0)),
      rollCdMult: cs.rollCooldownMult,
      damageReduction: Math.min(0.6, cs.damageReduction + (ex.damageReduction ?? 0)),
      skillLevels: { ...(opts.skillLevels ?? {}) },
      speedMult: 1 + (ex.speed ?? 0),
      lootLuck: ex.lootLuck ?? 0,
      manaRegen: RULES.manaRegen + (ex.manaRegen ?? 0),
    },
    enemies: [boss],
    projectiles: [],
    zones: [],
    strikes: [],
    summons: [],
    pickups: [],
    minionT: 3,
    spawns: [],
    kills: 0,
    loot: { gold: 0, items: {} },
    used: {},
    warnT: 0,
    events: [],
  };
}

function makeEnemy(kind: EnemyState['kind'], archetype: MonsterArchetype, x: number, y: number, hp: number, damage: number, id: string): EnemyState {
  const boss = kind === 'boss' || kind === 'elite';
  return {
    id, kind, archetype, x, y,
    r: boss ? 0.75 : 0.32,
    hp, maxHp: hp, damage,
    speed: boss ? archetype.speed : 2.5,
    state: 'chase', stateT: 0, attack: null, lastPattern: null, dotAcc: 0, dotShowAt: 0,
    aggro: kind === 'boss' || kind === 'minion', wander: { x: 0, y: 0 },
    attackCd: boss ? 1.2 : 0.8,
    pace: 1,
    criticalT: RULES.criticalEvery,
    specialT: 5,
    kb: { x: 0, y: 0 },
    stunUntil: 0, slowUntil: 0, slowMult: 1, markUntil: 0, dots: [], hitFlash: 0,
  };
}

/* ───────────────────────── utilidades ───────────────────────── */

function rand(s: ArenaState): number {
  const t = (s.rng + 0x6d2b79f5) >>> 0;
  s.rng = t;
  let r = Math.imul(t ^ (t >>> 15), 1 | t);
  r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
  return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
}

const len = (v: Vec) => Math.hypot(v.x, v.y);
const norm = (v: Vec): Vec => {
  const l = len(v);
  return l > 1e-6 ? { x: v.x / l, y: v.y / l } : { x: 0, y: 0 };
};
const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

function dirOf(v: Vec): Dir {
  if (Math.abs(v.x) > Math.abs(v.y)) return v.x < 0 ? 'left' : 'right';
  return v.y < 0 ? 'up' : 'down';
}

function buffSum(h: HeroState, key: 'damage' | 'speed' | 'attackSpeed', t: number): number {
  return h.buffs.filter((b) => b.until > t && b[key]).reduce((m, b) => m * b[key]!, 1);
}
function buffMax(h: HeroState, key: 'crit' | 'armor', t: number): number {
  return h.buffs.filter((b) => b.until > t && b[key]).reduce((m, b) => Math.max(m, b[key]!), 0);
}

export function nearestEnemy(s: ArenaState, from: Vec, maxRange = Infinity): EnemyState | null {
  let best: EnemyState | null = null;
  let bd = maxRange;
  for (const e of s.enemies) {
    const d = dist(from, e);
    if (e.hp > 0 && d < bd) {
      bd = d;
      best = e;
    }
  }
  return best;
}

function id(s: ArenaState) {
  return s.nextId++;
}

/* ───────────────────────── dano ───────────────────────── */

function damageEnemy(s: ArenaState, e: EnemyState, base: number, element: Element | null, opts: { crit?: boolean; scale?: boolean } = {}): number {
  if (e.hp <= 0) return 0;
  const h = s.hero;
  let amount = base * (opts.scale === false ? 1 : buffSum(h, 'damage', s.t));
  const weak = !!element && element === e.archetype.weakness;
  if (weak) amount *= RULES.weaknessMult;
  if (e.markUntil > s.t) amount *= RULES.markMult;
  const crit = opts.crit ?? rand(s) < RULES.critChance + h.critBonus + buffMax(h, 'crit', s.t);
  if (crit) amount *= RULES.critMult;
  const dealt = Math.max(1, Math.round(amount));
  e.hp = Math.max(0, e.hp - dealt);
  e.hitFlash = 0.12;
  e.aggro = true;
  s.events.push({ t: 'hit', x: e.x, y: e.y - e.r, amount: dealt, target: 'enemy', crit, weak });
  if (crit && (e.kind === 'boss' || e.kind === 'elite')) s.events.push({ t: 'hitstop', secs: 0.045, scale: 0.05 });
  if (e.hp <= 0) killEnemy(s, e);
  return dealt;
}

/** Está na janela de invulnerabilidade da esquiva? */
function rollInvuln(s: ArenaState): boolean {
  const r = s.hero.roll;
  if (!r) return false;
  const t = s.t - r.start;
  return t >= RULES.rollInvulnFrom && t <= RULES.rollInvulnTo;
}

/** Golpe que teria acertado durante a esquiva: esquiva perfeita (uma por esquiva). */
function perfectDodge(s: ArenaState) {
  const h = s.hero;
  if (!h.roll || h.roll.perfect) return;
  h.roll.perfect = true;
  h.perfectUntil = s.t + RULES.perfectWindow;
  h.rollCd = Math.min(h.rollCd, s.t + 0.3);
  h.mana = Math.min(h.maxMana, h.mana + RULES.perfectMana);
  h.stamina = Math.min(h.maxStamina, h.stamina + RULES.perfectStamina);
  s.events.push({ t: 'perfect', x: h.x, y: h.y - 0.6 });
  s.events.push({ t: 'hitstop', secs: 0.35, scale: 0.25 });
}

/**
 * Dano no herói. Ignorado durante a esquiva (vira esquiva perfeita) e logo depois de apanhar (i-frames).
 * `from` empurra o herói para longe da origem do golpe.
 */
function damageHero(s: ArenaState, amount: number, from?: Vec & { kind?: EnemyState['kind'] }, attacker?: EnemyState): boolean {
  const h = s.hero;
  if (s.phase !== 'fight') return false;
  if (rollInvuln(s)) {
    perfectDodge(s);
    return false;
  }
  if (h.invulnUntil > s.t) return false;
  let a = amount * (1 - buffMax(h, 'armor', s.t)) * (1 - h.damageReduction);
  let absorbed = 0;
  if (h.shield > 0 && h.shieldUntil > s.t) {
    absorbed = Math.min(h.shield, a);
    h.shield -= absorbed;
    a -= absorbed;
    if (absorbed > 0) s.events.push({ t: 'shieldHit', x: h.x, y: h.y, absorbed: Math.round(absorbed), broken: h.shield <= 0.5, src: h.shieldSrc });
    if (absorbed > 0 && h.reflect > 0 && attacker) damageEnemy(s, attacker, absorbed * h.reflect, null, { scale: false, crit: false });
  }
  const dealt = Math.round(a);
  h.hp = Math.max(0, h.hp - dealt);
  s.events.push({ t: 'hit', x: h.x, y: h.y - 0.6, amount: dealt, target: 'hero', absorbed: Math.round(absorbed) });
  if (dealt > 0) {
    h.anim = { name: 'hurt', start: s.t, dur: 0.25 };
    h.invulnUntil = s.t + RULES.hurtInvuln;
    if (from) {
      const d = norm({ x: h.x - from.x, y: h.y - from.y });
      const k = d.x === 0 && d.y === 0 ? { x: -1, y: 0 } : d;
      h.kb = { x: k.x * RULES.hurtKnock, y: k.y * RULES.hurtKnock };
    }
    if (dealt >= h.maxHp * 0.15) s.events.push({ t: 'hitstop', secs: 0.08, scale: 0.05 });
  }
  return dealt > 0;
}

function killEnemy(s: ArenaState, e: EnemyState) {
  s.events.push({ t: 'death', x: e.x, y: e.y, boss: e.kind === 'boss' || e.kind === 'elite' });
  s.kills += 1;
  if (s.hunt) huntReward(s, e);
  if (e.kind === 'elite') {
    drop(s, e.x, e.y, 'gold', 6 + Math.floor(rand(s) * 6));
    if (rand(s) < 0.3 + s.hero.lootLuck) drop(s, e.x + 0.4, e.y, rand(s) < 0.5 ? 'pocao_vida' : 'pocao_mana', 1);
    if (rand(s) < 0.04 + s.hero.lootLuck) drop(s, e.x - 0.4, e.y, 'elixir', 1);
  }
  if (e.kind === 'minion' || e.kind === 'common') {
    drop(s, e.x, e.y, 'gold', 1 + Math.floor(rand(s) * 3));
    const r = rand(s);
    const luck = s.hero.lootLuck;
    if (r < 0.06 + luck) drop(s, e.x + 0.3, e.y, 'pocao_vida', 1);
    else if (r < 0.12 + luck * 2) drop(s, e.x + 0.3, e.y, 'pocao_mana', 1);
  }
}

function drop(s: ArenaState, x: number, y: number, kind: Pickup['kind'], amount: number) {
  s.pickups.push({ id: id(s), x: clamp(x, 0.5, s.w - 0.5), y: clamp(y, 0.5, s.h - 0.5), kind, amount, born: s.t });
}

function applyHitEffects(s: ArenaState, e: EnemyState, p: { dot?: { dps: number; secs: number }; slow?: { mult: number; secs: number }; root?: number; mark?: number; stun?: number }) {
  if (e.hp <= 0) return;
  if (p.dot) e.dots.push({ dps: p.dot.dps, until: s.t + p.dot.secs });
  if (p.slow) {
    e.slowMult = Math.min(e.slowUntil > s.t ? e.slowMult : 1, p.slow.mult);
    e.slowUntil = Math.max(e.slowUntil, s.t + p.slow.secs);
  }
  if (p.root) {
    e.slowMult = 0;
    e.slowUntil = Math.max(e.slowUntil, s.t + p.root);
  }
  if (p.mark) e.markUntil = Math.max(e.markUntil, s.t + p.mark);
  if (p.stun) {
    // Chefes resistem: atordoamento pela metade e o golpe crítico em preparo é cancelado.
    const secs = e.kind === 'boss' || e.kind === 'elite' ? p.stun * 0.5 : p.stun;
    e.stunUntil = Math.max(e.stunUntil, s.t + secs);
    if (e.state === 'windup') {
      e.state = 'recover';
      e.stateT = 0.3;
      e.attack = null;
    }
    s.events.push({ t: 'stun', x: e.x, y: e.y - e.r });
  }
}

/* ───────────────────────── herói ───────────────────────── */

function aimPoint(s: ArenaState, input: ArenaInput): Vec {
  const h = s.hero;
  if (input.aim) return input.aim;
  const n = nearestEnemy(s, h);
  return n ? { x: n.x, y: n.y } : { x: h.x + h.aim.x * 3, y: h.y + h.aim.y * 3 };
}

/** Começa o ataque básico: gasta a mana, avança o combo e prepara o golpe (sai depois do preparo da arma). */
function basicAttack(s: ArenaState) {
  const h = s.hero;
  const w = h.weapon;
  if (h.mana < RULES.basicManaCost) {
    if (s.t > s.warnT) {
      s.events.push({ t: 'warn', text: 'Sem mana! Beba uma poção ou espere recuperar.' });
      s.warnT = s.t + 2;
    }
    h.attackCd = 0.25;
    return;
  }
  h.mana -= RULES.basicManaCost;
  const step = h.combo.until >= s.t ? (h.combo.step % 3) + 1 : 1;
  const c = COMBO[step - 1]!;
  const aspd = buffSum(h, 'attackSpeed', s.t) * h.attackSpeedMult;
  h.attackCd = (w.interval * c.next) / aspd;
  h.combo = { step, until: s.t + h.attackCd + COMBO_WINDOW };
  const dur = Math.min(0.45, (w.interval / aspd) * 0.9);
  const at = s.t + Math.min(dur * 0.6, w.windup / aspd);
  h.anim = { name: 'attack', start: s.t, dur, hit: at };
  const forced = h.perfectUntil > s.t;
  if (forced) h.perfectUntil = 0;
  h.pendingAttack = { at, step, crit: forced };
}

/** O golpe preparado encosta (ou o projétil sai) na direção para onde o herói mira agora. */
function releaseAttack(s: ArenaState) {
  const h = s.hero;
  const w = h.weapon;
  const cls = CLASSES[h.classId];
  const pa = h.pendingAttack!;
  h.pendingAttack = null;
  const step = pa.step;
  const c = COMBO[step - 1]!;
  const finisher = step === 3;
  const forced = pa.crit;
  const crit = forced ? true : undefined;
  const d = len(h.aim) > 0 ? norm(h.aim) : { x: 1, y: 0 };
  const ev: Extract<ArenaEvent, { t: 'attack' }> = { t: 'attack', x: h.x, y: h.y, dir: d, melee: w.range === 'melee', color: cls.hex, reach: w.reach + c.reach, step, weapon: w.id, hit: false };
  s.events.push(ev);
  if (w.range === 'melee') {
    let hit = false;
    const heavy = w.epic && w.id === 'martelo' && finisher;
    for (const e of [...s.enemies]) {
      if (!inCone(h, d, e, w.reach + c.reach + (heavy ? 0.4 : 0) + e.r + RULES.meleeLenience, c.angle + (heavy ? 40 : 0))) continue;
      hit = true;
      damageEnemy(s, e, w.damage * c.mult * h.basicMult, cls.element, { crit });
      if (w.epic && w.id === 'maca_escudo') healHero(s, 2);
      if (finisher) {
        knock(e, h, 1.3);
        applyHitEffects(s, e, { stun: heavy ? 0.6 : 0.3 });
      }
    }
    ev.hit = hit;
    if (finisher && hit) {
      gainMana(s, RULES.finisherMana);
      s.events.push({ t: 'hitstop', secs: 0.06, scale: 0.05 });
      if (w.epic && w.id === 'espada_escudo') {
        const had = h.shieldUntil > s.t && h.shield > 0;
        h.shield = (had ? h.shield : 0) + 15;
        h.shieldMax = (had ? h.shieldMax : 0) + 15;
        if (!had) h.shieldSrc = 'espada';
        h.shieldUntil = Math.max(h.shieldUntil, s.t + 3);
        s.events.push({ t: 'shield', x: h.x, y: h.y, amount: 15, src: 'espada' });
      }
    }
  } else {
    const speed = w.projectile === 'flecha' || w.projectile === 'virote' ? 13 : 10;
    s.projectiles.push({
      id: id(s), owner: 'hero', kind: w.projectile ?? 'orbe', color: cls.hex, x: h.x + d.x * 0.4, y: h.y + d.y * 0.4 - 0.3,
      vx: d.x * speed, vy: d.y * speed, r: finisher ? 0.34 : 0.22, life: w.reach / speed, damage: w.damage * c.mult * h.basicMult, element: cls.element,
      pierce: finisher || (w.epic && (w.id === 'arco_longo' || w.id === 'besta')), homing: false, hit: [],
      ...(w.projectile === 'frasco' ? { explode: (finisher ? 1.6 : 1.1) + (w.epic ? 0.5 : 0) } : {}),
      ...(w.epic && w.id === 'cajado' ? { explode: 0.9 } : {}),
      ...(w.epic && (w.id === 'cajado_nodoso' || w.id === 'frascos') ? { slow: { mult: 0.5, secs: 1.2 } } : {}),
      ...(w.epic && w.id === 'livro' ? { bounce: 1 } : {}),
      ...(finisher ? { finisher: true } : {}), ...(forced ? { crit: true } : {}),
    });
  }
}

/** Esquiva na direção do movimento (ou da mira, se parado). Cancela golpe e conjuração. */
function startRoll(s: ArenaState, move: Vec) {
  const h = s.hero;
  const dir = len(move) > 0.1 ? norm(move) : h.aim;
  h.roll = { start: s.t, dir, perfect: false };
  h.rollCd = s.t + RULES.rollCooldown * h.rollCdMult;
  h.stamina = Math.max(0, h.stamina - RULES.rollStamina);
  h.staminaAt = s.t + RULES.staminaDelay;
  h.anim = { name: 'roll', start: s.t, dur: RULES.rollTime };
  h.pendingAttack = null;
  h.kb = { x: 0, y: 0 };
  s.events.push({ t: 'roll', x: h.x, y: h.y, dir });
}

export function canRoll(s: ArenaState): boolean {
  const h = s.hero;
  return s.phase === 'fight' && !h.roll && h.rollCd <= s.t && h.stunUntil <= s.t && h.stamina >= RULES.rollStamina;
}

function inCone(from: Vec, d: Vec, e: Vec, range: number, angleDeg: number): boolean {
  const v = { x: e.x - from.x, y: e.y - from.y };
  const l = len(v);
  if (l > range) return false;
  if (l < 0.6) return true;
  const cos = (v.x * d.x + v.y * d.y) / l;
  return cos >= Math.cos(((angleDeg / 2) * Math.PI) / 180);
}

export function canCast(s: ArenaState, powerId: string): boolean {
  const p = powerById(powerId);
  const h = s.hero;
  return !!p && s.phase === 'fight' && h.powerIds.includes(powerId) && (h.cooldowns[powerId] ?? 0) <= s.t && h.mana >= powerCost(s, p) && h.stunUntil <= s.t;
}

/** Custo de mana do poder no nível atual da habilidade. */
export function powerCost(s: ArenaState, p: Power): number {
  return Math.round(p.mana * skillManaMult(s.hero.skillLevels[p.id] ?? 1));
}
export function powerCooldown(s: ArenaState, p: Power): number {
  return p.cooldown * skillCooldownMult(s.hero.skillLevels[p.id] ?? 1);
}

function cast(s: ArenaState, p: Power, input: ArenaInput) {
  const h = s.hero;
  h.mana -= powerCost(s, p);
  h.cooldowns[p.id] = s.t + powerCooldown(s, p);
  h.anim = { name: 'cast', start: s.t, dur: 0.45 };
  const raw = aimPoint(s, input);
  const d = norm({ x: raw.x - h.x, y: raw.y - h.y });
  const dd = d.x === 0 && d.y === 0 ? h.aim : d;
  const range = Math.min(8, dist(h, raw));
  const target = { x: clamp(h.x + dd.x * range, 0.5, s.w - 0.5), y: clamp(h.y + dd.y * range, 0.5, s.h - 0.5) };
  s.events.push({ t: 'cast', powerId: p.id, x: h.x, y: h.y, tx: target.x, ty: target.y, color: p.color });
  const lvl = h.skillLevels[p.id] ?? 1;
  for (const fx of p.effects) applyEffect(s, p, scaleEffect(fx, lvl, h.powerMult), dd, target);
}

function applyEffect(s: ArenaState, p: Power, fx: PowerEffect, d: Vec, target: Vec) {
  const h = s.hero;
  switch (fx.type) {
    case 'projectile': {
      const n = fx.count ?? 1;
      const spread = ((fx.spread ?? 0) * Math.PI) / 180;
      const base = Math.atan2(d.y, d.x);
      for (let i = 0; i < n; i++) {
        const a = n === 1 ? base : base - spread / 2 + (spread * i) / (n - 1);
        const speed = fx.speed ?? 10;
        s.projectiles.push({
          id: id(s), owner: 'hero', kind: p.id, color: p.color, x: h.x, y: h.y - 0.3, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
          r: fx.radius ?? 0.28, life: 9 / speed, damage: fx.damage, element: p.element, pierce: !!fx.pierce, homing: !!fx.homing, hit: [],
          explode: fx.explode, dot: fx.dot, slow: fx.slow, root: fx.root, mark: fx.mark,
        });
      }
      break;
    }
    case 'nova':
      s.events.push({ t: 'nova', x: h.x, y: h.y, r: fx.radius, color: p.color, src: p.id });
      for (const e of [...s.enemies]) {
        if (dist(h, e) > fx.radius + e.r) continue;
        if (fx.damage > 0) damageEnemy(s, e, fx.damage, p.element);
        applyHitEffects(s, e, { stun: fx.stun, slow: fx.slow, mark: fx.mark });
        if (fx.knock) knock(e, h, fx.knock);
      }
      break;
    case 'cone':
      s.events.push({ t: 'cone', x: h.x, y: h.y, dir: d, range: fx.range, angle: fx.angle, color: p.color, src: p.id });
      for (const e of [...s.enemies]) {
        if (!inCone(h, d, e, fx.range + e.r, fx.angle)) continue;
        const dealt = damageEnemy(s, e, fx.damage, p.element);
        applyHitEffects(s, e, { stun: fx.stun });
        if (fx.knock) knock(e, h, fx.knock);
        if (fx.lifesteal) healHero(s, dealt * fx.lifesteal);
      }
      break;
    case 'zone': {
      const at = fx.at === 'self' ? { x: h.x, y: h.y } : target;
      s.zones.push({ id: id(s), x: at.x, y: at.y, r: fx.radius, start: s.t, until: s.t + fx.secs, dps: fx.dps, follow: fx.at === 'self', slow: fx.slow, pull: fx.pull, heal: fx.heal, color: p.color, kind: p.id });
      break;
    }
    case 'barrage':
      for (let i = 0; i < fx.count; i++) {
        const a = rand(s) * Math.PI * 2;
        const r = Math.sqrt(rand(s)) * fx.spread;
        s.strikes.push({ at: s.t + 0.35 + i * fx.every, x: target.x + Math.cos(a) * r, y: target.y + Math.sin(a) * r, r: fx.radius, damage: fx.damage, stun: fx.stun, slow: fx.slow, color: p.color, src: p.id });
      }
      break;
    case 'dash': {
      const dir = len(s.lastMove ?? { x: 0, y: 0 }) > 0.1 && !fx.damage ? norm(s.lastMove!) : d;
      const from = { x: h.x, y: h.y };
      h.x = clamp(h.x + dir.x * fx.distance, 0.5, s.w - 0.5);
      h.y = clamp(h.y + dir.y * fx.distance, 0.5, s.h - 0.5);
      s.events.push({ t: 'dash', x: from.x, y: from.y, tx: h.x, ty: h.y, color: p.color });
      if (fx.damage) for (const e of [...s.enemies]) if (distToSegment(e, from, h) < e.r + 0.6) damageEnemy(s, e, fx.damage, p.element);
      break;
    }
    case 'buff':
      h.buffs.push({ until: s.t + fx.secs, damage: fx.damage, speed: fx.speed, attackSpeed: fx.attackSpeed, crit: fx.crit, armor: fx.armor, src: p.id });
      break;
    case 'shield':
      h.shield = Math.max(h.shieldUntil > s.t ? h.shield : 0, 0) + fx.amount;
      h.shieldMax = h.shield;
      h.shieldSrc = p.id;
      h.shieldUntil = s.t + fx.secs;
      h.reflect = fx.reflect ?? 0;
      s.events.push({ t: 'shield', x: h.x, y: h.y, amount: Math.round(fx.amount), src: p.id });
      break;
    case 'heal':
      if (fx.amount > 0) healHero(s, h.maxHp * fx.amount, p.id);
      if (fx.hot) h.hots.push({ perSec: fx.hot.perSec, until: s.t + fx.hot.secs });
      break;
    case 'mana':
      gainMana(s, fx.amount);
      break;
    case 'summon':
      for (let i = 0; i < (fx.count ?? 1); i++) {
        const a = (i / (fx.count ?? 1)) * Math.PI * 2 + Math.PI / 2;
        const x = clamp(h.x + Math.cos(a) * 0.9, 0.5, s.w - 0.5);
        const y = clamp(h.y + Math.sin(a) * 0.9, 0.5, s.h - 0.5);
        s.summons.push({ id: id(s), kind: fx.kind, x, y, until: s.t + fx.secs, damage: fx.damage, every: fx.every, range: fx.range, cd: 0.3, color: p.color, dir: 'right' });
        s.events.push({ t: 'summon', x, y, kind: fx.kind });
      }
      break;
  }
}

function distToSegment(p: Vec, a: Vec, b: Vec): number {
  const ab = { x: b.x - a.x, y: b.y - a.y };
  const l2 = ab.x * ab.x + ab.y * ab.y;
  if (l2 === 0) return dist(p, a);
  const t = clamp(((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / l2, 0, 1);
  return dist(p, { x: a.x + ab.x * t, y: a.y + ab.y * t });
}

function knock(e: EnemyState, from: Vec, power: number) {
  const d = norm({ x: e.x - from.x, y: e.y - from.y });
  const k = e.kind === 'boss' || e.kind === 'elite' ? power * 0.35 : power;
  e.kb = { x: d.x * k * 6, y: d.y * k * 6 };
}

function healHero(s: ArenaState, amount: number, src?: string) {
  const h = s.hero;
  const got = Math.min(Math.round(amount), h.maxHp - h.hp);
  if (got <= 0) return;
  h.hp += got;
  s.events.push({ t: 'heal', x: h.x, y: h.y - 0.6, amount: got, ...(src ? { src } : {}) });
}

function gainMana(s: ArenaState, amount: number) {
  const h = s.hero;
  const got = Math.min(Math.round(amount), h.maxMana - Math.floor(h.mana));
  h.mana = Math.min(h.maxMana, h.mana + amount);
  if (got > 0) s.events.push({ t: 'mana', x: h.x, y: h.y - 0.6, amount: got });
}

export function drinkItem(s: ArenaState, itemId: ItemId): boolean {
  const h = s.hero;
  if (s.phase !== 'fight' || h.itemCd > s.t || (h.items[itemId] ?? 0) <= 0) return false;
  const def = ITEMS[itemId];
  if ((def.hp === 0 || h.hp >= h.maxHp) && (def.mana === 0 || h.mana >= h.maxMana)) return false;
  h.items[itemId] -= 1;
  s.used[itemId] = (s.used[itemId] ?? 0) + 1;
  h.itemCd = s.t + RULES.itemCooldown;
  if (def.hp) healHero(s, def.hp);
  if (def.mana) gainMana(s, def.mana);
  h.drink = { id: itemId, start: s.t };
  s.events.push({ t: 'item', id: itemId, x: h.x, y: h.y });
  return true;
}

/* ───────────────────────── inimigos ───────────────────────── */

type PatternId = 'swipe' | 'slam' | 'ring' | 'charge' | 'volley' | 'beam' | 'rain';
type Range = 'close' | 'mid' | 'far';

/** Golpes de cada padrão: distância em que faz sentido, peso, preparo (s) e multiplicador de dano. */
const PATTERNS: Record<PatternId, { ranges: Range[]; weight: number; windup: number; mult: number }> = {
  swipe: { ranges: ['close'], weight: 3, windup: 0.55, mult: 1 },
  slam: { ranges: ['close'], weight: 2, windup: 0.8, mult: 1.4 },
  ring: { ranges: ['close', 'mid'], weight: 2, windup: 1, mult: 1.5 },
  charge: { ranges: ['mid', 'far'], weight: 2, windup: 0.8, mult: 1.6 },
  volley: { ranges: ['mid', 'far'], weight: 3, windup: 0.45, mult: 1 },
  beam: { ranges: ['mid', 'far'], weight: 2, windup: 0.9, mult: 1.5 },
  rain: { ranges: ['close', 'mid', 'far'], weight: 2, windup: 1, mult: 1.2 },
};

/** Repertório de cada tipo de monstro e o formato do golpe crítico. */
const KIT: Record<MonsterArchetype['id'], { patterns: PatternId[]; critical: 'safe' | 'big' }> = {
  impressora: { patterns: ['volley', 'rain', 'beam'], critical: 'safe' },
  autenticacao: { patterns: ['swipe', 'charge', 'ring'], critical: 'big' },
  bug: { patterns: ['swipe', 'charge', 'rain'], critical: 'safe' },
  latencia: { patterns: ['volley', 'ring', 'rain'], critical: 'safe' },
  inventario: { patterns: ['swipe', 'slam', 'rain'], critical: 'big' },
  api503: { patterns: ['slam', 'ring', 'charge'], critical: 'safe' },
  esquecido: { patterns: ['volley', 'beam', 'rain'], critical: 'big' },
};

const PATTERN_NAME: Record<PatternId, string> = {
  swipe: 'Golpe em leque', slam: 'Pancada', ring: 'Onda em anel', charge: 'Investida', volley: 'Rajada', beam: 'Raio', rain: 'Chuva',
};

function enemyThink(s: ArenaState, e: EnemyState, dt: number) {
  const h = s.hero;
  const a = e.archetype;
  const boss = e.kind === 'boss' || e.kind === 'elite';
  // Empurrão
  if (len(e.kb) > 0.05) {
    e.x += e.kb.x * dt;
    e.y += e.kb.y * dt;
    e.kb.x *= Math.max(0, 1 - 8 * dt);
    e.kb.y *= Math.max(0, 1 - 8 * dt);
  }
  // Dano contínuo (visível em números a cada ~0,4 s)
  e.dots = e.dots.filter((d) => d.until > s.t);
  for (const d of e.dots) {
    const amount = d.dps * dt;
    e.hp -= amount;
    e.dotAcc += amount;
  }
  showDot(s, e);
  if (e.hp <= 0) {
    e.hp = 0;
    killEnemy(s, e);
    return;
  }
  e.hitFlash = Math.max(0, e.hitFlash - dt);
  if (e.stunUntil > s.t) return;
  const slow = e.slowUntil > s.t ? e.slowMult : 1;
  const toHero = { x: h.x - e.x, y: h.y - e.y };
  const d = len(toHero);
  const nd = norm(toHero);

  // Caça e Campo dos Chamados: monstros PASSIVOS. Só passeiam; quem leva dano (damageEnemy) entra na luta,
  // sozinho (sem chamar os vizinhos). Persegue até o herói se afastar muito.
  if (!e.aggro) {
    {
      e.specialT -= dt;
      if (e.specialT <= 0) {
        e.specialT = 1.5 + rand(s) * 2;
        const a = rand(s) * Math.PI * 2;
        e.wander = rand(s) < 0.35 ? { x: 0, y: 0 } : { x: Math.cos(a), y: Math.sin(a) };
      }
      e.x += e.wander.x * e.speed * 0.35 * dt;
      e.y += e.wander.y * e.speed * 0.35 * dt;
      return;
    }
  } else if (s.mode === 'hunt' && e.kind !== 'boss' && d > 14) {
    e.aggro = false;
    e.state = 'chase';
    e.attack = null;
    return;
  }

  if (e.state === 'windup' && e.attack) {
    e.stateT -= dt;
    if (e.stateT <= 0) resolveEnemyAttack(s, e);
    return;
  }
  if (e.state === 'recover') {
    e.stateT -= dt;
    if (e.stateT <= 0) e.state = 'chase';
    return;
  }

  e.attackCd -= dt;
  if (boss) {
    e.criticalT -= dt;
    e.specialT -= dt;
    if (e.criticalT <= 0) {
      e.criticalT = (e.kind === 'elite' ? RULES.criticalEvery * 1.6 : RULES.criticalEvery) * e.pace;
      startCritical(s, e);
      return;
    }
    if (e.specialT <= 0 && e.kind === 'boss') {
      e.specialT = 7;
      special(s, e);
    }
    if (e.attackCd <= 0 && d < 9) {
      const range: Range = d < 2.6 ? 'close' : d < 6 ? 'mid' : 'far';
      const pattern = pickPattern(s, e, range);
      if (pattern) {
        startPattern(s, e, pattern);
        return;
      }
    }
  } else if (e.attackCd <= 0 && d < e.r + 0.9) {
    // Lacaio: mordida curta em leque
    startAttack(e, { pattern: 'bite', name: 'Mordida', kind: 'melee', shapes: [{ shape: 'cone', x: e.x, y: e.y, dir: nd, range: 1.1, angle: 90 }], mult: 1, total: 0.45, critical: false });
    return;
  }

  // Movimento: chefes à distância mantêm espaço; os demais encostam.
  const ranged = a.ranged && boss;
  const want = ranged ? 4.5 : e.r + 0.6;
  const sp = e.speed * slow;
  if (ranged && d < want - 1) {
    e.x -= nd.x * sp * dt;
    e.y -= nd.y * sp * dt;
  } else if (d > want) {
    e.x += nd.x * sp * dt;
    e.y += nd.y * sp * dt;
  }
}

/** Mostra o dano contínuo acumulado como número, no máximo a cada 0,4 s. */
function showDot(s: ArenaState, e: EnemyState) {
  if (e.dotAcc >= 1 && s.t >= e.dotShowAt) {
    const amount = Math.floor(e.dotAcc);
    e.dotAcc -= amount;
    e.dotShowAt = s.t + 0.4;
    s.events.push({ t: 'hit', x: e.x, y: e.y - e.r, amount, target: 'enemy', dot: true });
  }
}

/** Escolha ponderada: respeita a distância, nunca repete o golpe anterior e alivia golpes fortes quando o herói está fraco. */
function pickPattern(s: ArenaState, e: EnemyState, range: Range): PatternId | null {
  const kit = KIT[e.archetype.id].patterns.filter((p) => PATTERNS[p].ranges.includes(range) && p !== e.lastPattern);
  const pool = kit.length ? kit : KIT[e.archetype.id].patterns.filter((p) => p !== e.lastPattern);
  if (!pool.length) return null;
  const low = s.hero.hp < s.hero.maxHp * 0.3;
  const weights = pool.map((p) => PATTERNS[p].weight * (low && PATTERNS[p].mult >= 1.5 ? 0.4 : 1));
  let r = rand(s) * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i]!;
    if (r <= 0) return pool[i]!;
  }
  return pool[pool.length - 1]!;
}

function startAttack(e: EnemyState, atk: EnemyAttack) {
  // Ritmo do monstro: preparo mais curto nos mais fortes (nunca abaixo de 0,35 s para dar tempo de reagir)
  if (e.pace !== 1) atk = { ...atk, total: Math.max(Math.min(0.35, atk.total), atk.total * (0.5 + 0.5 * e.pace)) };
  e.state = 'windup';
  e.stateT = atk.total;
  e.attack = atk;
}

function startPattern(s: ArenaState, e: EnemyState, id: PatternId) {
  const h = s.hero;
  const p = PATTERNS[id];
  const dir = norm({ x: h.x - e.x, y: h.y - e.y });
  const name = `${PATTERN_NAME[id]}`;
  let shapes: Shape[];
  let kind: EnemyAttack['kind'] = 'melee';
  switch (id) {
    case 'swipe':
      shapes = [{ shape: 'cone', x: e.x, y: e.y, dir, range: e.r + 1.8, angle: 110 }];
      break;
    case 'slam':
      shapes = [{ shape: 'circle', x: e.x, y: e.y, r: e.r + 1.4 }];
      kind = 'heavy';
      break;
    case 'ring':
      shapes = [{ shape: 'ring', x: e.x, y: e.y, r0: e.r + 0.9, r1: e.r + 3.4 }];
      kind = 'heavy';
      break;
    case 'charge': {
      const length = Math.min(8, Math.hypot(h.x - e.x, h.y - e.y) + 2);
      shapes = [{ shape: 'line', x: e.x, y: e.y, dir, length, width: e.r * 2 + 0.3 }];
      kind = 'charge';
      break;
    }
    case 'volley':
      shapes = [{ shape: 'line', x: e.x, y: e.y, dir, length: 7, width: 0.25 }];
      kind = 'ranged';
      break;
    case 'beam':
      shapes = [{ shape: 'line', x: e.x, y: e.y, dir, length: 14, width: 1 }];
      break;
    case 'rain': {
      // Três círculos: onde o herói está e para onde ele parece ir.
      const lead = s.lastMove ?? { x: 0, y: 0 };
      shapes = [0, 1.6, -1.2].map((k, i) => ({
        shape: 'circle' as const,
        x: clamp(h.x + lead.x * k * 1.2 + (i === 2 ? 1 : 0), 0.6, s.w - 0.6),
        y: clamp(h.y + lead.y * k * 1.2 + (i === 2 ? -0.8 : 0), 0.6, s.h - 0.6),
        r: 1.1,
      }));
      break;
    }
  }
  e.lastPattern = id;
  startAttack(e, { pattern: id, name, kind, shapes, mult: p.mult, total: p.windup, critical: false });
}

function startCritical(s: ArenaState, e: EnemyState) {
  const h = s.hero;
  const a = e.archetype;
  let shapes: Shape[];
  const safe = KIT[a.id].critical === 'safe' && e.kind === 'boss';
  if (safe) {
    // Arena inteira perigosa, menos dois círculos seguros longe do monstro.
    const safes = [0, 1].map((i) => {
      const x = clamp(1.5 + rand(s) * (s.w - 3), 1.5, s.w - 1.5);
      const y = clamp(1.5 + rand(s) * (s.h - 3), 1.5, s.h - 1.5);
      return Math.hypot(x - e.x, y - e.y) < 3 ? { x: s.w - x, y: s.h - y, r: 1.5 } : { x, y, r: i ? 1.3 : 1.5 };
    });
    shapes = [{ shape: 'safe', safes }];
  } else {
    shapes = [{ shape: 'circle', x: h.x, y: h.y, r: 2.6 }];
  }
  startAttack(e, { pattern: 'critical', name: a.criticalName, kind: 'heavy', shapes, mult: RULES.criticalMult, total: safe ? 1.8 : 1.3, critical: true });
  s.events.push({ t: 'telegraph', name: a.criticalName, critical: true });
  s.events.push({ t: 'warn', text: safe ? `${a.name} prepara ${a.criticalName}! Corra para um círculo seguro.` : `${a.name} prepara ${a.criticalName}! Saia do círculo.` });
}

function resolveEnemyAttack(s: ArenaState, e: EnemyState) {
  const h = s.hero;
  const atk = e.attack!;
  e.state = 'recover';
  e.attack = null;
  e.stateT = atk.critical ? 0.9 : atk.kind === 'heavy' ? 0.55 : 0.35;
  e.attackCd = (e.kind === 'boss' || e.kind === 'elite' ? 0.7 + rand(s) * 0.6 : 1.1) * e.pace;
  if (atk.kind === 'ranged') {
    const sh = atk.shapes[0]!;
    const base = sh.shape === 'line' ? Math.atan2(sh.dir.y, sh.dir.x) : 0;
    const shots = e.archetype.id === 'impressora' ? 5 : 3;
    for (let i = 0; i < shots; i++) {
      const ang = base + (i - (shots - 1) / 2) * 0.22;
      s.projectiles.push({
        id: id(s), owner: 'enemy', kind: e.archetype.id, color: e.archetype.color, x: e.x, y: e.y - 0.3, vx: Math.cos(ang) * 6.5, vy: Math.sin(ang) * 6.5,
        r: 0.25, life: 2.2, damage: e.damage, element: null, pierce: false, homing: false, hit: [],
        ...(e.archetype.special === 'slow' ? { slow: { mult: 0.5, secs: 1.5 } } : {}),
      });
    }
    return;
  }
  if (atk.kind === 'charge') {
    const sh = atk.shapes[0]!;
    if (sh.shape === 'line') {
      s.events.push({ t: 'dash', x: e.x, y: e.y, tx: e.x + sh.dir.x * sh.length, ty: e.y + sh.dir.y * sh.length, color: e.archetype.color });
      e.x = clamp(e.x + sh.dir.x * sh.length, e.r, s.w - e.r);
      e.y = clamp(e.y + sh.dir.y * sh.length, e.r, s.h - e.r);
    }
  }
  s.events.push({ t: 'eruption', x: e.x, y: e.y, arch: e.archetype.id, boss: e.kind === 'boss' || e.kind === 'elite', pattern: atk.pattern, critical: atk.critical, shapes: atk.shapes });
  const hit = atk.shapes.some((sh) => inShape(sh, h, RULES.heroRadius * 0.6));
  if (hit) {
    const landed = damageHero(s, e.damage * atk.mult, e, e);
    if (landed && atk.critical) s.events.push({ t: 'hitstop', secs: 0.12, scale: 0.05 });
  }
  if (atk.kind === 'heavy' || atk.kind === 'charge' || atk.pattern === 'beam') {
    for (const sh of atk.shapes) {
      if (sh.shape === 'circle') s.events.push({ t: 'strike', x: sh.x, y: sh.y, r: sh.r, color: atk.critical ? '#ff3b3b' : e.archetype.color });
      else if (sh.shape === 'ring') s.events.push({ t: 'nova', x: sh.x, y: sh.y, r: sh.r1, color: e.archetype.color, src: `monstro:${e.archetype.id}` });
      else if (sh.shape === 'safe') s.events.push({ t: 'strike', x: s.w / 2, y: s.h / 2, r: s.w, color: '#ff3b3b' });
      else if (sh.shape === 'line' && atk.pattern === 'beam') s.events.push({ t: 'dash', x: sh.x, y: sh.y, tx: sh.x + sh.dir.x * sh.length, ty: sh.y + sh.dir.y * sh.length, color: e.archetype.color });
    }
  }
}

function special(s: ArenaState, e: EnemyState) {
  const h = s.hero;
  switch (e.archetype.special) {
    case 'blink': {
      const a = rand(s) * Math.PI * 2;
      const tx = clamp(h.x + Math.cos(a) * 2.4, 1, s.w - 1);
      const ty = clamp(h.y + Math.sin(a) * 2.4, 1, s.h - 1);
      s.events.push({ t: 'blink', x: e.x, y: e.y, tx, ty });
      e.x = tx;
      e.y = ty;
      e.attackCd = Math.max(e.attackCd, 0.6); // dá tempo de reagir depois de reaparecer
      break;
    }
    case 'summon':
      for (let i = 0; i < 2; i++) spawnMinion(s, e.x + (i ? 1 : -1), e.y + 0.8);
      break;
    case 'slam':
      startAttack(e, { pattern: 'quake', name: 'Tremor', kind: 'heavy', shapes: [{ shape: 'ring', x: e.x, y: e.y, r0: e.r + 0.4, r1: e.r + 4.2 }], mult: 1.6, total: 1, critical: false });
      s.events.push({ t: 'warn', text: `${e.archetype.name} vai golpear o chão!` });
      break;
    case 'slow':
      s.zones.push({ id: id(s), x: h.x, y: h.y, r: 2, start: s.t, until: s.t + 4, dps: 0, follow: false, slow: { mult: 0.55, secs: 0.4 }, color: '#7ef0ff', kind: 'nevoa' });
      break;
    default:
      break;
  }
}

/* ───────────────────────── caça ───────────────────────── */

/** Monstros comuns da caça (genéricos de TI; não dependem dos chamados). */
export const HUNT_COMMONS: MonsterArchetype[] = [
  { id: 'esquecido', name: 'Pacote Corrompido', epithet: 'perdido entre roteadores', weakness: 'natureza', ranged: false, speed: 2.4, special: null, attackName: 'Mordida', criticalName: '', color: '#b066ff', keywords: [] },
  { id: 'esquecido', name: 'Cookie Velho', epithet: 'expirou faz tempo', weakness: 'luz', ranged: false, speed: 2.2, special: null, attackName: 'Mordida', criticalName: '', color: '#e0a83a', keywords: [] },
  { id: 'esquecido', name: 'Log Infinito', epithet: 'nunca para de crescer', weakness: 'engenho', ranged: false, speed: 2, special: null, attackName: 'Mordida', criticalName: '', color: '#7cc46a', keywords: [] },
  { id: 'esquecido', name: 'Spam Alado', epithet: 'chega sem ser chamado', weakness: 'sabedoria', ranged: false, speed: 2.8, special: null, attackName: 'Mordida', criticalName: '', color: '#ff6b6b', keywords: [] },
  { id: 'esquecido', name: 'Driver Fantasma', epithet: 'instalado e esquecido', weakness: 'arcano', ranged: false, speed: 2.3, special: null, attackName: 'Mordida', criticalName: '', color: '#5ab0ff', keywords: [] },
];

export const HUNT_RULES_ENGINE = { commonsAlive: 12, respawnEvery: 2.5, eliteFirst: 30, eliteEvery: 90 } as const;
/** Campo dos Chamados: menos comuns (só para encher a barra) e chamados com a força da pontuação, um pouco
 *  mais fracos que na Torre porque vêm vários de uma vez. */
export const FIELD_RULES = { commonsAlive: 5, startCommons: 4, hpMult: 0.6, damageMult: 0.8, bossRadius: 1.05 } as const;

export function commonStats(level: number) {
  return { hp: 120 + 12 * Math.max(1, level), damage: 6 + Math.round(0.8 * Math.max(1, level)) };
}
export function eliteStats(level: number) {
  const c = commonStats(level);
  return { hp: c.hp * 4, damage: Math.round(c.damage * 1.6) };
}

/** Cria o mapa de caça. `tickets` = chamados abertos da pessoa (viram elites); `rewardable` = quais ainda dão pontos hoje. */
export function createHunt(opts: Parameters<typeof createArena>[0] extends infer O ? Omit<O & object, 'monster'> & {
  capLeft: number;
  progress?: number;
  tickets?: Array<Monster & { xp?: number }>;
  rewardable?: string[];
  /** Campo dos Chamados: os chamados fechados viram monstros com a força da pontuação e dão XP. */
  field?: boolean;
} : never): ArenaState {
  const base = createArena({ ...opts, monster: { questId: '', title: '', difficulty: 'EASY', archetype: HUNT_COMMONS[0]!, maxHp: 1, damage: 1 } });
  const s: ArenaState = {
    ...base,
    mode: 'hunt',
    w: HUNT_MAP.w,
    h: HUNT_MAP.h,
    enemies: [],
    hunt: {
      capLeft: Math.max(0, opts.capLeft),
      progress: opts.progress ?? 0,
      earned: 0,
      kills: { common: 0, elite: 0, ticket: 0 },
      ticketKills: [],
      rewardable: [...(opts.rewardable ?? [])],
      ...(opts.field ? { field: { total: opts.tickets?.length ?? 0 } } : {}),
      respawnT: 0,
      eliteT: opts.field ? Number.POSITIVE_INFINITY : HUNT_RULES_ENGINE.eliteFirst,
    },
  };
  s.hero.x = HUNT_MAP.w / 2;
  s.hero.y = HUNT_MAP.h / 2;
  const lvl = s.hero.level;
  // Comuns iniciais espalhados longe do herói
  for (let i = 0; i < (opts.field ? FIELD_RULES.startCommons : 10); i++) {
    const p = farSpot(s, 5);
    const a = HUNT_COMMONS[Math.floor(rand(s) * HUNT_COMMONS.length)]!;
    const st = commonStats(lvl);
    s.enemies.push(makeEnemy('common', a, p.x, p.y, st.hp, st.damage, `c${id(s)}`));
  }
  // Chamados da pessoa: elites com o tipo do chamado
  for (const t of opts.tickets ?? []) {
    const p = farSpot(s, 8);
    let e: EnemyState;
    if (opts.field) {
      // Força pela pontuação do chamado (via dificuldade do monstro); 8+ pontos = chefe, maior.
      e = makeEnemy('elite', t.archetype, p.x, p.y, Math.round(t.maxHp * FIELD_RULES.hpMult), Math.round(t.damage * FIELD_RULES.damageMult), `t${id(s)}`);
      if (t.difficulty === 'BOSS') e.r = FIELD_RULES.bossRadius;
      e.xp = t.xp ?? 0;
      e.label = `${t.difficulty === 'BOSS' ? 'CHEFE ' : ''}+${e.xp} XP`;
    } else {
      const st = eliteStats(lvl);
      e = makeEnemy('elite', t.archetype, p.x, p.y, Math.round(st.hp * 1.3), st.damage, `t${id(s)}`);
    }
    e.questId = t.questId;
    e.criticalT = 10 + rand(s) * 8;
    s.enemies.push(e);
  }
  return s;
}

function farSpot(s: ArenaState, minDist: number): Vec {
  for (let i = 0; i < 30; i++) {
    const p = { x: 1 + rand(s) * (s.w - 2), y: 1 + rand(s) * (s.h - 2) };
    if (dist(p, s.hero) >= minDist) return p;
  }
  return { x: s.hero.x > s.w / 2 ? 2 : s.w - 2, y: s.hero.y > s.h / 2 ? 2 : s.h - 2 };
}

/** Pontos de habilidade por abate, respeitando o limite diário. */
function huntReward(s: ArenaState, e: EnemyState) {
  const hu = s.hunt!;
  let points = 0;
  let lucky = false;
  if (e.kind === 'common') {
    hu.kills.common += 1;
    hu.progress += HUNT_RULES.commonProgress;
    if (hu.progress >= 1 - 1e-9) {
      hu.progress -= 1;
      points += 1;
    }
    if (rand(s) < HUNT_RULES.luckyChance) {
      points += 1;
      lucky = true;
    }
  } else if (e.kind === 'elite') {
    if (e.questId && hu.field) {
      // Campo dos Chamados: cada chamado derrotado coleta o XP da pontuação (o jogo grava no ledger ao sair).
      hu.kills.ticket += 1;
      if (!hu.ticketKills.includes(e.questId)) {
        hu.ticketKills.push(e.questId);
        s.events.push({ t: 'ticketXp', x: e.x, y: e.y - 1, amount: e.xp ?? 0, questId: e.questId });
      }
    } else if (e.questId) {
      hu.kills.ticket += 1;
      if (hu.rewardable.includes(e.questId)) {
        points += HUNT_RULES.ticketPoints;
        hu.ticketKills.push(e.questId);
        hu.rewardable = hu.rewardable.filter((q) => q !== e.questId);
      }
    } else {
      hu.kills.elite += 1;
      points += HUNT_RULES.elitePoints;
    }
  }
  if (points <= 0) return;
  const awarded = Math.min(points, hu.capLeft);
  if (awarded > 0) {
    hu.capLeft -= awarded;
    hu.earned += awarded;
    s.events.push({ t: 'skillPoint', x: e.x, y: e.y - 0.8, amount: awarded, lucky });
  }
  if (hu.capLeft <= 0 && awarded < points) {
    s.events.push({ t: 'warn', text: 'Limite diário de pontos de habilidade atingido. A caça continua valendo moedas e itens.' });
    hu.progress = Math.min(hu.progress, 0.99);
  }
}

function huntSpawns(s: ArenaState, dt: number) {
  const hu = s.hunt!;
  const lvl = s.hero.level;
  hu.respawnT -= dt;
  const commons = s.enemies.filter((e) => e.kind === 'common').length + s.spawns.length;
  if (hu.respawnT <= 0 && commons < (hu.field ? FIELD_RULES.commonsAlive : HUNT_RULES_ENGINE.commonsAlive)) {
    hu.respawnT = HUNT_RULES_ENGINE.respawnEvery;
    const p = farSpot(s, 6);
    s.spawns.push({ x: p.x, y: p.y, at: s.t + RULES.spawnWarn });
    s.events.push({ t: 'spawnWarn', x: p.x, y: p.y });
  }
  hu.eliteT -= dt;
  if (hu.eliteT <= 0) {
    hu.eliteT = HUNT_RULES_ENGINE.eliteEvery;
    if (!s.enemies.some((e) => e.kind === 'elite' && !e.questId)) {
      const p = farSpot(s, 8);
      const arch = Object.values(ARCHETYPES)[Math.floor(rand(s) * Object.keys(ARCHETYPES).length)]!;
      const st = eliteStats(lvl);
      const e = makeEnemy('elite', arch, p.x, p.y, st.hp, st.damage, `e${id(s)}`);
      e.criticalT = 12;
      s.enemies.push(e);
      s.events.push({ t: 'warn', text: `Um monstro elite apareceu: ${arch.name}!` });
    }
  }
  for (const sp of s.spawns) {
    if (sp.at > s.t) continue;
    const a = HUNT_COMMONS[Math.floor(rand(s) * HUNT_COMMONS.length)]!;
    const st = commonStats(lvl);
    const m = makeEnemy('common', a, sp.x, sp.y, st.hp, st.damage, `c${id(s)}`);
    m.attackCd = 0.6;
    s.enemies.push(m);
    s.events.push({ t: 'spawn', x: m.x, y: m.y });
  }
  s.spawns = s.spawns.filter((sp) => sp.at > s.t);
}

/** Agenda um lacaio: aparece um aviso no chão e ele nasce depois de RULES.spawnWarn. */
function spawnMinion(s: ArenaState, x?: number, y?: number) {
  const boss = s.enemies.find((e) => e.kind === 'boss');
  const alive = s.enemies.filter((e) => e.kind === 'minion').length + s.spawns.length;
  if (!boss || alive >= RULES.minionMax) return;
  const side = rand(s) < 0.5;
  const px = clamp(x ?? (side ? 0.8 : s.w - 0.8), 0.6, s.w - 0.6);
  const py = clamp(y ?? 0.8 + rand(s) * (s.h - 1.6), 0.6, s.h - 0.6);
  s.spawns.push({ x: px, y: py, at: s.t + RULES.spawnWarn });
  s.events.push({ t: 'spawnWarn', x: px, y: py });
}

function hatch(s: ArenaState, sp: { x: number; y: number }) {
  const boss = s.enemies.find((e) => e.kind === 'boss');
  if (!boss) return;
  const m = makeEnemy('minion', boss.archetype, sp.x, sp.y, RULES.minionHp, RULES.minionDamage, `m${id(s)}`);
  m.attackCd = 0.6;
  s.enemies.push(m);
  s.events.push({ t: 'spawn', x: m.x, y: m.y });
}

/* ───────────────────────── passo ───────────────────────── */

export function step(s: ArenaState, input: ArenaInput, dt: number): ArenaEvent[] {
  s.events = [];
  if (s.phase !== 'fight') return s.events;
  s.t += dt;
  const h = s.hero;

  // Recuperação e efeitos no herói
  h.mana = Math.min(h.maxMana, h.mana + h.manaRegen * dt);
  h.hots = h.hots.filter((x) => x.until > s.t);
  for (const x of h.hots) h.hp = Math.min(h.maxHp, h.hp + x.perSec * dt);
  h.buffs = h.buffs.filter((b) => b.until > s.t);
  if (h.shieldUntil <= s.t) h.shield = 0;
  if (h.shield <= 0.5) h.shieldSrc = '';
  h.attackCd -= dt;
  if (h.roll && s.t - h.roll.start >= RULES.rollTime) h.roll = null;
  if (s.t >= h.staminaAt) h.stamina = Math.min(h.maxStamina, h.stamina + RULES.staminaRegen * dt);

  const stunned = h.stunUntil > s.t;
  const mv = norm(input.move);
  s.lastMove = mv;

  // Comandos novos (esquiva e poder); se não puder agora, ficam guardados um instante.
  if (input.dodge) h.buffer = { kind: 'dodge', until: s.t + RULES.bufferTime };
  if (input.cast) h.buffer = { kind: 'cast', id: input.cast, until: s.t + RULES.bufferTime };
  if (h.buffer && h.buffer.until < s.t) h.buffer = null;

  if (h.buffer?.kind === 'dodge' && h.stamina < RULES.rollStamina && !h.roll && !h.tiredShown) {
    h.tiredShown = true;
    s.events.push({ t: 'tired', x: h.x, y: h.y });
  }
  if (h.stamina >= RULES.rollStamina) h.tiredShown = false;
  if (!stunned && h.buffer?.kind === 'dodge' && canRoll(s)) {
    h.buffer = null;
    startRoll(s, mv);
  }

  // Movimento
  if (h.roll) {
    h.moving = true;
    h.x = clamp(h.x + h.roll.dir.x * RULES.rollSpeed * dt, 0.4, s.w - 0.4);
    h.y = clamp(h.y + h.roll.dir.y * RULES.rollSpeed * dt, 0.4, s.h - 0.4);
  } else {
    h.moving = !stunned && len(mv) > 0;
    const acting = (h.anim.name === 'attack' || h.anim.name === 'cast') && s.t < h.anim.start + h.anim.dur;
    if (h.moving) {
      const slow = h.slowUntil > s.t ? h.slowMult : 1;
      const sp = RULES.heroSpeed * h.speedMult * buffSum(h, 'speed', s.t) * slow * (acting ? RULES.attackMoveMult : 1);
      h.x = clamp(h.x + mv.x * sp * dt, 0.4, s.w - 0.4);
      h.y = clamp(h.y + mv.y * sp * dt, 0.4, s.h - 0.4);
    }
  }
  if (len(h.kb) > 0.05) {
    h.x = clamp(h.x + h.kb.x * dt, 0.4, s.w - 0.4);
    h.y = clamp(h.y + h.kb.y * dt, 0.4, s.h - 0.4);
    h.kb.x *= Math.max(0, 1 - 10 * dt);
    h.kb.y *= Math.max(0, 1 - 10 * dt);
  }

  // Mira
  const target = aimPoint(s, input);
  const ad = norm({ x: target.x - h.x, y: target.y - h.y });
  if (len(ad) > 0) h.aim = ad;
  const busy = h.anim.name !== 'none' && h.anim.name !== 'hurt' && s.t < h.anim.start + h.anim.dur;
  h.dir = dirOf(h.roll ? h.roll.dir : busy || input.attack || !h.moving ? h.aim : mv);

  if (!stunned && !h.roll) {
    if (input.item) drinkItem(s, input.item);
    if (h.buffer?.kind === 'cast' && h.buffer.id) {
      const p = powerById(h.buffer.id);
      if (p && canCast(s, p.id)) {
        h.buffer = null;
        cast(s, p, input);
      } else if (p && h.powerIds.includes(p.id) && h.mana < powerCost(s, p)) {
        h.buffer = null;
        if (s.t > s.warnT) {
          s.events.push({ t: 'warn', text: 'Mana insuficiente para esse poder.' });
          s.warnT = s.t + 1.5;
        }
      }
    }
    if (input.attack && h.attackCd <= 0 && !h.pendingAttack) basicAttack(s);
    if (h.pendingAttack && s.t >= h.pendingAttack.at - 1e-9) releaseAttack(s);
  } else if (stunned) h.pendingAttack = null;

  // Projéteis
  for (const p of s.projectiles) {
    if (p.homing && p.owner === 'hero') {
      const n = nearestEnemy(s, p, 6);
      if (n) {
        const sp = Math.hypot(p.vx, p.vy);
        const want = norm({ x: n.x - p.x, y: n.y - p.y });
        const cur = norm({ x: p.vx, y: p.vy });
        const mix = norm({ x: cur.x + want.x * 8 * dt, y: cur.y + want.y * 8 * dt });
        p.vx = mix.x * sp;
        p.vy = mix.y * sp;
      }
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
    if (p.owner === 'hero') {
      for (const e of [...s.enemies]) {
        if (e.hp <= 0 || p.hit.includes(e.id) || dist(p, e) > e.r + p.r) continue;
        p.hit.push(e.id);
        if (p.explode) {
          explode(s, p);
          p.life = 0;
          break;
        }
        damageEnemy(s, e, p.damage, p.element, p.crit ? { crit: true } : {});
        applyHitEffects(s, e, p);
        if (p.bounce) {
          // Livro épico: a magia salta para o inimigo mais próximo ainda não atingido
          const next = s.enemies.filter((o) => o.hp > 0 && !p.hit.includes(o.id) && dist(o, e) < 5).sort((a, b) => dist(a, e) - dist(b, e))[0];
          if (next) {
            const v = norm({ x: next.x - e.x, y: next.y - e.y });
            const sp = Math.hypot(p.vx, p.vy);
            s.projectiles.push({ ...p, id: id(s), x: e.x, y: e.y, vx: v.x * sp, vy: v.y * sp, life: 0.8, hit: [...p.hit], bounce: p.bounce - 1, finisher: false });
          }
        }
        if (p.finisher) {
          knock(e, p, 1.1);
          if (p.hit.length === 1) {
            gainMana(s, RULES.finisherMana);
            s.events.push({ t: 'hitstop', secs: 0.05, scale: 0.05 });
          }
        }
        if (!p.pierce) {
          p.life = 0;
          break;
        }
      }
      if (p.life <= 0 && p.explode && p.hit.length === 0) explode(s, p);
    } else if (dist(p, h) < RULES.heroRadius + p.r) {
      if (rollInvuln(s)) {
        perfectDodge(s);
      } else if (h.invulnUntil <= s.t) {
        p.life = 0;
        damageHero(s, p.damage, { x: p.x - p.vx, y: p.y - p.vy });
        if (p.slow) {
          h.slowMult = p.slow.mult;
          h.slowUntil = s.t + p.slow.secs;
        }
      }
    }
    if (p.x < -1 || p.y < -1 || p.x > s.w + 1 || p.y > s.h + 1) p.life = 0;
  }
  s.projectiles = s.projectiles.filter((p) => p.life > 0);

  // Zonas
  for (const z of s.zones) {
    if (z.follow) {
      z.x = h.x;
      z.y = h.y;
    }
    for (const e of [...s.enemies]) {
      if (e.hp <= 0 || dist(z, e) > z.r + e.r) continue;
      if (z.dps > 0) {
        const amount = z.dps * dt * (e.markUntil > s.t ? RULES.markMult : 1) * (e.archetype.weakness === CLASSES[h.classId].element ? RULES.weaknessMult : 1);
        e.hp -= amount;
        e.dotAcc += amount;
        e.hitFlash = 0.05;
        showDot(s, e);
        if (e.hp <= 0) {
          e.hp = 0;
          killEnemy(s, e);
          continue;
        }
      }
      if (z.slow) applyHitEffects(s, e, { slow: z.slow });
      if (z.pull) {
        const d = norm({ x: z.x - e.x, y: z.y - e.y });
        const k = e.kind === 'boss' || e.kind === 'elite' ? 0.4 : 1;
        e.x += d.x * z.pull * k * dt;
        e.y += d.y * z.pull * k * dt;
      }
    }
    if (z.heal && dist(z, h) <= z.r) h.hp = Math.min(h.maxHp, h.hp + z.heal * dt);
    if (z.kind === 'nevoa' && dist(z, h) <= z.r) {
      h.slowMult = 0.55;
      h.slowUntil = s.t + 0.3;
    }
  }
  s.zones = s.zones.filter((z) => z.until > s.t);

  // Golpes em área do herói (chuva de runas, raios…)
  for (const st of s.strikes) {
    if (st.at > s.t) continue;
    s.events.push({ t: 'strike', x: st.x, y: st.y, r: st.r, color: st.color, ...(st.src ? { src: st.src } : {}) });
    for (const e of [...s.enemies]) {
      if (dist(st, e) > st.r + e.r) continue;
      damageEnemy(s, e, st.damage, CLASSES[h.classId].element);
      applyHitEffects(s, e, { stun: st.stun, slow: st.slow });
    }
  }
  s.strikes = s.strikes.filter((st) => st.at > s.t);

  // Invocações
  for (const m of s.summons) {
    m.cd -= dt;
    const n = nearestEnemy(s, m);
    if (!n) continue;
    const d = dist(m, n);
    if (m.kind !== 'automato' && d > m.range) {
      const v = norm({ x: n.x - m.x, y: n.y - m.y });
      const sp = m.kind === 'espirito' ? 5 : 2.8;
      m.x += v.x * sp * dt;
      m.y += v.y * sp * dt;
      m.dir = dirOf(v);
    } else if (m.cd <= 0 && d <= m.range + n.r) {
      m.cd = m.every;
      if (m.kind === 'automato') {
        const v = norm({ x: n.x - m.x, y: n.y - m.y });
        s.projectiles.push({ id: id(s), owner: 'hero', kind: 'automato', color: m.color, x: m.x, y: m.y - 0.3, vx: v.x * 11, vy: v.y * 11, r: 0.18, life: 1, damage: m.damage, element: CLASSES[h.classId].element, pierce: false, homing: true, hit: [] });
      } else damageEnemy(s, n, m.damage, CLASSES[h.classId].element);
    }
  }
  s.summons = s.summons.filter((m) => m.until > s.t);

  // Inimigos
  for (const e of [...s.enemies]) if (e.hp > 0) enemyThink(s, e, dt);
  for (const e of s.enemies) {
    for (const o of s.enemies) {
      if (o === e) continue;
      const d = dist(e, o);
      const min = e.r + o.r;
      if (d > 0 && d < min) {
        const push = ((min - d) / 2) * (1 / d);
        e.x += (e.x - o.x) * push;
        e.y += (e.y - o.y) * push;
      }
    }
    e.x = clamp(e.x, e.r, s.w - e.r);
    e.y = clamp(e.y, e.r, s.h - e.r);
  }

  // Caça: só reaparecimento e derrota (não há vitória; a pessoa volta quando quiser)
  if (s.mode === 'hunt') {
    s.enemies = s.enemies.filter((e) => e.hp > 0);
    huntSpawns(s, dt);
    for (const p of s.pickups) if (dist(p, h) < 0.7) collect(s, p);
    s.pickups = s.pickups.filter((p) => p.amount > 0 && s.t - p.born < 20);
    if (h.hp <= 0) {
      s.phase = 'lost';
      s.events.push({ t: 'end', result: 'lost' });
    } else if (s.hunt?.field && s.hunt.field.total > 0 && !s.enemies.some((e) => e.questId)) {
      // Campo limpo: todos os chamados derrotados.
      s.phase = 'won';
      s.events.push({ t: 'end', result: 'won' });
    }
    return s.events;
  }

  // Mortes, lacaios e vitória
  const boss = s.enemies.find((e) => e.kind === 'boss');
  s.enemies = s.enemies.filter((e) => e.hp > 0);
  if (boss && boss.hp <= 0) {
    for (const m of s.enemies) {
      drop(s, m.x, m.y, 'gold', 1);
      s.events.push({ t: 'death', x: m.x, y: m.y, boss: false });
    }
    s.enemies = [];
    s.spawns = [];
    s.phase = 'won';
    s.events.push({ t: 'hitstop', secs: 0.7, scale: 0.25 });
    s.events.push({ t: 'end', result: 'won' });
    collectAll(s);
    return s.events;
  }
  for (const sp of s.spawns) if (sp.at <= s.t) hatch(s, sp);
  s.spawns = s.spawns.filter((sp) => sp.at > s.t);
  s.minionT -= dt;
  if (s.minionT <= 0) {
    s.minionT = RULES.minionEvery;
    spawnMinion(s);
  }

  // Coleta (passando por cima) — itens somem depois de 15 s
  for (const p of s.pickups) if (dist(p, h) < 0.7) collect(s, p);
  s.pickups = s.pickups.filter((p) => p.amount > 0 && s.t - p.born < 15);

  if (h.hp <= 0 || s.t >= RULES.timeLimit) {
    s.phase = 'lost';
    s.events.push({ t: 'end', result: 'lost' });
  }
  return s.events;
}

function explode(s: ArenaState, p: Projectile) {
  const r = p.explode ?? 1;
  s.events.push({ t: 'explode', x: p.x, y: p.y, r, color: p.color, kind: p.kind });
  for (const e of [...s.enemies]) {
    if (dist(p, e) > r + e.r) continue;
    damageEnemy(s, e, p.damage, p.element, p.crit ? { crit: true } : {});
    applyHitEffects(s, e, p);
  }
  if (p.finisher) gainMana(s, RULES.finisherMana);
}

function collect(s: ArenaState, p: Pickup) {
  if (p.kind === 'gold') s.loot.gold += p.amount;
  else {
    s.loot.items[p.kind] = (s.loot.items[p.kind] ?? 0) + p.amount;
    s.hero.items[p.kind] += p.amount;
  }
  s.events.push({ t: 'pickup', x: p.x, y: p.y, kind: p.kind, amount: p.amount });
  p.amount = 0;
}

function collectAll(s: ArenaState) {
  for (const p of s.pickups) if (p.amount > 0) collect(s, p);
  s.pickups = [];
}

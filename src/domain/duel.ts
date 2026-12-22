/**
 * Arena dos Duelos (T150): 1x1 contra a sombra de um colega ou de um campeão da casa.
 *
 * Cada lutador roda a própria simulação da arena (`arena.ts`), com a classe, a arma e os poderes dele, e enxerga o
 * outro como um alvo (`rival`). A cada passo, `stepDuel` leva o que acertou o alvo de um lado para o herói do outro.
 * Assim os poderes de todas as classes valem para os dois sem regra repetida, e um duelo ao vivo, no futuro, só
 * precisa trocar o `think` de um dos lados pelo que chega da rede (é o mesmo desenho da raid, T100–T102).
 *
 * Regras do produto: o duelo é recreativo. Os dois entram **nivelados** (mesmo nível, atributos da classe, arma
 * comum, sem equipamento nem poção), então nada do que a pessoa tem ou deixou de ter decide a luta. Não dá XP,
 * moeda nem item: só medalha e título. O colega não é avisado e ninguém vê o placar de ninguém.
 */
import { CLASS_LOOK } from './appearance';
import { createArena, damageHero, placeScenery, RULES, rollInvuln, step, ARENA, IDLE_INPUT, type ArenaEvent, type ArenaInput, type ArenaState, type EnemyState, type Vec } from './arena';
import { CLASSES } from './classes';
import { ARCHETYPES } from './monsters';
import { powerById, type Power } from './powers';
import type { Character, ClassId } from './types';

/** Números do duelo. */
export const DUEL = {
  /** Os dois lutam neste nível, com todos os poderes da classe abertos. */
  level: 10,
  /** Vida multiplicada: os números de dano foram feitos para monstro, e sem isto a rodada acabava em segundos. */
  hpMult: 6,
  /** Cura vale menos contra gente, senão paladino e druida não caem nunca. */
  healMult: 0.45,
  /** Depois de um atordoamento, quanto tempo a pessoa fica livre de outro (s). */
  stunGuard: 2.5,
  roundTime: 90,
  /** Melhor de 3. */
  winsNeeded: 2,
  /** Contagem antes de cada rodada (s). */
  intro: 1.8,
  /** Duelos por dia que entram no placar. Depois disso é treino, para o jogo não disputar com o trabalho. */
  dailyRanked: 5,
} as const;

/**
 * Ajuste de dano por classe no duelo, para nenhuma mandar nas outras. Medido com sombra contra sombra
 * (`duel.test.ts` confere que ninguém passa do limite).
 */
export const CLASS_DUEL_DAMAGE: Record<ClassId, number> = {
  arquimago: 1.37, guardiao_firewall: 0.92, cacador_bugs: 0.79, ferreiro_codigo: 0.83, druida_redes: 0.86,
  paladino_suporte: 0.76, alquimista_dados: 1.24, arqueiro_nuvem: 1.18, oraculo_ia: 1.38, cavaleiro_hardware: 0.85,
};

/* ───────────────────────── sombras ───────────────────────── */

export type DuelTier = 'aprendiz' | 'veterana' | 'lendaria';
export const DUEL_TIERS: DuelTier[] = ['aprendiz', 'veterana', 'lendaria'];

type Skill = {
  /** Tempo de reação (s). */
  react: number;
  /** Chance de tentar esquivar de cada golpe que ela vê. */
  dodge: number;
  /** Erro de mira (radianos). */
  aim: number;
  /** Quanto ela adianta a mira no movimento do outro (0–1). */
  lead: number;
  /** Descanso entre combos (s, no máximo). */
  rest: number;
  /** De quanto em quanto tempo pensa num poder (s). */
  castEvery: number;
};

/** A força das três é a mesma; o que muda é o quanto cada uma luta bem. */
export const TIER_INFO: Record<DuelTier, { label: string; medal: string; hint: string; color: string; skill: Skill }> = {
  aprendiz: { label: 'Aprendiz', medal: 'Bronze', color: '#d08a52', hint: 'Reage devagar e erra a mira.', skill: { react: 0.42, dodge: 0.12, aim: 0.26, lead: 0, rest: 1.5, castEvery: 2.6 } },
  veterana: { label: 'Veterana', medal: 'Prata', color: '#cfd8e3', hint: 'Esquiva às vezes e usa bem os poderes.', skill: { react: 0.27, dodge: 0.4, aim: 0.12, lead: 0.6, rest: 0.6, castEvery: 1.2 } },
  lendaria: { label: 'Lendária', medal: 'Ouro', color: '#ffd36b', hint: 'Lê o seu movimento e quase não descansa.', skill: { react: 0.15, dodge: 0.7, aim: 0.04, lead: 1, rest: 0.12, castEvery: 0.45 } },
};

/** Campeões da casa: um por classe, para dar para enfrentar as dez mesmo que o time não tenha todas. */
export const HOUSE_CHAMPIONS: Character[] = (Object.keys(CLASSES) as ClassId[]).map((classId) => ({
  id: `casa_${classId}`,
  employeeDisplayName: `Campeão ${CLASSES[classId].name}`,
  jobTitle: 'Campeão da casa',
  classId,
  avatarId: classId,
  appearance: CLASS_LOOK[classId],
  isActive: true,
  skillPoints: 0,
  unlockedSkills: {},
  createdAt: '2026-12-22T00:00:00.000Z',
} as unknown as Character));

export const isHouse = (c: Character) => c.id.startsWith('casa_');
/** Como chamar quem está do outro lado, no meio de uma frase ou no alto da tela. */
export const foeLabel = (c: Character) => (isHouse(c) ? c.employeeDisplayName : `Sombra de ${c.employeeDisplayName}`);

/** O que a sombra lembra entre um passo e outro. */
type Brain = {
  skill: Skill;
  rng: number;
  strafe: 1 | -1;
  strafeT: number;
  restT: number;
  castT: number;
  err: number;
  errT: number;
  lastStep: number;
  /** Ameaças já vistas: se decidiu esquivar e a partir de quando. */
  seen: Map<string, { act: boolean; at: number }>;
  foeLast: Vec | null;
  foeVel: Vec;
  selfLast: Vec | null;
  stuckT: number;
};

function newBrain(tier: DuelTier, seed: number): Brain {
  return { skill: TIER_INFO[tier].skill, rng: seed >>> 0, strafe: 1, strafeT: 0, restT: 0, castT: 1, err: 0, errT: 0, lastStep: 0, seen: new Map(), foeLast: null, foeVel: { x: 0, y: 0 }, selfLast: null, stuckT: 0 };
}

function roll(b: Brain): number {
  b.rng = (Math.imul(b.rng, 1664525) + 1013904223) >>> 0;
  return b.rng / 4294967296;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const unit = (x: number, y: number): Vec => {
  const l = Math.hypot(x, y);
  return l > 1e-6 ? { x: x / l, y: y / l } : { x: 0, y: 0 };
};

/** Vale a pena soltar este poder agora? Decide pelo primeiro efeito, que é o que dá nome ao poder. */
function wantsPower(p: Power, self: ArenaState, d: number): boolean {
  const h = self.hero;
  const life = h.hp / h.maxHp;
  const fx = p.effects[0]!;
  switch (fx.type) {
    case 'heal': return fx.amount >= 1 ? life < 0.4 : fx.amount > 0 ? life < 0.6 : life < 0.8;
    case 'shield': return d < 4.5 && life < 0.85;
    case 'nova': return d <= fx.radius + 0.2;
    case 'cone': return d <= fx.range + 0.25;
    case 'zone': return fx.at === 'self' ? d <= fx.radius : d < 7;
    case 'barrage': case 'projectile': return d < 7.5;
    case 'dash': return fx.damage ? d < fx.distance + 0.4 : d < 2.6;
    case 'buff': return d < h.weapon.reach + 1.5;
    case 'mana': return h.mana < h.maxMana * 0.6;
    case 'summon': return true;
  }
}

/** Comandos da sombra neste passo. `self` é o lado dela; `foe`, o lado de quem ela enfrenta. */
export function think(self: ArenaState, foe: ArenaState, b: Brain, dt: number): ArenaInput {
  const h = self.hero;
  const o = foe.hero;
  const sk = b.skill;
  const t = self.t;
  const w = h.weapon;
  const melee = w.range === 'melee';
  const to = unit(o.x - h.x, o.y - h.y);
  const d = Math.hypot(o.x - h.x, o.y - h.y);

  // Velocidade do outro, suavizada (para adiantar a mira)
  if (b.foeLast) {
    const k = Math.min(1, dt * 8);
    b.foeVel.x += ((o.x - b.foeLast.x) / dt - b.foeVel.x) * k;
    b.foeVel.y += ((o.y - b.foeLast.y) / dt - b.foeVel.y) * k;
  }
  b.foeLast = { x: o.x, y: o.y };

  b.strafeT -= dt;
  if (b.strafeT <= 0) {
    b.strafeT = 0.8 + roll(b) * 1.2;
    if (roll(b) < 0.5) b.strafe = b.strafe === 1 ? -1 : 1;
  }
  b.errT -= dt;
  if (b.errT <= 0) {
    b.errT = 0.4;
    b.err = (roll(b) + roll(b) - 1) * 2 * sk.aim;
  }
  // Terminou o combo: respira um pouco
  if (h.combo.step !== b.lastStep) {
    if (h.combo.step === 3) b.restT = sk.rest * (0.4 + roll(b) * 0.6);
    b.lastStep = h.combo.step;
  }
  b.restT -= dt;

  /* Movimento: a distância boa para a arma, andando de lado */
  const want = melee ? w.reach * 0.75 : clamp(w.reach * 0.62, 3.6, 5);
  let radial = d > want + 0.35 ? 1 : d < want - 0.7 ? -1 : 0;
  if (melee && b.restT > 0) radial = d < want + 1 ? -0.8 : 0;
  const side = melee ? (d < want + 1 ? 0.5 : 0.25) : 0.8;
  let mx = to.x * radial - to.y * b.strafe * side;
  let my = to.y * radial + to.x * b.strafe * side;
  // Longe da parede: encurralada, ela vira alvo parado
  const wall = 1.6;
  if (h.x < wall) mx += (wall - h.x) * 1.2;
  if (h.x > self.w - wall) mx -= (h.x - self.w + wall) * 1.2;
  if (h.y < wall) my += (wall - h.y) * 1.2;
  if (h.y > self.h - wall) my -= (h.y - self.h + wall) * 1.2;

  /* Ameaças: disparo vindo, área no chão, golpe armado de perto */
  let escape: Vec | null = null;
  const notice = (key: string): boolean => {
    let s = b.seen.get(key);
    if (!s) {
      s = { act: roll(b) < sk.dodge, at: t + sk.react };
      b.seen.set(key, s);
      if (b.seen.size > 80) for (const k of [...b.seen.keys()].slice(0, 40)) b.seen.delete(k);
    }
    return s.act && t >= s.at;
  };
  for (const p of foe.projectiles) {
    const v2 = p.vx * p.vx + p.vy * p.vy;
    const rx = h.x - p.x;
    const ry = h.y - p.y;
    const eta = (rx * p.vx + ry * p.vy) / Math.max(0.01, v2);
    if (p.lob || eta < 0 || eta > 0.8) continue;
    const miss = Math.hypot(rx - p.vx * eta, ry - p.vy * eta);
    if (miss > RULES.heroRadius + p.r + 0.2) continue;
    if (notice(`p${p.id}`) && eta < 0.24) {
      const n = unit(-p.vy, p.vx);
      escape = { x: n.x * b.strafe, y: n.y * b.strafe };
    }
  }
  for (const z of foe.zones) {
    const zd = Math.hypot(h.x - z.x, h.y - z.y);
    if (zd > z.r + 0.4 || (z.dps <= 0 && !z.slow)) continue;
    const out = zd > 0.05 ? unit(h.x - z.x, h.y - z.y) : { x: -to.x, y: -to.y };
    if (t >= (b.seen.get(`z${z.id}`)?.at ?? Infinity)) {
      mx = out.x;
      my = out.y;
    }
    if (notice(`z${z.id}`)) escape = out;
  }
  for (const st of foe.strikes) {
    if (Math.hypot(h.x - st.x, h.y - st.y) > st.r + 0.35) continue;
    if (notice(`s${Math.round(st.x)}:${Math.round(st.y)}`)) escape = unit(h.x - st.x + 0.01, h.y - st.y);
  }
  if (o.pendingAttack && o.weapon.range === 'melee' && d < o.weapon.reach + 0.9 && notice(`a${o.anim.start.toFixed(2)}`)) escape = { x: -to.x, y: -to.y };

  // Presa num enfeite: troca de lado
  if (b.selfLast) {
    const walked = Math.hypot(h.x - b.selfLast.x, h.y - b.selfLast.y);
    b.stuckT = walked < 0.01 && Math.hypot(mx, my) > 0.2 ? b.stuckT + dt : 0;
    if (b.stuckT > 0.3) {
      b.stuckT = 0;
      b.strafe = b.strafe === 1 ? -1 : 1;
      b.strafeT = 0.9;
    }
  }
  b.selfLast = { x: h.x, y: h.y };

  /* Mira */
  const speed = melee ? Infinity : w.projectile === 'flecha' || w.projectile === 'virote' ? 13 : 10;
  const ahead = (melee ? 0.05 : d / speed) * sk.lead;
  const ax = o.x + b.foeVel.x * ahead - h.x;
  const ay = o.y + b.foeVel.y * ahead - h.y;
  const cos = Math.cos(b.err);
  const sin = Math.sin(b.err);
  const aim = { x: h.x + ax * cos - ay * sin, y: h.y + ax * sin + ay * cos };

  /* Poder */
  let cast: string | null = null;
  b.castT -= dt;
  if (b.castT <= 0) {
    b.castT = sk.castEvery * (0.6 + roll(b) * 0.8);
    const ready = h.powerIds
      .map((id) => powerById(id)!)
      .filter((p) => (h.cooldowns[p.id] ?? 0) <= t && h.mana >= p.mana && wantsPower(p, self, d));
    // Os mais caros primeiro, com uma pitada de sorteio para não abrir sempre igual
    ready.sort((p, q) => q.mana - p.mana);
    cast = (roll(b) < 0.7 ? ready[0] : ready[Math.floor(roll(b) * ready.length)])?.id ?? null;
  }

  const move = escape ?? { x: mx, y: my };
  return {
    ...IDLE_INPUT,
    move,
    aim,
    attack: b.restT <= 0 && d <= (melee ? w.reach + 0.5 : w.reach),
    dodge: !!escape && h.stamina >= RULES.rollStamina && h.rollCd <= t,
    cast,
  };
}

/* ───────────────────────── a luta ───────────────────────── */

export type DuelSide = 'a' | 'b';
export type DuelState = {
  /** a = jogador; b = sombra. */
  a: ArenaState;
  b: ArenaState;
  brain: Brain;
  /** Fim da rodada. 'draw' = os dois caíram juntos: a rodada não conta. */
  over: null | { winner: DuelSide | 'draw'; by: 'ko' | 'time' };
  /** Dano contínuo ainda não mostrado em número, por quem apanha. */
  bleed: Record<DuelSide, { acc: number; at: number }>;
  /** Até quando cada um está livre de novo atordoamento. */
  guard: Record<DuelSide, number>;
};

/** Vida "infinita" do alvo durante o passo: o que faltar no fim é o dano que ele levou. */
const FULL = 1e7;

function fighter(c: Character, seed: number, x: number): ArenaState {
  const s = createArena({
    character: c, level: DUEL.level, seed, practice: true, items: { pocao_vida: 0, pocao_mana: 0, elixir: 0 },
    monster: { questId: '', title: '', difficulty: 'EASY', archetype: ARCHETYPES.esquecido, maxHp: 1, damage: 0 },
  });
  s.mode = 'duel';
  s.scenery = placeScenery('arena', ARENA.w, ARENA.h);
  const h = s.hero;
  h.maxHp = Math.round(h.maxHp * DUEL.hpMult);
  h.hp = h.maxHp;
  h.x = x;
  h.aim = { x: x < ARENA.w / 2 ? 1 : -1, y: 0 };
  h.dir = x < ARENA.w / 2 ? 'right' : 'left';
  const target = s.enemies[0]!;
  Object.assign(target, { id: 'rival', rival: true, remote: true, shared: true, r: RULES.heroRadius, aggro: true } satisfies Partial<EnemyState>);
  return s;
}

export function createDuel(opts: { me: Character; foe: Character; tier: DuelTier; seed?: number }): DuelState {
  const seed = opts.seed ?? 1;
  const d: DuelState = {
    a: fighter(opts.me, seed, ARENA.w * 0.25),
    b: fighter(opts.foe, seed ^ 0x5bd1e995, ARENA.w * 0.75),
    brain: newBrain(opts.tier, seed ^ 0x2545f491),
    over: null,
    bleed: { a: { acc: 0, at: 0 }, b: { acc: 0, at: 0 } },
    guard: { a: 0, b: 0 },
  };
  mirror(d.a, d.b);
  mirror(d.b, d.a);
  return d;
}

/** O alvo de um lado passa a ser o retrato do herói do outro (posição e vida, para o desenho e o placar). */
function mirror(s: ArenaState, other: ArenaState) {
  const e = s.enemies[0]!;
  e.x = other.hero.x;
  e.y = other.hero.y;
  e.maxHp = other.hero.maxHp;
  e.hp = other.hero.hp;
}

/** Passo de um lado, com a cura do duelo valendo menos. Durante o próprio passo a vida só sobe. */
function stepSide(s: ArenaState, input: ArenaInput, dt: number): ArenaEvent[] {
  const e = s.enemies[0]!;
  e.hp = FULL;
  e.stunUntil = 0;
  e.slowUntil = 0;
  e.slowMult = 1;
  e.kb = { x: 0, y: 0 };
  const hp = s.hero.hp;
  const evs = [...step(s, input, dt)];
  s.hero.hp = Math.min(s.hero.maxHp, hp + (s.hero.hp - hp) * DUEL.healMult);
  s.events = [];
  return evs.map((ev) => (ev.t === 'heal' ? { ...ev, amount: Math.round(ev.amount * DUEL.healMult) } : ev));
}

/** Dano que não é golpe (veneno, área no chão): gasta o escudo e depois a vida, sem folga e sem cambalear. */
function bleedHero(s: ArenaState, amount: number) {
  const h = s.hero;
  const armor = h.buffs.filter((x) => x.until > s.t && x.armor).reduce((m, x) => Math.max(m, x.armor!), 0);
  let a = amount * (1 - armor) * (1 - h.damageReduction);
  if (h.shield > 0 && h.shieldUntil > s.t) {
    const used = Math.min(h.shield, a);
    h.shield -= used;
    a -= used;
  }
  h.hp = Math.max(0, h.hp - a);
  return a;
}

/**
 * Leva para o herói de `to` tudo o que `from` fez com o alvo neste passo. Devolve o que quem bateu vê
 * (número do dano de verdade, já descontado armadura e escudo) e o que aconteceu com quem apanhou.
 */
function deliver(d: DuelState, side: DuelSide, from: ArenaState, to: ArenaState, evs: ArenaEvent[], moved: Vec, was: { mark: number; dots: number }) {
  const e = from.enemies[0]!;
  const h = to.hero;
  const seen: ArenaEvent[] = [];
  const mult = CLASS_DUEL_DAMAGE[from.hero.classId];
  const dodging = rollInvuln(to);
  let direct = 0;
  for (const ev of evs) {
    if (ev.t !== 'hit' || ev.target !== 'enemy' || ev.dot) continue;
    direct += ev.amount;
    damageHero(to, ev.amount * mult, { x: from.hero.x, y: from.hero.y }, to.enemies[0]);
  }
  // O que `to` sentiu, contado para quem bateu
  let reflected = 0;
  for (const ev of to.events) {
    if (ev.t === 'hit' && ev.target === 'hero') {
      const src = evs.find((x) => x.t === 'hit' && x.target === 'enemy' && !x.dot) as Extract<ArenaEvent, { t: 'hit' }> | undefined;
      if (ev.amount > 0 || ev.absorbed) seen.push({ ...ev, target: 'enemy', crit: !!src?.crit });
    } else if (ev.t === 'hit') reflected += ev.amount;
  }
  // Escudo que devolve: o motor descontou do alvo de `to`; aqui o dano vai para quem bateu
  if (reflected > 0) {
    to.enemies[0]!.hp += reflected;
    bleedHero(from, reflected);
  }
  if (dodging) {
    // Rolou por dentro do golpe: nada pega, nem o efeito
    e.markUntil = was.mark;
    e.dots.length = Math.min(e.dots.length, was.dots);
  } else {
    if (e.stunUntil > to.t && d.guard[side] <= to.t) {
      h.stunUntil = e.stunUntil;
      d.guard[side] = e.stunUntil + DUEL.stunGuard;
    }
    if (e.slowUntil > to.t) {
      h.slowMult = h.slowUntil > to.t ? Math.min(h.slowMult, e.slowMult) : e.slowMult;
      h.slowUntil = Math.max(h.slowUntil, e.slowUntil);
    }
    if (Math.hypot(e.kb.x, e.kb.y) > 0.05) h.kb = { ...e.kb };
    // Puxão do vórtice
    if (Math.abs(moved.x) + Math.abs(moved.y) > 1e-4) {
      h.x = clamp(h.x + moved.x, 0.4, to.w - 0.4);
      h.y = clamp(h.y + moved.y, 0.4, to.h - 0.4);
    }
    const slowDamage = Math.max(0, FULL - e.hp - direct);
    if (slowDamage > 0) {
      const b = d.bleed[side];
      b.acc += bleedHero(to, slowDamage * mult);
      if (b.acc >= 1 && to.t >= b.at) {
        const amount = Math.floor(b.acc);
        b.acc -= amount;
        b.at = to.t + 0.4;
        seen.push({ t: 'hit', x: h.x, y: h.y - 0.4, amount, target: 'enemy', dot: true });
        to.events.push({ t: 'hit', x: h.x, y: h.y - 0.6, amount, target: 'hero', dot: true });
      }
    }
  }
  e.hp = FULL;
  return seen;
}

const isOwnHit = (ev: ArenaEvent) => ev.t === 'hit' && ev.target === 'enemy';

/**
 * Avança o duelo. `mine` são os eventos do lado do jogador (o que ele fez e o que sentiu); `foe`, os da sombra,
 * para desenhar os golpes e poderes dela.
 */
export function stepDuel(d: DuelState, input: ArenaInput, dt: number, foeInput?: ArenaInput): { mine: ArenaEvent[]; foe: ArenaEvent[] } {
  if (d.over) return { mine: [], foe: [] };
  const { a, b } = d;
  const bi = foeInput ?? think(b, a, d.brain, dt);
  mirror(a, b);
  mirror(b, a);
  const at = (s: ArenaState) => ({ x: s.enemies[0]!.x, y: s.enemies[0]!.y, mark: s.enemies[0]!.markUntil, dots: s.enemies[0]!.dots.length });
  const pa = at(a);
  const pb = at(b);
  const evA = stepSide(a, { ...input, item: null }, dt);
  const evB = stepSide(b, { ...bi, item: null }, dt);
  const ea = a.enemies[0]!;
  const eb = b.enemies[0]!;
  // O empurrão já anda um passo dentro do motor; só o puxão das áreas é que precisa ser levado à mão.
  const pull = (e: EnemyState, p: Vec) => (Math.hypot(e.kb.x, e.kb.y) > 0.05 ? { x: 0, y: 0 } : { x: e.x - p.x, y: e.y - p.y });
  const seenByA = deliver(d, 'b', a, b, evA, pull(ea, pa), pa);
  const feltB = b.events;
  b.events = [];
  a.events = [];
  const seenByB = deliver(d, 'a', b, a, evB, pull(eb, pb), pb);
  const feltA = a.events;
  a.events = [];
  b.events = [];
  void seenByB;
  mirror(a, b);
  mirror(b, a);

  const mine = [...evA.filter((ev) => !isOwnHit(ev)), ...seenByA, ...feltA.filter((ev) => !isOwnHit(ev))];
  // Da sombra ficam os gestos e os efeitos; pausa de impacto, avisos e números são de quem joga.
  const foe = [...evB, ...feltB].filter((ev) => !['hit', 'hitstop', 'warn', 'tired', 'mana'].includes(ev.t));

  const ko = a.hero.hp <= 0 || b.hero.hp <= 0;
  if (ko || a.t >= DUEL.roundTime) {
    const la = a.hero.hp / a.hero.maxHp;
    const lb = b.hero.hp / b.hero.maxHp;
    d.over = { winner: Math.abs(la - lb) < 1e-9 ? 'draw' : la > lb ? 'a' : 'b', by: ko ? 'ko' : 'time' };
    a.phase = d.over.winner === 'a' ? 'won' : 'lost';
    b.phase = d.over.winner === 'b' ? 'won' : 'lost';
    if (ko && d.over.winner !== 'b') mine.push({ t: 'death', x: b.hero.x, y: b.hero.y, boss: true });
    mine.push({ t: 'hitstop', secs: 0.7, scale: 0.25 }, { t: 'end', result: a.phase });
  }
  return { mine, foe };
}

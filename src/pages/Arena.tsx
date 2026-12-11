import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { snapshot, withLerp, type Snapshot } from '../game/interp';
import PxIcon, { type PxIconName } from '../components/PxIcon';
import { addGhosts, applyRaidHp, raidKillReward, applyRemoteAttack, applyRemoteMobs, heroShotsSince, canCast, canRoll, createArena, createHunt, mergeExtra, nearestEnemy, raidMobsOf, RULES, step, type ArenaEvent, type ArenaInput, type ArenaState } from '../domain/arena';
import { sound } from '../game/audio';
import { IS_TOUCH } from '../game/pointerMode';
import { knob, prendeDedo, STICK, stickVector } from '../game/stick';
import { acionar } from '../components/acionar';
import { CREATURE_VOICE, creatureOfEnemy } from '../game/lpcMonsters';
import SoundToggle from '../components/SoundToggle';
import { gearExtra } from '../domain/gear';
import { CLASSES } from '../domain/classes';
import { CLASS_LOOK, type Appearance } from '../domain/appearance';
import { lookOf } from '../store/lookOf';
import { BOSS_GOLD, ITEM_LIST, ITEMS, lootInfo, REPEAT_GOLD, type ItemId, type Loot } from '../domain/items';
import { DROPS } from '../domain/drops';
import { MATERIAL_LIST } from '../domain/materials';
import { monsterFromQuest } from '../domain/monsters';
import { HUNT_RULES } from '../domain/skills';
import { ATTR_HUNT_RULES } from '../domain/attributes';
import { ticketState, ticketXpValue, weakenedHpMult } from '../domain/tickets';
import { isUnlocked, powerById, powersOf, type Power } from '../domain/powers';
import type { Character, Quest, WeaponId } from '../domain/types';
import PowerIcon from '../components/PowerIcon';
import WeaponIcon from '../components/WeaponIcon';
import ItemIcon from '../components/ItemIcon';
import MonsterFace from '../components/MonsterFace';
import Ribbon from '../components/Ribbon';
import { RARITY_COLOR, RARITY_LABEL, equippedWeapon, weaponStats } from '../domain/weapons';
import { CURSOR_ARENA, CURSOR_ARENA_GOLPE, GOLPE_MS } from '../game/cursors';
import { ArenaRenderer } from '../game/arenaRenderer';
import { BattleVfx } from '../game/battleVfx';
import { allExams, useGame, walletOf } from '../store/gameStore';
import { insigniaBonus } from '../domain/quiz';
import { onRaidEvent, raidActions, useLive, type RaidInfo } from '../server/live';
import { saveInterrupted } from '../server/interrupted';

export type ArenaResult = 'WON' | 'LOST' | 'FLED';

const DT = 1 / 60;
const DIFFICULTY_LABEL: Record<Quest['difficulty'], string> = { EASY: 'Fraco', MEDIUM: 'Comum', HARD: 'Perigoso', BOSS: 'Chefe' };
/** Aparelho só de toque: a regra mora em `game/pointerMode.ts` (tela sensível ao toque com mouse não conta). */
const TOUCH = IS_TOUCH;
/**
 * Tamanho dos espaços da coluna da direita (poções, pausa, som).
 *
 * No toque eles ficam em 44 px também na tela deitada. Com os 48 px do `sm:` a coluna media 5 espaços mais as
 * folgas, 292 px, e encostava no botão de ataque num celular de 812×375 — medido no navegador, não chutado.
 * Em 44 px a coluna fecha em 252 px e sobram 17 px de folga.
 */
const COLUNA_SLOT = IS_TOUCH ? 'h-11 w-11' : 'h-11 w-11 sm:h-12 sm:w-12';
const today = () => new Date().toISOString().slice(0, 10);

type Hud = {
  hp: number; maxHp: number; mana: number; maxMana: number; shield: number; stamina: number; maxStamina: number; tiredAt: number;
  cds: Record<string, number>; items: Record<ItemId, number>; gold: number;
  bossHp: number; bossMax: number; t: number;
  hunt?: { earned: number; capLeft: number; progress: number; attr: number; attrCapLeft: number; attrProgress: number; kills: number; elites: number; tickets: number };
};

/** Quando o jogador tentou esquivar sem vigor (a barra pisca). */
const tiredAt = { t: -9 };

const hudOf = (s: ArenaState): Hud => {
  const boss = s.enemies.find((e) => e.kind === 'boss');
  const cds: Record<string, number> = {};
  for (const id of s.hero.powerIds) cds[id] = Math.max(0, (s.hero.cooldowns[id] ?? 0) - s.t);
  return {
    hp: Math.ceil(s.hero.hp), maxHp: s.hero.maxHp, mana: Math.floor(s.hero.mana), maxMana: s.hero.maxMana,
    stamina: Math.floor(s.hero.stamina), maxStamina: s.hero.maxStamina, tiredAt: tiredAt.t,
    shield: s.hero.shieldUntil > s.t ? Math.round(s.hero.shield) : 0, cds, items: { ...s.hero.items }, gold: s.loot.gold,
    bossHp: boss ? Math.ceil(boss.hp) : 0, bossMax: boss?.maxHp ?? 1, t: s.t,
    hunt: s.hunt ? { earned: s.hunt.earned, capLeft: s.hunt.capLeft, progress: s.hunt.progress, attr: s.hunt.attrEarned, attrCapLeft: s.hunt.attrCapLeft, attrProgress: s.hunt.attrProgress, kills: s.hunt.kills.common, elites: s.hunt.kills.elite, tickets: s.hunt.kills.ticket } : undefined,
  };
};

/** Id usado nas batalhas do Campo dos Chamados (para contar derrotas e enfraquecer os monstros). */
export const FIELD_BATTLE_ID = 'campo:chamados';

/* ───────── Raid: o que cada um faz aparece para os outros (T102) ───────── */

const FX_TYPES = new Set(['attack', 'cast', 'nova', 'cone', 'strike', 'dash', 'heal', 'shield', 'roll', 'hit']);
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Evento meu que vale mostrar aos aliados (só visual; dano e golpe de monstro não vão). */
function shareFx(e: ArenaEvent, s: ArenaState): object | null {
  const near = (x: number, y: number) => Math.hypot(x - s.hero.x, y - s.hero.y) < 2;
  const round = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? r2(v) : v]));
  switch (e.t) {
    case 'attack': return round({ ...e, dir: { x: r2(e.dir.x), y: r2(e.dir.y) } });
    case 'cast': case 'roll': return round({ ...e, ...('dir' in e ? { dir: { x: r2(e.dir.x), y: r2(e.dir.y) } } : {}) });
    case 'hit': return e.target === 'enemy' ? round({ t: 'hit', x: e.x, y: e.y, amount: e.amount, target: 'enemy', ...(e.crit ? { crit: true } : {}), ...(e.dot ? { dot: true } : {}) }) : null;
    case 'nova': case 'strike': return e.src && !e.src.startsWith('monstro') ? round({ ...e }) : null;
    case 'cone': return e.src && !e.src.startsWith('monstro') ? round({ ...e, dir: { x: r2(e.dir.x), y: r2(e.dir.y) } }) : null;
    case 'dash': case 'heal': case 'shield': return near(e.x, e.y) ? round({ ...e }) : null;
    default: return null;
  }
}

/** Evento vindo de um aliado (pela rede): só os tipos conhecidos e com números de verdade. */
function safeFx(o: Record<string, unknown>): ArenaEvent | null {
  if (!o || typeof o.t !== 'string' || !FX_TYPES.has(o.t)) return null;
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'number' && !Number.isFinite(v)) return null;
    if (typeof v === 'string' && v.length > 40) return null;
    if (k === 'dir' && (typeof v !== 'object' || v === null || !Number.isFinite((v as { x: number }).x) || !Number.isFinite((v as { y: number }).y))) return null;
  }
  if (!Number.isFinite(o.x) || !Number.isFinite(o.y)) return null;
  if (o.t === 'hit') return { t: 'hit', x: o.x as number, y: o.y as number, amount: Math.max(0, Math.min(99999, Number(o.amount) || 0)), target: 'enemy', crit: !!o.crit, dot: !!o.dot };
  return o as unknown as ArenaEvent;
}

export default function ArenaScreen({ quest, tickets = [], field = false, raid = null, character, level, practice, onExit }: {
  /** Monstro de um chamado (Torre) ou null para o mapa de caça. */
  quest: Quest | null;
  /** Caça: chamados abertos da pessoa, que viram elites no mapa. */
  tickets?: Quest[];
  /** Campo dos Chamados: `tickets` são os chamados fechados da pessoa; cada abate dá o XP da pontuação. */
  field?: boolean;
  /** Raid em grupo (T93): os monstros são chamados de quem chamou; a vida vem do servidor. */
  raid?: RaidInfo | null;
  character: Character; level: number; practice: boolean; onExit: (result: ArenaResult) => void;
}) {
  const wallets = useGame((s) => s.wallets);
  const wallet = useMemo(() => walletOf(wallets, character.id), [wallets, character.id]);
  const settleLoot = useGame((s) => s.settleLoot);
  const recordBattle = useGame((s) => s.recordBattle);
  const claimDailyReward = useGame((s) => s.claimDailyReward);

  const hunting = quest === null;
  const ledger = useGame((s) => s.ledger);
  const battles = useGame((s) => s.battles);
  const claimTicketXp = useGame((s) => s.claimTicketXp);
  // Estado do chamado no início da luta: pronto (fechado, vale XP), coletado ou aberto (treino).
  const [ticket] = useState(() => (quest ? ticketState(quest, ledger, character.id) : null));
  const defeats = useMemo(
    () => (quest ? battles.filter((b) => b.questId === quest.id && b.characterId === character.id && b.result === 'LOST' && !b.practice).length : 0),
    [battles, quest, character.id],
  );
  const hpMult = ticket === 'pronto' ? weakenedHpMult(defeats) : 1;
  const monster = useMemo(() => (quest ? monsterFromQuest(quest, hpMult) : null), [quest, hpMult]);
  const xpValue = quest ? ticketXpValue(quest) : 0;
  const addHuntPoints = useGame((s) => s.addHuntPoints);
  const rewardDays = useGame((s) => s.rewardDays);
  const cls = CLASSES[character.classId];
  const armory = useGame((s) => s.armory[character.id]);
  const progress = useGame((s) => s.progress[character.id]);
  const examAttempts = useGame((s) => s.examAttempts);
  const customExams = useGame((s) => s.customExams);
  const equippedGear = useGame((s) => s.gear?.[character.id]?.equipped);
  // Insígnias + equipamentos (elmo, armadura, amuleto, anel) somam no herói.
  const extra = useMemo(
    () => mergeExtra(insigniaBonus(examAttempts, allExams(customExams), character.id), gearExtra(equippedGear ?? {})),
    [examAttempts, customExams, character.id, equippedGear],
  );
  const weaponId = equippedWeapon(character.classId, character.weapon);
  const weapon = weaponStats(character.classId, weaponId, armory?.rarity[weaponId] ?? 'comum');
  const equippedGearLook = useGame((s) => s.gear?.[character.id]?.equipped);
  // Os equipamentos vestidos aparecem no herói (camadas LPC por cima da roupa).
  const appearance = useMemo(() => ({ ...(character.appearance ?? CLASS_LOOK[character.classId]), gear: equippedGearLook ?? {} }), [character.appearance, character.classId, equippedGearLook]);
  const powers = useMemo(() => powersOf(character.classId), [character.classId]);

  const [round, setRound] = useState(0);
  const [golpe, setGolpe] = useState(false);
  const stateRef = useRef<ArenaState | null>(null);
  const [hud, setHud] = useState<Hud | null>(null);
  const [warn, setWarn] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ text: string; color: string } | null>(null);
  const [paused, setPaused] = useState(false);
  // Som de fundo da arena (masmorra e tochas); ao sair volta o da vila.
  useEffect(() => {
    sound.ambient('arena');
    return () => sound.ambient('vila');
  }, []);
  const [result, setResult] = useState<{ res: ArenaResult; loot: Loot; daily: 'first' | 'repeat' | 'none'; xp?: number; lost?: boolean; hunt?: { earned: number; attr?: number; kills: number; elites: number; tickets: number; total?: number }; raid?: { kills: number; damage: number; share: number } } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fxRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const keys = useRef(new Set<string>());
  const mouse = useRef<{ x: number; y: number; down: boolean } | null>(null);
  const joy = useRef<{ id: number; ox: number; oy: number; x: number; y: number } | null>(null);
  const touchAttack = useRef(false);
  const pending = useRef<{ cast: string | null; item: ItemId | null; dodge: boolean }>({ cast: null, item: null, dodge: false });
  /** Pausa de impacto / câmera lenta: escala do tempo até `until` (ms do relógio). */
  const timeScale = useRef({ scale: 1, until: 0 });
  /** Tremor de tela por "trauma": soma, máximo 1, decai. */
  const trauma = useRef(0);
  const pausedRef = useRef(false);
  const ended = useRef(false);
  // Raid em grupo (T93)
  const raidXp = useRef(0);
  const raidOpen = useRef(false);
  const raidPosT = useRef(0);
  const raidMobsT = useRef(0);
  /** Quem comanda os monstros (o dono; se ele cair, o próximo do grupo). */
  const raidLeader = useRef<string | null>(null);
  /** O que o meu herói fez desde o último envio (os aliados veem golpes, magias e disparos). */
  const fxOut = useRef<{ fx: object[]; last: number; t: number }>({ fx: [], last: 0, t: 0 });
  const remoteFx = useRef<((evs: ArenaEvent[], s: ArenaState) => void) | null>(null);
  /** Raid: o que o grupo fez e o que eu fiz (para a tela de resultado e a parte da recompensa). */
  const raidStats = useRef({ kills: 0, damage: 0, share: 0 });
  /** Última notícia da raid (para perceber conexão caída) e se a luta acabou por ficar sem conexão (T107). */
  const raidHeard = useRef({ at: 0, asked: 0, lost: false });
  const allies = useRef(new Map<string, { x: number; y: number; name: string; appearance?: Appearance; facing: 'up' | 'down' | 'left' | 'right'; moving: boolean; at: number; weapon?: WeaponId; act?: { kind: 'attack' | 'cast'; at: number; dir: 'up' | 'down' | 'left' | 'right' } }>());
  // Atualização do servidor (T96): perto do fim da contagem, a luta é encerrada e tudo o que foi ganho é guardado.
  const interrupted = useRef(false);
  const maintenanceAt = useLive((st) => st.maintenanceAt);
  const [joyView, setJoyView] = useState<{ ox: number; oy: number; x: number; y: number } | null>(null);

  pausedRef.current = paused || !!result;

  const finish = useCallback(
    (s: ArenaState, res: ArenaResult) => {
      if (ended.current) return;
      ended.current = true;
      let loot: Loot = { gold: s.loot.gold, items: { ...s.loot.items } };
      let daily: 'first' | 'repeat' | 'none' = 'none';
      if (s.hunt) {
        // Caça: pontos de habilidade (já limitados pelo motor), recompensa diária dos chamados e saque.
        const day = today();
        addHuntPoints(character.id, s.hunt.earned, s.hunt.progress, day, s.hunt.attrEarned, s.hunt.attrProgress);
        let xp = 0;
        if (raid) {
          // Raid: o XP dos chamados é dado pelo servidor (só ao dono), ao derrotar cada monstro.
          xp = raidXp.current;
          if (raidOpen.current) { raidOpen.current = false; raidActions.leave(); }
        } else if (s.hunt.field) {
          // Campo dos Chamados: o XP de cada chamado derrotado vale mesmo se o herói cair depois.
          for (const qid of s.hunt.ticketKills) xp += claimTicketXp(character.id, qid);
          if (res !== 'FLED') recordBattle({ characterId: character.id, questId: FIELD_BATTLE_ID, result: res, turns: Math.round(s.t), practice: false });
        } else {
          for (const qid of s.hunt.ticketKills) claimDailyReward(character.id, `hunt:${qid}`, day);
        }
        settleLoot(character.id, loot, s.used);
        const hu = s.hunt;
        if (interrupted.current) saveInterrupted({
          where: raid ? 'raid' : hu.field ? 'Campo dos Chamados' : 'caça', gold: loot.gold, items: loot.items,
          skillPoints: hu.earned, xp, kills: hu.kills.common + hu.kills.elite + hu.kills.ticket,
        });
        window.setTimeout(() => setResult({ res, loot, daily, xp, hunt: { earned: hu.earned, attr: hu.attrEarned, kills: hu.kills.common, elites: hu.kills.elite, tickets: hu.kills.ticket, total: hu.field?.total }, ...(raid ? { raid: { ...raidStats.current }, lost: raidHeard.current.lost } : {}) }), res === 'FLED' ? 0 : 900);
        return;
      }
      let xp = 0;
      if (!practice && quest && res === 'WON' && ticket === 'pronto') xp = claimTicketXp(character.id, quest.id);
      if (!practice && quest) {
        if (res === 'WON') {
          if (claimDailyReward(character.id, quest.id, today())) {
            daily = 'first';
            const diff = monster?.difficulty ?? quest.difficulty;
            const items: Loot['items'] = { ...loot.items, pocao_vida: (loot.items.pocao_vida ?? 0) + 1 };
            if (Math.random() < DROPS.questElixir[diff]) items.elixir = (items.elixir ?? 0) + 1;
            if (Math.random() < DROPS.questMaterial[diff]) {
              const mat = MATERIAL_LIST[Math.floor(Math.random() * MATERIAL_LIST.length)]!.id;
              items[mat] = (items[mat] ?? 0) + 1;
            }
            loot = { gold: loot.gold + BOSS_GOLD[diff], items };
          } else {
            daily = 'repeat';
            loot = { ...loot, gold: loot.gold + REPEAT_GOLD };
          }
        }
        // As poções pegas no chão já foram para a mão do herói; settleLoot soma o saque e desconta o que foi usado.
        settleLoot(character.id, loot, s.used);
      }
      if (quest) recordBattle({ characterId: character.id, questId: quest.id, result: res, turns: Math.round(s.t), practice });
      if (interrupted.current && !practice) saveInterrupted({ where: 'Torre do Arauto', gold: loot.gold, items: loot.items, skillPoints: 0, xp, kills: 0 });
      if (res === 'FLED') onExit('FLED');
      else window.setTimeout(() => setResult({ res, loot, daily, xp }), 900);
    },
    [practice, claimDailyReward, character.id, quest, settleLoot, recordBattle, onExit, addHuntPoints, ticket, claimTicketXp, monster?.difficulty, raid],
  );

  // Atualização chegando: 2 s antes do fim da contagem, encerra a luta contabilizando tudo (fica no servidor).
  useEffect(() => {
    if (!maintenanceAt) return;
    const t = window.setTimeout(() => {
      const st = stateRef.current;
      if (st && st.phase === 'fight' && !ended.current) {
        interrupted.current = true;
        finish(st, 'FLED');
      }
    }, Math.max(0, maintenanceAt - Date.now() - 2000));
    return () => window.clearTimeout(t);
  }, [maintenanceAt, finish]);

  // Laço do jogo
  /** Chamados ainda prontos (relido a cada rodada, para não repetir os já coletados). */
  /** Monstros da raid: os chamados de quem chamou, com o XP e a força da pontuação. */
  const raidTickets = (r: RaidInfo) => ({
    field: true,
    scene: 'raid' as const,
    tickets: r.monsters.filter((m) => !m.dead).map((m) => ({
      ...monsterFromQuest({ id: m.questId, title: m.title, region: m.region, difficulty: m.difficulty, points: m.points }),
      xp: m.xp,
    })),
    rewardable: [] as string[],
  });

  const fieldTickets = () => {
    const st = useGame.getState();
    const ready = tickets.filter((t) => ticketState(st.quests.find((q) => q.id === t.id) ?? t, st.ledger, character.id) === 'pronto');
    const fieldDefeats = st.battles.filter((b) => b.questId === FIELD_BATTLE_ID && b.characterId === character.id && b.result === 'LOST').length;
    const mult = weakenedHpMult(fieldDefeats);
    return { field: true, tickets: ready.map((t) => ({ ...monsterFromQuest(t, mult), xp: ticketXpValue(t) })), rewardable: [] as string[] };
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const fxCanvas = fxRef.current;
    if (!canvas || !fxCanvas) return;
    ended.current = false;
    raidStats.current = { kills: 0, damage: 0, share: 0 };
    raidHeard.current = { at: performance.now(), asked: 0, lost: false };
    raidLeader.current = raid ? raid.leader ?? raid.host : null;
    fxOut.current = { fx: [], last: 0, t: 0 };
    setResult(null);
    const common = { character, level, items: practice ? { pocao_vida: 5, pocao_mana: 5, elixir: 1 } : wallet.items, seed: (Date.now() ^ (round * 7919)) >>> 0, practice, weaponRarity: armory?.rarity, allocated: progress?.allocated, attrV2: !!progress?.attrV2 || !progress, skillLevels: progress?.skillLevels, extra };
    const day = today();
    const huntToday = progress?.huntDay.date === day ? progress.huntDay.points : 0;
    const s = monster
      ? createArena({ ...common, monster })
      : createHunt({
          ...common,
          capLeft: HUNT_RULES.dailyCap - huntToday,
          progress: progress?.skillProgress ?? 0,
          attrCapLeft: ATTR_HUNT_RULES.dailyCap - (progress?.attrDay?.date === day ? progress.attrDay.points : 0),
          attrProgress: progress?.attrProgress ?? 0,
          ...(raid ? raidTickets(raid) : field ? fieldTickets() : {
            tickets: tickets.map((t) => monsterFromQuest(t)),
            rewardable: tickets.filter((t) => rewardDays[`${character.id}:hunt:${t.id}`] !== day).map((t) => t.id),
          }),
        });
    stateRef.current = s;
    if (raid) {
      // Vida dos monstros da raid = a do servidor (já somando o dano de quem bateu antes).
      for (const e of s.enemies) {
        const m = e.questId ? raid.monsters.find((x) => x.questId === e.questId) : undefined;
        if (m) { e.maxHp = m.maxHp; e.hp = m.dead ? 0 : m.hp; e.shared = true; }
      }
      raidOpen.current = true;
    }
    const offRaid = raid ? onRaidEvent((ev) => {
      raidHeard.current.at = performance.now();
      if (ev.t === 'raidMissing') {
        // A conexão caiu e a raid seguiu sem mim (ou acabou): encerra aqui; o XP do que o grupo derrubou já foi gravado.
        raidHeard.current.lost = true;
        raidOpen.current = false;
        if (s.phase === 'fight') finish(s, 'FLED');
        return;
      }
      if (ev.t === 'raidResume') {
        // Voltou a conexão: vida atual dos monstros e quem comanda agora.
        raidLeader.current = ev.raid.leader ?? ev.raid.host;
        for (const m of ev.raid.monsters) {
          const e = s.enemies.find((x) => x.questId === m.questId);
          if (!e) continue;
          if (m.dead) { if (e.hp > 0) { e.hp = 0; raidStats.current.kills += 1; } }
          else applyRaidHp(e, m.hp);
          e.remote = raidLeader.current !== character.id;
        }
        return;
      }
      if (ev.t === 'raidPos') {
        const c = useGame.getState().characters.find((x) => x.id === ev.id);
        const prev = allies.current.get(ev.id);
        const dx = prev ? ev.x - prev.x : 0;
        const dy = prev ? ev.y - prev.y : 0;
        const facing = Math.abs(dx) + Math.abs(dy) < 0.05 ? prev?.facing ?? 'down' : Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
        allies.current.set(ev.id, { ...prev, x: ev.x, y: ev.y, name: c?.employeeDisplayName ?? 'Aliado', appearance: c ? lookOf(c) : undefined, weapon: c ? equippedWeapon(c.classId, c.weapon) : undefined, facing, moving: Math.abs(dx) + Math.abs(dy) >= 0.05, at: performance.now() });
        return;
      }
      if (ev.t === 'raidEnd') {
        raidOpen.current = false;
        if (ev.result !== 'won' && s.phase === 'fight') finish(s, 'FLED');
        return;
      }
      // O dono comanda os monstros: o aliado repete a posição e os golpes que ele manda.
      if (ev.t === 'raidMobs') { applyRemoteMobs(s, ev.mobs); return; }
      if (ev.t === 'raidAtk') { applyRemoteAttack(s, ev.id, ev.atk); return; }
      if (ev.t === 'raidLeader') {
        // Quem comandava caiu ou saiu: se agora sou eu, os monstros passam a ser comandados daqui.
        raidLeader.current = ev.id;
        if (ev.id === character.id) for (const e of s.enemies) if (e.questId) e.remote = false;
        return;
      }
      if (ev.t === 'raidFx') {
        // Golpes, magias e disparos do aliado: aparecem aqui (o dano dele já foi contado no servidor).
        addGhosts(s, ev.pr ?? [], ev.zn ?? []);
        const evs = (ev.fx ?? []).map(safeFx).filter((x): x is ArenaEvent => !!x);
        const a = allies.current.get(ev.id);
        const act = evs.find((x) => x.t === 'attack' || x.t === 'cast');
        if (a && act) {
          const d = act.t === 'attack' ? act.dir : { x: act.tx - act.x, y: act.ty - act.y };
          a.act = { kind: act.t === 'cast' ? 'cast' : 'attack', at: performance.now(), dir: Math.abs(d.x) > Math.abs(d.y) ? (d.x > 0 ? 'right' : 'left') : (d.y > 0 ? 'down' : 'up') };
        }
        remoteFx.current?.(evs, s);
        return;
      }
      const e = s.enemies.find((x) => x.questId === `grti:${ev.ticketId}`);
      if (ev.t === 'raidHp' && e && e.hp > 0) {
        applyRaidHp(e, ev.hp);                                          // só o raidKill derruba (o XP chega junto)
        if (ev.by !== character.id) {
          e.aggro = true;                                               // quem bateu primeiro acordou o monstro para todos
          e.hitFlash = 0.12;
        }
      }
      if (ev.t === 'raidKill') {
        if (ended.current) {
          // A luta já tinha acabado aqui (caiu ou saiu): o XP foi gravado mesmo assim; a tela final mostra.
          const mine = ev.shares?.[character.id] ?? 0;
          if (mine > 0) setResult((r) => (r ? { ...r, xp: (r.xp ?? 0) + mine, ...(r.raid ? { raid: { ...r.raid, kills: r.raid.kills + 1 } } : {}) } : r));
          return;
        }
        if (e && e.hp > 0) e.hp = 0;
        raidStats.current.kills += 1;
        // XP dividido pelo dano (T103): cada um recebe a sua parte (já gravada no servidor).
        raidXp.current += ev.shares ? ev.shares[character.id] ?? 0 : ev.owner === character.id ? ev.xp : 0;
        // Quem ajudou leva uma parte do ouro do chamado (e talvez um material). XP nunca: é do dono.
        if ((ev.dmg?.[character.id] ?? 0) > 0) raidKillReward(s, e?.x ?? s.hero.x, e?.y ?? s.hero.y);   // pontos de habilidade e de atributo (T105)
        if ((ev.dmg?.[character.id] ?? 0) > 0 && ev.difficulty) {
          const gold = Math.floor(DROPS.questGold[ev.difficulty] * 0.5);
          s.loot.gold += gold;
          raidStats.current.share += gold;
          if (Math.random() < DROPS.questMaterial[ev.difficulty] * 0.5) {
            const mat = MATERIAL_LIST[Math.floor(Math.random() * MATERIAL_LIST.length)]!.id;
            s.loot.items[mat] = (s.loot.items[mat] ?? 0) + 1;
          }
        }
      }
    }) : () => {};
    tiredAt.t = -9;                                                     // luta nova: o aviso de "sem vigor" da luta anterior não vale aqui
    if (import.meta.env.DEV || import.meta.env.VITE_MODO_TESTE === '1') (window as unknown as { __tiquestArena?: ArenaState }).__tiquestArena = s;
    setHud(hudOf(s));
    const renderer = new ArenaRenderer(canvas, appearance);
    const fx = new BattleVfx(fxCanvas, (p) => {
      trauma.current = Math.min(1, trauma.current + p / 16);
    });
    remoteFx.current = (evs, st) => showRemote(evs, st, renderer, fx);
    const onResize = () => {
      renderer.resize();
      fx.resize();
    };
    window.addEventListener('resize', onResize);

    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let hudT = 0;
    // Posições antes do último passo: o desenho fica entre elas e as atuais (movimento liso em telas de 120/144 Hz)
    let prev: Snapshot | null = null;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const frame = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!pausedRef.current && s.phase === 'fight') {
        const ts = now < timeScale.current.until ? timeScale.current.scale : 1;
        acc += frame * ts;
        while (acc >= DT) {
          acc -= DT;
          const inp = buildInput(renderer);
          prev = snapshot(s);
          const events = step(s, inp, DT);
          pending.current = { cast: null, item: null, dodge: false };
          if (events.length) handleEvents(events, s, renderer, fx);
          if (s.phase !== 'fight') break;
        }
        if (raid) {
          raidPosT.current += frame;
          if (raidPosT.current > 0.15) { raidPosT.current = 0; raidActions.pos(s.hero.x, s.hero.y); }
          // Aliado que parou de mandar posição (saiu ou caiu a conexão) some e deixa de ser alvo.
          const nowMs = performance.now();
          for (const [id, a] of allies.current) if (nowMs - a.at > 3000) allies.current.delete(id);
          const list = [...allies.current.values()];
          s.allies = list.map((a) => ({ x: a.x, y: a.y }));
          renderer.allies = list;
          // O dono manda a posição dos monstros dos chamados para os aliados.
          // Golpes, magias e disparos meus vão para os aliados verem (~10 vezes por segundo).
          fxOut.current.t += frame;
          if (fxOut.current.t > 0.1) {
            fxOut.current.t = 0;
            const g = heroShotsSince(s, fxOut.current.last);
            fxOut.current.last = g.last;
            let out = fxOut.current.fx;
            fxOut.current.fx = [];
            while (out.length && JSON.stringify(out).length > 9000) out = out.slice(0, Math.floor(out.length / 2));
            if (out.length || g.shots.length || g.zones.length) raidActions.fx(out, g.shots.slice(0, 12), g.zones.slice(0, 4));
          }
          // Sem notícia da raid há 8 s (quem comanda manda a posição dos monstros várias vezes por segundo):
          // pergunta ao servidor se ainda está nela; a resposta encerra a luta aqui se a raid seguiu sem mim.
          if (raidLeader.current !== character.id) {
            const now = performance.now();
            if (now - raidHeard.current.at > 8000 && now - raidHeard.current.asked > 5000) { raidHeard.current.asked = now; raidActions.sync(); }
          }
          if (raidLeader.current === character.id) {
            raidMobsT.current += frame;
            if (raidMobsT.current > 0.12) { raidMobsT.current = 0; raidActions.mobs(raidMobsOf(s)); }
          }
        }
        hudT += frame;
        if (hudT > 0.1) {
          hudT = 0;
          setHud(hudOf(s));
        }
      }
      withLerp(s, pausedRef.current || s.phase !== 'fight' ? null : prev, acc / DT, () => renderer.render(s, now));
      // Tremor: deslocamento = trauma² × ruído suave; só no desenho.
      trauma.current = Math.max(0, trauma.current - frame * 1.6);
      const t2 = trauma.current * trauma.current;
      const wrap = wrapRef.current;
      if (wrap) wrap.style.transform = t2 > 0.001 ? `translate(${Math.sin(now / 23) * 14 * t2}px, ${Math.cos(now / 29) * 10 * t2}px)` : '';
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      fx.destroy();
      offRaid();
    };
    // A arena é recriada só ao abrir ou em "lutar de novo".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round]);

  function buildInput(renderer: ArenaRenderer): ArenaInput {
    const k = keys.current;
    let mx = (k.has('d') || k.has('arrowright') ? 1 : 0) - (k.has('a') || k.has('arrowleft') ? 1 : 0);
    let my = (k.has('s') || k.has('arrowdown') ? 1 : 0) - (k.has('w') || k.has('arrowup') ? 1 : 0);
    const j = joy.current;
    if (j) {
      // Zona morta e raio vêm de `game/stick.ts`, o mesmo do direcional da vila: a força sai de 0 na borda da
      // zona morta e chega a 1 no raio, sem o pulo que fazia o herói arrancar (T146).
      const v = stickVector(j.x - j.ox, j.y - j.oy);
      if (v.force > 0) {
        mx = v.x;
        my = v.y;
      }
    }
    const m = mouse.current;
    const aim = !TOUCH && m ? renderer.toWorld(m.x, m.y) : null;
    return {
      move: { x: mx, y: my },
      aim,
      attack: !!(m?.down || k.has('j') || touchAttack.current),
      dodge: pending.current.dodge,
      cast: pending.current.cast,
      item: pending.current.item,
    };
  }

  /** Som de cada evento: golpe próprio de cada arma, voz de cada criatura, vidro, poção, moedas… */
  const lastVoice = useRef(new Map<string, number>());
  function playSound(e: ArenaEvent, s: ArenaState) {
    switch (e.t) {
      case 'attack': {
        const fin = e.step === 3;
        const w = e.weapon;
        if (w === 'espada_escudo') {
          sound.play('swing', { vol: 0.55, rate: fin ? 0.9 : 1.05 });
          if (e.hit) sound.play('blade', { vol: 0.7 });
        } else if (w === 'maca_escudo') {
          sound.play('swing', { vol: 0.45, rate: 0.85 });
          if (e.hit) sound.play('blunt', { vol: 0.8 });
        } else if (w === 'martelo') {
          sound.play('slam', { vol: fin ? 1 : 0.8, rate: fin ? 0.85 : 1 });
          if (e.hit) sound.play('blunt', { vol: 0.6, rate: 0.8 });
        } else if (w === 'lanca') {
          sound.play('swing', { vol: 0.5, rate: 1.35 });
          if (e.hit) sound.play('blade', { vol: 0.55, rate: 1.2 });
        } else if (w === 'besta') sound.play('crossbow', { vol: 0.7 });
        else if (w === 'arco_longo') sound.play('bow', { vol: 0.8 });
        else if (w === 'frascos') sound.play('swing', { vol: 0.35, rate: 1.5 });
        else sound.play('magic', { vol: 0.35, rate: w === 'livro' ? 1.25 : 1 });
        break;
      }
      case 'explode':
        if (e.kind === 'frasco' || e.kind === 'frasco_volatil') {
          sound.play('glass', { vol: 0.8 });
          sound.play('splash', { vol: 0.6, delay: 0.03 });
        } else sound.play('explosion', { vol: 0.5 });
        break;
      case 'hit':
        if (e.target === 'hero' && e.amount > 0) sound.play('hurt', { vol: 0.7 });
        else if (e.target === 'enemy' && !e.dot) {
          // Voz do monstro atingido (no máximo a cada 0,7 s por monstro)
          const foe = nearestEnemy(s, { x: e.x, y: e.y }, 2);
          if (!foe) break;
          const last = lastVoice.current.get(foe.id) ?? -9;
          if (s.t - last < 0.7) break;
          lastVoice.current.set(foe.id, s.t);
          sound.play(CREATURE_VOICE[creatureOfEnemy(foe)], { vol: foe.kind === 'boss' ? 0.6 : 0.35, rate: foe.kind === 'boss' ? 0.85 : 1.1 });
        }
        break;
      case 'telegraph':
        if (e.critical) sound.play('roar', { vol: 0.8 });
        break;
      case 'death':
        sound.play('die', { vol: e.boss ? 0.9 : 0.45, rate: e.boss ? 0.8 : 1.1 });
        break;
      case 'roll':
        sound.play('dodge', { vol: 0.5 });
        break;
      case 'tired':
        tiredAt.t = s.t;
        sound.play('hurt', { vol: 0.25, rate: 1.6 });
        break;
      case 'perfect':
        sound.play('bell', { vol: 0.6, rate: 1.3 });
        break;
      case 'cast':
        sound.play('magic', { vol: 0.6 });
        break;
      case 'shield':
        sound.play(e.src === 'firewall' ? 'fire' : e.src === 'bastiao' ? 'slam' : 'bell', { vol: 0.55, rate: e.src === 'bastiao' ? 0.8 : 1.4 });
        sound.play('magic', { vol: 0.4, rate: 0.8 });
        break;
      case 'shieldHit':
        if (e.broken) sound.play('glass', { vol: 0.8, rate: 0.9 });
        else sound.play('blade', { vol: 0.35, rate: 1.6 });
        break;
      case 'eruption':
        // Ossos estalando, pedra quebrando, gelo, pregos: o som do material
        if (!e.boss || e.pattern === 'bite') break;
        if (e.arch === 'api503' || e.arch === 'inventario') sound.play('slam', { vol: 0.8, rate: 0.8 });
        else if (e.arch === 'latencia') sound.play('glass', { vol: 0.6, rate: 0.7 });
        else if (e.arch === 'impressora' || e.arch === 'esquecido') sound.play('blunt', { vol: 0.7, rate: 1.4 });
        else sound.play('magic', { vol: 0.5, rate: 0.7 });
        break;
      case 'nova':
        if (e.src === 'merge' || e.src === 'bastiao' || e.src === 'giro_lanca') sound.play('slam', { vol: 0.7 });
        else if (e.src === 'sobrecarga' || e.src === 'quarentena') sound.play('magic', { vol: 0.6, rate: 1.5 });
        break;
      case 'strike':
        if (e.src === 'tempestade_nuvem' || e.src === 'grande_automacao') sound.play('magic', { vol: 0.35, rate: 1.7 });
        else if (e.src === 'transmutacao') sound.play('glass', { vol: 0.4 });
        break;
      case 'summon':
        sound.play('summon', { vol: 0.7 });
        sound.play(e.kind === 'golem' ? 'giant' : e.kind === 'espirito' ? 'wolf' : 'crossbow', { vol: 0.6, delay: 0.15 });
        break;
      case 'spawn':
        sound.play('beast', { vol: 0.25, rate: 1.3 });
        break;
      case 'pickup':
        sound.play(e.kind === 'gold' ? 'coin' : 'uncork', { vol: 0.5 });
        break;
      case 'item':
        sound.play('uncork', { vol: 0.6 });
        sound.play('drink', { vol: 0.7, delay: 0.18 });
        break;
      case 'skillPoint':
      case 'ticketXp':
        sound.play('bell', { vol: 0.6 });
        break;
      case 'end':
        sound.play(e.result === 'won' ? 'victory' : 'defeat', { vol: 0.8 });
        break;
      default:
        break;
    }
  }

  /** O que o aliado fez, só o visual: rastro do golpe, magia, área, número do dano (em verde-claro) e o som. */
  function showRemote(events: ArenaEvent[], s: ArenaState, r: ArenaRenderer, fx: BattleVfx) {
    const at = (x: number, y: number) => r.toScreen(x, y);
    for (const e of events) {
      if (e.t === 'attack' || e.t === 'cast') playSound(e, s);
      if (e.t !== 'hit' && e.t !== 'attack') r.spellEvent(e, s);
      switch (e.t) {
        case 'hit':
          fx.text(e.crit ? `${e.amount}!` : `${e.amount}`, at(e.x, e.y), e.dot ? '#c8b3e8' : e.crit ? '#ffe9a6' : '#b9f6ca', e.crit ? 22 : 15, 650);
          break;
        case 'attack':
          r.attackFx(e, s.t);
          break;
        case 'dash':
          fx.beam(at(e.x, e.y - 0.5), at(e.tx, e.ty - 0.5), e.color, 300, 10);
          break;
        case 'heal':
          if (e.amount >= 3) fx.text(`+${e.amount}`, at(e.x, e.y), '#8affc1', 16, 800);
          break;
        default:
          break;
      }
    }
  }

  function handleEvents(events: ArenaEvent[], s: ArenaState, r: ArenaRenderer, fx: BattleVfx) {
    // Raid: cada golpe num monstro de chamado vai para o servidor (a vida de verdade é a de lá).
    if (raid) {
      for (const e of events) {
        if (e.t === 'hit' && e.target === 'enemy' && e.questId && e.amount > 0) { raidActions.hit(e.questId.replace(/^grti:/, ''), e.amount); raidStats.current.damage += e.amount; }
        if (e.t === 'eatk' && raidLeader.current === character.id) raidActions.atk(e.questId.replace(/^grti:/, ''), e.atk);
        const out = shareFx(e, s);
        if (out && fxOut.current.fx.length < 24) fxOut.current.fx.push(out);
      }
    }
    const sc = r.cam.scale;
    const at = (x: number, y: number) => r.toScreen(x, y);
    // Números de dano no mesmo alvo no mesmo passo viram um só (golpes em área, combos).
    const merged: ArenaEvent[] = [];
    const sums = new Map<string, Extract<ArenaEvent, { t: 'hit' }>>();
    for (const e of events) {
      if (e.t === 'hit' && e.target === 'enemy') {
        const key = `${Math.round(e.x * 2)},${Math.round(e.y * 2)},${e.dot ? 1 : 0}`;
        const prev = sums.get(key);
        if (prev) {
          prev.amount += e.amount;
          prev.crit = prev.crit || e.crit;
          prev.weak = prev.weak || e.weak;
          continue;
        }
        const copy = { ...e };
        sums.set(key, copy);
        merged.push(copy);
      } else merged.push(e);
    }
    for (const e of merged) {
      playSound(e, s);
      r.spellEvent(e, s);
      switch (e.t) {
        case 'hit':
          if (e.target === 'enemy') {
            if (e.dot) fx.text(`${e.amount}`, at(e.x + 0.4, e.y), '#d3a8f5', 14, 600);
            else fx.text(e.crit ? `${e.amount}!` : `${e.amount}`, at(e.x, e.y), e.crit ? '#ffd36b' : e.weak ? '#7ef0ff' : '#ffffff', e.crit ? 28 : 18, 700);
          } else {
            if (e.amount > 0) fx.text(`-${e.amount}`, at(e.x, e.y), '#ff6b6b', 22, 800);
            if (e.absorbed) fx.text(`${e.absorbed} bloqueado`, at(e.x, e.y - 0.5), '#9cc9ff', 14, 700);
          }
          break;
        case 'attack': {
          // Rastro, impacto e poeira próprios de cada arma, no instante do contato (arenaRenderer.attackFx).
          r.attackFx(e, s.t);
          const fin = e.step === 3;
          if (e.weapon === 'martelo') fx.shake(fin ? 9 : 5);
          else if (e.weapon === 'maca_escudo' && e.hit) fx.shake(fin ? 5 : 2.5);
          else if (e.melee && fin && e.hit) fx.shake(4);
          else if (!e.melee && fin) fx.ringPx(at(e.x + e.dir.x * 0.6, e.y + e.dir.y * 0.6 - 0.5), e.color, sc * 0.6, 300, 3);
          break;
        }
        case 'hitstop':
          timeScale.current = { scale: e.scale, until: performance.now() + e.secs * 1000 };
          break;
        case 'roll':
          fx.burst(at(e.x, e.y), '#cfd8e3', 10, 120, 3);
          break;
        case 'perfect':
          fx.text('Esquiva perfeita!', at(e.x, e.y - 0.6), '#ffd36b', 22, 1100);
          fx.ringPx(at(e.x, e.y - 0.4), '#ffd36b', sc * 1.4, 500, 4);
          fx.flash('#ffe680', 250, 0.18);
          break;
        case 'spawnWarn':
          fx.ringPx(at(e.x, e.y), '#b066ff', sc * 0.7, 700, 2);
          break;
        case 'telegraph':
          if (e.critical) setBanner({ text: `⚠ ${e.name}`, color: '#ff4d4d' });
          window.setTimeout(() => setBanner((b) => (b?.text === `⚠ ${e.name}` ? null : b)), 1800);
          break;
        case 'cast': {
          // O nome sai em cima de quem lançou (battleVfx.skillName), não mais numa placa no meio da tela.
          const p = powerById(e.powerId);
          if (p) fx.skillName(p.name, at(e.x, e.y - 1.25), p.color);
          break;
        }
        // Nova, cone, golpes em área, escudos e erupções dos chefes: sprites em r.spellEvent (spellFx.ts)
        case 'nova':
          if (e.src === 'merge' || e.src === 'bastiao' || e.src === 'sobrecarga') fx.shake(6);
          break;
        case 'cone':
          if (e.src === 'martelada') fx.shake(4);
          break;
        case 'eruption':
          if (e.boss && e.pattern !== 'bite') fx.shake(e.critical ? 9 : e.arch === 'api503' ? 7 : 4);
          break;
        case 'shieldHit':
          if (e.broken) {
            fx.text('Escudo quebrou!', at(e.x, e.y - 1.2), '#cfe6ff', 18, 900);
            fx.shake(4);
          }
          break;
        case 'explode':
          if (e.kind === 'frasco' || e.kind === 'frasco_volatil') {
            // Frasco quebrando: cacos, respingos e poça do líquido (arenaRenderer.splashFx)
            r.splashFx(e.x, e.y, e.r, e.color, s.t);
            fx.burst(at(e.x, e.y - 0.2), e.color, 10, 160, 3);
          } else {
            fx.ringPx(at(e.x, e.y), e.color, e.r * sc, 400, 3);
            fx.burst(at(e.x, e.y), e.color, 22, 240);
          }
          break;
        case 'strike':
          if (e.color === '#ff3b3b') {
            fx.flash('#ff2a2a', 350, 0.3);
            fx.shake(10);
          } else if (e.src === 'tempestade_nuvem' || e.src === 'grande_automacao') fx.shake(2);
          break;
        case 'dash':
          fx.beam(at(e.x, e.y - 0.5), at(e.tx, e.ty - 0.5), e.color, 300, 10);
          break;
        case 'heal':
          if (e.amount >= 3) fx.text(`+${e.amount}`, at(e.x, e.y), '#8affc1', 20, 800);
          break;
        case 'mana':
          fx.text(`+${e.amount} mana`, at(e.x, e.y), '#7fb2ff', 16, 800);
          break;
        case 'shield':
          fx.text(`+${e.amount} escudo`, at(e.x, e.y - 1.4), '#9cc9ff', 16, 900);
          break;
        case 'summon':
          fx.burst(at(e.x, e.y - 0.4), '#ffd36b', 10, 160);
          break;
        case 'death':
          fx.burst(at(e.x, e.y - 0.4), e.boss ? '#ffe680' : '#b066ff', e.boss ? 60 : 14, e.boss ? 340 : 180);
          if (e.boss) {
            fx.flash('#ffffff', 400, 0.4);
            fx.play('victory', at(e.x, e.y), at(e.x, e.y - 0.8), '#ffe680');
            fx.shake(12);
          }
          break;
        case 'spawn':
          fx.ringPx(at(e.x, e.y), '#b066ff', sc * 0.6, 400, 2);
          break;
        case 'blink':
          fx.burst(at(e.x, e.y - 0.6), '#ff5ad1', 16, 200);
          fx.burst(at(e.tx, e.ty - 0.6), '#ff5ad1', 16, 200);
          break;
        case 'pickup':
          fx.text(e.kind === 'gold' ? `+${e.amount} moedas` : `+1 ${lootInfo(e.kind).name}`, at(e.x, e.y), e.kind === 'gold' ? '#ffd36b' : lootInfo(e.kind).color, 15, 900);
          break;
        case 'item':
          r.drinkFx(e.id, e.x, e.y, s.t);
          fx.rise(at(e.x, e.y - 0.4), ITEMS[e.id].color, 12, 'sq', 22);
          break;
        case 'attrPoint':
          fx.text(`+${e.amount} ponto de atributo`, at(e.x, e.y), '#ff9ecf', 18, 1400);
          fx.rise(at(e.x, e.y), '#ff9ecf', 10, 'star', 18);
          break;
        case 'skillPoint':
          fx.text(e.lucky ? `Sorte! +${e.amount} ponto` : `+${e.amount} ponto de habilidade`, at(e.x, e.y), e.lucky ? '#7ef0ff' : '#ffd36b', e.lucky ? 22 : 18, 1300);
          fx.rise(at(e.x, e.y), '#ffd36b', 10, 'star', 20);
          break;
        case 'ticketXp':
          fx.text(`Chamado derrotado! +${e.amount} XP`, at(e.x, e.y), '#8affc1', 22, 1700);
          fx.rise(at(e.x, e.y), '#8affc1', 14, 'star', 26);
          break;
        case 'warn':
          setWarn(e.text);
          window.setTimeout(() => setWarn((w) => (w === e.text ? null : w)), 2200);
          break;
        case 'end':
          finish(s, e.result === 'won' ? 'WON' : 'LOST');
          break;
        default:
          break;
      }
    }
  }

  // Teclado e mouse
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select')) return;
      const k = e.key.toLowerCase();
      if (k === 'escape') {
        setPaused((p) => !p);
        return;
      }
      if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
      keys.current.add(k);
      if ((k === ' ' || k === 'shift') && !e.repeat) pending.current.dodge = true;
      const n = Number(k);
      if (n >= 1 && n <= 4) pending.current.cast = powers[n - 1]?.id ?? null;
      const item = ITEM_LIST.find((i) => i.key.toLowerCase() === k);
      if (item) pending.current.item = item.id;
    };
    const up = (e: KeyboardEvent) => keys.current.delete(e.key.toLowerCase());
    const blur = () => keys.current.clear();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [powers]);

  // Quadro do golpe no cursor (T144). O sistema desenha o ponteiro fora da pagina, entao nenhuma animacao
  // de CSS chega nele: o jeito de animar e trocar o valor de `cursor` por um instante.
  const golpeTimer = useRef<number | null>(null);
  const golpeia = () => {
    setGolpe(true);
    if (golpeTimer.current !== null) window.clearTimeout(golpeTimer.current);
    golpeTimer.current = window.setTimeout(() => {
      golpeTimer.current = null;
      setGolpe(false);
    }, GOLPE_MS);
  };
  useEffect(() => () => {
    if (golpeTimer.current !== null) window.clearTimeout(golpeTimer.current);
  }, []);

  const local = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onPointerDown = (e: RPointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'touch') {
      const p = local(e);
      if (p.x < (canvasRef.current?.clientWidth ?? 0) * 0.55 && !joy.current) {
        // Sem prender o ponteiro, deslizar o polegar para fora do canvas (ou por cima de um botão) entregava o
        // dedo a outro elemento, o `pointercancel` vinha sozinho e o herói ficava andando sem comando (T146).
        prendeDedo(e.currentTarget, e.pointerId);
        joy.current = { id: e.pointerId, ox: p.x, oy: p.y, x: p.x, y: p.y };
        setJoyView({ ...joy.current });
      }
      return;
    }
    if (e.button === 2) {
      pending.current.dodge = true;
      return;
    }
    mouse.current = { ...local(e), down: e.button === 0 };
    if (e.button === 0) golpeia();
  };
  const onPointerMove = (e: RPointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'touch') {
      if (joy.current?.id === e.pointerId) {
        const p = local(e);
        joy.current.x = p.x;
        joy.current.y = p.y;
        setJoyView({ ...joy.current });
      }
      return;
    }
    mouse.current = { ...local(e), down: mouse.current?.down ?? false };
  };
  const onPointerUp = (e: RPointerEvent<HTMLCanvasElement>) => {
    if (joy.current?.id === e.pointerId) {
      joy.current = null;
      setJoyView(null);
    }
    if (mouse.current) mouse.current.down = false;
  };

  const castPower = (id: string) => (pending.current.cast = id);
  const drinkBtn = (id: ItemId) => (pending.current.item = id);
  const flee = () => {
    const s = stateRef.current;
    setPaused(false);
    if (s) finish(s, 'FLED');
  };

  const s = stateRef.current;
  const hpPct = hud ? hud.hp / hud.maxHp : 1;

  return (
    <div className="tela-jogo fixed inset-0 z-30 select-none overflow-hidden bg-[#120d09] font-fell text-parchment" role="dialog" aria-label={monster ? `Arena contra ${monster.archetype.name}` : 'Campos de Caça'}>
      <div ref={wrapRef} className="absolute inset-0">
        <canvas
          ref={canvasRef}
          className="absolute inset-0 h-full w-full touch-none"
          // Espada no lugar da cruz do navegador (T144), que sumia no cenario, com quadro de golpe no clique.
          style={{ cursor: TOUCH ? 'default' : golpe ? CURSOR_ARENA_GOLPE : CURSOR_ARENA }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onPointerLeave={(e) => e.pointerType !== 'touch' && mouse.current && (mouse.current.down = false)}
          onContextMenu={(e) => e.preventDefault()}
          data-testid="arena-canvas"
        />
        <canvas ref={fxRef} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden />
      </div>

      {/* Chefe (Torre) ou placar da caça */}
      {hunting && hud?.hunt && (
        <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-center px-3 pr-[62px] pt-2 sm:pl-[calc(min(46vw,260px)+1.5rem)] sm:pr-[5.5rem]" style={{ paddingTop: 'max(8px, env(safe-area-inset-top))' }}>
          <div className="px-plate px-plate--caca w-full max-w-xl px-3 py-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <p className="truncate font-tome text-sm font-bold">{raid ? `Raid em grupo · ${hud.hunt.tickets}/${stateRef.current?.hunt?.field?.total ?? 0}` : field ? `Campo dos Chamados · ${hud.hunt.tickets}/${stateRef.current?.hunt?.field?.total ?? 0}` : 'Campos de Caça'}</p>
              <span className="shrink-0 font-tome text-xs text-gilt">+{hud.hunt.earned} pontos · restam hoje {hud.hunt.capLeft}</span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-black/60 ring-1 ring-gilt/40" role="progressbar" aria-label="Próximo ponto de habilidade" aria-valuenow={Math.round(hud.hunt.progress * 100)} aria-valuemax={100}>
              <div className="h-full bg-gradient-to-r from-[#c9a24a] to-[#f6e3a1] transition-[width] duration-150" style={{ width: `${hud.hunt.progress * 100}%` }} />
            </div>
            {/* Ponto de atributo (T105): barra própria, mais lenta */}
            <div className="mt-1 flex items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/60 ring-1 ring-[#ff9ecf]/40" role="progressbar" aria-label="Próximo ponto de atributo" aria-valuenow={Math.round(hud.hunt.attrProgress * 100)} aria-valuemax={100}>
                <div className="h-full bg-gradient-to-r from-[#b84d86] to-[#ff9ecf] transition-[width] duration-150" style={{ width: `${hud.hunt.attrProgress * 100}%` }} />
              </div>
              <span className="shrink-0 font-tome text-xs text-[#ff9ecf]">+{hud.hunt.attr} atributo · restam {hud.hunt.attrCapLeft}</span>
            </div>
            <p className="so-tela-larga mt-0.5 text-xs text-parchment/65">Abates: {hud.hunt.kills} comuns · {hud.hunt.elites} elites · {hud.hunt.tickets} chamados</p>
          </div>
        </div>
      )}
      {monster && quest && (
      <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-center px-3 pr-[62px] pt-2 sm:pl-[calc(min(46vw,260px)+1.5rem)] sm:pr-[5.5rem]" style={{ paddingTop: 'max(8px, env(safe-area-inset-top))' }}>
        <div className="px-plate px-plate--chefe flex w-full max-w-xl items-center gap-2 px-3 py-1.5">
          <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <p className="truncate font-tome text-sm font-bold">{monster.archetype.name}</p>
            <span className="shrink-0 font-tome text-xs text-gilt">{DIFFICULTY_LABEL[quest.difficulty]}{practice ? ' · treino' : ''}</span>
          </div>
          <BossBar hp={hud?.bossHp ?? 0} max={hud?.bossMax ?? 1} />
          <p className="mt-0.5 truncate text-xs text-parchment/65" title={quest.title}>
            Chamado: {quest.title}
            {quest.points !== undefined && ` · ${quest.points} pts`}
            {ticket === 'pronto' && !practice ? ` · vale +${xpValue} XP` : ticket === 'aberto' ? ' · em andamento (treino)' : ticket === 'coletado' ? ' · XP já coletado' : ''}
            {hpMult < 1 && ` · enfraquecido (${Math.round(hpMult * 100)}% da vida)`}
          </p>
          </div>
          <MonsterFace id={monster.archetype.id} className="h-10 w-10" />
        </div>
      </div>
      )}

      {/*
        Herói. Em tela estreita ele desce para debaixo da chapa de cima. Depois do enxugamento do T147 as duas
        chapas de cima medem 80 px e terminam em 88 (medido em 375×812, na caça e contra o chefe), então 94
        serve para as duas e sobram 6 px de folga.
      */}
      <div className="pointer-events-none absolute left-2 top-[94px] w-[min(44vw,200px)] sm:left-4 sm:top-4 sm:w-[min(46vw,260px)]">
        <div className="px-plate px-plate--heroi px-2.5 py-1 sm:py-2">
          <div className="flex items-center gap-2">
            <WeaponIcon weapon={weaponId} rarity={weapon.rarity} size={28} />
            <div className="min-w-0">
              <p className="truncate font-tome text-xs font-bold">{character.employeeDisplayName} · Nv {level}</p>
              <p className="so-tela-larga truncate text-xs" style={{ color: RARITY_COLOR[weapon.rarity] }} title={`${cls.name} · ${weapon.name} (${RARITY_LABEL[weapon.rarity]})`}>{weapon.name}</p>
            </div>
          </div>
          <Bar label="Vida" icon="vida" fill="hp" value={hud?.hp ?? 0} max={hud?.maxHp ?? 1} extra={hud?.shield ?? 0} low={hpPct < 0.3} />
          <Bar label="Mana" icon="mana" fill="mana" value={hud?.mana ?? 0} max={hud?.maxMana ?? 1} />
          <Bar label="Vigor" icon="esquiva" fill="stamina" value={hud?.stamina ?? 0} max={hud?.maxStamina ?? 1} low={(hud?.stamina ?? 0) < RULES.rollStamina} flash={!!hud && hud.t - hud.tiredAt < 0.6} hint="esquiva" />
          <p className="so-tela-larga mt-1 flex items-center gap-1 text-xs text-[#ffd36b]"><PxIcon name="moeda" className="h-4 w-4" /> {practice ? 'treino (sem saque)' : `+${hud?.gold ?? 0} nesta luta`}</p>
        </div>
      </div>

      {/* Poções */}
      {/* Deitado, o entalhe do aparelho fica na lateral: sem o `safe-area-inset-right` a coluna some nele. */}
      <div className="absolute top-[78px] flex flex-col gap-1.5 sm:top-4" style={{ right: 'max(12px, env(safe-area-inset-right))' }}>
        {ITEM_LIST.map((it) => (
          <button
            key={it.id}
            {...acionar(() => drinkBtn(it.id))}
            disabled={!hud || hud.items[it.id] <= 0}
            className={`px-slot relative flex items-center justify-center disabled:opacity-40 ${COLUNA_SLOT}`}
            title={`${it.name}: ${it.effect} (tecla ${it.key})`}
            aria-label={`${it.name}, ${hud?.items[it.id] ?? 0} na bolsa`}
          >
            <ItemIcon item={it.id} size={28} />
            <span className="absolute bottom-0 right-1 font-tome text-xs font-bold text-parchment">{hud?.items[it.id] ?? 0}</span>
            {!TOUCH && <span className="absolute left-1 top-0 font-tome text-xs text-parchment/50">{it.key}</span>}
          </button>
        ))}
        <button {...acionar(() => setPaused(true))} className={`px-slot mt-1 grid place-items-center ${COLUNA_SLOT}`} aria-label="Pausar">
          <PxIcon name="pausa" className="h-6 w-6" />
        </button>
        <SoundToggle className={`mt-1 ${TOUCH ? '!h-11 !w-11' : '!h-11 !w-11 sm:!h-12 sm:!w-12'}`} />
      </div>

      {banner && (
        <div className="pointer-events-none absolute inset-x-0 top-[34%] flex justify-center">
          <div className="hud-frame px-3 py-1 font-tome text-sm font-bold" style={{ color: banner.color, boxShadow: `0 0 22px ${banner.color}77` }}>{banner.text}</div>
        </div>
      )}
      {warn && (
        <div className="pointer-events-none absolute inset-x-0 top-[24%] flex justify-center px-4">
          <div className="rounded-md bg-black/70 px-3 py-1.5 text-center text-sm text-[#ffb3b3] ring-1 ring-[#ff6b6b]/60">{warn}</div>
        </div>
      )}

      {/*
        Barra de poderes + ataque.

        `pointer-events-none` na faixa, `auto` só nos botões (T147): a faixa é da largura inteira da tela e,
        com ela pegando toque, os 98 px de baixo viravam uma parede invisível — o polegar no canto inferior
        esquerdo encostava nela em vez do canvas e o direcional não nascia. Era o "andar bugado no canto".
      */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-2 sm:justify-center sm:p-4 [&>*]:pointer-events-auto" style={{ paddingBottom: 'max(10px, env(safe-area-inset-bottom))' }}>
        {!TOUCH && <p className="pointer-events-none absolute bottom-[86px] left-4 hidden text-xs text-parchment/60 [text-shadow:0_1px_2px_#000] lg:block">WASD anda · mouse mira · segure o clique (ou J) para o combo · Espaço, Shift ou botão direito esquiva · 1–4 poderes · Q/E/R poções · Esc pausa</p>}
        {/*
          Em pé os quatro poderes viram um quadrado de 2 por 2 ao lado da esquiva e do ataque, e não uma fila:
          a fila de 4 chegava a 194 px e empurrava o primeiro poder para x=21, bem onde o polegar esquerdo
          descansa. No quadrado ela ocupa 94 px e o canto inferior esquerdo fica livre até x=113. Deitado sobra
          largura, então volta a ser fila.
        */}
        <div className={`gap-1.5 ${TOUCH ? 'ml-auto grid grid-cols-2 sm:flex' : 'flex'}`}>
          {powers.map((p, i) => (
            <SkillButton key={p.id} power={p} index={i} level={level} practice={practice} hud={hud} state={s} onCast={() => castPower(p.id)} />
          ))}
        </div>
        {TOUCH && (
          <button
            onPointerDown={(e) => {
              e.preventDefault();
              pending.current.dodge = true;
            }}
            className={`grid h-14 w-14 shrink-0 place-items-center self-end rounded-full border-2 border-[#cfd8e3]/70 bg-black/50 ${s && !canRoll(s) ? 'opacity-50' : ''}`}
            aria-label="Esquivar"
          >
            <PxIcon name="esquiva" className="h-7 w-7" />
          </button>
        )}
        {TOUCH && (
          <button
            onPointerDown={() => (touchAttack.current = true)}
            onPointerUp={() => (touchAttack.current = false)}
            onPointerLeave={() => (touchAttack.current = false)}
            onPointerCancel={() => (touchAttack.current = false)}
            className="grid h-20 w-20 shrink-0 place-items-center rounded-full border-2 border-gilt bg-gradient-to-b from-[#5a2615] to-[#2c0f07] shadow-[0_6px_18px_rgba(0,0,0,.6)] active:brightness-150"
            aria-label="Atacar (segure)"
          >
            <WeaponIcon weapon={weaponId} rarity={weapon.rarity} size={44} />
          </button>
        )}
      </div>

      {/* Joystick (toque) */}
      {joyView && (
        <div className="pointer-events-none absolute" style={{ left: joyView.ox - STICK.radius, top: joyView.oy - STICK.radius }}>
          <div className="rounded-full border-2 border-gilt/50 bg-black/25" style={{ width: STICK.radius * 2, height: STICK.radius * 2 }} />
          <div
            className="absolute h-12 w-12 rounded-full border-2 border-gilt bg-gilt/30"
            // O punho para no mesmo raio em que a força chega ao máximo: antes o desenho travava em 36 px e a
            // conta só saturava em 40, então o dedo continuava andando com o punho já parado.
            style={{ left: STICK.radius - 24 + knob(joyView.x - joyView.ox, joyView.y - joyView.oy).x, top: STICK.radius - 24 + knob(joyView.x - joyView.ox, joyView.y - joyView.oy).y }}
          />
        </div>
      )}
      {TOUCH && !joyView && hud && hud.t < 6 && (
        <p className="pointer-events-none absolute bottom-28 left-4 max-w-[45%] text-xs text-parchment/70 [text-shadow:0_1px_2px_#000]">Arraste na metade esquerda para andar. Segure o botão da arma para o combo; o botão de vento esquiva.</p>
      )}

      {paused && !result && (
        <Overlay>
          <p className="font-tome text-2xl font-bold text-gilt">Pausa</p>
          <p className="mt-2 text-sm text-parchment/75">{hunting ? 'Voltar guarda os pontos, moedas e itens desta caçada.' : 'Fugir não tira nada; o monstro continua rondando a Torre.'}</p>
          <div className="mt-4 flex justify-center gap-2">
            <button onClick={flee} className="flex items-center gap-1 rounded border border-gilt/60 px-4 py-1.5 font-tome text-sm text-gilt hover:bg-white/10">
              <PxIcon name="esquiva" className="h-4 w-4" /> {hunting ? 'Voltar à vila' : 'Fugir'}
            </button>
            <button onClick={() => setPaused(false)} autoFocus className="flex items-center gap-1 rounded border-2 border-gilt bg-gradient-to-b from-[#5a2615] to-[#2c0f07] px-4 py-1.5 font-tome text-sm text-gilt hover:brightness-125">
              <PxIcon name="play" className="h-4 w-4" /> Continuar
            </button>
          </div>
        </Overlay>
      )}

      {result && (
        <Overlay>
          {result.hunt ? (
            <>
              <Ribbon win={result.res !== 'LOST'}>{result.res === 'LOST' ? 'Você caiu' : result.res === 'WON' && raid ? 'Raid vencida!' : result.res === 'WON' && field ? 'Campo limpo!' : 'Encerrada'}</Ribbon>
              {result.lost && <p className="mt-1 text-sm text-[#ffcfb0]">Sua conexão caiu e a raid seguiu sem você. Se o grupo derrubou o chamado, a sua parte do XP (pelo dano que você causou) já está na ficha.</p>}
              <p className="mt-1 font-tome text-sm text-parchment/70">{result.res === 'LOST' ? 'A caçada acabou aqui.' : result.res === 'WON' && field ? 'Nenhum chamado de pé.' : 'Caçada encerrada.'}</p>
              {field && <p className="mt-2 font-tome text-2xl font-bold text-[#8affc1]">+{result.xp ?? 0} XP</p>}
              {raid && <p className="text-sm text-[#8affc1]">XP de cada chamado dividido pelo dano de quem lutou</p>}
              {field && !result.raid && <p className="text-sm text-parchment/80">{result.hunt.tickets} de {result.hunt.total ?? 0} chamados derrotados</p>}
              {result.raid && <p className="text-sm text-parchment/80">{result.raid.kills} de {result.hunt.total ?? 0} chamados do grupo derrotados · você causou {Math.round(result.raid.damage)} de dano</p>}
              {result.raid && result.raid.share > 0 && <p className="text-sm text-[#ffd36b]">+{result.raid.share} moedas pela sua parte nos chamados</p>}
              <p className="mt-2 text-[17px]"><b className="text-gilt">+{result.hunt.earned} pontos de habilidade</b> para distribuir em Skills.</p>
              <p className="text-[17px]"><b className="text-[#ff9ecf]">+{result.hunt.attr ?? 0} pontos de atributo</b> para distribuir em Atributos.</p>
              <p className="mt-1 text-sm text-parchment/75">{result.hunt.kills} comuns · {result.hunt.elites} elites{result.raid ? '' : ` · ${result.hunt.tickets} chamados`}</p>
            </>
          ) : (
            <>
              <Ribbon win={result.res === 'WON'}>{result.res === 'WON' ? 'Vitória!' : 'Derrota'}</Ribbon>
              <p className="mt-2 text-[17px]">{result.res === 'WON' ? `${monster?.archetype.name} foi derrotado.` : `${monster?.archetype.name} venceu desta vez.`}</p>
              {!!result.xp && <p className="mt-2 font-tome text-2xl font-bold text-[#8affc1]">+{result.xp} XP</p>}
            </>
          )}
          {practice ? (
            <p className="mt-2 text-sm text-parchment/75">Treino: sem saque e sem gastar poções da bolsa.</p>
          ) : (
            <div className="mt-3 rounded border border-gilt/30 bg-black/25 px-3 py-2 text-sm">
              <p className="font-tome text-xs uppercase tracking-widest text-gilt">Saque</p>
              <p className="mt-1 flex items-center justify-center gap-1 text-[#ffd36b]"><PxIcon name="moedas" className="h-5 w-5" /> {result.loot.gold} moedas</p>
              {Object.entries(result.loot.items).filter(([, n]) => n).map(([id, n]) => (
                <p key={id} style={{ color: lootInfo(id as ItemId).color }}>+{n} {lootInfo(id as ItemId).name}</p>
              ))}
              {result.daily === 'repeat' && <p className="mt-1 text-xs text-parchment/60">A recompensa deste chamado já foi coletada hoje.</p>}
            </div>
          )}
          <p className="mt-3 text-xs text-parchment/65">
            {result.hunt && raid
              ? raid.host === character.id
                ? result.res === 'WON' ? 'Raid encerrada. Cada um levou a parte do XP pelo dano que causou, e ela já está na ficha.' : 'Você saiu da luta, mas o grupo continua: se eles derrubarem o chamado, a sua parte do XP (pelo dano que você causou) chega na sua ficha.'
                : 'Raid encerrada. O XP de cada chamado foi dividido pelo dano: a sua parte já está na sua ficha, junto com as moedas e os itens.'
              : result.hunt && field
              ? result.res === 'WON'
                ? 'Todos os seus chamados prontos foram derrotados. O XP já está na sua ficha.'
                : 'O XP dos chamados derrotados já está na sua ficha. Os que sobraram continuam esperando, e a cada queda o campo volta 25% mais fraco (até a metade).'
              : result.hunt
              ? 'Pontos de habilidade vão para as suas Skills. A caça não dá XP; o XP vem dos seus chamados na Torre.'
              : result.xp
                ? `XP do chamado${quest?.points !== undefined ? ` de ${quest.points} pontos` : ''} coletado. Ele aparece na sua ficha.`
                : ticket === 'aberto'
                  ? 'Este chamado ainda está em andamento: a luta foi treino. Quando ele for fechado e pontuado, o monstro acorda e vale XP.'
                  : ticket === 'coletado'
                    ? 'O XP deste chamado já tinha sido coletado.'
                    : result.res !== 'WON' && ticket === 'pronto'
                      ? `Tente de novo: a cada derrota o monstro volta 25% mais fraco (até a metade da vida). O XP de +${xpValue} continua esperando você.`
                      : 'Treino: sem XP.'}
          </p>
          <div className="mt-4 flex justify-center gap-2">
{!raid && !(field && result.res === 'WON') && (
            <button onClick={() => { setRound((r) => r + 1); setPaused(false); }} className="flex items-center gap-1 rounded border border-gilt/60 px-4 py-1.5 font-tome text-sm text-gilt hover:bg-white/10">
              <PxIcon name="lutar" className="h-4 w-4" /> {hunting ? 'Caçar de novo' : 'Lutar de novo'}
            </button>
            )}
            <button onClick={() => onExit(result.res)} autoFocus className="rounded border-2 border-gilt bg-gradient-to-b from-[#5a2615] to-[#2c0f07] px-4 py-1.5 font-tome text-sm text-gilt hover:brightness-125">
              Voltar à vila
            </button>
          </div>
        </Overlay>
      )}
    </div>
  );
}


const BAR_IMG = import.meta.glob<string>('../assets/ui/gpt_bar_*.png', { eager: true, query: '?url', import: 'default' });
const bar = (n: string) => BAR_IMG[`../assets/ui/gpt_bar_${n}.png`];

/**
 * Rastro da barra: quando ela cai, uma faixa clara fica para trás e só então escorre até o novo nível — é
 * assim que se vê QUANTO o golpe tirou. Subindo (cura, poção), acompanha na hora: ninguém precisa ver o
 * ganho duas vezes.
 */
function useGhost(k: number): number {
  const [ghost, setGhost] = useState(k);
  useEffect(() => {
    if (k >= ghost) return setGhost(k);
    const id = window.setTimeout(() => setGhost(k), 260);
    return () => window.clearTimeout(id);
  }, [k, ghost]);
  return ghost;
}

/** Vida do chefe, com o mesmo rastro das barras do herói: dá para ver o tamanho da mordida. */
function BossBar({ hp, max }: { hp: number; max: number }) {
  const k = Math.max(0, Math.min(1, hp / Math.max(1, max)));
  const ghost = useGhost(k);
  return (
    <div className="relative mt-1 h-2.5 overflow-hidden rounded-full bg-black/60 ring-1 ring-gilt/40" role="progressbar" aria-label="Vida do monstro" aria-valuenow={hp} aria-valuemax={max}>
      {ghost > k && <div className="absolute inset-y-0 left-0 bg-[#ffd8c2]/70 transition-[width] duration-500 ease-out" style={{ width: `${ghost * 100}%` }} aria-hidden />}
      <div className="absolute inset-y-0 left-0 bg-gradient-to-r from-[#c0392b] to-[#ff7a59] transition-[width] duration-150" style={{ width: `${k * 100}%` }} />
    </div>
  );
}

/** Barra da HUD em pixel art: moldura de ferro, preenchimento esticado e, na vida, o escudo por cima. */
function Bar({ label, icon, fill, value, max, extra = 0, low = false, flash = false, hint }: { label: string; icon: PxIconName; fill: 'hp' | 'mana' | 'stamina'; value: number; max: number; extra?: number; low?: boolean; flash?: boolean; hint?: string }) {
  const k = Math.max(0, Math.min(1, value / max));
  const ghost = useGhost(k);
  return (
    <div className="barra-fila mt-1">
      <div className="flex items-center gap-1">
        <PxIcon name={icon} className="h-4 w-4" />
        <div
          className={`relative h-4 flex-1 ${flash ? 'animate-pulse' : ''}`}
          role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemax={max}
          style={{ borderStyle: 'solid', borderWidth: '4px 8px', borderImage: `url(${bar('frame')}) 6 10 fill / 4px 8px / 0 stretch`, imageRendering: 'pixelated' }}
        >
          {ghost > k && (
            <div
              className="absolute inset-y-0 left-0 bg-[#ffd8c2]/70 transition-[width] duration-500 ease-out"
              style={{ width: `${ghost * 100}%` }}
              aria-hidden
            />
          )}
          <div className="absolute inset-y-0 left-0 overflow-hidden transition-[width] duration-100" style={{ width: `${k * 100}%` }}>
            <img src={bar(fill)} alt="" className={`h-full w-[200px] max-w-none [image-rendering:pixelated] ${low ? 'brightness-75 saturate-50' : ''}`} style={{ width: '100%', minWidth: '100%' }} />
          </div>
          {extra > 0 && <img src={bar('shield')} alt="" className="absolute inset-y-0 right-0 h-full opacity-80 [image-rendering:pixelated]" style={{ width: `${Math.min(1, extra / max) * 100}%` }} />}
        </div>
      </div>
      {/*
        Em tela estreita a linha escrita some e só a barra fica (T146). Com as três linhas o painel do herói
        media 200 px de altura — metade de um celular deitado. Quem luta lê o quanto a barra encheu, não o
        número; o número continua no leitor de tela, pelo `aria-valuenow` da barra.
      */}
      <p className={`barra-rotulo text-xs ${flash ? 'text-[#ff9f6b]' : 'text-parchment/70'}`}>
        {label} {value}/{max}{extra > 0 ? ` · escudo ${extra}` : ''}{flash ? ' · sem vigor!' : hint && low ? ` · espere para a ${hint}` : ''}
      </p>
    </div>
  );
}

function SkillButton({ power, index, level, practice, hud, state, onCast }: { power: Power; index: number; level: number; practice: boolean; hud: Hud | null; state: ArenaState | null; onCast: () => void }) {
  const open = practice || isUnlocked(power, level);
  const cd = hud?.cds[power.id] ?? 0;
  const noMana = (hud?.mana ?? 0) < power.mana;
  const ready = open && !!state && canCast(state, power.id);
  return (
    <button
      onPointerDown={(e) => {
        e.preventDefault();
        if (open) onCast();
      }}
      disabled={!open}
      title={open ? `${power.name} — ${power.effect} (${power.mana} de mana, recarga ${power.cooldown}s)` : `${power.name}: libera no nível ${power.unlockLevel}`}
      aria-label={open ? `${power.name}, ${power.mana} de mana${!TOUCH ? `, tecla ${index + 1}` : ''}` : `${power.name} bloqueado até o nível ${power.unlockLevel}`}
      // No toque o poder é 44 px em pé (é o que cabe na linha ao lado da esquiva e do ataque) e volta a 56 deitado.
      className={`px-slot relative grid place-items-center overflow-hidden sm:h-14 sm:w-14 ${TOUCH ? 'h-11 w-11' : 'h-12 w-12'} ${open ? '' : 'opacity-50'}`}
      style={ready ? { boxShadow: `inset 0 0 14px ${power.color}66, 0 0 10px ${power.color}44` } : undefined}
    >
      {open ? <PowerIcon power={power} className={`h-10 w-10 ${noMana || cd > 0 ? 'opacity-40' : ''}`} /> : <PxIcon name="cadeado" className="h-5 w-5 opacity-80" />}
      {open && cd > 0 && (
        <>
          <span className="absolute inset-x-0 bottom-0 bg-black/60" style={{ height: `${(cd / power.cooldown) * 100}%` }} />
          <span className="absolute font-tome text-sm font-bold text-parchment">{Math.ceil(cd)}</span>
        </>
      )}
      {!TOUCH && <span className="absolute left-1 top-0.5 font-tome text-xs text-parchment/60">{index + 1}</span>}
      {open ? <span className={`absolute bottom-0 right-1 font-tome text-xs ${noMana ? 'text-[#ff6b6b]' : 'text-[#7fb2ff]'}`}>{power.mana}</span> : <span className="absolute bottom-0.5 right-1 font-tome text-xs text-gilt/80">Nv{power.unlockLevel}</span>}
      {power.ultimate && open && <span className="absolute right-1 top-0.5 text-xs text-[#ffd36b]">★</span>}
    </button>
  );
}


function Overlay({ children }: { children: ReactNode }) {
  return (
    <div className="absolute inset-0 z-40 grid place-items-center overflow-hidden bg-black/60 p-4">
      {/*
        Celular deitado (T146): com 375 px de altura o resumo da caçada não cabia e era cortado em cima e
        embaixo — o título sumia. `max-h-full` + rolagem deixam ler tudo sem mexer no desenho da janela.
      */}
      <div className="hud-frame max-h-full w-full max-w-md overflow-y-auto px-6 py-5 text-center" role="alertdialog">{children}</div>
    </div>
  );
}

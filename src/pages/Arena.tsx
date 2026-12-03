import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { snapshot, withLerp, type Snapshot } from '../game/interp';
import PxIcon, { type PxIconName } from '../components/PxIcon';
import { canCast, canRoll, createArena, createHunt, mergeExtra, nearestEnemy, RULES, step, type ArenaEvent, type ArenaInput, type ArenaState } from '../domain/arena';
import { sound } from '../game/audio';
import { CREATURE_VOICE, creatureOfEnemy } from '../game/lpcMonsters';
import SoundToggle from '../components/SoundToggle';
import { gearExtra } from '../domain/gear';
import { CLASSES } from '../domain/classes';
import { CLASS_LOOK } from '../domain/appearance';
import { BOSS_GOLD, ITEM_LIST, ITEMS, REPEAT_GOLD, type ItemId, type Loot } from '../domain/items';
import { monsterFromQuest } from '../domain/monsters';
import { HUNT_RULES } from '../domain/skills';
import { ticketState, ticketXpValue, weakenedHpMult } from '../domain/tickets';
import { isUnlocked, powerById, powersOf, type Power } from '../domain/powers';
import type { Character, Quest } from '../domain/types';
import PowerIcon from '../components/PowerIcon';
import WeaponIcon from '../components/WeaponIcon';
import ItemIcon from '../components/ItemIcon';
import MonsterFace from '../components/MonsterFace';
import Ribbon from '../components/Ribbon';
import { RARITY_COLOR, RARITY_LABEL, equippedWeapon, weaponStats } from '../domain/weapons';
import { ArenaRenderer } from '../game/arenaRenderer';
import { BattleVfx } from '../game/battleVfx';
import { allExams, useGame, walletOf } from '../store/gameStore';
import { insigniaBonus } from '../domain/quiz';

export type ArenaResult = 'WON' | 'LOST' | 'FLED';

const DT = 1 / 60;
const DIFFICULTY_LABEL: Record<Quest['difficulty'], string> = { EASY: 'Fraco', MEDIUM: 'Comum', HARD: 'Perigoso', BOSS: 'Chefe' };
const TOUCH = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
const today = () => new Date().toISOString().slice(0, 10);

type Hud = {
  hp: number; maxHp: number; mana: number; maxMana: number; shield: number; stamina: number; maxStamina: number; tiredAt: number;
  cds: Record<string, number>; items: Record<ItemId, number>; gold: number;
  bossHp: number; bossMax: number; t: number;
  hunt?: { earned: number; capLeft: number; progress: number; kills: number; elites: number; tickets: number };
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
    hunt: s.hunt ? { earned: s.hunt.earned, capLeft: s.hunt.capLeft, progress: s.hunt.progress, kills: s.hunt.kills.common, elites: s.hunt.kills.elite, tickets: s.hunt.kills.ticket } : undefined,
  };
};

/** Id usado nas batalhas do Campo dos Chamados (para contar derrotas e enfraquecer os monstros). */
export const FIELD_BATTLE_ID = 'campo:chamados';

export default function ArenaScreen({ quest, tickets = [], field = false, character, level, practice, onExit }: {
  /** Monstro de um chamado (Torre) ou null para o mapa de caça. */
  quest: Quest | null;
  /** Caça: chamados abertos da pessoa, que viram elites no mapa. */
  tickets?: Quest[];
  /** Campo dos Chamados: `tickets` são os chamados fechados da pessoa; cada abate dá o XP da pontuação. */
  field?: boolean;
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
  const [result, setResult] = useState<{ res: ArenaResult; loot: Loot; daily: 'first' | 'repeat' | 'none'; xp?: number; hunt?: { earned: number; kills: number; elites: number; tickets: number; total?: number } } | null>(null);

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
        addHuntPoints(character.id, s.hunt.earned, s.hunt.progress, day);
        let xp = 0;
        if (s.hunt.field) {
          // Campo dos Chamados: o XP de cada chamado derrotado vale mesmo se o herói cair depois.
          for (const qid of s.hunt.ticketKills) xp += claimTicketXp(character.id, qid);
          if (res !== 'FLED') recordBattle({ characterId: character.id, questId: FIELD_BATTLE_ID, result: res, turns: Math.round(s.t), practice: false });
        } else {
          for (const qid of s.hunt.ticketKills) claimDailyReward(character.id, `hunt:${qid}`, day);
        }
        settleLoot(character.id, loot, s.used);
        const hu = s.hunt;
        window.setTimeout(() => setResult({ res, loot, daily, xp, hunt: { earned: hu.earned, kills: hu.kills.common, elites: hu.kills.elite, tickets: hu.kills.ticket, total: hu.field?.total } }), res === 'FLED' ? 0 : 900);
        return;
      }
      let xp = 0;
      if (!practice && quest && res === 'WON' && ticket === 'pronto') xp = claimTicketXp(character.id, quest.id);
      if (!practice && quest) {
        if (res === 'WON') {
          if (claimDailyReward(character.id, quest.id, today())) {
            daily = 'first';
            loot = { gold: loot.gold + BOSS_GOLD[monster?.difficulty ?? quest.difficulty], items: { ...loot.items, pocao_vida: (loot.items.pocao_vida ?? 0) + 1, ...((monster?.difficulty ?? quest.difficulty) === 'BOSS' ? { elixir: (loot.items.elixir ?? 0) + 1 } : {}) } };
          } else {
            daily = 'repeat';
            loot = { ...loot, gold: loot.gold + REPEAT_GOLD };
          }
        }
        // As poções pegas no chão já foram para a mão do herói; settleLoot soma o saque e desconta o que foi usado.
        settleLoot(character.id, loot, s.used);
      }
      if (quest) recordBattle({ characterId: character.id, questId: quest.id, result: res, turns: Math.round(s.t), practice });
      if (res === 'FLED') onExit('FLED');
      else window.setTimeout(() => setResult({ res, loot, daily, xp }), 900);
    },
    [practice, claimDailyReward, character.id, quest, settleLoot, recordBattle, onExit, addHuntPoints, ticket, claimTicketXp, monster?.difficulty],
  );

  // Laço do jogo
  /** Chamados ainda prontos (relido a cada rodada, para não repetir os já coletados). */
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
    setResult(null);
    const common = { character, level, items: practice ? { pocao_vida: 5, pocao_mana: 5, elixir: 1 } : wallet.items, seed: (Date.now() ^ (round * 7919)) >>> 0, practice, weaponRarity: armory?.rarity, allocated: progress?.allocated, skillLevels: progress?.skillLevels, extra };
    const day = today();
    const huntToday = progress?.huntDay.date === day ? progress.huntDay.points : 0;
    const s = monster
      ? createArena({ ...common, monster })
      : createHunt({
          ...common,
          capLeft: HUNT_RULES.dailyCap - huntToday,
          progress: progress?.skillProgress ?? 0,
          ...(field ? fieldTickets() : {
            tickets: tickets.map((t) => monsterFromQuest(t)),
            rewardable: tickets.filter((t) => rewardDays[`${character.id}:hunt:${t.id}`] !== day).map((t) => t.id),
          }),
        });
    stateRef.current = s;
    if (import.meta.env.DEV) (window as unknown as { __tiquestArena?: ArenaState }).__tiquestArena = s;
    setHud(hudOf(s));
    const renderer = new ArenaRenderer(canvas, appearance);
    const fx = new BattleVfx(fxCanvas, (p) => {
      trauma.current = Math.min(1, trauma.current + p / 16);
    });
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
      const dx = j.x - j.ox;
      const dy = j.y - j.oy;
      const l = Math.hypot(dx, dy);
      if (l > 8) {
        mx = dx / Math.max(l, 40);
        my = dy / Math.max(l, 40);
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

  function handleEvents(events: ArenaEvent[], s: ArenaState, r: ArenaRenderer, fx: BattleVfx) {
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
          const p = powerById(e.powerId);
          if (p) setBanner({ text: p.name, color: p.color });
          window.setTimeout(() => setBanner((b) => (b?.text === p?.name ? null : b)), 1200);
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
          fx.text(e.kind === 'gold' ? `+${e.amount} moedas` : `+1 ${ITEMS[e.kind].name}`, at(e.x, e.y), e.kind === 'gold' ? '#ffd36b' : ITEMS[e.kind].color, 15, 900);
          break;
        case 'item':
          r.drinkFx(e.id, e.x, e.y, s.t);
          fx.rise(at(e.x, e.y - 0.4), ITEMS[e.id].color, 12, 'sq', 22);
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

  const local = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onPointerDown = (e: RPointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'touch') {
      const p = local(e);
      if (p.x < (canvasRef.current?.clientWidth ?? 0) * 0.55 && !joy.current) {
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
    <div className="fixed inset-0 z-30 select-none overflow-hidden bg-[#120d09] font-fell text-parchment" role="dialog" aria-label={monster ? `Arena contra ${monster.archetype.name}` : 'Campos de Caça'}>
      <div ref={wrapRef} className="absolute inset-0">
        <canvas
          ref={canvasRef}
          className="absolute inset-0 h-full w-full touch-none"
          style={{ cursor: TOUCH ? 'default' : 'crosshair' }}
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
        <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-center px-3 pt-2 sm:pl-[calc(min(46vw,260px)+1.5rem)] sm:pr-[5.5rem]" style={{ paddingTop: 'max(8px, env(safe-area-inset-top))' }}>
          <div className="hud-frame w-full max-w-xl px-3 py-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <p className="truncate font-tome text-sm font-bold">{field ? `Campo dos Chamados · ${hud.hunt.tickets}/${stateRef.current?.hunt?.field?.total ?? 0}` : 'Campos de Caça'}</p>
              <span className="shrink-0 font-tome text-xs text-gilt">+{hud.hunt.earned} pontos · restam hoje {hud.hunt.capLeft}</span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-black/60 ring-1 ring-gilt/40" role="progressbar" aria-label="Próximo ponto de habilidade" aria-valuenow={Math.round(hud.hunt.progress * 100)} aria-valuemax={100}>
              <div className="h-full bg-gradient-to-r from-[#c9a24a] to-[#f6e3a1] transition-[width] duration-150" style={{ width: `${hud.hunt.progress * 100}%` }} />
            </div>
            <p className="mt-0.5 text-xs text-parchment/65">Abates: {hud.hunt.kills} comuns · {hud.hunt.elites} elites · {hud.hunt.tickets} chamados</p>
          </div>
        </div>
      )}
      {monster && quest && (
      <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-center px-3 pt-2 sm:pl-[calc(min(46vw,260px)+1.5rem)] sm:pr-[5.5rem]" style={{ paddingTop: 'max(8px, env(safe-area-inset-top))' }}>
        <div className="hud-frame flex w-full max-w-xl items-center gap-2 px-3 py-1.5">
          <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <p className="truncate font-tome text-sm font-bold">{monster.archetype.name}</p>
            <span className="shrink-0 font-tome text-xs text-gilt">{DIFFICULTY_LABEL[quest.difficulty]}{practice ? ' · treino' : ''}</span>
          </div>
          <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-black/60 ring-1 ring-gilt/40" role="progressbar" aria-label="Vida do monstro" aria-valuenow={hud?.bossHp ?? 0} aria-valuemax={hud?.bossMax ?? 1}>
            <div className="h-full bg-gradient-to-r from-[#c0392b] to-[#ff7a59] transition-[width] duration-150" style={{ width: `${((hud?.bossHp ?? 0) / (hud?.bossMax ?? 1)) * 100}%` }} />
          </div>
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

      {/* Herói */}
      <div className="pointer-events-none absolute left-2 top-[78px] w-[min(46vw,260px)] sm:left-4 sm:top-4">
        <div className="hud-frame px-2.5 py-2">
          <div className="flex items-center gap-2">
            <WeaponIcon weapon={weaponId} rarity={weapon.rarity} size={28} />
            <div className="min-w-0">
              <p className="truncate font-tome text-xs font-bold">{character.employeeDisplayName} · Nv {level}</p>
              <p className="truncate text-xs" style={{ color: RARITY_COLOR[weapon.rarity] }} title={`${cls.name} · ${weapon.name} (${RARITY_LABEL[weapon.rarity]})`}>{weapon.name}</p>
            </div>
          </div>
          <Bar label="Vida" icon="vida" fill="hp" value={hud?.hp ?? 0} max={hud?.maxHp ?? 1} extra={hud?.shield ?? 0} low={hpPct < 0.3} />
          <Bar label="Mana" icon="mana" fill="mana" value={hud?.mana ?? 0} max={hud?.maxMana ?? 1} />
          <Bar label="Vigor" icon="esquiva" fill="stamina" value={hud?.stamina ?? 0} max={hud?.maxStamina ?? 1} low={(hud?.stamina ?? 0) < RULES.rollStamina} flash={!!hud && hud.t - hud.tiredAt < 0.6} hint="esquiva" />
          <p className="mt-1 flex items-center gap-1 text-xs text-[#ffd36b]"><PxIcon name="moeda" className="h-4 w-4" /> {practice ? 'treino (sem saque)' : `+${hud?.gold ?? 0} nesta luta`}</p>
        </div>
      </div>

      {/* Poções */}
      <div className="absolute right-2 top-[78px] flex flex-col gap-1.5 sm:right-4 sm:top-4">
        {ITEM_LIST.map((it) => (
          <button
            key={it.id}
            onClick={() => drinkBtn(it.id)}
            disabled={!hud || hud.items[it.id] <= 0}
            className="px-slot relative flex h-11 w-11 items-center justify-center disabled:opacity-40 sm:h-12 sm:w-12"
            title={`${it.name}: ${it.effect} (tecla ${it.key})`}
            aria-label={`${it.name}, ${hud?.items[it.id] ?? 0} na bolsa`}
          >
            <ItemIcon item={it.id} size={28} />
            <span className="absolute bottom-0 right-1 font-tome text-xs font-bold text-parchment">{hud?.items[it.id] ?? 0}</span>
            {!TOUCH && <span className="absolute left-1 top-0 font-tome text-xs text-parchment/50">{it.key}</span>}
          </button>
        ))}
        <button onClick={() => setPaused(true)} className="px-slot mt-1 grid h-11 w-11 place-items-center sm:h-12 sm:w-12" aria-label="Pausar">
          <PxIcon name="pausa" className="h-6 w-6" />
        </button>
        <SoundToggle className="mt-1 !h-11 !w-11 sm:!h-12 sm:!w-12" />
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

      {/* Barra de poderes + ataque */}
      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 p-2 sm:justify-center sm:p-4" style={{ paddingBottom: 'max(10px, env(safe-area-inset-bottom))' }}>
        {!TOUCH && <p className="pointer-events-none absolute bottom-[86px] left-4 hidden text-xs text-parchment/60 [text-shadow:0_1px_2px_#000] lg:block">WASD anda · mouse mira · segure o clique (ou J) para o combo · Espaço, Shift ou botão direito esquiva · 1–4 poderes · Q/E/R poções · Esc pausa</p>}
        <div className={`flex gap-1.5 ${TOUCH ? 'ml-auto flex-wrap justify-end' : ''}`} style={TOUCH ? { maxWidth: 200 } : undefined}>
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
        <div className="pointer-events-none absolute" style={{ left: joyView.ox - 50, top: joyView.oy - 50 }}>
          <div className="h-[100px] w-[100px] rounded-full border-2 border-gilt/50 bg-black/25" />
          <div
            className="absolute h-11 w-11 rounded-full border-2 border-gilt bg-gilt/30"
            style={{ left: 28 + clampJoy(joyView.x - joyView.ox), top: 28 + clampJoy(joyView.y - joyView.oy) }}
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
              <Ribbon win={result.res !== 'LOST'}>{result.res === 'LOST' ? 'Você caiu' : result.res === 'WON' && field ? 'Campo limpo!' : 'Encerrada'}</Ribbon>
              <p className="mt-1 font-tome text-sm text-parchment/70">{result.res === 'LOST' ? 'A caçada acabou aqui.' : result.res === 'WON' && field ? 'Nenhum chamado de pé.' : 'Caçada encerrada.'}</p>
              {field && <p className="mt-2 font-tome text-2xl font-bold text-[#8affc1]">+{result.xp ?? 0} XP</p>}
              {field && <p className="text-sm text-parchment/80">{result.hunt.tickets} de {result.hunt.total ?? 0} chamados derrotados</p>}
              <p className="mt-2 text-[17px]"><b className="text-gilt">+{result.hunt.earned} pontos de habilidade</b> para distribuir em Skills.</p>
              <p className="mt-1 text-sm text-parchment/75">{result.hunt.kills} comuns · {result.hunt.elites} elites · {result.hunt.tickets} chamados</p>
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
                <p key={id} style={{ color: ITEMS[id as ItemId].color }}>+{n} {ITEMS[id as ItemId].name}</p>
              ))}
              {result.daily === 'repeat' && <p className="mt-1 text-xs text-parchment/60">A recompensa deste chamado já foi coletada hoje.</p>}
            </div>
          )}
          <p className="mt-3 text-xs text-parchment/65">
            {result.hunt && field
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
{!(field && result.res === 'WON') && (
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

const clampJoy = (v: number) => Math.max(-36, Math.min(36, v));

const BAR_IMG = import.meta.glob<string>('../assets/ui/gpt_bar_*.png', { eager: true, query: '?url', import: 'default' });
const bar = (n: string) => BAR_IMG[`../assets/ui/gpt_bar_${n}.png`];

/** Barra da HUD em pixel art: moldura de ferro, preenchimento esticado e, na vida, o escudo por cima. */
function Bar({ label, icon, fill, value, max, extra = 0, low = false, flash = false, hint }: { label: string; icon: PxIconName; fill: 'hp' | 'mana' | 'stamina'; value: number; max: number; extra?: number; low?: boolean; flash?: boolean; hint?: string }) {
  const k = Math.max(0, Math.min(1, value / max));
  return (
    <div className="mt-1">
      <div className="flex items-center gap-1">
        <PxIcon name={icon} className="h-4 w-4" />
        <div
          className={`relative h-4 flex-1 ${flash ? 'animate-pulse' : ''}`}
          role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemax={max}
          style={{ borderStyle: 'solid', borderWidth: '4px 8px', borderImage: `url(${bar('frame')}) 6 10 fill / 4px 8px / 0 stretch`, imageRendering: 'pixelated' }}
        >
          <div className="absolute inset-y-0 left-0 overflow-hidden transition-[width] duration-100" style={{ width: `${k * 100}%` }}>
            <img src={bar(fill)} alt="" className={`h-full w-[200px] max-w-none [image-rendering:pixelated] ${low ? 'brightness-75 saturate-50' : ''}`} style={{ width: '100%', minWidth: '100%' }} />
          </div>
          {extra > 0 && <img src={bar('shield')} alt="" className="absolute inset-y-0 right-0 h-full opacity-80 [image-rendering:pixelated]" style={{ width: `${Math.min(1, extra / max) * 100}%` }} />}
        </div>
      </div>
      <p className={`text-xs ${flash ? 'text-[#ff9f6b]' : 'text-parchment/70'}`}>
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
      className={`px-slot relative grid h-12 w-12 place-items-center overflow-hidden sm:h-14 sm:w-14 ${open ? '' : 'opacity-50'}`}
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
    <div className="absolute inset-0 z-40 grid place-items-center bg-black/60 p-4">
      <div className="hud-frame w-full max-w-md px-6 py-5 text-center" role="alertdialog">{children}</div>
    </div>
  );
}

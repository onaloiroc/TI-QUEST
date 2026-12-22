import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Backpack, BookOpen, Coins, Dumbbell, GitBranch, Hammer, Compass, Network, ScrollText, User } from 'lucide-react';
import GameClock from '../components/GameClock';
import PxIcon from '../components/PxIcon';
import VersionTag from '../components/VersionTag';
import NpcPortrait from '../components/NpcPortrait';
import { useGame, heroLevel } from '../store/gameStore';
import { useActiveCharacter, useCharacterProgress } from '../store/selectors';
import { CLASSES } from '../domain/classes';
import type { Character, Quest } from '../domain/types';
import { gameBus, type InteractTarget } from '../game/bus';
import { buildVillage } from '../game/villageMap';
import { keeperFromId, tipsFor, type VillageState } from '../game/shopkeepers';
import type { WorldData, WorldMob } from '../game/types';
import Grimoire from './Grimoire';
import CharacterProfile from './CharacterProfile';
import { SkillTreeView } from './SkillTree';
import { PDI_STATUS_LABEL, TRAININGS, milestonesOf, pdiPlanOf, stepWhen, type PdiStatus } from '../domain/pdi';
import { ATTRIBUTE_LABELS } from '../domain/classes';
import spriteCredits from '../assets/lpc/credits.json';
import { CLASS_LOOK } from '../domain/appearance';
import { lookOf } from '../store/lookOf';
import { isUnlocked, powersOf, type Power } from '../domain/powers';
import PowerIcon from '../components/PowerIcon';
import { archetypeFor } from '../domain/monsters';
import { difficultyFromPoints, isTicketQuest, ticketState, ticketXpValue } from '../domain/tickets';
import type { ArenaResult } from './Arena';
import { ITEM_LIST } from '../domain/items';
import { armoryOf, attrPointsFree, gearOf, progressOf, TEST_MODE, walletOf } from '../store/gameStore';
import { AttributesPanel, ExamsSection, MonthCheckin, RespecSection, SkillsPanel } from './ProgressPanels';
import { HUNT_RULES, skillCost } from '../domain/skills';
import { availableSkillPoints } from '../domain/skillTree';
import { allExams } from '../store/gameStore';
import { SERVER_MODE } from '../server/config';
import { raidActions, setInVillage, stopLive, useLive, type RaidInfo } from '../server/live';
import { flushSave } from '../server/sync';
import { signOut } from '../server/auth';
import type { LiveHero } from '../game/bus';
import WeaponIcon from '../components/WeaponIcon';
import ItemIcon from '../components/ItemIcon';
import RefineSection from './RefinePanel';
import { canEnterDungeon, describeDungeon, dungeonCost, dungeonLevel } from '../domain/dungeon';
import GearSection from './GearPanel';
import InventoryPanel from './InventoryPanel';
import DuelPanel from './DuelPanel';
import type { DuelTier } from '../domain/duel';
import SoundToggle from '../components/SoundToggle';
import TouchPad from '../components/TouchPad';
import { sound } from '../game/audio';
import { CLASS_WEAPONS, RARITY_COLOR, RARITY_LABEL, WEAPON_TYPES, canUpgrade, equippedWeapon, pendingWeaponRewards, sortWeaponRewards, weaponStats } from '../domain/weapons';
import { PlayerQuestActions, lastGmNote } from '../components/quests';
import MonsterFace, { type FaceId } from '../components/MonsterFace';
import type { Appearance } from '../domain/appearance';
import { OPEN, PLAYER_TURN, isOverdue } from '../domain/missions';

// O Phaser só é carregado quando o mundo abre (mantém o resto do app leve).

const GameCanvas = lazy(() => import('../game/GameCanvas'));
const ArenaScreen = lazy(() => import('./Arena'));
const ExamScreen = lazy(() => import('./ExamScreen'));

type PanelId = 'ficha' | 'missoes' | 'grimorio' | 'skills' | 'torre' | 'academia' | 'creditos' | 'arena' | 'masmorra' | 'loja' | 'ferreiro' | 'atributos' | 'arvore' | 'inventario';
type Dialog = { speaker: string; lines: string[]; actions?: Array<{ label: string; primary?: boolean; run: () => void }>;
  /**
   * Quem fala, para o retrato ao lado do texto. `art` é o desenho em `assets/ui/retratos_npc` (o lugar, no dono;
   * a classe, no colega) e `look` é a reserva recortada da folha LPC; `face` é monstro de chamado.
   */
  art?: string; look?: Appearance; face?: FaceId };
/** hunt = mapa aberto; field = Campo dos Chamados (os chamados prontos do herói, todos juntos). */
type BattleSetup = { questId: string; practice: boolean; hunt?: boolean; field?: boolean; raid?: RaidInfo; depth?: number; duel?: { foe: Character; tier: DuelTier } };

const DIFFICULTY: Record<Quest['difficulty'], string> = { EASY: 'Fraco', MEDIUM: 'Comum', HARD: 'Perigoso', BOSS: 'Chefe' };
const STATUS: Partial<Record<Quest['status'], string>> = {
  AVAILABLE: 'Disponível', ASSIGNED: 'Atribuída', IN_PROGRESS: 'Em andamento', AWAITING_VALIDATION: 'Aguardando o Mestre', NEEDS_CHANGES: 'O Mestre pediu ajustes', APPROVED: 'Concluída', REJECTED: 'Recusada pelo Mestre',
};

/** Ícones do menu em pixel art (Kyrise, CC-BY 4.0; tools/build_ui.py). */
const UI_ICONS = import.meta.glob<string>('../assets/ui/icon_*.png', { eager: true, query: '?url', import: 'default' });
const MENU_ICON = (id: string): string | undefined => UI_ICONS[`../assets/ui/icon_${id}.png`];

type MenuGroup = 'heroi' | 'vila' | 'jogo';
const MENU_GROUPS: Array<{ id: MenuGroup; label: string }> = [
  { id: 'heroi', label: 'Herói' },
  { id: 'vila', label: 'Vila' },
  { id: 'jogo', label: 'Jogo' },
];

const MENU: Array<{ id: PanelId; label: string; key: string; icon: typeof User; group: MenuGroup }> = [
  { id: 'inventario', label: 'Inventário', key: 'I', icon: Backpack, group: 'heroi' },
  { id: 'ficha', label: 'Ficha', key: 'C', icon: User, group: 'heroi' },
  { id: 'atributos', label: 'Atributos', key: 'T', icon: Dumbbell, group: 'heroi' },
  { id: 'skills', label: 'Skills', key: 'K', icon: Network, group: 'heroi' },
  { id: 'arvore', label: 'Árvore', key: 'V', icon: GitBranch, group: 'heroi' },
  { id: 'missoes', label: 'Missões', key: 'M', icon: ScrollText, group: 'vila' },
  { id: 'grimorio', label: 'Grimório', key: 'G', icon: BookOpen, group: 'vila' },
  { id: 'loja', label: 'Botica', key: 'B', icon: Coins, group: 'vila' },
  { id: 'ferreiro', label: 'Ferreiro', key: 'F', icon: Hammer, group: 'vila' },
];

/** O que cada aviso do menu quer dizer (para quem usa leitor de tela e para a dica do mouse). */
const BADGE_TEXT: Partial<Record<PanelId, (n: number) => string>> = {
  atributos: (n) => `${n} ${n === 1 ? 'ponto' : 'pontos'} para distribuir`,
  skills: (n) => `${n} ${n === 1 ? 'ponto' : 'pontos'} de habilidade, dá para subir um poder`,
  arvore: (n) => `${n} ${n === 1 ? 'ponto' : 'pontos'} na árvore`,
  missoes: (n) => `${n} ${n === 1 ? 'coisa esperando' : 'coisas esperando'} você`,
};

/** Número vermelho no canto: tem algo esperando a pessoa. */
function Badge({ n }: { n: number }) {
  return (
    <span aria-hidden className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full border border-[#2c0f07] bg-[#b3261e] px-1 font-tome text-xs leading-none text-white shadow-[0_1px_0_#000]">
      {n > 99 ? '99+' : n}
    </span>
  );
}

/** Um botão do menu da vila: ícone na moldura, tecla de atalho no canto, aviso em número e o nome embaixo. */
function MenuSlot({ label, hotkey, badge = 0, badgeText, note, onClick, children }: {
  label: string; hotkey?: string; badge?: number; badgeText?: string; note?: string; onClick: () => void; children: ReactNode;
}) {
  const extra = [badge > 0 ? badgeText : null, note].filter(Boolean).join(' · ');
  const name = `${label}${extra ? ` — ${extra}` : ''}${hotkey ? ` (tecla ${hotkey})` : ''}`;
  return (
    <button type="button" onClick={onClick} className="group flex w-[4.1rem] flex-col sm:w-[4.6rem] items-center gap-0.5 focus:outline-none" title={name} aria-label={name}>
      <span className="px-slot relative grid h-14 w-14 place-items-center transition group-hover:brightness-125 group-focus-visible:ring-2 group-focus-visible:ring-gilt">
        {children}
        {hotkey && <span aria-hidden className="absolute -bottom-1 -right-1 min-w-4 rounded-sm border border-gilt/50 bg-[#1a0d06] px-0.5 text-center font-tome text-xs leading-[14px] text-gilt">{hotkey}</span>}
        {badge > 0 && <Badge n={badge} />}
      </span>
      <span className="text-center font-tome text-xs font-semibold leading-tight text-parchment [text-shadow:0_1px_0_#000]">{label}</span>
    </button>
  );
}

/** Qual janela cada lugar da vila abre. Fica fora do componente porque o dono do lugar também usa. */
const PANEL_DO_LUGAR: Record<string, PanelId> = {
  taverna: 'missoes', biblioteca: 'grimorio', torre: 'torre', academia: 'academia',
  arena: 'arena', masmorra: 'masmorra', ferreiro: 'ferreiro', botica: 'loja',
};

export default function World() {
  const active = useActiveCharacter();
  const role = useGame((s) => s.session.role);
  if (role === 'GAME_MASTER') return <Navigate to="/" replace />;
  if (!active) return <Navigate to="/characters" replace />;
  return <WorldScreen />;
}

function WorldScreen() {
  const active = useActiveCharacter()!;
  const characters = useGame((s) => s.characters);
  const gearState = useGame((s) => s.gear);
  const quests = useGame((s) => s.quests);
  const ledger = useGame((s) => s.ledger);
  const publicLevels = useGame((s) => s.publicLevels);
  const logout = useGame((s) => s.logout);
  const progress = useCharacterProgress(active.id);
  const navigate = useNavigate();

  const wallets = useGame((s) => s.wallets);
  const armory = useGame((s) => s.armory[active.id]);
  const progressMap = useGame((s) => s.progress);
  const pointsState = useGame((s) => s);

  const [panel, setPanel] = useState<PanelId | null>(null);
  // Som de fundo da vila (noite com grilos e lanternas) e um toque ao abrir cada painel.
  useEffect(() => {
    sound.ambient('vila');
    return () => sound.ambient(null);
  }, []);
  useEffect(() => {
    if (panel) sound.play(panel === 'grimorio' ? 'book' : 'ui', { vol: 0.5 });
  }, [panel]);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [battle, setBattle] = useState<BattleSetup | null>(null);
  const [exam, setExam] = useState<string | null>(null);
  const customExams = useGame((s) => s.customExams);

  // Só os chamados do herói: fechados (prontos, valem XP) e em andamento (adormecidos, treino).
  const mobs = useMemo(() => quests.filter((q) => {
    const st = ticketState(q, ledger, active.id);
    return st === 'pronto' || st === 'aberto';
  }), [quests, ledger, active.id]);
  /** Chamados prontos, congelados no momento em que o Campo abre (o XP coletado durante a luta não reinicia a arena). */
  const [fieldQuests, setFieldQuests] = useState<Quest[]>([]);
  const openField = useCallback(() => {
    setFieldQuests(quests.filter((q) => ticketState(q, ledger, active.id) === 'pronto'));
    setPanel(null);
    setDialog(null);
    setBattle({ questId: '', practice: false, hunt: true, field: true });
  }, [quests, ledger, active.id]);

  const worldMobs = useMemo<WorldMob[]>(() => mobs.map((q) => {
    const st = ticketState(q, ledger, active.id);
    return {
      id: q.id, title: q.title, difficulty: q.points !== undefined ? difficultyFromPoints(q.points) : q.difficulty,
      archetype: archetypeFor(`${q.title} ${q.region}`).id, state: st === 'pronto' ? 'pronto' as const : 'aberto' as const, points: q.points, xp: ticketXpValue(q),
    };
  }), [mobs, ledger, active.id]);

  // Os dados do mundo são montados uma vez ao entrar.
  const [worldData] = useState<WorldData>(() => ({
    map: buildVillage(),
    player: { id: active.id, name: active.employeeDisplayName, classId: active.classId, appearance: { ...(active.appearance ?? CLASS_LOOK[active.classId]), gear: gearOf(gearState, active.id).equipped } },
    // Modo servidor (T92): a vila mostra só quem está online, ao vivo. Demonstração: colegas passeando sozinhos.
    npcs: SERVER_MODE ? [] : characters
      .filter((c) => c.id !== active.id && c.isActive)
      .map((c) => ({ id: c.id, name: c.employeeDisplayName, classId: c.classId, level: heroLevel(ledger, publicLevels, c.id), appearance: lookOf(c, gearState) })),
    mobs: worldMobs,
  }));
  // Equipou ou tirou uma peça no Ferreiro: o herói na vila troca de visual na hora.
  const playerGear = gearState?.[active.id]?.equipped;
  const firstLook = useRef(true);
  useEffect(() => {
    if (firstLook.current) { firstLook.current = false; return; }
    gameBus.emit('look', { ...(active.appearance ?? CLASS_LOOK[active.classId]), gear: playerGear ?? {} });
  }, [playerGear, active.appearance, active.classId]);
  // Chamado novo (webhook do GRTI) ou XP coletado: a ponte se atualiza sem recarregar a vila.
  const firstMobs = useRef(true);
  useEffect(() => {
    if (firstMobs.current) { firstMobs.current = false; return; }
    gameBus.emit('mobs', worldMobs);
  }, [worldMobs]);

  // Vila ao vivo (T92): quem está online vira herói no mapa. Muda a lista só quando alguém entra ou sai;
  // os passos vão direto para a vila (livePos).
  const liveOnline = useLive((s) => s.online);
  const rosterKey = Object.keys(liveOnline).filter((id) => id !== active.id).sort().join(',');
  const roster = useMemo<LiveHero[]>(() => {
    if (!SERVER_MODE) return [];
    return rosterKey ? rosterKey.split(',').flatMap((id) => {
      const c = characters.find((x) => x.id === id);
      const p = useLive.getState().online[id];
      if (!c || !p) return [];
      return [{ ...p, name: c.employeeDisplayName, classId: c.classId, level: heroLevel(ledger, publicLevels, c.id),
        appearance: lookOf(c, gearState) }];
    }) : [];
  }, [rosterKey, characters, ledger, publicLevels, gearState]);
  useEffect(() => {
    if (!SERVER_MODE) return;
    gameBus.emit('liveRoster', roster);
    return gameBus.on('villageReady', () => gameBus.emit('liveRoster', roster));
  }, [roster]);

  const paused = panel !== null || dialog !== null || battle !== null || exam !== null;
  const startBattle = useCallback((questId: string, practice: boolean) => {
    setDialog(null);
    setPanel(null);
    setBattle({ questId, practice });
  }, []);
  useEffect(() => gameBus.emit('input', !paused), [paused]);
  useEffect(() => gameBus.on('hint', setHint), []);
  useEffect(() => gameBus.emit('overlay', battle !== null), [battle]);

  /**
   * O que os donos dos lugares enxergam do herói (T115). Só leitura: a conversa comenta o estado, nunca o muda.
   * Fica aqui porque é a única tela que tem o store inteiro à mão; `shopkeepers.ts` recebe pronto e continua puro.
   */
  const villageState = useMemo<VillageState>(() => {
    const w = walletOf(wallets, active.id);
    const prog = progressOf(progressMap, active.id);
    const arma = equippedWeapon(active.classId, active.weapon);
    let prontos = 0;
    let abertos = 0;
    for (const q of quests) {
      const st = ticketState(q, ledger, active.id);
      if (st === 'pronto') prontos++;
      else if (st === 'aberto') abertos++;
    }
    return {
      level: progress.level,
      skillPoints: prog.skillPoints,
      attrPoints: attrPointsFree(pointsState, active.id),
      gold: w.gold,
      potions: (w.items.pocao_vida ?? 0) + (w.items.pocao_mana ?? 0),
      elixirs: w.items.elixir ?? 0,
      rarity: armory?.rarity[arma] ?? 'comum',
      prontos,
      abertos,
    };
  }, [wallets, progressMap, pointsState, armory, active.id, active.classId, active.weapon, progress.level, quests, ledger]);

  // Avisos do menu: pontos para gastar e missões que dependem da pessoa
  const badges = useMemo<Partial<Record<PanelId, number>>>(() => {
    const pr = progressOf(progressMap, active.id);
    const sobePoder = powersOf(active.classId).some((p) => isUnlocked(p, progress.level) && pr.skillPoints >= skillCost((pr.skillLevels[p.id] ?? 1) + 1));
    const ajustes = quests.filter((q) => q.status === 'NEEDS_CHANGES' && q.assignedCharacterIds.includes(active.id)).length;
    return {
      atributos: villageState.attrPoints,
      skills: sobePoder ? pr.skillPoints : 0,
      arvore: availableSkillPoints(active, progress.level),
      missoes: villageState.prontos + ajustes,
    };
  }, [progressMap, active, progress.level, quests, villageState]);
  // No botão do menu: quantos botões têm aviso (e não a soma dos pontos, que vira um número enorme)
  const waiting = Object.values(badges).filter((v) => (v ?? 0) > 0).length;

  const onInteract = useCallback(
    (t: InteractTarget) => {
      if (t.kind === 'place') {
        setPanel(PANEL_DO_LUGAR[t.id]!);
      } else if (t.kind === 'npc') {
        // Dono do lugar (T114): se apresenta e abre a janela pelo botão, em vez da porta abrir sozinha.
        const dono = keeperFromId(t.id);
        if (dono) {
          setDialog({
            speaker: dono.name,
            art: dono.place,
            look: dono.look,
            // A apresentação é sempre a mesma; o que muda é a dica no fim, tirada do estado do herói.
            lines: [...dono.lines, ...tipsFor(dono, villageState)],
            // Fecha a fala junto: senão a caixa fica atrás do painel e reaparece quando ele fecha.
            actions: [{ label: dono.enter, primary: true, run: () => { setDialog(null); setPanel(PANEL_DO_LUGAR[dono.place]!); } }],
          });
          return;
        }
        const c = characters.find((x) => x.id === t.id);
        if (!c) return;
        const lvl = heroLevel(ledger, publicLevels, c.id);
        setDialog({
          speaker: c.employeeDisplayName,
          art: c.classId,
          look: lookOf(c, gearState),
          lines: [
            `Saudações! Sou ${c.employeeDisplayName}, ${CLASSES[c.classId].name}, nível ${lvl}.`,
            c.title ? `Na guilda me chamam de “${c.title}”.` : 'Ainda não conquistei um título nesta temporada.',
            CLASSES[c.classId].tagline,
          ],
        });
      } else {
        const q = quests.find((x) => x.id === t.id);
        if (!q) return;
        const a = archetypeFor(`${q.title} ${q.region}`);
        const st = ticketState(q, ledger, active.id);
        const readyCount = quests.filter((x) => ticketState(x, ledger, active.id) === 'pronto').length;
        const diff = q.points !== undefined ? difficultyFromPoints(q.points) : q.difficulty;
        const pts = q.points !== undefined ? `${q.points} pontos` : 'sem pontuação';
        if (st === 'pronto') {
          setDialog({
            speaker: diff === 'BOSS' ? 'Chefe à vista!' : 'Um chamado seu virou monstro',
            face: a.id,
            lines: [
              `${a.name} nasceu do chamado “${q.title}”, fechado com ${pts}.`,
              `Derrote-o para ganhar +${ticketXpValue(q)} XP. ${DIFFICULTY[diff]}${diff === 'BOSS' ? ': chamados de 8 pontos ou mais viram chefes' : ''}.`,
            ],
            actions: [
              { label: 'Enfrentar', primary: true, run: () => startBattle(q.id, false) },
              ...(readyCount > 1 ? [{ label: `Campo dos Chamados (${readyCount})`, run: openField }] : []),
              { label: 'Treinar (sem XP)', run: () => startBattle(q.id, true) },
            ],
          });
        } else {
          setDialog({
            speaker: 'Monstro adormecido',
            face: a.id,
            lines: [
              `${a.name} é o chamado “${q.title}” (${pts}), ainda em andamento.`,
              `Quando ele for fechado e pontuado, o monstro acorda e vale +${ticketXpValue(q)} XP. Por enquanto, dá para treinar contra ele.`,
            ],
            actions: [{ label: 'Treinar (sem XP)', primary: true, run: () => startBattle(q.id, true) }],
          });
        }
      }
    },
    [characters, ledger, publicLevels, quests, startBattle, active.id, openField, villageState, gearState],
  );
  useEffect(() => gameBus.on('interact', onInteract), [onInteract]);

  // Vila ao vivo (T106): entrou na tela do jogo, aparece para os outros; foi para o painel ou saiu, some.
  useEffect(() => {
    if (!SERVER_MODE) return;
    setInVillage(true);
    return () => setInVillage(false);
  }, []);

  /** Sair do jogo (Esc → Sair): salva, some da vila e volta para a tela de login. */
  const exitGame = async () => {
    if (!SERVER_MODE) { logout(); navigate('/characters'); return; }
    await flushSave().catch(() => undefined);
    stopLive();
    await signOut();
    window.location.assign('/');
  };

  // Atalhos de teclado.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // O alvo nem sempre é um elemento: tecla disparada sobre o `window` (ou por script) chega com `target` sem
      // `closest`, e aí o atalho inteiro morria com TypeError.
      const el = e.target instanceof Element ? e.target : null;
      if (battle || exam) return;
      if (el?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (e.key === 'Escape') {
        if (dialog) setDialog(null);
        else if (panel) setPanel(null);
        else setMenuOpen((v) => !v);
        return;
      }
      if (dialog && !dialog.actions && (e.key === 'e' || e.key === 'E' || e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        setDialog(null);
        return;
      }
      if (dialog) return;
      const item = MENU.find((m) => m.key.toLowerCase() === e.key.toLowerCase());
      if (item) setPanel((p) => (p === item.id ? null : item.id));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialog, panel, battle, exam]);

  const cls = CLASSES[active.classId];

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#1b2a14] font-fell text-parchment">
      <Suspense fallback={<div className="grid h-full place-items-center font-tome text-xl text-gilt">Abrindo os portões da vila…</div>}>
        <GameCanvas data={worldData} />
      </Suspense>
      <VersionTag className="fixed bottom-1 left-2 z-10" />

      {/* HUD: personagem */}
      {/* HUD de cima: herói à esquerda e temporada à direita na MESMA linha, senão em tela estreita um cobre o outro */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3 sm:p-4" style={{ paddingTop: 'max(12px, env(safe-area-inset-top))' }}>
        <div className="hud-frame pointer-events-auto flex min-w-0 items-center gap-3 px-3 py-2">
          <div className="grid h-11 w-11 place-items-center rounded-md border-2 border-gilt/70 bg-black/40 font-tome text-lg font-bold text-gilt" aria-label={`Nível ${progress.level}`}>
            {progress.level}
          </div>
          <div className="min-w-0">
            <p className="truncate font-tome text-sm font-bold text-parchment">{active.employeeDisplayName}</p>
            <p className="truncate text-xs text-parchment/70">{cls.name}</p>
            <div className="mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-black/50 ring-1 ring-gilt/40 sm:w-36" role="progressbar" aria-valuenow={progress.intoLevel} aria-valuemax={progress.needed} aria-label="Experiência">
              <div className="h-full bg-gradient-to-r from-[#c9a24a] to-[#f6e3a1]" style={{ width: `${progress.ratio * 100}%` }} />
            </div>
          </div>
        </div>

        {/* Temporada e som */}
        <div className="flex max-w-[62%] shrink-0 flex-wrap items-start justify-end gap-2 sm:max-w-none">
        {TEST_MODE && <span className="hud-frame px-2 py-1 font-tome text-xs font-bold uppercase tracking-widest text-[#ff9f43]" title="Versão de teste: 9.999 moedas e raridade livre no Ferreiro">Modo teste</span>}
        <SoundToggle className="pointer-events-auto" />
        {SERVER_MODE && <LiveCount meId={active.id} />}
        <div className="hud-frame px-3 py-2 text-right">
          {/* Em tela de celular sobra só o relógio: o nome da temporada espremia o painel do herói */}
          <p className="hidden font-tome text-xs font-bold uppercase tracking-widest text-gilt sm:block">Season 1</p>
          <p className="hidden text-xs text-parchment/80 sm:block">A Era das Guildas</p>
          <GameClock />
        </div>
        </div>
      </div>

      {/* Aviso de interação */}
      {hint && !paused && (
        <div className="pointer-events-none absolute inset-x-0 bottom-28 flex justify-center px-4">
          <div className="hud-frame flex items-center gap-2 px-4 py-2 text-sm">
            <kbd className="rounded border border-gilt/60 bg-black/40 px-1.5 font-tome text-xs text-gilt">E</kbd>
            <span>{hint}</span>
          </div>
        </div>
      )}

      {/* Celular: direcional e botão de interagir (a vila não anda por clique) */}
      {!paused && <TouchPad />}

      {/* Ajuda de controles */}
      {!paused && (
        <p className="pointer-events-none absolute bottom-4 left-4 hidden text-xs text-parchment/70 [text-shadow:0_1px_2px_#000] md:block">
          Setas ou WASD para andar · E para interagir
        </p>
      )}

      {/* Barra de poderes */}
      {!paused && <PowerBar classId={active.classId} level={progress.level} />}

      {/* Menu flutuante: três grupos (herói, vila, jogo); o número vermelho avisa o que está esperando a pessoa */}
      <nav className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 p-4 [&>*]:pointer-events-auto" style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }} aria-label="Menu do jogo">
        {menuOpen && (
          <div className="hud-frame flex max-h-[70vh] max-w-[95vw] flex-wrap items-start justify-center gap-x-4 gap-y-2 overflow-y-auto">
            {MENU_GROUPS.map((g, gi) => (
              <section key={g.id} aria-labelledby={`menu-${g.id}`} className={gi > 0 ? 'sm:border-l sm:border-gilt/25 sm:pl-4' : ''}>
                <h2 id={`menu-${g.id}`} className="mb-1 text-center font-tome text-xs uppercase tracking-widest text-gilt/80">{g.label}</h2>
                <div className="flex flex-wrap justify-center gap-1">
                  {MENU.filter((m) => m.group === g.id).map(({ id, label, key, icon: Icon }) => (
                    <MenuSlot key={id} label={label} hotkey={key} badge={badges[id] ?? 0} badgeText={BADGE_TEXT[id]?.(badges[id] ?? 0)} onClick={() => { setPanel(id); setMenuOpen(false); }}>
                      {MENU_ICON(id) ? <img src={MENU_ICON(id)} alt="" className="px-icon h-9 w-9 transition group-hover:-translate-y-0.5" /> : <Icon className="h-6 w-6 text-gilt" />}
                    </MenuSlot>
                  ))}
                  {g.id === 'jogo' && (
                    <>
                      <MenuSlot label="Painel" note="Minhas missões e Meu PDI (continua com o mesmo herói)" onClick={() => navigate('/missions')}>
                        <img src={MENU_ICON('missoes')} alt="" className="px-icon h-9 w-9 transition group-hover:-translate-y-0.5" />
                      </MenuSlot>
                      <MenuSlot label="Créditos" note="Arte e sons usados no jogo" onClick={() => { setPanel('creditos'); setMenuOpen(false); }}>
                        <img src={MENU_ICON('creditos')} alt="" className="px-icon h-9 w-9 transition group-hover:-translate-y-0.5" />
                      </MenuSlot>
                      <MenuSlot label="Trocar herói" onClick={() => { logout(); navigate('/characters'); }}>
                        <img src={MENU_ICON('trocar')} alt="" className="px-icon h-9 w-9 transition group-hover:-translate-y-0.5" />
                      </MenuSlot>
                      <MenuSlot label="Sair" note="Salva e desconecta" onClick={() => void exitGame()}>
                        <PxIcon name="fechar" className="h-8 w-8" />
                      </MenuSlot>
                    </>
                  )}
                </div>
              </section>
            ))}
          </div>
        )}
        <button
          onClick={() => setMenuOpen((v) => !v)}
          aria-expanded={menuOpen}
          aria-label={menuOpen ? 'Fechar menu' : 'Abrir menu'}
          aria-describedby={!menuOpen && waiting > 0 ? 'menu-avisos' : undefined}
          title={`${menuOpen ? 'Fechar menu' : 'Abrir menu'} (Esc)`}
          className={`${menuOpen ? 'px-slot px-slot-sel' : 'px-slot'} relative grid h-16 w-16 place-items-center transition hover:brightness-125 focus:outline-none focus-visible:ring-4 focus-visible:ring-gilt/50`}
        >
          {/* Aberto ou fechado é o mesmo ícone (o X fica só para "Sair"); aberto, a moldura acende */}
          <img src={MENU_ICON('menu')} alt="" className="px-icon h-10 w-10" />
          {!menuOpen && waiting > 0 && <Badge n={waiting} />}
          <span className="sr-only">Menu</span>
          {!menuOpen && waiting > 0 && <span id="menu-avisos" className="sr-only">{waiting} {waiting === 1 ? 'botão com aviso' : 'botões com aviso'} no menu</span>}
        </button>
      </nav>

      {dialog && <DialogBox dialog={dialog} onClose={() => setDialog(null)} />}
      {!panel && !battle && !exam && <MonthCheckin characterId={active.id} />}
      {exam && (() => {
        const e = allExams(customExams).find((x) => x.id === exam);
        return e ? (
          <Suspense fallback={null}>
            <ExamScreen exam={e} characterId={active.id} onClose={() => setExam(null)} />
          </Suspense>
        ) : null;
      })()}
      {panel && (
        <PanelWindow title={PANEL_TITLES[panel]} panel={panel} onClose={() => setPanel(null)} wide={panel === 'grimorio' || panel === 'ficha' || panel === 'academia' || panel === 'inventario' || panel === 'arvore' || panel === 'arena'}>
          <PanelContent id={panel} characterId={active.id} mobs={mobs} onOpen={(id) => setPanel(id)} onFight={(id) => startBattle(id, false)} onExam={(id) => { setPanel(null); setExam(id); }} onDuel={(foe, tier) => { setPanel(null); setBattle({ questId: '', practice: true, duel: { foe, tier } }); }} onHunt={(depth) => { setPanel(null); setBattle({ questId: '', practice: false, hunt: true, depth }); }} onField={openField} />
        </PanelWindow>
      )}
      {SERVER_MODE && !battle && <RaidLayer meId={active.id} onStart={(r) => { setPanel(null); setDialog(null); setBattle({ questId: '', practice: false, hunt: true, field: true, raid: r }); }} />}
      {battle?.hunt && (
        <Suspense fallback={<div className="fixed inset-0 z-30 grid place-items-center bg-black/80 font-tome text-xl text-gilt">{battle.raid ? 'Entrando na raid…' : battle.field ? 'Abrindo o Campo dos Chamados…' : 'Saindo para a caça…'}</div>}>
          <ArenaScreen
            quest={null}
            tickets={battle.field ? fieldQuests : []}
            field={!!battle.field}
            raid={battle.raid ?? null}
            depth={battle.depth ?? 1}
            character={active}
            level={progress.level}
            practice={false}
            onExit={() => setBattle(null)}
          />
        </Suspense>
      )}
      {battle?.duel && (
        <Suspense fallback={<div className="fixed inset-0 z-30 grid place-items-center bg-black/80 font-tome text-xl text-gilt">Chamando a sombra…</div>}>
          <ArenaScreen quest={null} duel={battle.duel} character={active} level={progress.level} practice onExit={() => { setBattle(null); setPanel('arena'); }} />
        </Suspense>
      )}
      {battle && !battle.hunt && !battle.duel && (() => {
        const q = quests.find((x) => x.id === battle.questId);
        if (!q) return null;
        return (
          <Suspense fallback={<div className="fixed inset-0 z-30 grid place-items-center bg-black/80 font-tome text-xl text-gilt">Preparando a arena…</div>}>
            <ArenaScreen
              quest={q}
              character={active}
              level={progress.level}
              practice={battle.practice}
              onExit={(r: ArenaResult) => {
                setBattle(null);
                if (r === 'FLED') setHint(null);
              }}
            />
          </Suspense>
        );
      })()}
    </div>
  );
}

const PANEL_TITLES: Record<PanelId, string> = {
  ficha: 'Ficha do Personagem',
  missoes: 'Quadro de Missões · Taverna',
  grimorio: 'Biblioteca Antiga',
  skills: 'Skills · Níveis de Habilidade',
  arvore: 'Árvore de Skills',
  torre: 'Torre do Arauto',
  academia: 'Academia Arcana · PDI e Treinamentos',
  creditos: 'Créditos da Arte',
  arena: 'Arena dos Duelos',
  masmorra: 'Masmorra · Campos de Caça',
  loja: 'Botica da Vila',
  ferreiro: 'Ferreiro da Guilda',
  inventario: 'Inventário',
  atributos: 'Atributos de Combate',
};

/**
 * Interior de cada lugar, atrás do conteúdo da janela (T132). Todas as janelas eram a mesma tábua, então Botica e
 * Grimório tinham exatamente a mesma cara; agora cada uma abre no cômodo dela. Quem não tem cena fica na madeira.
 */
const INTERIOR_ART = import.meta.glob<string>('../assets/ui/interiores/*.png', { eager: true, query: '?url', import: 'default' });
/** Ficha, atributos, skills, árvore e créditos não são um lugar da vila: todos abrem na mesma sala de estudos. */
const CENA_DO_PAINEL: Record<PanelId, string> = {
  loja: 'loja', grimorio: 'grimorio', missoes: 'missoes', ferreiro: 'ferreiro', academia: 'academia',
  torre: 'torre', arena: 'arena', masmorra: 'masmorra', inventario: 'inventario',
  ficha: 'estudo', atributos: 'estudo', skills: 'estudo', arvore: 'estudo', creditos: 'estudo',
};
const INTERIOR = (id: PanelId): string | undefined => INTERIOR_ART[`../assets/ui/interiores/${CENA_DO_PAINEL[id]}.png`];

function PanelWindow({ title, panel, onClose, wide, children }: { title: string; panel: PanelId; onClose: () => void; wide?: boolean; children: ReactNode }) {
  const cena = INTERIOR(panel);
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/55 p-3 sm:p-6" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className={`hud-frame relative flex max-h-full w-full flex-col ${wide ? 'max-w-6xl' : 'max-w-2xl'}`}
      >
        {cena && (
          // `inset-0` aqui é o miolo, não a moldura: absolute mede pelo padding box, então a madeira com ferragens
          // continua inteira por cima. O escuro é mais forte no meio, que é onde o texto cai.
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 -z-10"
            style={{
              backgroundImage: `radial-gradient(ellipse at center, rgba(10,8,6,0.88) 26%, rgba(10,8,6,0.55) 100%), url(${cena})`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
              imageRendering: 'pixelated',
            }}
          />
        )}
        <header className="px-title -mx-2 -mt-2 flex items-center justify-between gap-3">
          <h2 className="font-gothic text-2xl leading-none text-[#ffd36b] [text-shadow:0_2px_0_#000] sm:text-3xl">{title}</h2>
          <button onClick={onClose} className="px-btn grid h-8 w-8 place-items-center !px-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-gilt" aria-label="Fechar (Esc)">
            <PxIcon name="fechar" className="h-5 w-5" />
          </button>
        </header>
        <div className="min-h-0 overflow-y-auto p-2 sm:p-3">{children}</div>
      </section>
    </div>
  );
}

function PanelContent({ id, characterId, mobs, onOpen, onFight, onExam, onHunt, onField, onDuel }: { onDuel: (foe: Character, tier: DuelTier) => void; id: PanelId; characterId: string; mobs: Quest[]; onOpen: (id: PanelId) => void; onFight: (questId: string) => void; onExam: (examId: string) => void; onHunt: (depth: number) => void; onField: () => void }) {
  switch (id) {
    case 'ficha':
      return <div className="font-sans"><CharacterProfile id={characterId} embedded /></div>;
    case 'missoes':
      return <QuestBoard characterId={characterId} />;
    case 'grimorio':
      return <div className="font-sans"><Grimoire /></div>;
    case 'torre':
      return <TowerPanel mobs={mobs} characterId={characterId} onFight={onFight} onField={onField} />;
    case 'loja':
      return <ShopPanel characterId={characterId} />;
    case 'ferreiro':
      return <SmithPanel characterId={characterId} onInventory={() => onOpen('inventario')} />;
    case 'inventario':
      return <InventoryPanel characterId={characterId} />;
    case 'academia':
      return <AcademyPanel characterId={characterId} onExam={onExam} />;
    case 'creditos':
      return <CreditsPanel />;
    case 'arena':
      return <DuelPanel characterId={characterId} onDuel={onDuel} />;
    case 'masmorra':
      return <HuntPanel characterId={characterId} onHunt={onHunt} />;
    case 'skills':
      return <SkillsPanel characterId={characterId} />;
    case 'atributos':
      return <AttributesPanel characterId={characterId} />;
    case 'arvore':
      // A árvore nasceu na tela do app (tema neon) e aqui ela está dentro da vila: `px-mundo` troca os tokens
      // dela por madeira e pergaminho, sem duplicar o componente (T134).
      return <div className="px-mundo"><SkillTreeView characterId={characterId} embedded /></div>;
  }
}

function Notice({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-start gap-4 py-4 text-[17px] leading-relaxed text-parchment/90">
      <span className="text-gilt">{icon}</span>
      <p>{children}</p>
    </div>
  );
}

function QuestBoard({ characterId }: { characterId: string }) {
  const quests = useGame((s) => s.quests).filter((q) => q.assignedCharacterIds.includes(characterId) && q.status !== 'CANCELLED');
  if (quests.length === 0) return <Notice icon={<ScrollText className="h-8 w-8" />}>Nenhum pergaminho com o seu nome no quadro. O Mestre distribui missões na revisão semanal.</Notice>;
  // Primeiro o que está na vez do jogador, depois o que aguarda o Mestre, por fim as encerradas.
  const order = (q: Quest) => (PLAYER_TURN.has(q.status) ? 0 : OPEN.has(q.status) ? 1 : 2);
  const now = Date.now();
  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {[...quests].sort((a, b) => order(a) - order(b)).map((q, i) => (
        <li
          key={q.id}
          className={`parchment relative rounded-sm px-5 pb-4 pt-6 shadow-[0_8px_16px_rgba(0,0,0,.45)] ${OPEN.has(q.status) ? '' : 'opacity-70'}`}
          style={{ transform: `rotate(${(i % 3) - 1}deg)` }}
        >
          <span className="absolute left-1/2 top-1.5 h-3 w-3 -translate-x-1/2 rounded-full bg-[#8e1b12] shadow" aria-hidden />
          <p className="font-tome text-base font-bold leading-snug text-ink">{q.title}</p>
          <p className="mt-1 text-sm text-ink/70">
            {q.region}
            {isTicketQuest(q) && <> · Chamado do GRTI{q.points !== undefined ? ` (${q.points} pts)` : ''}</>}
            {q.linkedPdiMilestoneId && <> · Marco do PDI</>}
          </p>
          <p className="mt-2 text-[15px] leading-snug text-ink/90">{q.description}</p>
          <div className="mt-3 flex items-center justify-between text-sm text-ink">
            <span>{STATUS[q.status] ?? q.status}{isOverdue(q, now) ? ' · prazo vencido' : ''}</span>
            <span className="font-tome font-bold text-[#7a1f12]">+{q.xpReward} XP</span>
          </div>
          {q.status === 'NEEDS_CHANGES' && lastGmNote(q)?.note && (
            <p className="mt-2 border-l-2 border-[#7a1f12]/60 pl-2 text-sm italic text-ink/85">“{lastGmNote(q)!.note}”</p>
          )}
          {OPEN.has(q.status) && (
            <div className="mt-3 border-t border-ink/20 pt-3">
              <PlayerQuestActions quest={q} tone="parchment" />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

const PDI_STATUS_CLS: Record<PdiStatus, string> = {
  PENDENTE: 'text-ink/50',
  EM_ANDAMENTO: 'text-[#7a1f12]',
  CONCLUIDO: 'text-[#2f6b2a]',
};

function AcademyPanel({ characterId, onExam }: { characterId: string; onExam: (examId: string) => void }) {
  const allMilestones = useGame((s) => s.pdiMilestones);
  const plans = useGame((s) => s.pdiPlans);
  const milestones = milestonesOf(allMilestones, characterId);
  const plan = pdiPlanOf(plans, characterId);
  return (
    <div className="space-y-6">
      <ExamsSection characterId={characterId} onStart={onExam} />
      <section>
        <h3 className="font-tome text-base font-bold text-gilt">Sua Jornada · PDI</h3>
        <p className="mt-1 text-sm text-parchment/70">{plan ? `Meta: ${plan.goal}.` : 'O Mestre ainda vai escrever sua meta com você.'}</p>
        <ol className="mt-3 grid gap-3 sm:grid-cols-3">
          {milestones.map((m) => (
            <li key={m.id} className="parchment rounded-sm px-4 pb-3 pt-4 shadow-[0_6px_14px_rgba(0,0,0,.4)]">
              <p className="font-tome text-sm font-bold text-ink">{stepWhen(m)}</p>
              <p className="mt-1 text-[15px] leading-snug text-ink/90">{m.goal}</p>
              <p className={`mt-2 text-sm ${PDI_STATUS_CLS[m.status]}`}>{PDI_STATUS_LABEL[m.status]}</p>
            </li>
          ))}
        </ol>
      </section>
      <section>
        <h3 className="font-tome text-base font-bold text-gilt">Aulas da Academia</h3>
        <p className="mt-1 text-sm text-parchment/70">Treinamentos em forma de lições, laboratórios e desafios. Cada um desenvolve um atributo. Abertura em breve.</p>
        <ul className="mt-3 divide-y divide-gilt/20">
          {TRAININGS.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-[15px] text-parchment">{t.title}</p>
                <p className="text-xs text-parchment/60">{t.format} · {t.minutes} min · {ATTRIBUTE_LABELS[t.attribute]}</p>
              </div>
              <span className="shrink-0 font-tome text-xs text-gilt">+{t.xp} XP</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

type Credit = { file: string; authors: string[]; licenses: string[]; urls: string[]; notes?: string };

function CreditsPanel() {
  const credits = spriteCredits as Credit[];
  const authors = [...new Set(credits.flatMap((c) => c.authors))].sort((a, b) => a.localeCompare(b));
  const licenses = [...new Set(credits.flatMap((c) => c.licenses))].sort();
  return (
    <div className="space-y-5 text-[15px] leading-relaxed text-parchment/90">
      <p>
        Os personagens usam arte do projeto <strong>Liberated Pixel Cup (LPC)</strong>, montada com o Universal LPC Spritesheet Character
        Generator. Agradecemos a todos os artistas abaixo. Os cenários, monstros e efeitos foram feitos por código para o TI QUEST.
      </p>
      <section>
        <h3 className="font-tome text-sm font-bold text-gilt">Artistas ({authors.length})</h3>
        <p className="mt-1 text-sm">{authors.join(' · ')}</p>
      </section>
      <section>
        <h3 className="font-tome text-sm font-bold text-gilt">Licenças</h3>
        <p className="mt-1 text-sm">{licenses.join(' · ')}</p>
        <p className="mt-1 text-xs text-parchment/60">Desenhos derivados desta arte seguem as mesmas licenças (compartilhamento pela mesma licença).</p>
      </section>
      <section>
        <h3 className="font-tome text-sm font-bold text-gilt">Peças usadas</h3>
        <ul className="mt-2 divide-y divide-gilt/15 text-sm">
          {credits.map((c) => (
            <li key={c.file} className="py-2">
              <p className="font-semibold text-parchment">{c.file}</p>
              <p className="text-parchment/75">{c.authors.join(', ')}</p>
              <p className="text-xs text-parchment/55">{c.licenses.join(' / ')}</p>
              {c.urls.slice(0, 2).map((u) => (
                <a key={u} href={u} target="_blank" rel="noreferrer" className="block break-all text-xs text-gilt/80 underline hover:text-gilt">{u}</a>
              ))}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** Último nível da Masmorra escolhido neste navegador (a entrada já abre nele). */
const DEPTH_KEY = 'ti-quest:masmorra';

function HuntPanel({ characterId, onHunt }: { characterId: string; onHunt: (depth: number) => void }) {
  const progress = useGame((s) => s.progress[characterId]);
  const ledger = useGame((s) => s.ledger);
  const publicLevels = useGame((s) => s.publicLevels);
  const table = useGame((s) => s.dungeonTable);
  const hero = heroLevel(ledger, publicLevels, characterId);
  const [depth, setDepth] = useState(() => {
    const saved = Number(localStorage.getItem(DEPTH_KEY) ?? 1);
    return canEnterDungeon(table, saved, hero) ? saved : 1;
  });
  const chosen = dungeonLevel(table, depth);
  const gold = useGame((s) => walletOf(s.wallets, characterId).gold);
  const payDungeonEntry = useGame((s) => s.payDungeonEntry);
  const [err, setErr] = useState<string | null>(null);
  const cost = dungeonCost(table, depth);
  const short = Math.max(0, cost - gold);
  const enter = () => {
    const e = payDungeonEntry(characterId, depth);
    if (e) { setErr(e); return; }
    if (cost > 0) sound.play('coin', { vol: 0.5 });
    onHunt(depth);
  };
  const today = new Date().toISOString().slice(0, 10);
  const used = progress?.huntDay.date === today ? progress.huntDay.points : 0;
  return (
    <div className="space-y-4">
      <p className="text-[17px] text-parchment/85">
        Atrás da Masmorra ficam os Campos de Caça: monstros comuns reaparecem sem parar e elites surgem de tempos em tempos. Nenhum monstro ataca sozinho: só reage quem você atacar. Aqui você treina e ganha pontos de habilidade; os seus chamados ficam na ponte da Torre.
      </p>
      <ul className="space-y-1 text-sm text-parchment/80">
        <li>• Cada monstro comum enche {Math.round(HUNT_RULES.commonProgress * 100)}% da barra de habilidade (~{Math.ceil(1 / HUNT_RULES.commonProgress)} abates = 1 ponto), com {(HUNT_RULES.luckyChance * 100).toLocaleString('pt-BR')}% de chance de ponto extra.</li>
        <li>• Elite: meia barra.</li>
        <li>• Limite diário: {HUNT_RULES.dailyCap} pontos. Depois disso a caça vale moedas e itens.</li>
      </ul>
      <p className="font-tome text-sm text-gilt">Hoje: {used}/{HUNT_RULES.dailyCap} pontos</p>
      {/* Nível da Masmorra: cada um deixa os monstros mais fortes, rápidos e numerosos, e paga mais */}
      <section aria-labelledby="depth-title">
        <h3 id="depth-title" className="font-tome text-sm font-bold uppercase tracking-widest text-gilt">Nível da Masmorra</h3>
        <div className="mt-1.5 flex flex-wrap gap-1.5" role="radiogroup" aria-labelledby="depth-title">
          {table.map((l, i) => {
            const n = i + 1;
            const open = hero >= l.minLevel;
            return (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={depth === n}
                aria-pressed={depth === n}
                disabled={!open}
                onClick={() => { setDepth(n); setErr(null); localStorage.setItem(DEPTH_KEY, String(n)); sound.play('ui', { vol: 0.3 }); }}
                className="px-btn flex items-center gap-1 px-3 py-1 text-sm"
                title={open ? describeDungeon(l) : `Abre no nível ${l.minLevel} do herói`}
              >
                {!open && <PxIcon name="cadeado" className="h-4 w-4" />}
                Nível {n}
                {!open && <span className="text-xs opacity-75">· herói {l.minLevel}</span>}
              </button>
            );
          })}
        </div>
        <p className="mt-1.5 text-sm text-parchment/80"><span className="font-tome text-gilt">Nível {depth}:</span> {describeDungeon(chosen)}.</p>
        <p className="mt-1 flex items-center gap-1.5 text-sm text-parchment/80">
          <PxIcon name="moeda" className="h-4 w-4" />
          {cost > 0 ? <>Entrada: <span className="font-tome text-gilt">{cost.toLocaleString('pt-BR')} moedas</span> · você tem {gold.toLocaleString('pt-BR')}</> : 'Entrada de graça'}
        </p>
      </section>
      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={enter}
          disabled={short > 0}
          className="flex items-center gap-2 rounded border-2 border-gilt bg-gradient-to-b from-[#5a2615] to-[#2c0f07] px-4 py-1.5 font-tome text-sm text-gilt hover:brightness-125 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:brightness-100"
        >
          <PxIcon name="lutar" className="h-5 w-5" /> Entrar no nível {depth}{cost > 0 ? ` · ${cost.toLocaleString('pt-BR')} moedas` : ''}
        </button>
        {short > 0 && <p className="text-sm text-[#ff9f43]">Faltam {short.toLocaleString('pt-BR')} moedas. {table.some((_, i) => canEnterDungeon(table, i + 1, hero) && dungeonCost(table, i + 1) <= gold) ? 'Escolha um nível mais barato.' : 'Os monstros dos seus chamados na Torre também dão moedas.'}</p>}
        {err && short === 0 && <p role="alert" className="text-sm text-[#ff9f43]">{err}</p>}
      </div>
      <p className="text-xs text-parchment/55">A caça dá pontos de habilidade, não XP. XP vem dos seus chamados (Torre) e das missões validadas.</p>
    </div>
  );
}

/** Ferreiro: a loja da guilda. Compra peças e mostra as armas; vestir e trocar é no Inventário. */
function SmithPanel({ characterId, onInventory }: { characterId: string; onInventory: () => void }) {
  const character = useGame((s) => s.characters.find((c) => c.id === characterId))!;
  const quests = useGame((s) => s.quests);
  const stored = useGame((s) => s.armory[characterId]);
  const applyWeaponReward = useGame((s) => s.applyWeaponReward);
  const setWeaponRarityTest = useGame((s) => s.setWeaponRarityTest);
  const armory = stored ?? armoryOf({}, characterId);
  const equipped = equippedWeapon(character.classId, character.weapon);
  const rewards = pendingWeaponRewards(quests, characterId, armory.claimed);
  const sorted = sortWeaponRewards(rewards, armory.rarity, CLASS_WEAPONS[character.classId]);
  const [msg, setMsg] = useState<string | null>(null);
  const kinds = CLASS_WEAPONS[character.classId];
  const [aba, setAba] = useState<'loja' | 'refinar'>('loja');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 flex-1 text-[17px] text-parchment/85">
          Aqui você compra e melhora. Para vestir ou trocar de arma, abra o Inventário. Missões validadas pelo Mestre deixam suas armas mais raras.
        </p>
        <button type="button" onClick={onInventory} className="px-btn shrink-0 px-3 py-1 text-sm">Abrir Inventário (I)</button>
      </div>
      {/* Loja (comprar e melhorias de missão) ou Refinar (materiais + moedas) */}
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Seções do Ferreiro">
        {([['loja', 'Loja'], ['refinar', 'Refinar']] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={aba === id} aria-pressed={aba === id} onClick={() => { setAba(id); sound.play('ui', { vol: 0.3 }); }} className="px-btn px-4 py-1 text-sm">
            {label}
          </button>
        ))}
      </div>
      {aba === 'refinar' ? <RefineSection characterId={characterId} /> : (<>
      <section>
        <h3 className="font-tome text-sm font-bold uppercase tracking-widest text-gilt">Suas armas</h3>
        {/* Penduradas no suporte, como na parede de ferramentas que a forja desenha atrás: a lista de placas
            flutuava na frente da fornalha sem fazer parte dela (T134). A ficha de cada arma vem logo abaixo. */}
        <ul className="mt-2 grid grid-cols-2 items-end gap-3 sm:grid-cols-3">
          {kinds.map((wid) => {
            const w = weaponStats(character.classId, wid, armory.rarity[wid] ?? 'comum');
            const on = wid === equipped;
            return (
              <li key={wid} className="flex min-w-0 flex-col items-center gap-1 text-center">
                <span
                  className="grid h-16 w-16 place-items-center"
                  style={{ filter: w.rarity !== 'comum' ? `drop-shadow(0 0 10px ${RARITY_COLOR[w.rarity]})` : undefined }}
                >
                  <WeaponIcon weapon={wid} rarity={w.rarity} size={56} />
                </span>
                <p className="font-tome text-sm font-bold leading-tight" style={{ color: RARITY_COLOR[w.rarity] }}>{w.name}</p>
                <p className="font-fell text-xs text-parchment/60">
                  {RARITY_LABEL[w.rarity]}{w.favorite ? ' · ★ favorita' : ''}{on ? ' · na mão' : ''}
                </p>
              </li>
            );
          })}
        </ul>
        <Tabua />
        <ul className="mt-3 space-y-2">
          {kinds.map((wid) => {
            const w = weaponStats(character.classId, wid, armory.rarity[wid] ?? 'comum');
            return (
              <li key={wid} className="text-sm text-parchment/75">
                <span className="font-tome text-parchment/90">{WEAPON_TYPES[wid].type}:</span>{' '}
                {w.range === 'melee' ? 'corpo a corpo' : 'à distância'} · dano {w.damage} · {Math.round(10 / w.interval) / 10} golpes/s
                <span className="block text-xs text-parchment/55">{w.epic ? `Efeito épico: ${WEAPON_TYPES[wid].epic}` : `Na versão Épica: ${WEAPON_TYPES[wid].epic}`}</span>
                {TEST_MODE && (
                  <span className="mt-1 flex flex-wrap items-center gap-1" aria-label="Modo de teste: raridade">
                    <span className="text-xs text-[#ff9f43]">Teste:</span>
                    {(['comum', 'rara', 'epica'] as const).map((r) => (
                      <button
                        key={r}
                        onClick={() => { setWeaponRarityTest(characterId, wid, r); sound.play('equip', { vol: 0.5 }); setMsg(`${WEAPON_TYPES[wid].type} ${RARITY_LABEL[r]} (teste).`); }}
                        className={`rounded border px-1.5 py-0.5 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-gilt ${(armory.rarity[wid] ?? 'comum') === r ? 'border-gilt bg-gilt/20' : 'border-gilt/30 hover:bg-white/10'}`}
                        style={{ color: RARITY_COLOR[r] }}
                      >
                        {RARITY_LABEL[r]}
                      </button>
                    ))}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      <GearSection characterId={characterId} onInventory={onInventory} />
      <section>
        <h3 className="font-tome text-sm font-bold uppercase tracking-widest text-gilt">Melhorias de missões validadas</h3>
        <p className="mt-1 text-sm text-parchment/65">
          Cada missão ou chamado aprovado com 3 pontos ou mais vira uma melhoria de uso único: a arma escolhida passa a ser Rara (3 a 7 pontos) ou Épica (8 ou mais, ou chefe). Melhoria não soma: só vale numa arma que ainda é de raridade menor.
        </p>
        {rewards.length === 0 && <p className="mt-2 text-sm text-parchment/65">Nenhuma melhoria por enquanto.</p>}
        {sorted.usable.length > 0 && (
          <ul className="mt-2 space-y-2">
            {sorted.usable.map((rw) => (
              <li key={rw.questId} className="px-card p-1">
                <p className="text-sm">
                  <b style={{ color: RARITY_COLOR[rw.tier] }}>Melhoria {RARITY_LABEL[rw.tier]}</b> · <span className="text-parchment/75">{rw.title}</span>
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {kinds.map((wid) => {
                    const cur = armory.rarity[wid] ?? 'comum';
                    const ok = canUpgrade(cur, rw.tier);
                    return (
                      <button
                        key={wid}
                        disabled={!ok}
                        onClick={() => setMsg(applyWeaponReward(characterId, rw.questId, wid) ? `${WEAPON_TYPES[wid].type} agora é ${RARITY_LABEL[rw.tier]}!` : 'Não foi possível aplicar.')}
                        className="flex items-center gap-1.5 rounded border border-gilt/50 px-2 py-1 text-xs text-parchment hover:bg-white/10 disabled:opacity-45 focus:outline-none focus-visible:ring-2 focus-visible:ring-gilt"
                      >
                        <WeaponIcon weapon={wid} size={20} /> {ok ? `${WEAPON_TYPES[wid].type} → ${RARITY_LABEL[rw.tier]}` : `${WEAPON_TYPES[wid].type} · já é ${RARITY_LABEL[cur]}`}
                      </button>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
        )}
        {(['rara', 'epica'] as const).filter((t) => sorted.unused[t].length > 0).map((t) => {
          const n = sorted.unused[t].length;
          return (
            <details key={t} className="px-card mt-2 p-1">
              <summary className="cursor-pointer text-sm">
                <b style={{ color: RARITY_COLOR[t] }}>{n} {n === 1 ? `melhoria ${RARITY_LABEL[t]}` : `melhorias ${t === 'rara' ? 'Raras' : 'Épicas'}`} sem uso</b>
                <span className="block text-xs text-parchment/70">
                  {t === 'rara'
                    ? `Suas armas (${kinds.map((w) => WEAPON_TYPES[w].type).join(', ')}) já são Raras ou melhores. Só uma melhoria Épica ainda sobe elas.`
                    : 'Suas armas já são Épicas: não há mais raridade para subir.'}
                </span>
              </summary>
              <ul className="mt-1 space-y-0.5 pl-3 text-xs text-parchment/65">
                {sorted.unused[t].map((rw) => <li key={rw.questId}>• {rw.title}</li>)}
              </ul>
            </details>
          );
        })}
      </section>
      <RespecSection characterId={characterId} />
      {msg && <p className="text-sm text-[#8affc1]" aria-live="polite">{msg}</p>}
      </>)}
    </div>
  );
}

/**
 * Tábua de madeira onde as peças pousam (T134). O cenário de cada janela já desenha prateleira, bancada ou
 * parede de ferramentas: sem a tábua, os itens flutuavam na frente do cômodo em vez de estarem dentro dele.
 */
function Tabua({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={`mt-1 h-3 rounded-[2px] border-b-[5px] border-[#2e1d0f] bg-[#6b4a28] ${className}`}
      style={{ boxShadow: 'inset 0 2px 0 #8d6639, 0 8px 12px rgba(0,0,0,0.55)' }}
    />
  );
}

function ShopPanel({ characterId }: { characterId: string }) {
  const wallets = useGame((s) => s.wallets);
  const wallet = useMemo(() => walletOf(wallets, characterId), [wallets, characterId]);
  const buyItem = useGame((s) => s.buyItem);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <p className="text-[17px] text-parchment/85">Poções para a arena. Moedas caem dos monstros dos chamados. Tudo aqui é do jogo: não vira XP nem avaliação.</p>
      <p className="flex items-center gap-2 font-tome text-lg text-[#ffd36b]"><PxIcon name="moedas" className="h-6 w-6" /> {wallet.gold} moedas</p>
      {/* Os frascos ficam em cima da tábua, como na prateleira que está desenhada atrás: a lista de placas soltas
          flutuava por cima da Botica sem ter nada a ver com ela (T132). */}
      <div>
        <ul className="grid grid-cols-3 items-end gap-2">
          {ITEM_LIST.map((it) => (
            <li key={it.id} className="flex min-w-0 flex-col items-center gap-1 text-center">
              <ItemIcon item={it.id} size={56} />
              <p className="font-tome text-sm font-bold leading-tight text-parchment">{it.name}</p>
              <p className="font-fell text-xs text-parchment/60">na bolsa: {wallet.items[it.id]}</p>
              <button
                onClick={() => {
                  const ok = buyItem(characterId, it.id);
                  if (ok) sound.play('coin', { vol: 0.6 });
                  setMsg(ok ? `Comprou ${it.name}.` : 'Moedas insuficientes.');
                }}
                disabled={wallet.gold < it.price}
                className="px-btn flex items-center gap-1 font-tome text-xs disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-gilt"
              >
                <PxIcon name="moeda" className="h-4 w-4" /> {it.price}
              </button>
            </li>
          ))}
        </ul>
        <Tabua />
      </div>
      <ul className="space-y-1">
        {ITEM_LIST.map((it) => (
          <li key={it.id} className="font-fell text-sm text-parchment/70"><span className="text-parchment/90">{it.name}:</span> {it.effect} Atalho na arena: {it.key}.</li>
        ))}
      </ul>
      {msg && <p className="text-sm text-[#8affc1]" aria-live="polite">{msg}</p>}
    </div>
  );
}

function TowerPanel({ mobs, characterId, onFight, onField }: { mobs: Quest[]; characterId: string; onFight: (questId: string) => void; onField: () => void }) {
  const ledger = useGame((s) => s.ledger);
  const battles = useGame((s) => s.battles);
  const ready = mobs.filter((q) => ticketState(q, ledger, characterId) === 'pronto');
  const open = mobs.filter((q) => ticketState(q, ledger, characterId) === 'aberto');
  if (mobs.length === 0) return <Notice icon={<Compass className="h-8 w-8" />}>Nenhum monstro seu na ponte da Torre. Quando um chamado seu for fechado e pontuado no GRTI, ele aparece aqui valendo XP.</Notice>;
  const row = (q: Quest, isReady: boolean) => {
    const a = archetypeFor(`${q.title} ${q.region}`);
    const diff = q.points !== undefined ? difficultyFromPoints(q.points) : q.difficulty;
    const defeats = battles.filter((b) => b.questId === q.id && b.characterId === characterId && b.result === 'LOST' && !b.practice).length;
    return (
      <li key={q.id} className={`px-card flex items-center justify-between gap-3 p-1 ${isReady ? 'px-card-sel' : 'opacity-80'}`}>
        <div className="flex min-w-0 items-center gap-2">
          <MonsterFace id={a.id} className="h-12 w-12" />
          <div className="min-w-0">
          <p className="truncate font-tome text-sm font-bold text-parchment">{a.name}</p>
          <p className="truncate text-sm text-parchment/70">{q.title}</p>
          <p className="text-xs text-parchment/60">
            {q.points !== undefined ? `${q.points} pontos` : 'sem pontuação'}
            {isReady && <span className="text-gilt"> · vale +{ticketXpValue(q)} XP</span>}
            {isReady && defeats > 0 && <span className="text-[#8affc1]"> · enfraquecido ({defeats} derrota{defeats > 1 ? 's' : ''})</span>}
          </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className={`rounded border px-2 py-0.5 font-tome text-xs ${diff === 'BOSS' ? 'border-[#b06be8] text-[#d3a8f5]' : 'border-gilt/50 text-gilt'}`}>{DIFFICULTY[diff]}</span>
          <button onClick={() => onFight(q.id)} className="flex items-center gap-1 rounded border border-gilt/60 px-2 py-1 font-tome text-xs text-gilt hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-gilt">
            <PxIcon name="lutar" className="h-4 w-4" /> {isReady ? 'Enfrentar' : 'Treinar'}
          </button>
        </div>
      </li>
    );
  };
  return (
    <div className="space-y-4">
      <p className="text-[17px] text-parchment/85">
        Na ponte da Torre ficam só os <b>seus</b> chamados. Chamado fechado e pontuado vira monstro acordado: derrote e ganhe o XP da pontuação (10 XP por ponto). A partir de 8 pontos ele é um chefe. Chamado em andamento fica adormecido e serve só para treinar.
      </p>
      {ready.length > 0 && (
        <div className="rounded border border-[#8affc1]/40 bg-black/25 p-3">
          <p className="font-tome text-sm font-bold text-[#8affc1]">Campo dos Chamados</p>
          <p className="mt-1 text-sm text-parchment/80">
            Enfrente todos os seus {ready.length} chamado(s) prontos de uma vez, num mapa só seu: {ready.reduce((n, q) => n + ticketXpValue(q), 0)} XP em jogo.
            Os monstros não atacam sozinhos: a luta começa quando você ataca um deles, e só ele reage. Cada chamado derrotado já garante o XP, mesmo se você cair depois.
          </p>
          <button onClick={onField} className="mt-2 flex items-center gap-2 rounded border-2 border-gilt bg-gradient-to-b from-[#5a2615] to-[#2c0f07] px-4 py-1.5 font-tome text-sm text-gilt hover:brightness-125">
            <PxIcon name="lutar" className="h-5 w-5" /> Entrar no Campo dos Chamados
          </button>
        </div>
      )}
      {SERVER_MODE && ready.length > 0 && <RaidCall ready={ready} />}
      <section>
        <h3 className="font-tome text-xs uppercase tracking-widest text-gilt">Prontos para derrotar ({ready.length})</h3>
        {ready.length === 0 ? <p className="py-2 text-sm text-parchment/60">Nenhum chamado fechado esperando por você.</p> : <ul className="space-y-2">{ready.map((q) => row(q, true))}</ul>}
      </section>
      <section>
        <h3 className="font-tome text-xs uppercase tracking-widest text-parchment/70">Em andamento ({open.length})</h3>
        {open.length === 0 ? <p className="py-2 text-sm text-parchment/60">Nenhum chamado aberto.</p> : <ul className="space-y-2">{open.map((q) => row(q, false))}</ul>}
      </section>
    </div>
  );
}

function DialogBox({ dialog, onClose }: { dialog: Dialog; onClose: () => void }) {
  return (
    <div className="absolute inset-x-0 bottom-0 z-20 flex justify-center p-3 sm:p-6" style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>
      <div role="dialog" aria-label={dialog.speaker} className="hud-frame w-full max-w-3xl px-6 py-4">
        {/*
          Retrato grande na esquerda, com o nome em placa logo abaixo, e a fala ocupando o resto da largura.
          O retrato pequeno ao lado do texto não lia: em 80 px o rosto desenhado vira mancha.
        */}
        <div className="flex gap-4">
          <div className="hidden shrink-0 flex-col items-center gap-2 sm:flex">
            <div className="px-slot p-0 leading-[0]">
              {dialog.look
                ? <NpcPortrait appearance={dialog.look} art={dialog.art} label={dialog.speaker} className="h-32 w-32 md:h-40 md:w-40" bare />
                : dialog.face && <MonsterFace id={dialog.face} label={dialog.speaker} className="h-32 w-32 md:h-40 md:w-40" bare />}
            </div>
            <p className="px-card w-full px-2 py-1 text-center font-tome text-sm uppercase tracking-wider text-gilt">{dialog.speaker}</p>
          </div>
          <div className="min-w-0 flex-1">
            {/* No celular o retrato não cabe ao lado da fala: fica só o nome, como era antes. */}
            <p className="font-tome text-sm font-bold uppercase tracking-widest text-gilt sm:hidden">{dialog.speaker}</p>
            <div className="space-y-1 text-[17px] leading-relaxed text-parchment max-sm:mt-2">
              {dialog.lines.map((l) => <p key={l}>{l}</p>)}
            </div>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          {dialog.actions?.map((a) => (
            <button
              key={a.label}
              onClick={a.run}
              autoFocus={a.primary}
              className={`rounded px-3 py-1 font-tome text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-gilt ${a.primary ? 'flex items-center gap-1 border-2 border-gilt bg-gradient-to-b from-[#5a2615] to-[#2c0f07] text-gilt hover:brightness-125' : 'border border-gilt/60 text-gilt hover:bg-white/10'}`}
            >
              {a.primary && <PxIcon name="lutar" className="h-4 w-4" />}
              {a.label}
            </button>
          ))}
          <button onClick={onClose} className="rounded border border-gilt/60 px-3 py-1 font-tome text-xs text-gilt hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-gilt">
            {dialog.actions ? 'Recuar' : 'Continuar ▸'}
          </button>
        </div>
      </div>
    </div>
  );
}

function PowerBar({ classId, level }: { classId: Parameters<typeof powersOf>[0]; level: number }) {
  const powers = powersOf(classId);
  const [toast, setToast] = useState<Power | null>(null);
  const [cooldown, setCooldown] = useState<string | null>(null);

  const cast = useCallback(
    (p: Power) => {
      if (!isUnlocked(p, level) || cooldown) return;
      gameBus.emit('cast', { powerId: p.id, color: p.color });
      setToast(p);
      setCooldown(p.id);
      window.setTimeout(() => setCooldown(null), 900);
      window.setTimeout(() => setToast((t) => (t?.id === p.id ? null : t)), 2200);
    },
    [level, cooldown],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest('input, textarea, select')) return;
      const n = Number(e.key);
      if (n >= 1 && n <= powers.length) cast(powers[n - 1]!);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [powers, cast]);

  return (
    <>
      {toast && (
        <div className="pointer-events-none absolute inset-x-0 top-24 flex justify-center px-4">
          <div className="hud-frame flex items-center gap-2 px-4 py-2" style={{ boxShadow: `0 0 24px ${toast.color}66` }}>
            <PowerIcon power={toast} />
            <span className="font-tome text-sm font-bold">{toast.name}</span>
          </div>
        </div>
      )}
      <div className="absolute bottom-20 right-3 flex gap-1.5 sm:bottom-4 sm:right-4" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }} aria-label="Poderes">
        {powers.map((p, i) => {
          const open = isUnlocked(p, level);
          return (
            <button
              key={p.id}
              onClick={() => cast(p)}
              disabled={!open}
              title={open ? `${p.name} — ${p.effect}` : `${p.name}: libera no nível ${p.unlockLevel}`}
              aria-label={open ? `Lançar ${p.name} (tecla ${i + 1})` : `${p.name} bloqueado até o nível ${p.unlockLevel}`}
              className={`px-slot relative grid h-12 w-12 place-items-center transition sm:h-14 sm:w-14 ${open ? 'hover:brightness-125' : 'opacity-55'} ${cooldown === p.id ? 'scale-95' : ''}`}
              style={open ? { boxShadow: `inset 0 0 14px ${p.color}44` } : undefined}
            >
              {open ? <PowerIcon power={p} className="h-10 w-10" /> : <PxIcon name="cadeado" className="h-5 w-5 opacity-80" />}
              <span className="absolute left-1 top-0.5 font-tome text-xs text-parchment/60">{i + 1}</span>
              {!open && <span className="absolute bottom-0.5 right-1 font-tome text-xs text-gilt/80">Nv{p.unlockLevel}</span>}
            </button>
          );
        })}
      </div>
    </>
  );
}

/** Quantos heróis estão na vila agora (vila ao vivo, T92). */
function LiveCount({ meId }: { meId: string }) {
  const n = useLive((s) => Object.keys(s.online).filter((id) => id !== meId).length);
  const connected = useLive((s) => s.connected);
  return (
    <div className="hud-frame px-3 py-2 text-right" title={connected ? 'Heróis online na vila agora' : 'Reconectando à vila…'}>
      <p className="font-tome text-xs font-bold uppercase tracking-widest text-gilt">{connected ? `${n + 1} online` : 'Reconectando'}</p>
      <p className="hidden text-xs text-parchment/80 sm:block">{connected ? (n ? `você + ${n}` : 'só você') : 'vila ao vivo'}</p>
    </div>
  );
}

const DIFF_SHORT: Record<string, string> = { EASY: 'Fraco', MEDIUM: 'Comum', HARD: 'Perigoso', BOSS: 'Chefe' };

/** Raid em grupo (T93): escolher 1 ou mais dos seus monstros prontos e chamar quem estiver online. */
function RaidCall({ ready }: { ready: Quest[] }) {
  const connected = useLive((s) => s.connected);
  const others = useLive((s) => Object.keys(s.online).length);
  const raid = useLive((s) => s.raid);
  const error = useLive((s) => s.raidError);
  const [picked, setPicked] = useState<string[]>([]);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= 5 ? p : [...p, id]));
  const xp = ready.filter((q) => picked.includes(q.id)).reduce((n, q) => n + ticketXpValue(q), 0);
  return (
    <div className="px-card p-3">
      <p className="font-tome text-sm font-bold text-gilt">Raid em grupo</p>
      <p className="mt-1 text-sm text-parchment/80">
        Escolha até 5 dos seus monstros e chame quem está online para lutar junto. O XP dos chamados é seu; quem ajudar
        ganha moedas, itens e pontos de habilidade.
      </p>
      <ul className="mt-2 space-y-1" aria-label="Monstros para a raid">
        {ready.map((q) => {
          const diff = q.points !== undefined ? difficultyFromPoints(q.points) : q.difficulty;
          return (
            <li key={q.id}>
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input type="checkbox" checked={picked.includes(q.id)} onChange={() => toggle(q.id)} disabled={!!raid} />
                <span className="min-w-0 flex-1 truncate">{q.title}</span>
                <span className="shrink-0 text-xs text-parchment/70">{DIFF_SHORT[diff]} · +{ticketXpValue(q)} XP</span>
              </label>
            </li>
          );
        })}
      </ul>
      {error && <p role="alert" className="mt-2 text-sm text-[#ff9f6b]">{error}</p>}
      <button
        disabled={!connected || picked.length === 0 || !!raid}
        onClick={() => raidActions.create(picked.map((id) => id.replace(/^grti:/, '')))}
        className="px-btn mt-2 px-4 py-1.5 text-sm disabled:opacity-50"
      >
        {raid ? 'Raid chamada' : `Chamar raid${picked.length ? ` (${picked.length} · +${xp} XP)` : ''}`}
      </button>
      <p className="mt-1 text-xs text-parchment/60">{connected ? `${others} colega(s) online agora.` : 'Reconectando à vila ao vivo…'}</p>
    </div>
  );
}

/** Convites de raid de outros heróis e o saguão da raid em que estou (antes de começar). */
function RaidLayer({ meId, onStart }: { meId: string; onStart: (r: RaidInfo) => void }) {
  const invites = useLive((s) => s.invites);
  const raid = useLive((s) => s.raid);
  const error = useLive((s) => s.raidError);
  const characters = useGame((s) => s.characters);
  const nameOf = (id: string) => characters.find((c) => c.id === id)?.employeeDisplayName ?? 'Herói';
  const started = useRef<string | null>(null);
  useEffect(() => {
    if (raid?.state === 'fight' && started.current !== raid.raidId) {
      started.current = raid.raidId;
      onStart(raid);
    }
  }, [raid, onStart]);

  const list = Object.values(invites);
  if (raid && raid.state === 'lobby') {
    const host = raid.host === meId;
    return (
      <div className="fixed inset-0 z-40 grid place-items-center bg-black/60 p-3" role="dialog" aria-label="Saguão da raid">
        <div className="hud-frame w-full max-w-md px-5 py-4">
          <p className="px-title font-tome text-lg text-gilt">Raid de {nameOf(raid.host)}</p>
          <p className="mt-2 text-sm text-parchment/80">Monstros (chamados de {host ? 'você' : nameOf(raid.host)}):</p>
          <ul className="mt-1 space-y-1">
            {raid.monsters.map((m) => (
              <li key={m.ticketId} className="px-card flex justify-between gap-2 px-2 py-1 text-sm">
                <span className="truncate">{m.title}</span>
                <span className="shrink-0 text-parchment/70">{DIFF_SHORT[m.difficulty]} · +{m.xp} XP</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-parchment/80">Na raid ({raid.members.length}/5): {raid.members.map(nameOf).join(', ')}</p>
          {error && <p role="alert" className="mt-2 text-sm text-[#ff9f6b]">{error}</p>}
          <div className="mt-4 flex justify-end gap-2">
            <button onClick={() => raidActions.leave()} className="px-btn px-3 py-1 text-sm">{host ? 'Cancelar raid' : 'Sair'}</button>
            {host
              ? <button onClick={() => raidActions.start()} className="px-btn px-4 py-1 text-sm">Começar ({raid.members.length})</button>
              : <span className="self-center text-sm text-parchment/70">Esperando {nameOf(raid.host)} começar…</span>}
          </div>
        </div>
      </div>
    );
  }
  if (raid || list.length === 0) return null;
  return (
    <div className="fixed bottom-28 right-3 z-30 flex max-w-sm flex-col gap-2" aria-live="polite">
      {list.slice(0, 3).map((r) => (
        <div key={r.raidId} role="alert" className="hud-frame px-4 py-3">
          <p className="font-tome text-sm text-gilt">{nameOf(r.host)} chamou uma raid!</p>
          <p className="mt-1 text-sm text-parchment/85">
            {r.monsters.length} monstro(s): {r.monsters.map((m) => `${m.title} (${DIFF_SHORT[m.difficulty]})`).join(', ')}. {r.members.length}/5 na raid.
          </p>
          <div className="mt-2 flex justify-end gap-2">
            <button onClick={() => raidActions.dismissInvite(r.raidId)} className="px-btn px-3 py-1 text-sm">Agora não</button>
            <button onClick={() => raidActions.join(r.raidId)} className="px-btn px-3 py-1 text-sm">Entrar na raid</button>
          </div>
        </div>
      ))}
    </div>
  );
}

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Award, Backpack, BookOpen, Coins, Dumbbell, GitBranch, Hammer, Compass, Network, ScrollText, Swords, User } from 'lucide-react';
import GameClock from '../components/GameClock';
import PxIcon from '../components/PxIcon';
import { useGame } from '../store/gameStore';
import { useActiveCharacter, useCharacterProgress } from '../store/selectors';
import { CLASSES } from '../domain/classes';
import { levelFromXp, totalXp } from '../domain/progression';
import type { Quest } from '../domain/types';
import { gameBus, type InteractTarget } from '../game/bus';
import { buildVillage } from '../game/villageMap';
import type { WorldData, WorldMob } from '../game/types';
import Grimoire from './Grimoire';
import CharacterProfile from './CharacterProfile';
import { SkillTreeView } from './SkillTree';
import { PDI_STATUS_LABEL, TRAININGS, milestonesOf, pdiPlanOf, stepWhen, type PdiStatus } from '../domain/pdi';
import { ATTRIBUTE_LABELS } from '../domain/classes';
import spriteCredits from '../assets/lpc/credits.json';
import { CLASS_LOOK } from '../domain/appearance';
import { isUnlocked, powersOf, type Power } from '../domain/powers';
import PowerIcon from '../components/PowerIcon';
import { archetypeFor } from '../domain/monsters';
import { difficultyFromPoints, isTicketQuest, ticketState, ticketXpValue } from '../domain/tickets';
import type { ArenaResult } from './Arena';
import { ITEM_LIST } from '../domain/items';
import { armoryOf, gearOf, TEST_MODE, walletOf } from '../store/gameStore';
import { AttributesPanel, ExamsSection, MonthCheckin, RespecSection, SkillsPanel } from './ProgressPanels';
import { HUNT_RULES } from '../domain/skills';
import { allExams } from '../store/gameStore';
import WeaponIcon from '../components/WeaponIcon';
import ItemIcon from '../components/ItemIcon';
import GearSection from './GearPanel';
import InventoryPanel from './InventoryPanel';
import SoundToggle from '../components/SoundToggle';
import TouchPad from '../components/TouchPad';
import { sound } from '../game/audio';
import { CLASS_WEAPONS, RARITY_COLOR, RARITY_LABEL, WEAPON_TYPES, canUpgrade, equippedWeapon, pendingWeaponRewards, weaponStats } from '../domain/weapons';
import { PlayerQuestActions, lastGmNote } from '../components/quests';
import MonsterFace from '../components/MonsterFace';
import { OPEN, PLAYER_TURN, isOverdue } from '../domain/missions';

// O Phaser só é carregado quando o mundo abre (mantém o resto do app leve).
const GameCanvas = lazy(() => import('../game/GameCanvas'));
const ArenaScreen = lazy(() => import('./Arena'));
const ExamScreen = lazy(() => import('./ExamScreen'));

type PanelId = 'ficha' | 'missoes' | 'grimorio' | 'skills' | 'torre' | 'academia' | 'creditos' | 'arena' | 'masmorra' | 'loja' | 'ferreiro' | 'atributos' | 'arvore' | 'inventario';
type Dialog = { speaker: string; lines: string[]; actions?: Array<{ label: string; primary?: boolean; run: () => void }> };
/** hunt = mapa aberto; field = Campo dos Chamados (os chamados prontos do herói, todos juntos). */
type BattleSetup = { questId: string; practice: boolean; hunt?: boolean; field?: boolean };

const DIFFICULTY: Record<Quest['difficulty'], string> = { EASY: 'Fraco', MEDIUM: 'Comum', HARD: 'Perigoso', BOSS: 'Chefe' };
const STATUS: Partial<Record<Quest['status'], string>> = {
  AVAILABLE: 'Disponível', ASSIGNED: 'Atribuída', IN_PROGRESS: 'Em andamento', AWAITING_VALIDATION: 'Aguardando o Mestre', NEEDS_CHANGES: 'O Mestre pediu ajustes', APPROVED: 'Concluída', REJECTED: 'Recusada pelo Mestre',
};

/** Ícones do menu em pixel art (Kyrise, CC-BY 4.0; tools/build_ui.py). */
const UI_ICONS = import.meta.glob<string>('../assets/ui/icon_*.png', { eager: true, query: '?url', import: 'default' });
const MENU_ICON = (id: string): string | undefined => UI_ICONS[`../assets/ui/icon_${id}.png`];

const MENU: Array<{ id: PanelId; label: string; key: string; icon: typeof User }> = [
  { id: 'inventario', label: 'Inventário', key: 'I', icon: Backpack },
  { id: 'ficha', label: 'Ficha', key: 'C', icon: User },
  { id: 'missoes', label: 'Missões', key: 'M', icon: ScrollText },
  { id: 'grimorio', label: 'Grimório', key: 'G', icon: BookOpen },
  { id: 'atributos', label: 'Atributos', key: 'T', icon: Dumbbell },
  { id: 'skills', label: 'Skills', key: 'K', icon: Network },
  { id: 'arvore', label: 'Árvore', key: 'V', icon: GitBranch },
  { id: 'loja', label: 'Botica', key: 'B', icon: Coins },
  { id: 'ferreiro', label: 'Ferreiro', key: 'F', icon: Hammer },
];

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
  const logout = useGame((s) => s.logout);
  const progress = useCharacterProgress(active.id);
  const navigate = useNavigate();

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
    npcs: characters
      .filter((c) => c.id !== active.id && c.isActive)
      .map((c) => ({ id: c.id, name: c.employeeDisplayName, classId: c.classId, level: levelFromXp(totalXp(ledger, c.id)), appearance: { ...(c.appearance ?? CLASS_LOOK[c.classId]), gear: gearOf(gearState, c.id).equipped } })),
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

  const paused = panel !== null || dialog !== null || battle !== null || exam !== null;
  const startBattle = useCallback((questId: string, practice: boolean) => {
    setDialog(null);
    setPanel(null);
    setBattle({ questId, practice });
  }, []);
  useEffect(() => gameBus.emit('input', !paused), [paused]);
  useEffect(() => gameBus.on('hint', setHint), []);
  useEffect(() => gameBus.emit('overlay', battle !== null), [battle]);

  const onInteract = useCallback(
    (t: InteractTarget) => {
      if (t.kind === 'place') {
        const map: Record<string, PanelId> = { taverna: 'missoes', biblioteca: 'grimorio', torre: 'torre', academia: 'academia', arena: 'arena', masmorra: 'masmorra', ferreiro: 'ferreiro', botica: 'loja' };
        setPanel(map[t.id]!);
      } else if (t.kind === 'npc') {
        const c = characters.find((x) => x.id === t.id);
        if (!c) return;
        const lvl = levelFromXp(totalXp(ledger, c.id));
        setDialog({
          speaker: c.employeeDisplayName,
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
            lines: [
              `${a.name} é o chamado “${q.title}” (${pts}), ainda em andamento.`,
              `Quando ele for fechado e pontuado, o monstro acorda e vale +${ticketXpValue(q)} XP. Por enquanto, dá para treinar contra ele.`,
            ],
            actions: [{ label: 'Treinar (sem XP)', primary: true, run: () => startBattle(q.id, true) }],
          });
        }
      }
    },
    [characters, ledger, quests, startBattle, active.id, openField],
  );
  useEffect(() => gameBus.on('interact', onInteract), [onInteract]);

  // Atalhos de teclado.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (battle || exam) return;
      if (el.closest('input, textarea, select, [contenteditable="true"]')) return;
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

      {/* Menu flutuante */}
      <nav className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 p-4 [&>*]:pointer-events-auto" style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }} aria-label="Menu do jogo">
        {menuOpen && (
          <div className="hud-frame flex max-w-[95vw] flex-wrap justify-center gap-1.5">
            {[...MENU, { id: 'creditos' as PanelId, label: 'Créditos', key: '·', icon: Award }].map(({ id, label, key, icon: Icon }) => (
              <button key={id} onClick={() => { setPanel(id); setMenuOpen(false); }} className="group flex w-[4.6rem] flex-col items-center gap-0.5 focus:outline-none" title={`${label} (${key})`}>
                <span className="px-slot grid h-14 w-14 place-items-center transition group-hover:brightness-125 group-focus-visible:ring-2 group-focus-visible:ring-gilt">
                  {MENU_ICON(id) ? <img src={MENU_ICON(id)} alt="" className="px-icon h-9 w-9 transition group-hover:-translate-y-0.5" /> : <Icon className="h-6 w-6 text-gilt" />}
                </span>
                <span className="font-tome text-xs font-semibold leading-tight text-parchment [text-shadow:0_1px_0_#000]">{label}</span>
                <span className="font-tome text-xs leading-none text-gilt/70">{key}</span>
              </button>
            ))}
            <button onClick={() => navigate('/missions')} className="group flex w-[4.6rem] flex-col items-center gap-0.5 focus:outline-none" title="Painel: Minhas missões e Meu PDI (continua com o mesmo herói)">
              <span className="px-slot grid h-14 w-14 place-items-center transition group-hover:brightness-125 group-focus-visible:ring-2 group-focus-visible:ring-gilt">
                <img src={MENU_ICON('missoes')} alt="" className="px-icon h-9 w-9" />
              </span>
              <span className="font-tome text-xs font-semibold leading-tight text-parchment [text-shadow:0_1px_0_#000]">Painel</span>
              <span className="font-tome text-xs leading-none text-gilt/70">PDI</span>
            </button>
            <button onClick={() => { logout(); navigate('/characters'); }} className="group flex w-[4.6rem] flex-col items-center gap-0.5 focus:outline-none" title="Trocar de herói">
              <span className="px-slot grid h-14 w-14 place-items-center transition group-hover:brightness-125 group-focus-visible:ring-2 group-focus-visible:ring-gilt">
                <img src={MENU_ICON('trocar')} alt="" className="px-icon h-9 w-9" />
              </span>
              <span className="font-tome text-xs font-semibold leading-tight text-parchment [text-shadow:0_1px_0_#000]">Trocar</span>
              <span className="font-tome text-xs leading-none text-gilt/70">herói</span>
            </button>
          </div>
        )}
        <button
          onClick={() => setMenuOpen((v) => !v)}
          aria-expanded={menuOpen}
          aria-label={menuOpen ? 'Fechar menu' : 'Abrir menu'}
          className="px-slot grid h-16 w-16 place-items-center transition hover:brightness-125 focus:outline-none focus-visible:ring-4 focus-visible:ring-gilt/50"
        >
          {menuOpen ? <PxIcon name="fechar" className="h-8 w-8" /> : <img src={MENU_ICON('menu')} alt="" className="px-icon h-10 w-10" />}
          <span className="sr-only">Menu</span>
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
        <PanelWindow title={PANEL_TITLES[panel]} onClose={() => setPanel(null)} wide={panel === 'grimorio' || panel === 'ficha' || panel === 'academia' || panel === 'inventario' || panel === 'arvore'}>
          <PanelContent id={panel} characterId={active.id} mobs={mobs} onOpen={(id) => setPanel(id)} onFight={(id) => startBattle(id, false)} onExam={(id) => { setPanel(null); setExam(id); }} onHunt={() => { setPanel(null); setBattle({ questId: '', practice: false, hunt: true }); }} onField={openField} />
        </PanelWindow>
      )}
      {battle?.hunt && (
        <Suspense fallback={<div className="fixed inset-0 z-30 grid place-items-center bg-black/80 font-tome text-xl text-gilt">{battle.field ? 'Abrindo o Campo dos Chamados…' : 'Saindo para a caça…'}</div>}>
          <ArenaScreen
            quest={null}
            tickets={battle.field ? fieldQuests : []}
            field={!!battle.field}
            character={active}
            level={progress.level}
            practice={false}
            onExit={() => setBattle(null)}
          />
        </Suspense>
      )}
      {battle && !battle.hunt && (() => {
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

function PanelWindow({ title, onClose, wide, children }: { title: string; onClose: () => void; wide?: boolean; children: ReactNode }) {
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/55 p-3 sm:p-6" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className={`hud-frame flex max-h-full w-full flex-col ${wide ? 'max-w-6xl' : 'max-w-2xl'}`}
      >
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

function PanelContent({ id, characterId, mobs, onOpen, onFight, onExam, onHunt, onField }: { id: PanelId; characterId: string; mobs: Quest[]; onOpen: (id: PanelId) => void; onFight: (questId: string) => void; onExam: (examId: string) => void; onHunt: () => void; onField: () => void }) {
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
      return <Notice icon={<Swords className="h-8 w-8" />}>A Arena ainda está sendo erguida. Os duelos 1x1 chegam numa próxima fase, sem valer XP profissional.</Notice>;
    case 'masmorra':
      return <HuntPanel characterId={characterId} onHunt={onHunt} />;
    case 'skills':
      return <SkillsPanel characterId={characterId} />;
    case 'atributos':
      return <AttributesPanel characterId={characterId} />;
    case 'arvore':
      return <SkillTreeView characterId={characterId} embedded />;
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

function HuntPanel({ characterId, onHunt }: { characterId: string; onHunt: () => void }) {
  const progress = useGame((s) => s.progress[characterId]);
  const today = new Date().toISOString().slice(0, 10);
  const used = progress?.huntDay.date === today ? progress.huntDay.points : 0;
  return (
    <div className="space-y-4">
      <p className="text-[17px] text-parchment/85">
        Atrás da Masmorra ficam os Campos de Caça: monstros comuns reaparecem sem parar e elites surgem de tempos em tempos. Nenhum monstro ataca sozinho: só reage quem você atacar. Aqui você treina e ganha pontos de habilidade; os seus chamados ficam na ponte da Torre.
      </p>
      <ul className="space-y-1 text-sm text-parchment/80">
        <li>• Cada monstro comum enche {Math.round(HUNT_RULES.commonProgress * 100)}% da barra de habilidade (~{Math.ceil(1 / HUNT_RULES.commonProgress)} abates = 1 ponto), com {Math.round(HUNT_RULES.luckyChance * 100)}% de chance de ponto extra.</li>
        <li>• Elite: 1 ponto.</li>
        <li>• Limite diário: {HUNT_RULES.dailyCap} pontos. Depois disso a caça vale moedas e itens.</li>
      </ul>
      <p className="font-tome text-sm text-gilt">Hoje: {used}/{HUNT_RULES.dailyCap} pontos</p>
      <button onClick={onHunt} className="flex items-center gap-2 rounded border-2 border-gilt bg-gradient-to-b from-[#5a2615] to-[#2c0f07] px-4 py-1.5 font-tome text-sm text-gilt hover:brightness-125">
        <PxIcon name="lutar" className="h-5 w-5" /> Entrar na caça
      </button>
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
  const [msg, setMsg] = useState<string | null>(null);
  const kinds = CLASS_WEAPONS[character.classId];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 flex-1 text-[17px] text-parchment/85">
          Aqui você compra e melhora. Para vestir ou trocar de arma, abra o Inventário. Missões validadas pelo Mestre deixam suas armas mais raras.
        </p>
        <button type="button" onClick={onInventory} className="px-btn shrink-0 px-3 py-1 text-sm">Abrir Inventário (I)</button>
      </div>
      <section>
        <h3 className="font-tome text-sm font-bold uppercase tracking-widest text-gilt">Suas armas</h3>
        <ul className="mt-2 space-y-2">
          {kinds.map((wid) => {
            const w = weaponStats(character.classId, wid, armory.rarity[wid] ?? 'comum');
            const on = wid === equipped;
            return (
              <li key={wid} className={`px-card flex items-center gap-3 p-1 ${on ? 'px-card-sel' : ''}`}>
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-md bg-black/30" style={{ boxShadow: w.rarity !== 'comum' ? `0 0 14px ${RARITY_COLOR[w.rarity]}66` : undefined }}>
                  <WeaponIcon weapon={wid} rarity={w.rarity} size={40} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-tome text-sm font-bold" style={{ color: RARITY_COLOR[w.rarity] }}>
                    {w.name} <span className="font-fell text-xs text-parchment/60">· {RARITY_LABEL[w.rarity]}{w.favorite ? ' · ★ favorita +10%' : ''}</span>
                  </p>
                  <p className="text-sm text-parchment/75">{WEAPON_TYPES[wid].type} · {w.range === 'melee' ? 'corpo a corpo' : 'à distância'} · dano {w.damage} · {Math.round(10 / w.interval) / 10} golpes/s</p>
                  <p className="text-xs text-parchment/55">{w.epic ? `Efeito épico: ${WEAPON_TYPES[wid].epic}` : `Na versão Épica: ${WEAPON_TYPES[wid].epic}`}</p>
                  {TEST_MODE && (
                    <div className="mt-1 flex flex-wrap items-center gap-1" aria-label="Modo de teste: raridade">
                      <span className="text-xs text-[#ff9f43]">Teste:</span>
                      {(['comum', 'rara', 'epica'] as const).map((r) => (
                        <button
                          key={r}
                          onClick={() => { setWeaponRarityTest(characterId, wid, r); sound.play('equip', { vol: 0.5 }); setMsg(`${WEAPON_TYPES[wid].type} ${RARITY_LABEL[r]} (teste).`); }}
                          className={`rounded border px-1.5 py-0.5 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-gilt ${w.rarity === r ? 'border-gilt bg-gilt/20' : 'border-gilt/30 hover:bg-white/10'}`}
                          style={{ color: RARITY_COLOR[r] }}
                        >
                          {RARITY_LABEL[r]}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {on && <span className="shrink-0 rounded border border-gilt/60 px-2 py-0.5 font-tome text-xs text-gilt">Na mão</span>}
              </li>
            );
          })}
        </ul>
      </section>
      <GearSection characterId={characterId} onInventory={onInventory} />
      <section>
        <h3 className="font-tome text-sm font-bold uppercase tracking-widest text-gilt">Melhorias de missões validadas</h3>
        {rewards.length === 0 ? (
          <p className="mt-2 text-sm text-parchment/65">Nenhuma melhoria disponível. Missões médias e difíceis dão Rara; chefes e projetos difíceis dão Épica, quando o Mestre valida.</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {rewards.map((rw) => (
              <li key={rw.questId} className="px-card p-1">
                <p className="text-sm">
                  <b style={{ color: RARITY_COLOR[rw.tier] }}>Melhoria {RARITY_LABEL[rw.tier]}</b> · <span className="text-parchment/75">{rw.title}</span>
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {kinds.map((wid) => {
                    const ok = canUpgrade(armory.rarity[wid] ?? 'comum', rw.tier);
                    return (
                      <button
                        key={wid}
                        disabled={!ok}
                        onClick={() => setMsg(applyWeaponReward(characterId, rw.questId, wid) ? `${WEAPON_TYPES[wid].type} agora é ${RARITY_LABEL[rw.tier]}!` : 'Não foi possível aplicar.')}
                        className="flex items-center gap-1.5 rounded border border-gilt/50 px-2 py-1 text-xs text-parchment hover:bg-white/10 disabled:opacity-35 focus:outline-none focus-visible:ring-2 focus-visible:ring-gilt"
                        title={ok ? '' : 'Essa arma já é desta raridade ou melhor'}
                      >
                        <WeaponIcon weapon={wid} size={20} /> {WEAPON_TYPES[wid].type}
                      </button>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <RespecSection characterId={characterId} />
      {msg && <p className="text-sm text-[#8affc1]" aria-live="polite">{msg}</p>}
    </div>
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
      <ul className="space-y-2">
        {ITEM_LIST.map((it) => (
          <li key={it.id} className="px-card flex items-center justify-between gap-3 p-1">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md border border-gilt/40 bg-black/30">
                <ItemIcon item={it.id} size={32} />
              </span>
              <div className="min-w-0">
                <p className="font-tome text-sm font-bold text-parchment">{it.name} <span className="font-fell text-xs text-parchment/60">· na bolsa: {wallet.items[it.id]}</span></p>
                <p className="text-sm text-parchment/70">{it.effect} Atalho na arena: {it.key}.</p>
              </div>
            </div>
            <button
              onClick={() => {
                const ok = buyItem(characterId, it.id);
                if (ok) sound.play('coin', { vol: 0.6 });
                setMsg(ok ? `Comprou ${it.name}.` : 'Moedas insuficientes.');
              }}
              disabled={wallet.gold < it.price}
              className="flex shrink-0 items-center gap-1 rounded border border-gilt/60 px-2.5 py-1 font-tome text-xs text-gilt hover:bg-white/10 disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-gilt"
            >
              <PxIcon name="moeda" className="h-4 w-4" /> {it.price}
            </button>
          </li>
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
        <p className="font-tome text-sm font-bold uppercase tracking-widest text-gilt">{dialog.speaker}</p>
        <div className="mt-2 space-y-1 text-[17px] leading-relaxed text-parchment">
          {dialog.lines.map((l) => <p key={l}>{l}</p>)}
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
      if ((e.target as HTMLElement).closest('input, textarea, select')) return;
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

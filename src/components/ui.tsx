import type { ReactNode } from 'react';
import { Bot, Bug, Cloud, Cpu, Database, Eye, FlaskConical, Hammer, HeartHandshake, Network, Server, Shield, Terminal, Wand2, Wrench } from 'lucide-react';
import { AVATAR_BY_ID, type AvatarDef } from '../domain/avatars';
import { CLASSES, ATTRIBUTE_LABELS, ATTRIBUTE_ORDER } from '../domain/classes';
import type { Attributes, ClassDefinition, ClassId, QuestStatus } from '../domain/types';
import type { LevelProgress } from '../domain/progression';

export function Panel({ title, action, children, className = '' }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`hud-panel p-5 ${className}`}>
      {(title || action) && (
        <header className="mb-4 flex items-center justify-between gap-3">
          {title && <h2 className="hud-title">{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

const GLYPHS: Record<AvatarDef['glyph'], typeof Bot> = {
  terminal: Terminal, wrench: Wrench, server: Server, bot: Bot, network: Network, database: Database, cpu: Cpu, shield: Shield,
};

export function Avatar({ avatarId, size = 64, ring }: { avatarId: string; size?: number; ring?: ClassDefinition['color'] }) {
  const av = AVATAR_BY_ID[avatarId] ?? AVATAR_BY_ID.av_terminal!;
  const Icon = GLYPHS[av.glyph];
  const ringCls = ring ? RING[ring] : 'ring-line';
  return (
    <div
      className={`relative grid shrink-0 place-items-center rounded-xl ring-2 ${ringCls}`}
      style={{ width: size, height: size, background: `linear-gradient(135deg, ${av.from}, ${av.to})` }}
      role="img"
      aria-label={av.label}
    >
      <Icon className="text-white/90 drop-shadow" style={{ width: size * 0.5, height: size * 0.5 }} />
    </div>
  );
}

const RING: Record<ClassDefinition['color'], string> = {
  cyan: 'ring-neon-cyan/70', purple: 'ring-neon-purple/70', amber: 'ring-neon-amber/70', green: 'ring-neon-green/70', red: 'ring-neon-red/70',
};
const TEXT: Record<ClassDefinition['color'], string> = {
  cyan: 'text-neon-cyan', purple: 'text-neon-purple', amber: 'text-neon-amber', green: 'text-neon-green', red: 'text-neon-red',
};
const BORDER: Record<ClassDefinition['color'], string> = {
  cyan: 'border-neon-cyan/40', purple: 'border-neon-purple/40', amber: 'border-neon-amber/40', green: 'border-neon-green/40', red: 'border-neon-red/40',
};
export const classColor = { ring: RING, text: TEXT, border: BORDER };

const CLASS_ICONS: Record<ClassDefinition['icon'], typeof Bot> = {
  staff: Wand2, shield: Shield, bug: Bug, hammer: Hammer, network: Network, heart: HeartHandshake, flask: FlaskConical, cloud: Cloud, eye: Eye, cpu: Cpu,
};

/** Brasões das classes em pixel art (arte do time feita no ChatGPT, tools/import_gpt_art.py). */
const CRESTS = import.meta.glob<string>('../assets/ui/brasoes/*.png', { eager: true, query: '?url', import: 'default' });
const crestOf = (classId: ClassId) => CRESTS[`../assets/ui/brasoes/${classId}.png`];

export function ClassBadge({ classId, compact }: { classId: ClassId; compact?: boolean }) {
  const c = CLASSES[classId];
  const Icon = CLASS_ICONS[c.icon];
  const crest = crestOf(classId);
  return (
    <span className={`chip ${BORDER[c.color]} ${TEXT[c.color]} bg-black/20`}>
      {crest ? <img src={crest} alt="" aria-hidden className="h-5 w-5 [image-rendering:pixelated]" /> : <Icon className="h-3 w-3" />}
      {compact ? c.name.split(' ')[0] : c.name}
    </span>
  );
}

export function ClassIcon({ classId, className }: { classId: ClassId; className?: string }) {
  const crest = crestOf(classId);
  if (crest) return <img src={crest} alt="" aria-hidden className={`${className ?? ''} object-contain [image-rendering:pixelated]`} />;
  const Icon = CLASS_ICONS[CLASSES[classId].icon];
  return <Icon className={className} />;
}

export function XpBar({ progress, showNumbers = true }: { progress: LevelProgress; showNumbers?: boolean }) {
  return (
    <div>
      <div
        className="h-2.5 overflow-hidden rounded-full bg-black/40 ring-1 ring-line"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={progress.needed}
        aria-valuenow={progress.intoLevel}
        aria-label={`Progresso de XP no nível ${progress.level}`}
      >
        <div
          className="h-full rounded-full bg-gradient-to-r from-neon-cyan to-neon-purple transition-[width] duration-700"
          style={{ width: `${Math.round(progress.ratio * 100)}%` }}
        />
      </div>
      {showNumbers && (
        <p className="mt-1 text-xs text-slate-400">
          {progress.xp.toLocaleString('pt-BR')} XP · faltam {(progress.nextLevelXp - progress.xp).toLocaleString('pt-BR')} para o nível {progress.level + 1}
        </p>
      )}
    </div>
  );
}

export function LevelBadge({ level }: { level: number }) {
  return (
    <div className="relative grid h-12 w-11 shrink-0 place-items-center" aria-label={`Nível ${level}`}>
      <svg viewBox="0 0 44 48" className="absolute inset-0 h-full w-full drop-shadow-[0_0_6px_rgba(245,158,11,.45)]" aria-hidden>
        <polygon points="22,2 41,13 41,35 22,46 3,35 3,13" fill="rgba(0,0,0,.55)" stroke="#f59e0b" strokeWidth="2.5" />
      </svg>
      <span className="relative font-display text-base font-extrabold text-neon-amber">{level}</span>
    </div>
  );
}

export function AttributeBars({ attributes }: { attributes: Attributes }) {
  return (
    <ul className="space-y-2.5">
      {ATTRIBUTE_ORDER.map((k) => (
        <li key={k}>
          <div className="mb-1 flex justify-between text-xs">
            <span className="text-slate-300">{ATTRIBUTE_LABELS[k]}</span>
            <span className="font-mono text-slate-400">{attributes[k]}</span>
          </div>
          <div className="h-1.5 rounded-full bg-black/40">
            <div className="h-full rounded-full bg-gradient-to-r from-neon-cyan/80 to-neon-cyan" style={{ width: `${attributes[k]}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

const STATUS: Record<QuestStatus, { label: string; cls: string }> = {
  DRAFT: { label: 'Rascunho', cls: 'border-slate-600 text-slate-400' },
  AVAILABLE: { label: 'Disponível', cls: 'border-neon-cyan/50 text-neon-cyan' },
  ASSIGNED: { label: 'Atribuída', cls: 'border-sky-500/50 text-sky-300' },
  IN_PROGRESS: { label: 'Em andamento', cls: 'border-neon-purple/50 text-neon-purple' },
  AWAITING_VALIDATION: { label: 'Aguardando validação', cls: 'border-neon-amber/60 text-neon-amber' },
  NEEDS_CHANGES: { label: 'Ajustes pedidos', cls: 'border-orange-400/60 text-orange-300' },
  APPROVED: { label: 'Aprovada', cls: 'border-neon-green/50 text-neon-green' },
  REJECTED: { label: 'Rejeitada', cls: 'border-neon-red/50 text-neon-red' },
  CANCELLED: { label: 'Cancelada', cls: 'border-slate-600 text-slate-500' },
};

export function QuestStatusChip({ status }: { status: QuestStatus }) {
  const s = STATUS[status];
  return <span className={`chip ${s.cls}`}>{s.label}</span>;
}

import { useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import PxIcon from '../components/PxIcon';
import { CLASS_BASE_ATTRS, COMBAT_ATTRS, COMBAT_ATTR_HINT, COMBAT_ATTR_LABEL, combatStats, respecCost, totalAttrs, type CombatAttr } from '../domain/attributes';
import { SKILL_MAX, skillCost, skillCooldownMult, skillManaMult, skillMilestones, skillPowerMult, HUNT_RULES } from '../domain/skills';
import { isUnlocked, powersOf } from '../domain/powers';
import { equippedWeapon } from '../domain/weapons';
import { levelFromXp, totalXp } from '../domain/progression';
import PowerIcon from '../components/PowerIcon';
import { CHECKIN_PACK, allExams, attrPointsEarned, attrPointsFree, progressOf, useGame, walletOf } from '../store/gameStore';
import { TIER_LABEL, TRACKS, TRACK_IDS, insigniaBonus, insigniaTier, nextExam, type Tier } from '../domain/quiz';

const pct = (x: number) => `${Math.round(x * 100)}%`;
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1] ?? m} de ${m.slice(0, 4)}`;

/** Pop-up do check-in mensal (aparece quando o Mestre fecha um mês e o herói ainda não confirmou). */
export function MonthCheckin({ characterId }: { characterId: string }) {
  const grants = useGame((s) => s.monthGrants);
  const claimMonth = useGame((s) => s.claimMonth);
  const g = useMemo(() => grants.find((x) => x.characterId === characterId && !x.claimedAt), [grants, characterId]);
  if (!g) return null;
  return (
    <div className="absolute inset-0 z-40 grid place-items-center bg-black/60 p-4">
      <div className="hud-frame w-full max-w-md px-6 py-5 text-center" role="alertdialog" aria-label="Check-in do mês">
        <p className="font-tome text-xs uppercase tracking-widest text-gilt">Check-in do mês</p>
        <p className="mt-1 font-tome text-2xl font-bold text-parchment first-letter:uppercase">{monthLabel(g.month)} fechado</p>
        <p className="mt-3 text-[17px]">
          Você recebe <b className="text-gilt">{g.points} pontos de atributo</b> para distribuir e um pacote para a jornada:
        </p>
        <p className="mt-2 text-sm text-parchment/80">
          {CHECKIN_PACK.pocao_vida} Poções de Vida · {CHECKIN_PACK.pocao_mana} Poções de Mana · {CHECKIN_PACK.elixir} Elixir do Sysadmin
        </p>
        <p className="mt-2 text-xs text-parchment/55">Só você e o Mestre veem os pontos de cada mês.</p>
        <button onClick={() => claimMonth(characterId, g.id)} autoFocus className="mt-4 rounded border-2 border-gilt bg-gradient-to-b from-[#5a2615] to-[#2c0f07] px-5 py-1.5 font-tome text-sm text-gilt hover:brightness-125">
          Confirmar check-in
        </button>
      </div>
    </div>
  );
}

/** Distribuição dos pontos de atributo de combate. */
export function AttributesPanel({ characterId }: { characterId: string }) {
  const character = useGame((s) => s.characters.find((c) => c.id === characterId))!;
  const monthGrants = useGame((s) => s.monthGrants);
  const quests = useGame((s) => s.quests);
  const progress = useGame((s) => s.progress);
  const pdiMilestones = useGame((s) => s.pdiMilestones);
  const st = useMemo(() => ({ monthGrants, quests, progress, pdiMilestones }), [monthGrants, quests, progress, pdiMilestones]);
  const allocateAttrs = useGame((s) => s.allocateAttrs);
  const pr = progressOf(st.progress, characterId);
  const free = attrPointsFree(st, characterId);
  const earned = attrPointsEarned(st, characterId);
  const [draft, setDraft] = useState<Partial<Record<CombatAttr, number>>>({});
  const draftSum = COMBAT_ATTRS.reduce((n, k) => n + (draft[k] ?? 0), 0);
  const weapon = equippedWeapon(character.classId, character.weapon);
  const preview = totalAttrs(character.classId, Object.fromEntries(COMBAT_ATTRS.map((k) => [k, (pr.allocated[k] ?? 0) + (draft[k] ?? 0)])));
  const now = combatStats(totalAttrs(character.classId, pr.allocated), weapon);
  const next = combatStats(preview, weapon);
  const base = CLASS_BASE_ATTRS[character.classId];

  const confirm = () => {
    if (allocateAttrs(characterId, draft)) setDraft({});
  };

  return (
    <div className="space-y-4">
      <p className="text-[17px] text-parchment/85">
        Pontos vêm do <b>check-in de cada mês</b> fechado pelo Mestre (até 21) e de <b>marcos do PDI</b> validados (+3). Atributos são do jogo: não aparecem em avaliação.
      </p>
      <p className="font-tome text-sm text-gilt">Pontos livres: {free - draftSum} <span className="font-fell text-xs text-parchment/60">(ganhos no total: {earned})</span></p>
      <ul className="space-y-2">
        {COMBAT_ATTRS.map((k) => (
          <li key={k} className="px-card flex items-center gap-3 p-1">
            <div className="min-w-0 flex-1">
              <p className="font-tome text-sm font-bold text-parchment">
                {COMBAT_ATTR_LABEL[k]} <span className="font-fell text-base text-gilt">{preview[k]}</span>
                <span className="ml-2 font-fell text-xs text-parchment/50">base {base[k]} + {(pr.allocated[k] ?? 0) + (draft[k] ?? 0)}</span>
              </p>
              <p className="text-xs text-parchment/65">{COMBAT_ATTR_HINT[k]}</p>
            </div>
            <button onClick={() => setDraft((d) => ({ ...d, [k]: Math.max(0, (d[k] ?? 0) - 1) }))} disabled={!draft[k]} className="grid h-8 w-8 place-items-center rounded border border-gilt/50 disabled:opacity-30" aria-label={`Tirar ponto de ${COMBAT_ATTR_LABEL[k]}`}>
              <PxIcon name="menos" className="h-4 w-4" />
            </button>
            <button onClick={() => setDraft((d) => ({ ...d, [k]: (d[k] ?? 0) + 1 }))} disabled={free - draftSum <= 0} className="grid h-8 w-8 place-items-center rounded border border-gilt/50 disabled:opacity-30" aria-label={`Pôr ponto em ${COMBAT_ATTR_LABEL[k]}`}>
              <PxIcon name="mais" className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-md border border-gilt/25 bg-black/20 p-3 text-sm">
        <Stat label="Dano do ataque básico" a={`+${pct(now.basicMult - 1)}`} b={`+${pct(next.basicMult - 1)}`} />
        <Stat label="Dano dos poderes" a={`+${pct(now.powerMult - 1)}`} b={`+${pct(next.powerMult - 1)}`} />
        <Stat label="Vida extra" a={`+${now.bonusHp}`} b={`+${next.bonusHp}`} />
        <Stat label="Mana extra" a={`+${now.bonusMana}`} b={`+${next.bonusMana}`} />
        <Stat label="Velocidade de ataque" a={`+${pct(now.attackSpeed - 1)}`} b={`+${pct(next.attackSpeed - 1)}`} />
        <Stat label="Crítico extra" a={`+${pct(now.critBonus)}`} b={`+${pct(next.critBonus)}`} />
        <Stat label="Redução de dano" a={pct(now.damageReduction)} b={pct(next.damageReduction)} />
        <Stat label="Recarga da esquiva" a={`−${pct(1 - now.rollCooldownMult)}`} b={`−${pct(1 - next.rollCooldownMult)}`} />
      </div>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-parchment/55">Redistribuir: no Ferreiro, com moedas.</p>
        <button onClick={confirm} disabled={draftSum === 0} className="rounded border-2 border-gilt bg-gradient-to-b from-[#5a2615] to-[#2c0f07] px-4 py-1.5 font-tome text-sm text-gilt hover:brightness-125 disabled:opacity-40">
          Confirmar {draftSum > 0 ? `(${draftSum})` : ''}
        </button>
      </div>
    </div>
  );
}

function Stat({ label, a, b }: { label: string; a: string; b: string }) {
  return (
    <p className="flex justify-between gap-2">
      <span className="text-parchment/70">{label}</span>
      <span>{a}{a !== b && <b className="ml-1 text-[#8affc1]">→ {b}</b>}</span>
    </p>
  );
}

/** Níveis de habilidade (1–10). */
export function SkillsPanel({ characterId }: { characterId: string }) {
  const character = useGame((s) => s.characters.find((c) => c.id === characterId))!;
  const ledger = useGame((s) => s.ledger);
  const progress = useGame((s) => s.progress);
  const upgradeSkill = useGame((s) => s.upgradeSkill);
  const pr = progressOf(progress, characterId);
  const level = levelFromXp(totalXp(ledger, characterId));
  const today = new Date().toISOString().slice(0, 10);
  const huntToday = pr.huntDay.date === today ? pr.huntDay.points : 0;

  return (
    <div className="space-y-4">
      <p className="text-[17px] text-parchment/85">
        Os poderes liberam pelo nível do herói (XP do PDI). O <b>nível de cada habilidade</b> sobe com pontos ganhos na <b>caça</b>, na Masmorra.
      </p>
      <div className="flex flex-wrap items-center gap-4 font-tome text-sm text-gilt">
        <span>Pontos de habilidade: {pr.skillPoints}</span>
        <span className="flex items-center gap-2 font-fell text-xs text-parchment/70">
          Próximo ponto
          <span className="inline-block h-2 w-24 overflow-hidden rounded-full bg-black/50 ring-1 ring-gilt/40"><span className="block h-full bg-gilt" style={{ width: `${pr.skillProgress * 100}%` }} /></span>
        </span>
        <span className="font-fell text-xs text-parchment/60">Caça hoje: {huntToday}/{HUNT_RULES.dailyCap}</span>
      </div>
      <ul className="space-y-2">
        {powersOf(character.classId).map((p) => {
          const open = isUnlocked(p, level);
          const lvl = pr.skillLevels[p.id] ?? 1;
          const cost = skillCost(lvl + 1);
          return (
            <li key={p.id} className={`px-card flex gap-3 p-1 ${open ? '' : 'opacity-60'}`}>
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-md bg-black/40" style={{ boxShadow: open ? `0 0 12px ${p.color}55` : undefined }}>
                {open ? <PowerIcon power={p} className="h-6 w-6" /> : <PxIcon name="cadeado" className="h-5 w-5 opacity-80" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-tome text-sm font-bold text-parchment">
                  {p.name} <span className="font-fell text-gilt">Nv {lvl}/{SKILL_MAX}</span>
                </p>
                <p className="text-xs text-parchment/70">{p.effect}</p>
                <p className="text-xs text-parchment/55">
                  Efeito +{Math.round((skillPowerMult(lvl) - 1) * 100)}% · mana {Math.round(p.mana * skillManaMult(lvl))} · recarga {Math.round(p.cooldown * skillCooldownMult(lvl) * 10) / 10}s
                  {skillMilestones(lvl).map((m) => ` · ${m}`).join('')}
                </p>
                <div className="mt-1 flex gap-0.5" aria-hidden>
                  {Array.from({ length: SKILL_MAX }, (_, i) => <span key={i} className={`h-1.5 w-3 rounded-sm ${i < lvl ? 'bg-gilt' : 'bg-black/50'} ${i === 4 || i === 9 ? 'ring-1 ring-[#c77dff]' : ''}`} />)}
                </div>
              </div>
              {open ? (
                lvl < SKILL_MAX ? (
                  <button onClick={() => upgradeSkill(characterId, p.id)} disabled={pr.skillPoints < cost} className="flex shrink-0 items-center gap-1 self-center rounded border border-gilt/60 px-2 py-1 font-tome text-xs text-gilt hover:bg-white/10 disabled:opacity-35" aria-label={`Subir ${p.name} para o nível ${lvl + 1} por ${cost} pontos`}>
                    <Sparkles className="h-3.5 w-3.5" /> Nv {lvl + 1} · {cost} pt{cost > 1 ? 's' : ''}
                  </button>
                ) : (
                  <span className="self-center font-tome text-xs text-[#c77dff]">Máximo</span>
                )
              ) : (
                <span className="self-center text-xs text-parchment/50">Nv do herói {p.unlockLevel}</span>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-parchment/55">Custo: 1 ponto até o nível 3, 2 até o 6, 3 até o 9 e 4 para o 10. Zerar os níveis: no Ferreiro, com moedas.</p>
    </div>
  );
}

/** Redistribuição de atributos e de habilidades (Ferreiro). */
export function RespecSection({ characterId }: { characterId: string }) {
  const progress = useGame((s) => s.progress);
  const stored = useGame((s) => s.wallets[characterId]);
  const respecAttrs = useGame((s) => s.respecAttrs);
  const respecSkills = useGame((s) => s.respecSkills);
  const pr = progressOf(progress, characterId);
  const gold = walletOf(stored ? { [characterId]: stored } : {}, characterId).gold;
  const [msg, setMsg] = useState<string | null>(null);
  const ca = respecCost(pr.respecs);
  const cs = respecCost(pr.skillRespecs);
  return (
    <section>
      <h3 className="font-tome text-sm font-bold uppercase tracking-widest text-gilt">Redistribuir</h3>
      <p className="mt-1 text-sm text-parchment/70">Devolve os pontos para distribuir de novo. O preço dobra a cada vez. Você tem {gold} moedas.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button onClick={() => setMsg(respecAttrs(characterId) ? 'Atributos devolvidos.' : 'Sem pontos distribuídos ou moedas insuficientes.')} className="flex items-center gap-1 rounded border border-gilt/60 px-2.5 py-1 font-tome text-xs text-gilt hover:bg-white/10">
          Atributos · <PxIcon name="moeda" className="h-4 w-4" /> {ca}
        </button>
        <button onClick={() => setMsg(respecSkills(characterId) ? 'Níveis de habilidade devolvidos.' : 'Nenhuma habilidade acima do nível 1 ou moedas insuficientes.')} className="flex items-center gap-1 rounded border border-gilt/60 px-2.5 py-1 font-tome text-xs text-gilt hover:bg-white/10">
          Habilidades · <PxIcon name="moeda" className="h-4 w-4" /> {cs}
        </button>
      </div>
      {msg && <p className="mt-1 text-sm text-[#8affc1]" aria-live="polite">{msg}</p>}
    </section>
  );
}

/** Trilhas de provas e insígnias (Academia). */
export function ExamsSection({ characterId, onStart }: { characterId: string; onStart: (examId: string) => void }) {
  const customExams = useGame((s) => s.customExams);
  const attempts = useGame((s) => s.examAttempts);
  const exams = useMemo(() => allExams(customExams), [customExams]);
  const mine = attempts.filter((a) => a.characterId === characterId);
  const bonus = insigniaBonus(attempts, exams, characterId);
  return (
    <section>
      <h3 className="font-tome text-base font-bold text-gilt">Provas e Insígnias</h3>
      <p className="mt-1 text-sm text-parchment/70">
        Estude, faça a prova e o Mestre valida. Cada insígnia é simbólica (não é certificado oficial) e dá um bônus pequeno no combate.
      </p>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {TRACK_IDS.map((t) => {
          const tier = insigniaTier(attempts, exams, characterId, t);
          const next = nextExam(exams, tier, t);
          const last = next ? [...mine].reverse().find((a) => a.examId === next.id) : undefined;
          const pending = last?.status === 'PENDING';
          const tr = TRACKS[t];
          return (
            <li key={t} className="px-card flex items-center gap-3 p-1">
              <Insignia color={tr.color} tier={tier} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-tome text-sm font-bold" style={{ color: tr.color }}>{tr.name}</p>
                <p className="text-xs text-parchment/70">
                  {tier ? `${TIER_LABEL[tier as Tier]} · +${Math.round(tr.bonus.perTier * tier * 100)}% ${tr.bonus.label}` : 'Sem insígnia ainda'}
                </p>
                {last && last.status !== 'PENDING' && last.status !== 'APPROVED' && (
                  <p className="text-xs text-[#ff9f6b]">{last.status === 'RETRY' ? 'O Mestre pediu para refazer' : 'Reprovada'}{last.note ? `: ${last.note}` : ''}</p>
                )}
              </div>
              {next ? (
                pending ? (
                  <span className="shrink-0 text-xs text-parchment/60">Aguardando o Mestre</span>
                ) : (
                  <button onClick={() => onStart(next.id)} className="shrink-0 rounded border border-gilt/60 px-2 py-1 font-tome text-xs text-gilt hover:bg-white/10">
                    Prova {TIER_LABEL[next.tier]}
                  </button>
                )
              ) : (
                <span className="shrink-0 text-xs text-parchment/50">{tier >= 3 ? 'Mestre cria a próxima' : '—'}</span>
              )}
            </li>
          );
        })}
      </ul>
      {(bonus.critBonus || bonus.damageReduction || bonus.speed || bonus.lootLuck) > 0 && (
        <p className="mt-2 text-xs text-parchment/60">
          Bônus total das insígnias: crítico +{pct(bonus.critBonus)}, redução de dano +{pct(bonus.damageReduction)}, velocidade +{pct(bonus.speed)}, saque raro +{pct(bonus.lootLuck)}.
        </p>
      )}
    </section>
  );
}

/** Desenho da insígnia: escudo com estrelas por nível. */
export function Insignia({ color, tier, size = 40 }: { color: string; tier: number; size?: number }) {
  return (
    <svg viewBox="0 0 40 44" width={size} height={size * 1.1} aria-label={tier ? `Insígnia nível ${tier}` : 'Sem insígnia'} role="img" className="shrink-0">
      <path d="M20 2 L37 8 L35 26 Q31 37 20 42 Q9 37 5 26 L3 8 Z" fill={tier ? `${color}33` : '#00000055'} stroke={tier ? color : '#6b5a40'} strokeWidth="2.5" />
      {tier >= 4 && <path d="M20 6 L33 11 L31.5 25 Q28 34 20 38 Q12 34 8.5 25 L7 11 Z" fill="none" stroke={color} strokeWidth="1" opacity=".7" />}
      {Array.from({ length: Math.min(5, tier) }, (_, i) => {
        const x = 20 + (i - (Math.min(5, tier) - 1) / 2) * 6.5;
        return <polygon key={i} points={`${x},16 ${x + 1.6},20 ${x + 4},20.4 ${x + 2},22.6 ${x + 2.6},26 ${x},24 ${x - 2.6},26 ${x - 2},22.6 ${x - 4},20.4 ${x - 1.6},20`} fill={color} />;
      })}
      {!tier && <text x="20" y="27" textAnchor="middle" fontSize="12" fill="#6b5a40">?</text>}
    </svg>
  );
}

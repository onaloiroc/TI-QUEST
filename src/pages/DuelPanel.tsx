import { useRef, useState } from 'react';
import medalArt from '../assets/ui/gpt_medal.png';
import PxIcon from '../components/PxIcon';
import { ClassIcon } from '../components/ui';
import NpcPortrait from '../components/NpcPortrait';
import { CLASSES } from '../domain/classes';
import { DUEL, DUEL_TIERS, HOUSE_CHAMPIONS, isHouse, TIER_INFO, type DuelTier } from '../domain/duel';
import { bestMedal, DUEL_TITLES, duelRecord, hasMedal, medalCount, rankedLeft } from '../domain/duelBoard';
import type { Character } from '../domain/types';
import { sound } from '../game/audio';
import { lookOf } from '../store/lookOf';
import { useGame } from '../store/gameStore';

/** O aro de medalha do time, tingido no metal de cada sombra. */
const METAL: Record<DuelTier, string> = {
  aprendiz: 'sepia(1) saturate(3.2) hue-rotate(-18deg) brightness(.85)',
  veterana: 'brightness(1.25)',
  lendaria: 'sepia(1) saturate(5) hue-rotate(2deg) brightness(1.15)',
};

export function DuelMedal({ tier, className = 'h-8 w-8', off }: { tier: DuelTier; className?: string; off?: boolean }) {
  return (
    <span role="img" aria-label={`${TIER_INFO[tier].medal}${off ? ' (ainda não)' : ''}`} title={`${TIER_INFO[tier].medal}: sombra ${TIER_INFO[tier].label}`} className={`${className} relative inline-grid shrink-0 place-items-center ${off ? 'opacity-25 grayscale' : ''}`}>
      <img src={medalArt} alt="" aria-hidden draggable={false} style={{ filter: METAL[tier] }} className="absolute inset-0 h-full w-full [image-rendering:pixelated]" />
      <PxIcon name="lutar" className="relative h-1/2 w-1/2" />
    </span>
  );
}

const today = () => new Date().toISOString().slice(0, 10);

/** Entrada da Arena dos Duelos (T150): escolher de quem é a sombra, o quanto ela luta bem, e ver o próprio placar. */
export default function DuelPanel({ characterId, onDuel }: { characterId: string; onDuel: (foe: Character, tier: DuelTier) => void }) {
  const characters = useGame((s) => s.characters);
  const battles = useGame((s) => s.battles);
  const days = useGame((s) => s.rewardDays);
  const updateCharacter = useGame((s) => s.updateCharacter);
  const me = characters.find((c) => c.id === characterId);
  const mates = characters.filter((c) => c.isActive && c.id !== characterId);
  const foes = [...mates, ...(me ? [me] : []), ...HOUSE_CHAMPIONS];
  const [foeId, setFoeId] = useState(foes[0]?.id ?? '');
  const [tier, setTier] = useState<DuelTier>('aprendiz');
  const pick = useRef<HTMLElement>(null);
  const foe = foes.find((c) => c.id === foeId) ?? foes[0];
  if (!me || !foe) return null;

  const left = rankedLeft(battles, characterId, today());
  const rec = duelRecord(battles, characterId);
  const medals = medalCount(days, characterId);

  const card = (c: Character) => {
    const best = bestMedal(days, characterId, c.classId);
    const sel = c.id === foe.id;
    return (
      <button
        key={c.id}
        type="button"
        role="radio"
        aria-checked={sel}
        onClick={() => {
          setFoeId(c.id);
          sound.play('ui', { vol: 0.3 });
          // No celular a lista fica embaixo do quadro do duelo: volta para ele, senão o botão de duelar some da tela.
          if (window.innerWidth < 768) pick.current?.scrollIntoView?.({ block: 'nearest' });
        }}
        className={`px-card ${sel ? 'px-card-sel' : ''} flex min-w-0 items-center gap-2 p-1 text-left`}
      >
        <NpcPortrait appearance={lookOf(c)} art={c.classId} className="h-11 w-11" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] leading-tight">{c.id === characterId ? 'Você mesmo' : isHouse(c) ? CLASSES[c.classId].name : c.employeeDisplayName}</span>
          <span className="block truncate text-xs text-parchment/70">{isHouse(c) ? CLASSES[c.classId].tagline : CLASSES[c.classId].name}</span>
        </span>
        {best && <DuelMedal tier={best} className="h-7 w-7" />}
      </button>
    );
  };

  return (
    <div className="space-y-4">
      <p className="text-[17px] text-parchment/85">
        Duelo 1x1 contra a sombra de um colega ou de um campeão da casa, em melhor de 3. Os dois entram nivelados: mesmo nível, arma comum, todos os poderes da classe e nada de poção ou equipamento.
      </p>

      <div className="grid gap-4 md:grid-cols-[1fr_270px] md:grid-rows-[auto_1fr]">
        <div className="order-2 min-w-0 space-y-3 md:order-none md:row-span-2" role="radiogroup" aria-label="De quem é a sombra">
          <section>
            <h3 className="font-tome text-sm uppercase tracking-widest text-gilt">Sombras da guilda</h3>
            <div className="mt-1.5 grid gap-1.5 sm:grid-cols-2">{[...mates, me].map(card)}</div>
          </section>
          <section>
            <h3 className="font-tome text-sm uppercase tracking-widest text-gilt">Campeões da casa</h3>
            <div className="mt-1.5 grid gap-1.5 sm:grid-cols-2">{HOUSE_CHAMPIONS.map(card)}</div>
          </section>
        </div>

          <section ref={pick} className="px-card order-1 p-2 md:order-none">
            <p className="truncate font-tome text-lg text-gilt">{foe.id === characterId ? 'Sua própria sombra' : foe.employeeDisplayName}</p>
            <p className="text-sm text-parchment/75">{isHouse(foe) ? 'Campeão da casa' : CLASSES[foe.classId].name}</p>
            <div className="mt-2 space-y-1.5" role="radiogroup" aria-label="Força da sombra">
              {DUEL_TIERS.map((t) => (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={tier === t}
                  aria-pressed={tier === t}
                  onClick={() => { setTier(t); sound.play('ui', { vol: 0.3 }); }}
                  className="px-btn flex w-full items-center gap-2 px-2 py-1 text-left text-sm"
                >
                  <DuelMedal tier={t} className="h-7 w-7" off={!hasMedal(days, characterId, foe.classId, t)} />
                  {TIER_INFO[t].label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-sm text-parchment/80">{TIER_INFO[tier].hint}</p>
            <button type="button" onClick={() => onDuel(foe, tier)} className="px-btn mt-2 flex w-full items-center justify-center gap-2 px-4 py-2 text-base">
              <PxIcon name="lutar" className="h-5 w-5" /> Duelar
            </button>
            <p className="mt-1.5 text-sm text-parchment/75">
              {left > 0 ? `Valendo medalha: ${left} de ${DUEL.dailyRanked} hoje. Depois é treino livre.` : 'Os duelos de hoje que valem medalha já foram. Agora é treino.'}
            </p>
          </section>

        <div className="order-3 space-y-3 md:order-none">
          <section className="px-card p-2">
            <h3 className="font-tome text-sm uppercase tracking-widest text-gilt">Seu placar</h3>
            <p className="mt-1 text-[15px]">{rec.wins} {rec.wins === 1 ? 'vitória' : 'vitórias'} · {rec.losses} {rec.losses === 1 ? 'derrota' : 'derrotas'}{rec.streak > 1 ? ` · ${rec.streak} seguidas` : ''}</p>
            <p className="text-sm text-parchment/75">{medals} de {HOUSE_CHAMPIONS.length * DUEL_TIERS.length} medalhas. Só você vê.</p>
            <ul className="mt-2 grid grid-cols-5 gap-1" aria-label="Melhor medalha por classe">
              {HOUSE_CHAMPIONS.map(({ classId }) => {
                const best = bestMedal(days, characterId, classId);
                return (
                  <li key={classId} title={`${CLASSES[classId].name}: ${best ? TIER_INFO[best].medal : 'sem medalha'}`} className="relative grid place-items-center">
                    <ClassIcon classId={classId} className={`h-9 w-9 ${best ? '' : 'opacity-35 grayscale'}`} />
                    {best && <DuelMedal tier={best} className="absolute -bottom-1 right-0 h-5 w-5" />}
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="px-card p-2">
            <h3 className="font-tome text-sm uppercase tracking-widest text-gilt">Títulos</h3>
            <ul className="mt-1 space-y-1">
              {DUEL_TITLES.map((d) => {
                const open = medals >= d.medals;
                const on = me.title === d.title;
                return (
                  <li key={d.title} className="flex items-center justify-between gap-2 text-sm">
                    <span className={open ? '' : 'text-parchment/55'}>{d.title}</span>
                    {open
                      ? <button type="button" aria-pressed={on} disabled={on} onClick={() => updateCharacter(characterId, { title: d.title })} className="px-btn px-2 py-0.5 text-xs">{on ? 'Em uso' : 'Usar'}</button>
                      : <span className="shrink-0 text-xs text-parchment/55">{d.medals} {d.medals === 1 ? 'medalha' : 'medalhas'}</span>}
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

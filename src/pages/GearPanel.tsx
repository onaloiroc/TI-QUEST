import { useMemo, useState } from 'react';
import PxIcon from '../components/PxIcon';
import { useGame, gearOf, walletOf } from '../store/gameStore';
import GearIcon from '../components/GearIcon';
import { describeBonus, GEAR_SLOT_LABEL, GEAR_SLOTS, gearOfSlot, type GearSlot } from '../domain/gear';
import { RARITY_COLOR, RARITY_LABEL, RARITY_ORDER } from '../domain/weapons';
import { sound } from '../game/audio';

/**
 * Ferreiro → vitrine de equipamentos (elmo, armadura, luvas, botas, capa, amuleto, anel).
 * Só compra: a peça vai para a mochila e se veste no Inventário.
 */
export default function GearSection({ characterId, onInventory }: { characterId: string; onInventory: () => void }) {
  const storedGear = useGame((s) => s.gear?.[characterId]);
  const buyGear = useGame((s) => s.buyGear);
  const set = storedGear ?? gearOf(undefined, characterId);
  const wallets = useGame((s) => s.wallets);
  const wallet = useMemo(() => walletOf(wallets, characterId), [wallets, characterId]);
  const [slot, setSlot] = useState<GearSlot>('elmo');
  const [msg, setMsg] = useState<string | null>(null);
  const pieces = [...gearOfSlot(slot)].sort((a, b) => RARITY_ORDER.indexOf(a.rarity) - RARITY_ORDER.indexOf(b.rarity) || a.price - b.price);

  return (
    <section aria-labelledby="gear-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="gear-title" className="font-tome text-sm font-bold uppercase tracking-widest text-gilt">Equipamentos à venda</h3>
        <p className="flex items-center gap-1.5 font-tome text-sm text-[#ffd36b]"><PxIcon name="moedas" className="h-5 w-5" /> {wallet.gold} moedas</p>
      </div>
      <p className="mt-1 text-sm text-parchment/70">Forjados na pegada da guilda: valem só na arena e na caça, nunca viram XP. O que você compra vai para a mochila.</p>

      {/* Espaços (categorias da vitrine) */}
      <div className="mt-2 flex flex-wrap gap-1.5" role="tablist" aria-label="Espaços de equipamento">
        {GEAR_SLOTS.map((sl) => {
          const have = gearOfSlot(sl).filter((g) => set.owned.includes(g.id)).length;
          return (
            <button key={sl} type="button" role="tab" aria-selected={sl === slot} aria-pressed={sl === slot} onClick={() => { setSlot(sl); sound.play('ui', { vol: 0.3 }); }} className="px-btn px-3 py-1 text-xs">
              {GEAR_SLOT_LABEL[sl]} <span className="opacity-70">{have}/{gearOfSlot(sl).length}</span>
            </button>
          );
        })}
      </div>

      {/* Peças do espaço escolhido */}
      <ul className="mt-2 grid gap-2 sm:grid-cols-2" role="tabpanel" aria-label={GEAR_SLOT_LABEL[slot]}>
        {pieces.map((g) => {
          const owned = set.owned.includes(g.id);
          const worn = set.equipped[slot] === g.id;
          return (
            <li key={g.id} className={`px-card flex items-start gap-2.5 p-1 ${worn ? 'px-card-sel' : ''}`}>
              <span className="px-slot grid h-14 w-14 shrink-0 place-items-center" style={{ boxShadow: g.rarity !== 'comum' ? `inset 0 0 12px ${RARITY_COLOR[g.rarity]}88` : undefined }}>
                <GearIcon gear={g.id} size={38} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-tome text-sm leading-tight" style={{ color: RARITY_COLOR[g.rarity] }}>
                  {g.name} <span className="text-xs text-parchment/60">· {RARITY_LABEL[g.rarity]}</span>
                </p>
                <p className="text-sm leading-tight text-parchment/85">{describeBonus(g.bonus).join(' · ')}</p>
                <p className="mt-0.5 text-xs leading-tight text-parchment/55">{g.lore}</p>
                <div className="mt-1.5">
                  {owned ? (
                    <button type="button" onClick={onInventory} className="font-tome text-xs text-[#8affc1] underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-gilt">
                      {worn ? '✓ Vestindo' : '✓ Na mochila'} · vestir no Inventário
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={wallet.gold < g.price}
                      onClick={() => {
                        const ok = buyGear(characterId, g.id);
                        if (ok) {
                          sound.play('coin', { vol: 0.6 });
                          sound.play('slam', { vol: 0.35, rate: 1.6, delay: 0.15 });
                        }
                        setMsg(ok ? `${g.name} forjado! Está na mochila: vista no Inventário (I).` : 'Moedas insuficientes.');
                      }}
                      className="px-btn flex items-center gap-1 px-2.5 py-0.5 text-xs"
                      title={wallet.gold < g.price ? `Faltam ${g.price - wallet.gold} moedas` : `Comprar por ${g.price} moedas`}
                    >
                      <PxIcon name="moeda" className="h-4 w-4" /> Comprar · {g.price}
                    </button>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {msg && <p className="mt-1.5 text-sm text-[#8affc1]" aria-live="polite">{msg}</p>}
    </section>
  );
}

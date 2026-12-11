import { useRef, useState } from 'react';
import { Hand } from 'lucide-react';
import { gameBus } from '../game/bus';
import { IS_TOUCH } from '../game/pointerMode';
import { knob, prendeDedo, STICK, stickDir, type Dir4 } from '../game/stick';

/** Só em telas de toque (celular/tablet): a vila anda pelo teclado, e no toque por este direcional. */
export { IS_TOUCH };

type Toque = { id: number; ox: number; oy: number; dir: Dir4 | null };
type Vista = { ox: number; oy: number; kx: number; ky: number };

/**
 * Direcional e botão de interagir da vila no celular (T146).
 *
 * Antes eram quatro botões fixos no canto, de 56 px cada: para virar à esquerda o polegar tinha de sair de um
 * botão e acertar outro, e no meio da troca o herói parava. Agora o dedo encosta em qualquer ponto da metade
 * esquerda da tela e o direcional nasce ali, debaixo dele — é o mesmo gesto da arena, e o polegar nunca procura
 * alvo. A metade direita fica livre para o botão de interagir e para o menu.
 *
 * `setPointerCapture` é o que impede o toque de se perder: sem ele, deslizar o polegar para fora da metade
 * esquerda (ou por cima de um botão) entregava o dedo a outro elemento e o herói travava andando.
 */
export default function TouchPad() {
  const toque = useRef<Toque | null>(null);
  const [vista, setVista] = useState<Vista | null>(null);
  // O direcional só aparece debaixo do dedo, então sem este aviso o jogador abre a vila e não vê como andar.
  // Some no primeiro toque e não volta enquanto a tela estiver aberta.
  const [explicou, setExplicou] = useState(false);

  if (!IS_TOUCH) return null;

  /** Uma direção de cada vez: solta a anterior antes de pedir a nova, senão a vila guarda as duas. */
  const manda = (t: Toque, dir: Dir4 | null) => {
    if (t.dir === dir) return;
    if (t.dir) gameBus.emit('pad', { dir: t.dir, down: false });
    if (dir) gameBus.emit('pad', { dir, down: true });
    t.dir = dir;
  };

  const pega = (e: React.PointerEvent<HTMLDivElement>) => {
    if (toque.current) return;
    const r = e.currentTarget.getBoundingClientRect();
    prendeDedo(e.currentTarget, e.pointerId);
    toque.current = { id: e.pointerId, ox: e.clientX - r.left, oy: e.clientY - r.top, dir: null };
    setVista({ ox: toque.current.ox, oy: toque.current.oy, kx: 0, ky: 0 });
    setExplicou(true);
  };

  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const t = toque.current;
    if (!t || t.id !== e.pointerId) return;
    const r = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - r.left - t.ox;
    const dy = e.clientY - r.top - t.oy;
    manda(t, stickDir(dx, dy, t.dir));
    const k = knob(dx, dy);
    setVista({ ox: t.ox, oy: t.oy, kx: k.x, ky: k.y });
  };

  const solta = (e: React.PointerEvent<HTMLDivElement>) => {
    const t = toque.current;
    if (!t || t.id !== e.pointerId) return;
    manda(t, null);
    toque.current = null;
    setVista(null);
  };

  return (
    <>
      <div
        className="absolute inset-y-0 left-0 w-[55%] touch-none select-none"
        onPointerDown={pega}
        onPointerMove={move}
        onPointerUp={solta}
        onPointerCancel={solta}
        aria-hidden
      >
        {vista && (
          <div className="pointer-events-none absolute" style={{ left: vista.ox - STICK.radius, top: vista.oy - STICK.radius }}>
            <div className="rounded-full border-2 border-gilt/50 bg-black/25" style={{ width: STICK.radius * 2, height: STICK.radius * 2 }} />
            <div
              className="absolute h-12 w-12 rounded-full border-2 border-gilt bg-gilt/30"
              style={{ left: STICK.radius - 24 + vista.kx, top: STICK.radius - 24 + vista.ky }}
            />
          </div>
        )}
        {!explicou && (
          <p className="pointer-events-none absolute bottom-44 left-4 max-w-[90%] text-xs text-parchment/70 [text-shadow:0_1px_2px_#000]">
            Arraste aqui para andar. A mão, no canto, interage.
          </p>
        )}
      </div>
      <button
        type="button"
        aria-label="Interagir"
        onPointerDown={(e) => { e.preventDefault(); gameBus.emit('padInteract', null); }}
        className="pointer-events-auto absolute grid h-16 w-16 touch-none select-none place-items-center rounded-full border-2 border-gilt/70 bg-[#1d1611]/80 text-gilt active:bg-gilt/30"
        // Canto, onde o polegar direito já está. Antes ficava 96 px acima e cobria a barra de poderes (T146).
        style={{ right: 'max(16px, env(safe-area-inset-right))', bottom: 'max(16px, calc(env(safe-area-inset-bottom) + 16px))' }}
      >
        <Hand className="h-7 w-7" />
      </button>
    </>
  );
}

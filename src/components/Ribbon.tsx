/**
 * Faixa de fim de luta em pixel art (arte do time): a dourada da vitória e a rasgada da derrota. O texto fica no
 * pano do meio, entre os dois emblemas das pontas.
 */
import vitoriaArt from '../assets/ui/faixas/vitoria.png';
import derrotaArt from '../assets/ui/faixas/derrota.png';

export default function Ribbon({ win, children }: { win: boolean; children: string }) {
  // O corpo acompanha a largura da própria faixa (cqw), senão o texto some atrás dos emblemas das pontas.
  const fontSize = `clamp(11px, ${children.length > 9 ? 6.5 : 8.5}cqw, 26px)`;
  return (
    <div className="relative mx-auto w-full max-w-[420px]" style={{ aspectRatio: '192 / 48', containerType: 'inline-size' }}>
      <img src={win ? vitoriaArt : derrotaArt} alt="" aria-hidden className="absolute inset-0 h-full w-full [image-rendering:pixelated]" />
      {/* O pano útil ocupa o meio da faixa: as pontas são o louro com a espada ou o escudo com a caveira. */}
      <div className="absolute inset-y-0 left-[28%] right-[28%] flex items-center justify-center">
        <p style={{ fontSize }} className={`truncate font-tome font-bold leading-none ${win ? 'text-[#5a1f10]' : 'text-[#1b1b1f]'}`}>{children}</p>
      </div>
    </div>
  );
}

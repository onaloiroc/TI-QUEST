/**
 * Ícones pequenos de interface em pixel art (arte do time feita no ChatGPT, tools/import_gpt_art.py), no lugar
 * dos ícones de traço fino de biblioteca.
 */
const FILES = import.meta.glob<string>('../assets/ui/px/*.png', { eager: true, query: '?url', import: 'default' });

export type PxIconName =
  | 'moeda' | 'moedas' | 'cadeado' | 'cadeado_aberto' | 'pausa' | 'play' | 'fechar' | 'mais'
  | 'menos' | 'vida' | 'mana' | 'escudo' | 'xp' | 'esquiva' | 'lutar' | 'girar';

export default function PxIcon({ name, className = 'h-4 w-4', label }: { name: PxIconName; className?: string; label?: string }) {
  return (
    <img
      src={FILES[`../assets/ui/px/${name}.png`]}
      alt={label ?? ''}
      aria-hidden={label ? undefined : true}
      draggable={false}
      className={`${className} inline-block shrink-0 object-contain [image-rendering:pixelated]`}
    />
  );
}

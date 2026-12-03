/**
 * Retrato do monstro em pixel art (arte do time feita no ChatGPT, `tools/import_gpt_art.py`): os 7 chefes dos
 * chamados e as duas invocações com rosto próprio.
 */
import type { MonsterArchetypeId } from '../domain/monsters';

const FILES = import.meta.glob<string>('../assets/ui/retratos/*.png', { eager: true, query: '?url', import: 'default' });

export type FaceId = MonsterArchetypeId | 'golem' | 'espirito';

export default function MonsterFace({ id, className = 'h-11 w-11', label }: { id: FaceId; className?: string; label?: string }) {
  const src = FILES[`../assets/ui/retratos/${id}.png`];
  if (!src) return null;
  return (
    <img
      src={src}
      alt={label ?? ''}
      aria-hidden={label ? undefined : true}
      draggable={false}
      className={`${className} shrink-0 rounded-sm bg-black/35 object-contain ring-1 ring-gilt/40 [image-rendering:pixelated]`}
    />
  );
}

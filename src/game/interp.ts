/**
 * Interpolação do desenho entre dois passos do motor.
 *
 * O motor anda em passos fixos (1/60 s). Sem interpolação, numa tela de 120/144 Hz o mesmo passo aparece em dois
 * quadros seguidos e depois pula: o movimento fica "travado". Aqui guardamos a posição de cada coisa antes do
 * último passo e, só durante o desenho, colocamos cada uma entre a posição anterior e a atual (alpha = quanto do
 * próximo passo já passou). As regras do jogo nunca veem essas posições.
 */
import type { ArenaState } from '../domain/arena';

type Pos = { x: number; y: number };
export type Snapshot = Map<Pos, Pos>;

function movers(s: ArenaState): Pos[] {
  return [s.hero, ...s.enemies, ...s.projectiles, ...s.summons];
}

/** Posições antes do passo (chave: o próprio objeto, que o motor reaproveita entre os passos). */
export function snapshot(s: ArenaState): Snapshot {
  const m: Snapshot = new Map();
  for (const o of movers(s)) m.set(o, { x: o.x, y: o.y });
  return m;
}

/** Desenha com as posições interpoladas e devolve as reais logo depois. */
export function withLerp(s: ArenaState, prev: Snapshot | null, alpha: number, draw: () => void) {
  if (!prev || alpha <= 0) return draw();
  const a = Math.min(1, alpha);
  const saved: [Pos, number, number][] = [];
  for (const o of movers(s)) {
    const p = prev.get(o);
    if (!p) continue;
    // Salto grande (esquiva instantânea, reaparecer): não interpola, para não "deslizar" pela arena
    if (Math.abs(o.x - p.x) + Math.abs(o.y - p.y) > 1.5) continue;
    saved.push([o, o.x, o.y]);
    o.x = p.x + (o.x - p.x) * a;
    o.y = p.y + (o.y - p.y) * a;
  }
  try {
    draw();
  } finally {
    for (const [o, x, y] of saved) {
      o.x = x;
      o.y = y;
    }
  }
}

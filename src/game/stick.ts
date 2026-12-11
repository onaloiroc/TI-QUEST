/**
 * Contas do direcional de toque (T146) — num lugar só, e puras, para terem teste.
 *
 * Nada aqui desenha nem escuta evento: recebe o quanto o polegar andou desde onde encostou e devolve para onde
 * o herói vai. A arena usa o vetor contínuo (anda em qualquer ângulo); a vila usa a direção de quatro lados,
 * que é como o mapa de casas dela anda.
 *
 * Por que zona morta E raio: sem zona morta o herói saía andando com o polegar parado, porque dedo em vidro
 * nunca fica quieto de verdade. Só que a zona morta sozinha fazia a velocidade pular de 0 para um quinto assim
 * que passava do limite — o engasgo que o usuário sentiu. Aqui a força começa em 0 na borda da zona morta e
 * chega a 1 no raio, subindo lisa entre as duas.
 */

/** Medidas em pixels de tela. O raio é o mesmo do desenho do punho, senão o dedo chega ao fim antes do olho. */
export const STICK = { dead: 12, radius: 48 } as const;

export type Dir4 = 'up' | 'down' | 'left' | 'right';

export type StickVec = { x: number; y: number; force: number };

/** Vetor do direcional: 0 dentro da zona morta, 1 no raio cheio, subindo liso entre os dois. */
export function stickVector(dx: number, dy: number, dead = STICK.dead, radius = STICK.radius): StickVec {
  const l = Math.hypot(dx, dy);
  if (l <= dead) return { x: 0, y: 0, force: 0 };
  const force = Math.min(1, (l - dead) / Math.max(1, radius - dead));
  return { x: (dx / l) * force, y: (dy / l) * force, force };
}

/** Onde desenhar o punho: segue o dedo, mas nunca passa do raio. */
export function knob(dx: number, dy: number, radius = STICK.radius): { x: number; y: number } {
  const l = Math.hypot(dx, dy);
  if (l <= radius) return { x: dx, y: dy };
  return { x: (dx / l) * radius, y: (dy / l) * radius };
}

/**
 * Direção de quatro lados, com histerese.
 *
 * Sem histerese, polegar parado perto de uma diagonal trocava de lado a cada quadro e o herói tremia no lugar
 * sem sair da casa. Agora a direção que já valia só cai quando a nova tem bem mais peso que ela.
 */
export function stickDir(dx: number, dy: number, prev: Dir4 | null = null, dead = STICK.dead): Dir4 | null {
  if (Math.hypot(dx, dy) <= dead) return null;
  const peso = (d: Dir4) => (d === 'left' ? -dx : d === 'right' ? dx : d === 'up' ? -dy : dy);
  const novo: Dir4 = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
  if (!prev || prev === novo) return novo;
  return peso(prev) >= peso(novo) * 0.7 ? prev : novo;
}

/**
 * Prende o dedo ao elemento do direcional — a única coisa aqui que toca no DOM, porque as duas telas precisam
 * dela igual. Sem a captura, deslizar o polegar para fora do direcional (ou por cima de um botão) entrega o
 * dedo a outro elemento e o herói fica andando sem comando.
 *
 * O erro é engolido de propósito: o navegador recusa a captura quando o dedo já saiu da tela entre o evento e
 * esta linha, e deixar isso subir derrubava o resto do `pointerdown` — aí o direcional não nascia de jeito
 * nenhum. Sem captura ele ainda anda; só volta a correr o risco de perder o dedo no caminho.
 */
export function prendeDedo(alvo: Element, pointerId: number): void {
  try {
    (alvo as HTMLElement).setPointerCapture(pointerId);
  } catch {
    /* sem captura: o direcional continua, só menos seguro */
  }
}

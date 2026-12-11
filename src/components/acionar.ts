import type { PointerEvent as RPointerEvent } from 'react';
import { IS_TOUCH } from '../game/pointerMode';

/**
 * Como um botão do jogo é acionado (T147).
 *
 * No toque é `pointerdown`, nunca `onClick`. O usuário relatou que não conseguia andar e beber poção ao mesmo
 * tempo: com o polegar esquerdo já apoiado no direcional, o toque da poção é o **segundo** ponteiro na tela, e
 * aí o navegador não sintetiza o `click` — o botão recebia `pointerdown` e `pointerup` e mais nada. Os poderes,
 * a esquiva e o ataque já usavam `pointerdown` e por isso funcionavam; poção, pausa e os poderes da vila, não.
 *
 * Fora do toque continua `onClick`, que é o que o teclado dispara no Enter e no espaço.
 *
 * Só para botão de jogo, de apertar e pronto. Nada de usar em campo de texto, menu que abre painel ou qualquer
 * coisa que o jogador possa querer começar a apertar e desistir arrastando o dedo para fora.
 */
export function acionar(fn: () => void) {
  return IS_TOUCH
    ? {
        onPointerDown: (e: RPointerEvent) => {
          e.preventDefault();
          fn();
        },
      }
    : { onClick: fn };
}

import type { PlaceId } from './villageMap';
import type { WorldMob } from './types';
import type { Appearance } from '../domain/appearance';

/** Eventos trocados entre a cena Phaser e a interface React. */
export type InteractTarget =
  | { kind: 'place'; id: PlaceId }
  | { kind: 'npc'; id: string }
  | { kind: 'mob'; id: string };

type Events = {
  /** Texto do aviso "E · ..." (null = nada à frente). */
  hint: string | null;
  interact: InteractTarget;
  /** React → jogo: liga/desliga o controle do personagem (janela aberta). */
  input: boolean;
  /** React → jogo: lançar um poder (efeito visual no herói). */
  cast: { powerId: string; color: string };
  /** React → jogo: uma tela cheia cobre a vila (batalha); o 3D para de desenhar. */
  overlay: boolean;
  /** React → jogo: lista atual de monstros de chamado do herói (chamado novo pontuado aparece na hora). */
  mobs: WorldMob[];
  /** React → jogo: direcional da tela de toque (celular) apertado ou solto. */
  pad: { dir: 'up' | 'down' | 'left' | 'right'; down: boolean };
  /** React → jogo: botão de interagir da tela de toque (o mesmo que a tecla E). */
  padInteract: null;
  /** React → jogo: aparência nova do herói (equipou ou tirou uma peça no Ferreiro). */
  look: Appearance;
};

type Handler<T> = (payload: T) => void;

class Bus {
  private handlers = new Map<keyof Events, Set<Handler<never>>>();

  on<K extends keyof Events>(event: K, fn: Handler<Events[K]>): () => void {
    let set = this.handlers.get(event);
    if (!set) this.handlers.set(event, (set = new Set()));
    set.add(fn as Handler<never>);
    return () => set!.delete(fn as Handler<never>);
  }

  emit<K extends keyof Events>(event: K, payload: Events[K]) {
    this.handlers.get(event)?.forEach((fn) => (fn as Handler<Events[K]>)(payload));
  }
}

export const gameBus = new Bus();

// Somente em desenvolvimento: permite testes automatizados de ponta a ponta acionarem eventos do jogo.
if ((import.meta.env.DEV || import.meta.env.VITE_MODO_TESTE === '1') && typeof window !== 'undefined') (window as unknown as { __tiquestBus: Bus }).__tiquestBus = gameBus;

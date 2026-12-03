/**
 * Cenário da arena em pixel art (arte do time, importada por `tools/import_gpt_art.py`): muro, canto, portão,
 * estandarte e os 4 quadros da tocha. Cada peça é um PNG; enquanto a imagem não chega, o `arenaRenderer`
 * continua desenhando a muralha por código.
 */
import muroArt from '../assets/ui/arena/muro.png';
import muroCantoArt from '../assets/ui/arena/muro_canto.png';
import muroCurtoArt from '../assets/ui/arena/muro_curto.png';
import portaoArt from '../assets/ui/arena/portao.png';
import estandarteArt from '../assets/ui/arena/estandarte.png';
import tocha0 from '../assets/ui/arena/tocha_0.png';
import tocha1 from '../assets/ui/arena/tocha_1.png';
import tocha2 from '../assets/ui/arena/tocha_2.png';
import tocha3 from '../assets/ui/arena/tocha_3.png';

const SRC = {
  muro: muroArt, muro_canto: muroCantoArt, muro_curto: muroCurtoArt,
  portao: portaoArt, estandarte: estandarteArt,
  tocha_0: tocha0, tocha_1: tocha1, tocha_2: tocha2, tocha_3: tocha3,
} as const;

export type ScenePiece = keyof typeof SRC;

/** Quadros da tocha, na ordem em que a chama cresce. */
export const TORCH_FRAMES: ScenePiece[] = ['tocha_0', 'tocha_1', 'tocha_2', 'tocha_3'];

const images = new Map<ScenePiece, HTMLImageElement>();

/** A imagem da peça, ou `null` enquanto ela não terminou de carregar. */
export function piece(name: ScenePiece): HTMLImageElement | null {
  let img = images.get(name);
  if (!img) {
    img = new Image();
    img.src = SRC[name];
    images.set(name, img);
  }
  return img.complete && img.naturalWidth ? img : null;
}

/** Só troca a muralha desenhada por código depois que o conjunto todo chegou (nada de meio muro na tela). */
export function sceneryReady(): boolean {
  for (const name of Object.keys(SRC) as ScenePiece[]) if (!piece(name)) return false;
  return true;
}

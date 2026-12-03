/**
 * Arte em 32 px por casa (mesma densidade dos personagens LPC), gerada por código.
 * Original do TI QUEST. Substituível por texturas feitas no Pixelorama/LibreSprite
 * ou por modelos do Blockbench (ver src/assets/models/LEIAME.md).
 */
import { TILE } from './villageMap';

export const HD = 32;

/* ── texturas em pixel art do time (ChatGPT), importadas por tools/import_gpt_art.py ──
 *
 * O jogo é HD-2D: quem anda é sprite, o cenário é 3D. Estas são as texturas que forram os prédios 3D, e não
 * desenhos de casa inteira. Elas chegam por `Image`, ou seja, depois que a cena já foi montada: por isso cada
 * desenho que depende delas se registra em `live()` e é repintado no mesmo canvas quando a arte chega, com
 * `onHdArtLoad` avisando quem precisa marcar a textura como suja. Enquanto não chegam, vale o desenho por código.
 */
import wallTimberArt from '../assets/ui/predios/parede_timber.png';
import wallStoneArt from '../assets/ui/predios/parede_stone.png';
import wallTowerArt from '../assets/ui/predios/parede_tower.png';
import roofRedArt from '../assets/ui/predios/telha_red.png';
import roofBlueArt from '../assets/ui/predios/telha_blue.png';
import roofPurpleArt from '../assets/ui/predios/telha_purple.png';
import roofStoneArt from '../assets/ui/predios/telha_stone.png';
import doorArt from '../assets/ui/predios/porta.png';
import windowArt from '../assets/ui/predios/janela.png';

const ART_SRC: Record<string, string> = {
  parede_timber: wallTimberArt, parede_stone: wallStoneArt, parede_tower: wallTowerArt,
  telha_red: roofRedArt, telha_blue: roofBlueArt, telha_purple: roofPurpleArt, telha_stone: roofStoneArt,
  porta: doorArt, janela: windowArt,
};

const artImages = new Map<string, HTMLImageElement>();
const redraws: (() => void)[] = [];
const listeners: (() => void)[] = [];

/** Avisa quando uma textura chega, para quem desenha a partir destes canvas marcar a textura como suja. */
export function onHdArtLoad(fn: () => void) {
  listeners.push(fn);
}

/** A imagem, se já der para desenhar com ela; senão `null`, e quem chamou usa o desenho por código. */
function art(name: string): HTMLImageElement | null {
  let img = artImages.get(name);
  if (!img) {
    img = new Image();
    img.src = ART_SRC[name]!;
    artImages.set(name, img);
    img.addEventListener('load', () => {
      for (const r of redraws) r();
      for (const l of listeners) l();
    }, { once: true });
  }
  return img.complete && img.naturalWidth ? img : null;
}

/** Desenha agora e de novo a cada textura que chegar (o canvas já está preso a uma textura em uso). */
function live(draw: () => void) {
  draw();
  redraws.push(draw);
}

type Ctx = CanvasRenderingContext2D;

export function canvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

function px(ctx: Ctx, color: string, x: number, y: number, w = 1, h = 1) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function hash(x: number, y: number, s: number) {
  const n = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

function speckle(ctx: Ctx, ox: number, oy: number, w: number, h: number, seed: number, shades: Array<[number, string]>) {
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const r = hash(x + ox, y + oy, seed);
      for (const [t, c] of shades) if (r < t) { px(ctx, c, ox + x, oy + y); break; }
    }
}

/* ───────────────────────── chão ───────────────────────── */

function grass(ctx: Ctx, ox: number, oy: number, seed: number, flowers = false) {
  px(ctx, '#4f8a35', ox, oy, HD, HD);
  speckle(ctx, ox, oy, HD, HD, seed, [[0.06, '#3e7429'], [0.12, '#5c9a3e'], [0.16, '#6aab47']]);
  for (let i = 0; i < 9; i++) {
    const x = Math.floor(hash(i, seed, 2) * 30) + 1;
    const y = Math.floor(hash(seed, i, 3) * 28) + 2;
    px(ctx, '#7cc052', ox + x, oy + y, 1, 2);
    px(ctx, '#3a6b26', ox + x, oy + y + 2, 1, 1);
  }
  if (flowers) {
    const cols = ['#f4e04d', '#ffffff', '#e8708a', '#a98ff0'];
    for (let i = 0; i < 4; i++) {
      const x = Math.floor(hash(i, seed, 7) * 26) + 3;
      const y = Math.floor(hash(seed, i, 8) * 24) + 4;
      const c = cols[i % cols.length]!;
      px(ctx, '#2f6a22', ox + x, oy + y + 2, 1, 3);
      px(ctx, c, ox + x - 1, oy + y, 3, 1);
      px(ctx, c, ox + x, oy + y - 1, 1, 3);
      px(ctx, '#f9c74f', ox + x, oy + y, 1, 1);
    }
  }
}

function cobble(ctx: Ctx, ox: number, oy: number, seed: number) {
  px(ctx, '#6f5d47', ox, oy, HD, HD);
  const stones = ['#b39a74', '#a58c66', '#c2a983', '#9c8461'];
  for (let row = 0; row < 4; row++) {
    const off = row % 2 ? -5 : 0;
    for (let col = 0; col < 4; col++) {
      const x = ox + off + col * 10 + 1;
      const y = oy + row * 8 + 1;
      const w = 8 + Math.floor(hash(col, row, seed) * 2);
      const c = stones[Math.floor(hash(row, col, seed + 1) * stones.length)]!;
      const x0 = Math.max(ox, x);
      const x1 = Math.min(ox + HD, x + w);
      if (x1 - x0 < 2) continue;
      px(ctx, c, x0, y + 1, x1 - x0, 5);
      px(ctx, c, x0 + 1, y, x1 - x0 - 2, 7);
      px(ctx, 'rgba(255,255,255,.18)', x0 + 1, y, x1 - x0 - 2, 1);
      px(ctx, 'rgba(0,0,0,.22)', x0 + 1, y + 6, x1 - x0 - 2, 1);
    }
  }
}

/** Terra arada: sulcos escuros na horizontal. */
function soil(ctx: Ctx, ox: number, oy: number, seed: number) {
  px(ctx, '#6a4a2a', ox, oy, HD, HD);
  speckle(ctx, ox, oy, HD, HD, seed, [[0.12, '#5a3c20'], [0.2, '#7a5634']]);
  for (let y = 4; y < HD; y += 8) {
    px(ctx, '#4a321a', ox, oy + y, HD, 2);
    px(ctx, '#8a6640', ox, oy + y - 1, HD, 1);
  }
}

/** Trilha de terra batida com pedrinhas. */
function dirt(ctx: Ctx, ox: number, oy: number, seed: number) {
  px(ctx, '#9a7a4e', ox, oy, HD, HD);
  speckle(ctx, ox, oy, HD, HD, seed, [[0.1, '#8a6a40'], [0.16, '#ab8b5c'], [0.19, '#c6b9a2']]);
}

function sand(ctx: Ctx, ox: number, oy: number, seed: number) {
  px(ctx, '#dcc58e', ox, oy, HD, HD);
  speckle(ctx, ox, oy, HD, HD, seed, [[0.08, '#c7ad74'], [0.14, '#ead7a6']]);
}

function water(ctx: Ctx, ox: number, oy: number) {
  px(ctx, '#2f6fb7', ox, oy, HD, HD);
  for (let y = 0; y < HD; y += 6) {
    px(ctx, '#3e83cc', ox, oy + y, HD, 2);
    px(ctx, '#8cc4f2', ox + (y * 3) % 20, oy + y + 1, 6, 1);
    px(ctx, '#8cc4f2', ox + ((y * 7) % 22) + 6, oy + y + 4, 4, 1);
  }
}

const GROUND_UNDER: Record<number, number> = {
  [TILE.CROP]: TILE.SOIL, [TILE.ORCHARD]: TILE.GRASS,
  [TILE.TREE]: TILE.GRASS, [TILE.FENCE]: TILE.GRASS, [TILE.ROCK]: TILE.GRASS, [TILE.CAVE]: TILE.PATH,
  [TILE.WALL]: TILE.PATH, [TILE.WINDOW]: TILE.PATH, [TILE.DOOR]: TILE.PATH, [TILE.ROOF_RED]: TILE.PATH,
  [TILE.ROOF_BLUE]: TILE.PATH, [TILE.ROOF_PURPLE]: TILE.PATH, [TILE.ROOF_STONE]: TILE.PATH,
  [TILE.FOUNTAIN]: TILE.PATH, [TILE.GATE]: TILE.SAND,
};

/** Chão debaixo de um objeto: o mais comum entre os vizinhos andáveis. */
function propGround(tiles: number[][], x: number, y: number): number {
  const count = new Map<number, number>();
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const n = tiles[y + dy]?.[x + dx];
    if (n === undefined || n === TILE.PROP) continue;
    const g = n === TILE.FLOWERS ? TILE.GRASS : GROUND_UNDER[n] ?? n;
    if ([TILE.PATH, TILE.DIRT, TILE.SOIL, TILE.SAND, TILE.GRASS].includes(g as never)) count.set(g, (count.get(g) ?? 0) + 1);
  }
  let best: number = TILE.GRASS;
  let bestN = 0;
  for (const [g, c] of count) if (c > bestN) { best = g; bestN = c; }
  return best;
}

/** Chão da vila inteiro em 32 px por casa. */
export function hdGround(tiles: number[][]): HTMLCanvasElement {
  const h = tiles.length;
  const w = tiles[0]!.length;
  const [c, ctx] = canvas(w * HD, h * HD);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const id = GROUND_UNDER[tiles[y]![x]!] ?? tiles[y]![x]!;
      const ox = x * HD;
      const oy = y * HD;
      const seed = x * 31 + y * 17;
      // Debaixo de um objeto: o chão em volta (barraca na praça fica no calçamento, barril na grama fica na grama)
      const under = id === TILE.PROP ? propGround(tiles, x, y) : id;
      if (under === TILE.PATH || under === TILE.BRIDGE) cobble(ctx, ox, oy, seed);
      else if (under === TILE.SOIL) soil(ctx, ox, oy, seed);
      else if (under === TILE.DIRT) dirt(ctx, ox, oy, seed);
      else if (under === TILE.SAND) sand(ctx, ox, oy, seed);
      else if (under === TILE.WATER) water(ctx, ox, oy);
      else grass(ctx, ox, oy, seed, under === TILE.FLOWERS);
    }
  // Meio-fio de pedra onde a estrada encontra a grama, e tufos de grama invadindo a borda
  const soft = (n: number | undefined) => n === TILE.GRASS || n === TILE.FLOWERS || n === TILE.TREE || n === TILE.FENCE || n === TILE.ORCHARD;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const id = GROUND_UNDER[tiles[y]![x]!] ?? tiles[y]![x]!;
      if (id !== TILE.PATH) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const n = tiles[y + dy]?.[x + dx];
        if (!soft(n)) continue;
        // Meio-fio: faixa de pedras claras com sombra do lado da estrada
        const cx = dx > 0 ? (x + 1) * HD - 4 : x * HD;
        const cy = dy > 0 ? (y + 1) * HD - 4 : y * HD;
        if (dx !== 0) {
          for (let k = 0; k < HD; k += 8) {
            px(ctx, '#a39a8a', cx, y * HD + k, 4, 7);
            px(ctx, '#c6bda9', cx + (dx > 0 ? 1 : 0), y * HD + k, 2, 1);
          }
          px(ctx, 'rgba(0,0,0,.25)', dx > 0 ? cx - 1 : cx + 4, y * HD, 1, HD);
        } else {
          for (let k = 0; k < HD; k += 8) {
            px(ctx, '#a39a8a', x * HD + k, cy, 7, 4);
            px(ctx, '#c6bda9', x * HD + k, cy + (dy > 0 ? 1 : 0), 1, 2);
          }
          px(ctx, 'rgba(0,0,0,.25)', x * HD, dy > 0 ? cy - 1 : cy + 4, HD, 1);
        }
      }
    }
  // Tufos de grama nas bordas das trilhas de terra
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const id = GROUND_UNDER[tiles[y]![x]!] ?? tiles[y]![x]!;
      if (id !== TILE.DIRT) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const n = tiles[y + dy]?.[x + dx];
        if (n === TILE.GRASS || n === TILE.FLOWERS) {
          for (let i = 0; i < 6; i++) {
            const t = hash(x * 5 + i, y * 3 + dx + dy, 11) * 30;
            const bx = dx === 0 ? x * HD + t : dx > 0 ? (x + 1) * HD - 2 : x * HD;
            const by = dy === 0 ? y * HD + t : dy > 0 ? (y + 1) * HD - 2 : y * HD;
            px(ctx, '#3e7429', bx, by, 2, 2);
          }
        }
      }
    }
  return c;
}

/* ───────────────────────── paredes, telhados, fachadas ───────────────────────── */

export type WallStyle = 'stone' | 'timber' | 'tower';

const WALL_ART: Record<WallStyle, string> = { stone: 'parede_stone', timber: 'parede_timber', tower: 'parede_tower' };

export function hdWall(style: WallStyle): HTMLCanvasElement {
  const [c, ctx] = canvas(HD, HD);
  live(() => {
    const img = art(WALL_ART[style]);
    if (img) {
      ctx.clearRect(0, 0, HD, HD);
      ctx.drawImage(img, 0, 0, HD, HD);
      return;
    }
    drawWall(ctx, style);
  });
  return c;
}

/** Parede desenhada por código, usada enquanto a textura do time não chega. */
function drawWall(ctx: Ctx, style: WallStyle) {
  if (style === 'timber') {
    px(ctx, '#e6d5ad', 0, 0, HD, HD);
    speckle(ctx, 0, 0, HD, HD, 5, [[0.06, '#d6c397'], [0.1, '#efe2c2']]);
    const beam = '#5a3a1e';
    px(ctx, beam, 0, 0, HD, 3);
    px(ctx, beam, 0, 29, HD, 3);
    px(ctx, beam, 0, 0, 3, HD);
    for (let i = 0; i < 26; i++) px(ctx, beam, 3 + i, 3 + i, 3, 1);
    px(ctx, '#7a5432', 0, 1, HD, 1);
    return;
  }
  const base = style === 'tower' ? ['#8b8f99', '#7d818b', '#9aa0aa', '#737781'] : ['#b9ab93', '#a99b83', '#c6b9a2', '#9f927a'];
  px(ctx, style === 'tower' ? '#4d5058' : '#6e6250', 0, 0, HD, HD);
  for (let row = 0; row < 4; row++) {
    const off = row % 2 ? 8 : 0;
    for (let col = -1; col < 2; col++) {
      const x = col * 16 + off + 1;
      const y = row * 8 + 1;
      const col0 = Math.max(0, x);
      const col1 = Math.min(HD, x + 14);
      if (col1 <= col0) continue;
      const shade = base[Math.floor(hash(row, col, style.length) * base.length)]!;
      px(ctx, shade, col0, y, col1 - col0, 6);
      px(ctx, 'rgba(255,255,255,.16)', col0, y, col1 - col0, 1);
      px(ctx, 'rgba(0,0,0,.18)', col0, y + 5, col1 - col0, 1);
    }
  }
}

export function hdRoof(color: 'red' | 'blue' | 'purple' | 'stone'): HTMLCanvasElement {
  const [c, ctx] = canvas(HD, HD);
  live(() => {
    const img = art(`telha_${color}`);
    if (img) {
      ctx.clearRect(0, 0, HD, HD);
      ctx.drawImage(img, 0, 0, HD, HD);
      return;
    }
    drawRoof(ctx, color);
  });
  return c;
}

/** Telhado desenhado por código, usado enquanto a textura do time não chega. */
function drawRoof(ctx: Ctx, color: 'red' | 'blue' | 'purple' | 'stone') {
  const pal = {
    red: ['#7e2a1f', '#a63a2c', '#c4513f'],
    blue: ['#223c6e', '#2f4f8f', '#4468b0'],
    purple: ['#432a68', '#5b3a8a', '#7651ad'],
    stone: ['#50555f', '#6d7480', '#8a919c'],
  }[color];
  px(ctx, pal[0]!, 0, 0, HD, HD);
  for (let row = 0; row < 4; row++) {
    const off = row % 2 ? 4 : 0;
    for (let col = -1; col < 5; col++) {
      const x = col * 8 + off;
      const y = row * 8;
      px(ctx, pal[1]!, x, y, 7, 7);
      px(ctx, pal[2]!, x + 1, y + 1, 5, 2);
      px(ctx, pal[0]!, x + 1, y + 6, 5, 1);
    }
  }
}

function window(ctx: Ctx, glow: Ctx, ox: number, oy: number) {
  const img = art('janela');
  if (img) {
    ctx.drawImage(img, ox, oy, HD, HD);
    // O brilho é o que acende a janela à noite, então continua por código, na área do vidro.
    px(glow, '#ffd27a', ox + 8, oy + 8, 16, 16);
    return;
  }
  px(ctx, '#3b2716', ox + 7, oy + 5, 18, 20);
  px(ctx, '#ffcf6b', ox + 9, oy + 7, 14, 16);
  px(ctx, '#ffe3a1', ox + 10, oy + 8, 5, 6);
  px(ctx, '#3b2716', ox + 15, oy + 7, 2, 16);
  px(ctx, '#3b2716', ox + 9, oy + 14, 14, 2);
  // venezianas e peitoril
  px(ctx, '#5c3b1f', ox + 3, oy + 5, 4, 20);
  px(ctx, '#5c3b1f', ox + 25, oy + 5, 4, 20);
  for (let y = 7; y < 24; y += 3) { px(ctx, '#7a5432', ox + 3, oy + y, 4, 1); px(ctx, '#7a5432', ox + 25, oy + y, 4, 1); }
  px(ctx, '#8a8070', ox + 6, oy + 25, 20, 2);
  px(glow, '#ffd27a', ox + 9, oy + 7, 14, 16);
  px(glow, '#000000', ox + 15, oy + 7, 2, 16);
  px(glow, '#000000', ox + 9, oy + 14, 14, 2);
}

function door(ctx: Ctx, glow: Ctx, ox: number, oy: number) {
  const img = art('porta');
  if (img) {
    ctx.drawImage(img, ox, oy, HD, HD);
    // fresta de luz por baixo da porta
    px(glow, '#7a4a12', ox + 8, oy + 31, 16, 1);
    return;
  }
  // arco de pedra
  px(ctx, '#7b7262', ox + 4, oy + 4, 24, 28);
  px(ctx, '#7b7262', ox + 7, oy + 1, 18, 3);
  // madeira
  px(ctx, '#4a2e17', ox + 7, oy + 6, 18, 26);
  px(ctx, '#4a2e17', ox + 9, oy + 4, 14, 2);
  for (let x = 8; x < 24; x += 4) px(ctx, '#6e4423', ox + x, oy + 6, 3, 26);
  // dobradiças e argola
  px(ctx, '#2b2b2b', ox + 8, oy + 11, 12, 2);
  px(ctx, '#2b2b2b', ox + 8, oy + 24, 12, 2);
  px(ctx, '#d9b24a', ox + 21, oy + 18, 2, 3);
  // luz por baixo da porta
  px(ctx, '#ffb347', ox + 8, oy + 31, 16, 1);
  px(glow, '#7a4a12', ox + 8, oy + 31, 16, 1);
}

export function hdFacade(w: number, rows: number, doorCol: number, style: WallStyle): { color: HTMLCanvasElement; glow: HTMLCanvasElement } {
  const [c, ctx] = canvas(w * HD, rows * HD);
  const [g, gctx] = canvas(w * HD, rows * HD);
  // O canvas da parede se repinta sozinho quando a arte chega, e é registrado antes deste: na hora de recompor
  // a fachada ele já está com a textura nova.
  const wall = hdWall(style);
  live(() => {
    ctx.clearRect(0, 0, w * HD, rows * HD);
    px(gctx, '#000000', 0, 0, w * HD, rows * HD);
    for (let r = 0; r < rows; r++) for (let col = 0; col < w; col++) ctx.drawImage(wall, col * HD, r * HD);
    for (let r = 0; r < rows; r++)
      for (let col = 0; col < w; col++) {
        const bottom = r === rows - 1;
        if (bottom && col === doorCol) door(ctx, gctx, col * HD, r * HD);
        else if (col % 2 === 1 && col < w - 1 && !(bottom && Math.abs(col - doorCol) <= 1)) window(ctx, gctx, col * HD, r * HD);
      }
    // alicerce de pedra escura
    for (let col = 0; col < w; col++) if (col !== doorCol) {
      px(ctx, '#5b5346', col * HD, rows * HD - 4, HD, 4);
      px(ctx, '#71685a', col * HD, rows * HD - 4, HD, 1);
    }
  });
  return { color: c, glow: g };
}

/* ───────────────────────── vegetação e placas ───────────────────────── */

/** Árvore 32×48 com fundo transparente. 0: copa frondosa, 1: pinheiro. */
export function hdTree(variant: 0 | 1, seed = 1): HTMLCanvasElement {
  const [c, ctx] = canvas(32, 48);
  px(ctx, '#4a2f18', 14, 32, 5, 16);
  px(ctx, '#6b4423', 15, 32, 2, 16);
  px(ctx, '#3a2412', 12, 45, 9, 3);
  if (variant === 0) {
    const blobs: Array<[number, number, number]> = [[16, 18, 13], [9, 22, 8], [23, 22, 8], [12, 11, 8], [21, 11, 8], [16, 7, 7]];
    for (const [bx, by, r] of blobs) {
      for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
        if (x * x + y * y > r * r) continue;
        const shade = y < -r / 3 ? '#5aa344' : y > r / 3 ? '#2a5c22' : '#3f7f31';
        px(ctx, shade, bx + x, by + y);
      }
    }
    speckle(ctx, 3, 1, 26, 32, seed, [[0.05, '#77bf55'], [0.1, '#234d1c']]);
    // recorta o ruído fora da copa
    const img = ctx.getImageData(0, 0, 32, 34);
    for (let y = 0; y < 34; y++) for (let x = 0; x < 32; x++) {
      const inside = blobs.some(([bx, by, r]) => (x - bx) ** 2 + (y - by) ** 2 <= r * r);
      if (!inside && y < 32) img.data[(y * 32 + x) * 4 + 3] = 0;
    }
    ctx.putImageData(img, 0, 0);
  } else {
    for (let i = 0; i < 34; i++) {
      const tier = i % 11;
      const w = Math.max(2, Math.floor((i / 34) * 26) - tier + 4);
      const shade = tier < 3 ? '#3f7d4c' : tier < 8 ? '#2a5e36' : '#1d4428';
      px(ctx, shade, 16 - Math.ceil(w / 2), 2 + i, w, 1);
    }
  }
  return c;
}

/** Placa pendurada da Taverna (caneca). */
export function hdTavernSign(): HTMLCanvasElement {
  const [c, ctx] = canvas(32, 24);
  px(ctx, '#3b2716', 0, 0, 32, 2);
  px(ctx, '#2b2b2b', 6, 2, 1, 4);
  px(ctx, '#2b2b2b', 25, 2, 1, 4);
  px(ctx, '#7a4f28', 3, 6, 26, 17);
  px(ctx, '#5a3a1e', 3, 6, 26, 2);
  px(ctx, '#e8c25a', 11, 10, 9, 10);
  px(ctx, '#fff4d6', 11, 9, 9, 3);
  px(ctx, '#e8c25a', 20, 12, 3, 6);
  px(ctx, '#7a4f28', 21, 13, 1, 4);
  return c;
}

/** Placa pendurada da Forja (bigorna com martelo). */
export function hdForgeSign(): HTMLCanvasElement {
  const [c, ctx] = canvas(32, 24);
  px(ctx, '#3b2716', 0, 0, 32, 2);
  px(ctx, '#2b2b2b', 6, 2, 1, 4);
  px(ctx, '#2b2b2b', 25, 2, 1, 4);
  px(ctx, '#5a3a1e', 3, 6, 26, 17);
  px(ctx, '#3e2814', 3, 6, 26, 2);
  // Bigorna
  px(ctx, '#9aa3b5', 8, 13, 16, 3);
  px(ctx, '#6b7385', 12, 16, 8, 2);
  px(ctx, '#545c6e', 10, 18, 12, 2);
  px(ctx, '#cfd6e2', 8, 13, 16, 1);
  // Martelo
  px(ctx, '#8a5a2b', 19, 7, 2, 6);
  px(ctx, '#cfd6e2', 16, 7, 8, 3);
  // Faíscas
  px(ctx, '#ffd36b', 7, 10, 1, 1);
  px(ctx, '#ff8a3d', 25, 11, 1, 1);
  return c;
}

/** Placa pendurada da Botica (frasco redondo com poção vermelha). */
/** Placa da Biblioteca: livro aberto, no mesmo formato das outras placas penduradas. */
export function hdBookSign(): HTMLCanvasElement {
  const [c, ctx] = canvas(32, 24);
  px(ctx, '#3b2716', 0, 0, 32, 2);
  px(ctx, '#2b2b2b', 6, 2, 1, 4);
  px(ctx, '#2b2b2b', 25, 2, 1, 4);
  px(ctx, '#2f4f8f', 3, 6, 26, 17);
  px(ctx, '#27417a', 3, 6, 26, 2);
  // Livro aberto: lombada no meio e duas folhas
  px(ctx, '#1f3566', 7, 19, 18, 1);
  px(ctx, '#6b4a2a', 15, 10, 2, 9);
  px(ctx, '#efe1bf', 7, 11, 8, 8);
  px(ctx, '#efe1bf', 17, 11, 8, 8);
  px(ctx, '#fff8e0', 7, 11, 8, 1);
  px(ctx, '#fff8e0', 17, 11, 8, 1);
  for (const y of [13, 15, 17]) {
    px(ctx, '#b9a67e', 9, y, 5, 1);
    px(ctx, '#b9a67e', 18, y, 5, 1);
  }
  return c;
}

export function hdPotionSign(): HTMLCanvasElement {
  const [c, ctx] = canvas(32, 24);
  px(ctx, '#3b2716', 0, 0, 32, 2);
  px(ctx, '#2b2b2b', 6, 2, 1, 4);
  px(ctx, '#2b2b2b', 25, 2, 1, 4);
  px(ctx, '#2f5a3a', 3, 6, 26, 17);
  px(ctx, '#244a2e', 3, 6, 26, 2);
  // Frasco
  px(ctx, '#8a5a2b', 14, 8, 4, 2);
  px(ctx, '#cfe6ff', 14, 10, 4, 3);
  px(ctx, '#cfe6ff', 10, 13, 12, 8);
  px(ctx, '#d12b4a', 11, 15, 10, 5);
  px(ctx, '#ff6b81', 12, 15, 3, 2);
  px(ctx, '#ffffff', 12, 13, 2, 1);
  return c;
}

/** Estandarte com emblema (estrela de 4 pontas). */
export function hdBanner(color: string, emblem = '#f2d27a'): HTMLCanvasElement {
  const [c, ctx] = canvas(16, 40);
  px(ctx, '#3b2716', 0, 0, 16, 2);
  px(ctx, color, 2, 2, 12, 32);
  for (let i = 0; i < 6; i++) { px(ctx, color, 2 + i, 34 + i, 12 - i * 2, 1); }
  px(ctx, emblem, 7, 10, 2, 14);
  px(ctx, emblem, 3, 16, 10, 2);
  px(ctx, emblem, 6, 14, 4, 6);
  px(ctx, 'rgba(0,0,0,.2)', 12, 2, 2, 32);
  return c;
}

export function hdRock(): HTMLCanvasElement {
  const [c, ctx] = canvas(HD, HD);
  px(ctx, '#6e6a62', 0, 0, HD, HD);
  speckle(ctx, 0, 0, HD, HD, 9, [[0.12, '#4f4b45'], [0.24, '#8c877d'], [0.28, '#5a6b4a']]);
  return c;
}

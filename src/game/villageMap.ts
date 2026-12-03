/**
 * Vila da Guilda — mapa da Season 1 (fantasia), gerado por código.
 * Puro (sem Phaser): pode ser testado e, no futuro, trocado por um mapa do Tiled.
 */

export const TILE = {
  GRASS: 0,
  FLOWERS: 1,
  PATH: 2,
  WATER: 3,
  TREE: 4,
  WALL: 5,
  WINDOW: 6,
  DOOR: 7,
  ROOF_RED: 8,
  ROOF_BLUE: 9,
  ROOF_PURPLE: 10,
  ROOF_STONE: 11,
  FENCE: 12,
  ROCK: 13,
  CAVE: 14,
  BRIDGE: 15,
  FOUNTAIN: 16,
  SAND: 17,
  GATE: 18,
  /** Terra arada (anda-se entre as fileiras). */
  SOIL: 19,
  /** Plantação sobre terra arada (bloqueia). */
  CROP: 20,
  /** Trilha de terra batida. */
  DIRT: 21,
  /** Debaixo de um objeto do cenário (barril, poço, celeiro...): bloqueia. */
  PROP: 22,
  /** Árvore frutífera do pomar (bloqueia). */
  ORCHARD: 23,
} as const;
export type TileId = (typeof TILE)[keyof typeof TILE];
export const TILE_COUNT = 24;

/** Tiles por onde não se anda. */
export const BLOCKING = new Set<number>([
  TILE.WATER, TILE.TREE, TILE.WALL, TILE.WINDOW, TILE.DOOR, TILE.ROOF_RED, TILE.ROOF_BLUE,
  TILE.ROOF_PURPLE, TILE.ROOF_STONE, TILE.FENCE, TILE.ROCK, TILE.CAVE, TILE.FOUNTAIN, TILE.GATE,
  TILE.CROP, TILE.PROP, TILE.ORCHARD,
]);

export type PlaceId = 'taverna' | 'biblioteca' | 'torre' | 'academia' | 'arena' | 'masmorra' | 'ferreiro' | 'botica';

export type Place = {
  id: PlaceId;
  name: string;
  /** Verbo do aviso: "Entrar na Taverna". */
  action: string;
  /** Tile que dispara a interação (porta, portão, entrada da caverna). */
  door: Pos;
};

export type Pos = { x: number; y: number };

/** Geometria para o renderizador 3D (o grid de colisão continua em `tiles`). */
export type Structure =
  | { kind: 'building'; placeId: PlaceId; x: number; y: number; w: number; roofRows: number; wallRows: number; roof: number; door: Pos }
  | { kind: 'water'; x: number; y: number; w: number; h: number }
  | { kind: 'fountain'; x: number; y: number; w: number; h: number };

/** Objetos do cenário (voxel 3D): ocupam um retângulo de casas, que fica bloqueado. */
export type PropKind = 'barrel' | 'crate' | 'hay' | 'well' | 'bench' | 'stall' | 'sign' | 'planter' | 'scarecrow' | 'trough' | 'coop' | 'barn' | 'windmill';
export type Prop = { kind: PropKind; x: number; y: number; w: number; h: number; variant?: number };

/** Bichos soltos num cercado (ou numa área), andando sozinhos. Só visual: não bloqueiam ninguém. */
export type AnimalKind = 'cow' | 'sheep' | 'pig' | 'chicken' | 'duck';
export type Herd = { kind: AnimalKind; count: number; area: { x: number; y: number; w: number; h: number } };

export type VillageMap = {
  width: number;
  height: number;
  tiles: number[][];
  places: Place[];
  structures: Structure[];
  spawn: Pos;
  /** Onde ficam os colegas (NPCs), por id de classe. */
  npcSpots: Pos[];
  /** Área de onde surgem os monstros dos chamados abertos (frente da Torre). */
  mobArea: { x: number; y: number; w: number; h: number };
  props: Prop[];
  herds: Herd[];
  /** Postes de lampião fora das portas (só visuais: não bloqueiam). */
  lamps: Pos[];
};

export const VILLAGE_W = 48;
export const VILLAGE_H = 34;

/** PRNG determinístico (mulberry32) — o mapa é sempre o mesmo. */
function rng(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildVillage(): VillageMap {
  const W = VILLAGE_W;
  const H = VILLAGE_H;
  const t: number[][] = Array.from({ length: H }, () => Array<number>(W).fill(TILE.GRASS));
  const set = (x: number, y: number, v: number) => {
    if (x >= 0 && y >= 0 && x < W && y < H) t[y]![x] = v;
  };
  const rect = (x: number, y: number, w: number, h: number, v: number) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) set(i, j, v);
  };
  const vline = (x: number, y1: number, y2: number, v: number) => rect(x, y1, 1, y2 - y1 + 1, v);
  const hline = (y: number, x1: number, x2: number, v: number) => rect(x1, y, x2 - x1 + 1, 1, v);

  const random = rng(20261122);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (random() < 0.07) set(x, y, TILE.FLOWERS);

  // Floresta nas bordas (a do sul, de frente para a câmera, é mais rala e afastada: não esconde o herói).
  rect(0, 0, W, 2, TILE.TREE);
  rect(0, H - 1, W, 1, TILE.TREE);
  rect(0, 0, 2, H, TILE.TREE);
  rect(W - 2, 0, 2, H, TILE.TREE);

  const structures: Structure[] = [];

  // Rio a leste, com ponte na estrada principal.
  rect(36, 2, 2, H - 4, TILE.WATER);
  structures.push({ kind: 'water', x: 36, y: 2, w: 2, h: H - 4 });

  // Estradas.
  hline(17, 3, W - 4, TILE.PATH);
  vline(21, 8, 30, TILE.PATH);
  rect(36, 17, 2, 1, TILE.BRIDGE);

  // Praça central com fonte.
  rect(15, 14, 14, 7, TILE.PATH);
  rect(17, 15, 2, 2, TILE.FOUNTAIN);
  structures.push({ kind: 'fountain', x: 17, y: 15, w: 2, h: 2 });

  const places: Place[] = [];
  const building = (id: PlaceId, name: string, action: string, x: number, y: number, w: number, roofRows: number, wallRows: number, roof: number) => {
    rect(x, y, w, roofRows, roof);
    rect(x, y + roofRows, w, wallRows, TILE.WALL);
    for (let i = x + 1; i < x + w - 1; i += 2) set(i, y + roofRows, TILE.WINDOW);
    const door = { x: x + Math.floor(w / 2), y: y + roofRows + wallRows - 1 };
    set(door.x, door.y, TILE.DOOR);
    // Caminho da porta até a estrada principal (prédios ao norte dela; os do sul ligam a uma rua própria).
    if (door.y < 16) vline(door.x, door.y + 1, 16, TILE.PATH);
    places.push({ id, name, action, door });
    structures.push({ kind: 'building', placeId: id, x, y, w, roofRows, wallRows, roof, door });
  };

  building('taverna', 'Taverna da Guilda', 'Entrar na Taverna', 5, 6, 9, 3, 2, TILE.ROOF_RED);
  building('academia', 'Academia Arcana', 'Entrar na Academia', 17, 3, 9, 3, 2, TILE.ROOF_PURPLE);
  building('biblioteca', 'Biblioteca Antiga', 'Entrar na Biblioteca', 27, 6, 7, 3, 2, TILE.ROOF_BLUE);
  building('torre', 'Torre do Arauto', 'Entrar na Torre do Arauto', 40, 6, 5, 2, 6, TILE.ROOF_STONE);

  // Arena: cercado com areia e portão voltado para a estrada.
  rect(4, 21, 11, 8, TILE.FENCE);
  rect(5, 22, 9, 6, TILE.SAND);
  const gate = { x: 9, y: 21 };
  set(gate.x, gate.y, TILE.GATE);
  vline(9, 18, 20, TILE.PATH);
  places.push({ id: 'arena', name: 'Arena dos Duelos', action: 'Entrar na Arena', door: gate });

  // Rua dos Ofícios, ao sul da estrada: Forja do Ferreiro e Botica, com a fachada para a câmera e uma rua
  // que passa na frente das portas e cruza a estrada que desce da praça.
  building('ferreiro', 'Forja do Ferreiro', 'Entrar na Forja', 15, 22, 6, 3, 2, TILE.ROOF_STONE);
  building('botica', 'Botica da Guilda', 'Entrar na Botica', 23, 22, 7, 3, 2, TILE.ROOF_RED);
  vline(18, 27, 28, TILE.PATH);
  vline(26, 27, 28, TILE.PATH);
  hline(28, 18, 26, TILE.PATH);

  // Masmorra: rochedo com entrada de caverna ao norte.
  rect(39, 23, 7, 7, TILE.ROCK);
  const cave = { x: 42, y: 23 };
  set(cave.x, cave.y, TILE.CAVE);
  vline(42, 18, 22, TILE.PATH);
  places.push({ id: 'masmorra', name: 'Masmorra dos Incidentes', action: 'Descer à Masmorra', door: cave });

  /* ─────────── Vida nas ruas ─────────── */
  const props: Prop[] = [];
  // Sem fazenda: a vila é só as casas e as ruas, e `herds` fica vazio (o render dos bichos continua pronto).
  const herds: Herd[] = [];
  const prop = (kind: PropKind, x: number, y: number, w = 1, h = 1, variant = 0) => {
    rect(x, y, w, h, TILE.PROP);
    props.push({ kind, x, y, w, h, variant });
  };

  // Vida nas ruas: feira na praça, barris e caixotes nas portas, bancos, canteiros e placas
  prop('stall', 25, 14, 2, 1, 0);
  prop('stall', 27, 20, 2, 1, 1);
  prop('bench', 16, 19);
  prop('bench', 19, 19);
  prop('barrel', 14, 9);
  prop('barrel', 14, 10, 1, 1, 1);
  prop('crate', 4, 9);
  prop('barrel', 31, 26);
  prop('crate', 31, 25);
  prop('crate', 15, 27);
  prop('barrel', 16, 27, 1, 1, 1);
  prop('planter', 23, 16, 1, 1, 0);
  prop('planter', 19, 16, 1, 1, 1);
  prop('sign', 22, 18);
  prop('barrel', 45, 12);
  prop('crate', 45, 13);
  prop('well', 11, 15, 2, 2);
  prop('bench', 30, 16);
  prop('bench', 30, 18);
  prop('planter', 12, 12, 1, 1, 0);
  prop('planter', 33, 11, 1, 1, 1);
  prop('crate', 8, 20);
  prop('barrel', 8, 19, 1, 1, 1);
  prop('sign', 20, 12, 1, 1, 1);
  prop('sign', 34, 13);
  prop('bench', 45, 20);
  prop('planter', 25, 29, 1, 1, 0);
  prop('crate', 33, 28);
  prop('barrel', 34, 28, 1, 1, 1);

  /* ─────────── Lampiões da rua ─────────── */
  // Ao longo da estrada principal (y 17) e da vertical (x 21), sempre do lado de fora da pista.
  const lamps: Pos[] = [
    { x: 7, y: 16 }, { x: 14, y: 16 }, { x: 31, y: 16 }, { x: 44, y: 16 },
    { x: 20, y: 10 }, { x: 20, y: 23 }, { x: 20, y: 29 },
  ];

  /* ─────────── Arvoredo e pedras no gramado que sobrou ─────────── */
  // Nada encosta em rua, porta, praça, poste, colega ou área de monstro: o bosque só preenche o vazio.
  const keep = new Set<string>();
  const hold = (x: number, y: number, pad: number) => {
    for (let j = -pad; j <= pad; j++) for (let i = -pad; i <= pad; i++) keep.add(`${x + i},${y + j}`);
  };
  hold(21, 19, 2);
  for (const l of lamps) hold(l.x, l.y, 1);
  for (const q of [
    { x: 31, y: 12 }, { x: 11, y: 19 }, { x: 8, y: 13 }, { x: 23, y: 10 }, { x: 17, y: 21 },
    { x: 26, y: 20 }, { x: 14, y: 14 }, { x: 28, y: 16 }, { x: 19, y: 12 }, { x: 33, y: 20 },
  ]) hold(q.x, q.y, 2);
  for (let j = -1; j <= 5; j++) for (let i = -1; i <= 6; i++) keep.add(`${39 + i},${15 + j}`);
  for (const place of places) hold(place.door.x, place.door.y, 2);
  /** Só planta onde o quadrado de lado 2*pad+1 em volta é gramado puro. */
  const clear = (x: number, y: number, pad: number) => {
    for (let j = -pad; j <= pad; j++)
      for (let i = -pad; i <= pad; i++) {
        const v = t[y + j]?.[x + i];
        if (v !== TILE.GRASS && v !== TILE.FLOWERS) return false;
        if (keep.has(`${x + i},${y + j}`)) return false;
      }
    return true;
  };
  for (let y = 3; y < H - 2; y++)
    for (let x = 3; x < W - 2; x++) {
      if (!clear(x, y, 1)) continue;
      const r = random();
      if (r < 0.06) set(x, y, TILE.TREE);
      else if (r < 0.08) set(x, y, TILE.ROCK);
    }

  return {
    width: W,
    height: H,
    tiles: t,
    places,
    structures,
    spawn: { x: 21, y: 19 },
    // Pontos onde os colegas ficam (na ordem); os que caírem em casa bloqueada são ignorados.
    npcSpots: [
      { x: 31, y: 12 }, { x: 11, y: 19 }, { x: 8, y: 13 }, { x: 23, y: 10 }, { x: 17, y: 21 },
      { x: 26, y: 20 }, { x: 14, y: 14 }, { x: 28, y: 16 }, { x: 19, y: 12 }, { x: 33, y: 20 },
    ],
    mobArea: { x: 39, y: 15, w: 6, h: 5 },
    props,
    herds,
    lamps,
  };
}

export function isWalkable(map: VillageMap, p: Pos): boolean {
  const row = map.tiles[p.y];
  if (!row || p.x < 0 || p.x >= map.width) return false;
  return !BLOCKING.has(row[p.x]!);
}

/** Casas alcançáveis a pé a partir de `from` (BFS, 4 direções). */
export function reachable(map: VillageMap, from: Pos): Set<string> {
  const seen = new Set<string>([`${from.x},${from.y}`]);
  const queue: Pos[] = [from];
  while (queue.length) {
    const p = queue.shift()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const n = { x: p.x + dx, y: p.y + dy };
      const k = `${n.x},${n.y}`;
      if (!seen.has(k) && isWalkable(map, n)) {
        seen.add(k);
        queue.push(n);
      }
    }
  }
  return seen;
}

export type FacingDir = 'up' | 'down' | 'left' | 'right';

/** Direção de `from` para um vizinho `to` (ou null se não forem vizinhos). */
export function directionTo(from: Pos, to: Pos): FacingDir | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) + Math.abs(dy) !== 1) return null;
  if (dx === 1) return 'right';
  if (dx === -1) return 'left';
  return dy === 1 ? 'down' : 'up';
}

export function placeAt(map: VillageMap, p: Pos): Place | undefined {
  return map.places.find((pl) => pl.door.x === p.x && pl.door.y === p.y);
}

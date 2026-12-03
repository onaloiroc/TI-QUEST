/**
 * Vida da vila em voxel 3D (blocos), no mesmo estilo das árvores e cercas: plantações, pomar, objetos de rua
 * (barris, caixotes, feno, poço, bancos, barracas, placas, canteiros, espantalho, cocho, galinheiro, celeiro,
 * moinho) e bichos que andam sozinhos.
 *
 * Os bichos (vacas, ovelhas, porcos, galinhas e patos) são sprites em pixel art, no mesmo formato dos bonecos
 * (folha de 3 quadros por 4 direções, plano inclinado para a câmera): no HD-2D quem anda é sprite, o cenário é 3D.
 *
 * O cenário é desenhado por código, em voxel. As posições vêm do mapa (villageMap.ts: `props`, `herds`,
 * tiles CROP e ORCHARD). Os bichos são só visuais: não bloqueiam ninguém.
 */
import * as THREE from 'three';
import { TILE, type AnimalKind, type FacingDir, type Herd, type Prop, type VillageMap } from './villageMap';
import cowSheet from '../assets/ui/bichos/vaca.png';
import sheepSheet from '../assets/ui/bichos/ovelha.png';
import pigSheet from '../assets/ui/bichos/porco.png';
import chickenSheet from '../assets/ui/bichos/galinha.png';
import duckSheet from '../assets/ui/bichos/pato.png';

type Animated = (time: number, dt: number) => void;

const mats = new Map<string, THREE.MeshStandardMaterial>();
function mat(color: string, emissive?: string) {
  const key = `${color}|${emissive ?? ''}`;
  let m = mats.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.95, ...(emissive ? { emissive: new THREE.Color(emissive), emissiveIntensity: 0.8 } : {}) });
    mats.set(key, m);
  }
  return m;
}
const boxGeo = new THREE.BoxGeometry(1, 1, 1);

/** Mesma inclinação dos bonecos (`TILT` em village3d.ts): o sprite se deita um pouco em direção à câmera. */
const TILT = -0.32;

/** Bloco colorido com o centro da base em (x, y, z). */
function box(parent: THREE.Object3D, w: number, h: number, d: number, color: string, x: number, y: number, z: number, emissive?: string) {
  const m = new THREE.Mesh(boxGeo, mat(color, emissive));
  m.scale.set(w, h, d);
  m.position.set(x, y + h / 2, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

const hash = (a: number, b = 0) => {
  const h = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return h - Math.floor(h);
};

/* ───────────────────────── plantações e pomar ───────────────────────── */

/** Plantas em cada casa de plantação: trigo, repolho e cenoura alternando por fileira (instanciado). */
export function buildCrops(map: VillageMap, scene: THREE.Scene) {
  const kinds = [
    { stalk: '#d9b54a', top: '#f0d070', h: 0.55, w: 0.08 }, // trigo
    { stalk: '#3e8a3a', top: '#7cc65a', h: 0.28, w: 0.3 }, // repolho
    { stalk: '#4f9a3c', top: '#ff8a3d', h: 0.32, w: 0.1 }, // cenoura (rama verde, pontinha laranja no chão)
  ];
  const lists = kinds.map(() => [] as THREE.Matrix4[]);
  const tops = kinds.map(() => [] as THREE.Matrix4[]);
  const q = new THREE.Quaternion();
  map.tiles.forEach((row, y) => row.forEach((t, x) => {
    if (t !== TILE.CROP) return;
    const k = Math.floor(y / 2) % kinds.length;
    const kd = kinds[k]!;
    for (let i = 0; i < 3; i++) {
      const px = x + 0.2 + i * 0.3 + (hash(x, y + i) - 0.5) * 0.08;
      const pz = y + 0.5 + (hash(y, x + i) - 0.5) * 0.25;
      const h = kd.h * (0.8 + hash(x + i, y) * 0.4);
      lists[k]!.push(new THREE.Matrix4().compose(new THREE.Vector3(px, h / 2, pz), q, new THREE.Vector3(kd.w, h, kd.w)));
      const th = k === 2 ? 0.08 : 0.12;
      tops[k]!.push(new THREE.Matrix4().compose(new THREE.Vector3(px, k === 2 ? 0.04 : h, pz), q, new THREE.Vector3(k === 1 ? kd.w * 1.1 : 0.14, th, k === 1 ? kd.w * 1.1 : 0.14)));
    }
  }));
  const add = (list: THREE.Matrix4[], color: string) => {
    if (!list.length) return;
    const m = new THREE.InstancedMesh(boxGeo, mat(color), list.length);
    list.forEach((mx, i) => m.setMatrixAt(i, mx));
    m.castShadow = true;
    m.receiveShadow = true;
    scene.add(m);
  };
  kinds.forEach((kd, i) => {
    add(lists[i]!, kd.stalk);
    add(tops[i]!, kd.top);
  });
}

/** Árvores do pomar: tronco, copa em blocos e frutas vermelhas, amarelas ou laranja. */
export function buildOrchard(map: VillageMap, scene: THREE.Scene) {
  const fruitColors = ['#d12b4a', '#f2c94c', '#ff8a3d'];
  map.tiles.forEach((row, y) => row.forEach((t, x) => {
    if (t !== TILE.ORCHARD) return;
    const g = new THREE.Group();
    const r = hash(x, y);
    box(g, 0.22, 0.9, 0.22, '#6b4423', 0, 0, 0);
    box(g, 1.2, 0.75, 1.2, '#3f8a3a', 0, 0.85, 0);
    box(g, 0.85, 0.5, 0.85, '#4fa344', 0, 1.55, 0);
    box(g, 0.5, 0.3, 0.5, '#5bb54d', 0.1, 2.0, 0.05);
    const fruit = fruitColors[Math.floor(r * 3)]!;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + r;
      box(g, 0.13, 0.13, 0.13, fruit, Math.cos(a) * 0.62, 0.95 + (i % 2) * 0.45, Math.sin(a) * 0.62);
    }
    g.position.set(x + 0.5, 0, y + 0.5);
    g.rotation.y = r * Math.PI;
    scene.add(g);
  }));
}

/* ───────────────────────── objetos de rua ───────────────────────── */


const WOOD = '#7a4f28';
const WOOD_D = '#5a3a1e';
const WOOD_L = '#9a6a3a';
const STONE = '#8c877d';
const STONE_D = '#6e6a62';

function makeProp(p: Prop, animated: Animated[]): THREE.Group {
  const g = new THREE.Group();
  const cx = p.w / 2;
  const cz = p.h / 2;
  switch (p.kind) {
    case 'barrel': {
      box(g, 0.5, 0.7, 0.5, p.variant ? '#6b4423' : WOOD, cx, 0, cz);
      for (const y of [0.12, 0.5]) box(g, 0.54, 0.07, 0.54, '#3a3f4b', cx, y, cz);
      box(g, 0.42, 0.04, 0.42, WOOD_L, cx, 0.7, cz);
      break;
    }
    case 'crate': {
      box(g, 0.62, 0.55, 0.62, WOOD_L, cx, 0, cz);
      box(g, 0.66, 0.08, 0.66, WOOD_D, cx, 0, cz);
      box(g, 0.66, 0.08, 0.66, WOOD_D, cx, 0.47, cz);
      box(g, 0.08, 0.55, 0.66, WOOD_D, cx, 0, cz);
      break;
    }
    case 'hay': {
      box(g, 0.8, 0.5, 0.6, '#e3c35a', cx, 0, cz);
      box(g, 0.82, 0.06, 0.62, '#b8932e', cx, 0.15, cz);
      box(g, 0.82, 0.06, 0.62, '#b8932e', cx, 0.33, cz);
      break;
    }
    case 'well': {
      box(g, 0.95, 0.5, 0.95, STONE, cx, 0, cz);
      box(g, 0.7, 0.04, 0.7, '#2a5a9a', cx, 0.48, cz, '#1d4f9a');
      for (const dx of [-0.38, 0.38]) box(g, 0.1, 1.0, 0.1, WOOD_D, cx + dx, 0.5, cz);
      box(g, 1.1, 0.12, 0.7, '#8e2a1f', cx, 1.45, cz);
      box(g, 0.8, 0.06, 0.06, WOOD, cx, 1.15, cz);
      const bucket = box(g, 0.18, 0.18, 0.18, WOOD_L, cx, 0.75, cz);
      animated.push((t) => { bucket.position.y = 0.84 + Math.sin(t * 0.8) * 0.12; });
      break;
    }
    case 'bench': {
      box(g, 0.9, 0.08, 0.36, WOOD_L, cx, 0.3, cz);
      box(g, 0.9, 0.3, 0.06, WOOD, cx, 0.38, cz - 0.17);
      for (const dx of [-0.38, 0.38]) box(g, 0.08, 0.3, 0.3, WOOD_D, cx + dx, 0, cz);
      break;
    }
    case 'stall': {
      const awn = p.variant ? ['#2f6fb0', '#e8e1c8'] : ['#d12b4a', '#f4f1e8'];
      box(g, p.w * 0.95, 0.55, 0.7, WOOD, cx, 0, cz);
      for (const dx of [-p.w / 2 + 0.12, p.w / 2 - 0.12]) box(g, 0.08, 1.3, 0.08, WOOD_D, cx + dx, 0.55, cz - 0.3);
      for (let i = 0; i < 6; i++) box(g, (p.w * 1.05) / 6, 0.08, 0.95, awn[i % 2]!, cx - (p.w * 1.05) / 2 + ((p.w * 1.05) / 6) * (i + 0.5), 1.8, cz - 0.05);
      // Mercadorias em cima do balcão
      const goods = p.variant ? ['#f2c94c', '#ff8a3d', '#d12b4a'] : ['#7cc65a', '#d12b4a', '#cfe6ff'];
      goods.forEach((c, i) => box(g, 0.2, 0.16, 0.2, c, cx - 0.5 + i * 0.5, 0.55, cz));
      break;
    }
    case 'sign': {
      box(g, 0.1, 1.1, 0.1, WOOD_D, cx, 0, cz);
      const a = box(g, 0.7, 0.2, 0.06, WOOD_L, cx + 0.2, 0.85, cz);
      const b = box(g, 0.6, 0.18, 0.06, WOOD_L, cx - 0.18, 0.6, cz + 0.02);
      a.rotation.y = p.variant ? 0.5 : -0.3;
      b.rotation.y = p.variant ? -0.4 : 0.5;
      break;
    }
    case 'planter': {
      box(g, 0.8, 0.3, 0.8, STONE_D, cx, 0, cz);
      box(g, 0.68, 0.06, 0.68, '#5a3a1e', cx, 0.3, cz);
      const flowers = p.variant ? ['#ff6b81', '#ffd36b', '#ffffff'] : ['#b066ff', '#5ab0ff', '#ffd36b'];
      for (let i = 0; i < 5; i++) {
        const ax = cx - 0.25 + (i % 3) * 0.25;
        const az = cz - 0.15 + Math.floor(i / 3) * 0.3;
        box(g, 0.04, 0.22, 0.04, '#3e8a3a', ax, 0.36, az);
        box(g, 0.12, 0.1, 0.12, flowers[i % 3]!, ax, 0.56, az);
      }
      break;
    }
    case 'scarecrow': {
      box(g, 0.1, 1.5, 0.1, WOOD_D, cx, 0, cz);
      box(g, 1.1, 0.1, 0.1, WOOD_D, cx, 1.0, cz);
      box(g, 0.45, 0.55, 0.3, '#8e2a1f', cx, 0.75, cz);
      box(g, 0.3, 0.3, 0.3, '#e3c35a', cx, 1.35, cz);
      box(g, 0.5, 0.08, 0.5, '#6b4423', cx, 1.62, cz);
      box(g, 0.28, 0.2, 0.28, '#6b4423', cx, 1.7, cz);
      for (const dx of [-0.55, 0.55]) box(g, 0.14, 0.14, 0.14, '#e3c35a', cx + dx, 0.95, cz);
      break;
    }
    case 'trough': {
      box(g, p.w * 0.9, 0.35, 0.5, WOOD, cx, 0, cz);
      box(g, p.w * 0.8, 0.05, 0.38, p.variant ? '#e3c35a' : '#3a78c2', cx, 0.32, cz);
      break;
    }
    case 'coop': {
      box(g, p.w * 0.85, 0.9, p.h * 0.75, '#e6d5ad', cx, 0.25, cz);
      for (const [dx, dz] of [[-0.6, -0.5], [0.6, -0.5], [-0.6, 0.5], [0.6, 0.5]] as const) box(g, 0.1, 0.25, 0.1, WOOD_D, cx + dx, 0, cz + dz);
      const roofA = box(g, p.w * 0.95, 0.1, p.h * 0.5, '#8e2a1f', cx, 1.2, cz - 0.3);
      const roofB = box(g, p.w * 0.95, 0.1, p.h * 0.5, '#8e2a1f', cx, 1.2, cz + 0.3);
      roofA.rotation.x = 0.45;
      roofB.rotation.x = -0.45;
      box(g, 0.3, 0.35, 0.05, '#2a1c12', cx, 0.35, cz + p.h * 0.38);
      box(g, 0.12, 0.5, 0.5, WOOD_L, cx + 0.15, 0, cz + p.h * 0.55).rotation.x = -0.6;
      break;
    }
    case 'barn': {
      // Celeiro vermelho com faixas brancas, porta grande em X e telhado de duas águas (degraus de blocos)
      const d = p.h * 0.9;
      box(g, p.w, 2.2, d, '#a8382c', cx, 0, cz);
      box(g, p.w + 0.04, 0.1, d + 0.04, '#f4f1e8', cx, 0, cz);
      const fz = cz + d / 2 + 0.03;
      box(g, 1.8, 1.7, 0.06, '#7a2a20', cx, 0, fz);
      box(g, 1.8, 0.1, 0.07, '#f4f1e8', cx, 1.6, fz);
      const x1 = box(g, 2.3, 0.1, 0.07, '#f4f1e8', cx, 0.8, fz);
      const x2 = box(g, 2.3, 0.1, 0.07, '#f4f1e8', cx, 0.8, fz);
      x1.rotation.z = 0.75;
      x2.rotation.z = -0.75;
      // Empena (triângulo de frente) em degraus e telhado cinza em degraus por cima
      for (let i = 0; i < 4; i++) {
        const w = p.w * (1 - i * 0.24);
        box(g, w, 0.38, d, '#a8382c', cx, 2.2 + i * 0.38, cz);
        box(g, w + 0.3, 0.12, d + 0.3, '#5a5550', cx, 2.2 + i * 0.38 + 0.36, cz);
      }
      box(g, 0.6, 0.5, 0.06, '#f4f1e8', cx, 2.45, fz);
      box(g, 0.42, 0.34, 0.07, '#2a1c12', cx, 2.53, fz);
      break;
    }
    case 'windmill': {
      // Torre de pedra afunilando, telhado e pás que giram
      box(g, 2.2, 1.4, 2.2, STONE, cx, 0, cz);
      box(g, 1.8, 1.4, 1.8, '#9a958b', cx, 1.4, cz);
      box(g, 1.4, 1.2, 1.4, STONE, cx, 2.8, cz);
      box(g, 1.7, 0.5, 1.7, '#8e2a1f', cx, 4.0, cz);
      box(g, 1.1, 0.5, 1.1, '#8e2a1f', cx, 4.5, cz);
      box(g, 0.6, 0.9, 0.06, '#2a1c12', cx, 0, cz + 1.12);
      box(g, 0.4, 0.4, 0.06, '#ffd36b', cx, 2.3, cz + 0.92, '#ffb347');
      const hub = new THREE.Group();
      hub.position.set(cx, 3.6, cz + 0.95);
      for (let i = 0; i < 4; i++) {
        const arm = new THREE.Group();
        arm.rotation.z = (i * Math.PI) / 2;
        box(arm, 0.12, 2.0, 0.08, WOOD_D, 0, 0.1, 0);
        box(arm, 0.5, 1.5, 0.04, '#e8e1c8', 0.3, 0.55, 0);
        hub.add(arm);
      }
      box(hub, 0.3, 0.3, 0.2, WOOD_D, 0, -0.15, 0);
      g.add(hub);
      animated.push((t) => { hub.rotation.z = t * 0.6; });
      break;
    }
  }
  return g;
}

/** Objetos grandes (celeiro, moinho) devolvidos para ficarem translúcidos com o herói atrás, como os prédios. */
export function buildProps(map: VillageMap, scene: THREE.Scene, animated: Animated[]): { g: THREE.Group; p: Prop }[] {
  const big: { g: THREE.Group; p: Prop }[] = [];
  for (const p of map.props) {
    const g = makeProp(p, animated);
    g.position.set(p.x, 0, p.y);
    scene.add(g);
    if (p.kind === 'barn' || p.kind === 'windmill') {
      // Material próprio: ficar translúcido não pode afetar outros objetos da mesma cor
      g.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.material = (m.material as THREE.MeshStandardMaterial).clone();
      });
      big.push({ g, p });
    }
  }
  return big;
}

/* ───────────────────────── bichos ───────────────────────── */

/** Altura da água (o plano do lago fica um pouco acima do chão). */
const DUCK_Y = 0.13;

/** Folha de cada bicho: 3 quadros de caminhada por 4 direções, na ordem baixo, esquerda, direita, cima. */
const ANIMAL_SHEET: Record<AnimalKind, string> = { cow: cowSheet, sheep: sheepSheet, pig: pigSheet, chicken: chickenSheet, duck: duckSheet };
/**
 * Lado do plano de cada bicho, em tiles (o herói tem 0,95). É o lado do quadro, não a altura do bicho: de
 * perfil a vaca ocupa a largura toda e pouco mais da metade da altura, então o número é maior do que ela
 * parece em tela. Calibrado olhando o pasto: vaca pelo peito do herói, galinha pela canela.
 */
const ANIMAL_SIZE: Record<AnimalKind, number> = { cow: 1.05, sheep: 0.84, pig: 0.8, chicken: 0.58, duck: 0.58 };
const ANIMAL_SPEED: Record<AnimalKind, number> = { cow: 0.45, sheep: 0.4, pig: 0.5, chicken: 0.9, duck: 0.35 };
/** Linha da folha por direção, igual à dos bonecos (`ROW` em village3d.ts). */
const SHEET_ROW: Record<FacingDir, number> = { down: 0, left: 1, right: 2, up: 3 };
const WALK_CYCLE = [0, 1, 2, 1];

/** Uma imagem por espécie, compartilhada por todos os bichos dela; cada bicho ganha a sua textura para ter o
 * próprio quadro. */
const sheetImages = new Map<AnimalKind, HTMLImageElement>();
function sheetOf(kind: AnimalKind): THREE.Texture {
  let img = sheetImages.get(kind);
  if (!img) {
    img = new Image();
    img.src = ANIMAL_SHEET[kind];
    sheetImages.set(kind, img);
  }
  const t = new THREE.Texture(img);
  t.magFilter = t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.repeat.set(1 / 3, 1 / 4);
  if (img.complete) t.needsUpdate = true;
  else img.addEventListener('load', () => { t.needsUpdate = true; }, { once: true });
  return t;
}

type Beast = {
  mesh: THREE.Mesh; texture: THREE.Texture; shadow: THREE.Mesh;
  kind: AnimalKind; herd: Herd; size: number; speed: number;
  x: number; z: number; tx: number; tz: number;
  facing: FacingDir; step: number; wait: number; phase: number;
};

/** Bichos andando sozinhos: param, escolhem um ponto do cercado, vão até lá. Só visuais, não bloqueiam ninguém. */
export function buildAnimals(map: VillageMap, scene: THREE.Scene, animated: Animated[]) {
  const shadowGeo = new THREE.CircleGeometry(0.16, 12);
  const shadowMat = new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.26, depthWrite: false });
  const beasts: Beast[] = [];
  let n = 0;
  for (const herd of map.herds) {
    for (let i = 0; i < herd.count; i++) {
      n++;
      const a = herd.area;
      const x = a.x + 0.3 + hash(n, 1) * (a.w - 0.6);
      const z = a.y + 0.3 + hash(n, 2) * (a.h - 0.6);
      const size = ANIMAL_SIZE[herd.kind];
      const texture = sheetOf(herd.kind);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshStandardMaterial({
        map: texture, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1,
        emissiveMap: texture, emissive: new THREE.Color(0.55, 0.55, 0.6),
      }));
      mesh.rotation.x = TILT;
      mesh.castShadow = true;
      const shadow = new THREE.Mesh(shadowGeo, shadowMat);
      shadow.rotation.x = -Math.PI / 2;
      shadow.scale.setScalar(size / 0.6);
      scene.add(mesh, shadow);
      beasts.push({
        mesh, texture, shadow, kind: herd.kind, herd, size, speed: ANIMAL_SPEED[herd.kind],
        x, z, tx: x, tz: z, facing: 'down', step: hash(n, 4), wait: hash(n, 3) * 3, phase: hash(n, herd.area.x) * 10,
      });
    }
  }
  animated.push((time, dt) => {
    for (const b of beasts) {
      const a = b.herd.area;
      const dx = b.tx - b.x;
      const dz = b.tz - b.z;
      const d = Math.hypot(dx, dz);
      let walking = false;
      if (b.wait > 0) {
        b.wait -= dt;
        if (b.wait <= 0) {
          b.tx = a.x + 0.3 + Math.random() * (a.w - 0.6);
          b.tz = a.y + 0.3 + Math.random() * (a.h - 0.6);
        }
      } else if (d < 0.05) {
        b.wait = 1 + Math.random() * (b.kind === 'chicken' ? 2 : 5);
      } else {
        walking = true;
        const move = Math.min(d, b.speed * dt);
        b.x += (dx / d) * move;
        b.z += (dz / d) * move;
        // A direção do sprite segue o eixo em que ele mais anda, senão ele fica trocando de lado à toa.
        b.facing = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'right' : 'left') : (dz > 0 ? 'down' : 'up');
        b.step = (b.step + dt * b.speed * 2.6) % 1;
      }
      // Parado fica no quadro do meio, que é o de pé firme nas quatro direções.
      const col = walking ? WALK_CYCLE[Math.floor(b.step * 4) % 4]! : 1;
      b.texture.offset.set(col / 3, 1 - (SHEET_ROW[b.facing] + 1) / 4);
      const float = b.kind === 'duck' ? DUCK_Y + Math.sin(time * 2 + b.phase) * 0.02 : 0;
      const bob = walking ? Math.abs(Math.sin(time * 9 * b.speed + b.phase)) * 0.03 : 0;
      b.mesh.position.set(b.x, b.size / 2 + float + bob - 0.03, b.z);
      b.shadow.position.set(b.x, float + 0.02, b.z + 0.04);
    }
  });
}

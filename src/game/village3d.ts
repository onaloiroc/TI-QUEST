/**
 * Vila da Guilda em HD-2D: personagens em pixel art dentro de um diorama 3D
 * (three.js), com luz noturna, lanternas, vagalumes e bloom.
 * A lógica de jogo fica no GridWorld; aqui só se desenha e se lê a entrada.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { BloomEffect, EffectComposer, EffectPass, RenderPass, VignetteEffect, type TiltShiftEffect, type Effect } from 'postprocessing';
import { gameBus, type InteractTarget } from './bus';
import { GridWorld, type Target } from './gridWorld';
import { TILE, type FacingDir, type Pos, type Structure } from './villageMap';
import type { WorldData, WorldMob } from './types';
import type { Appearance } from '../domain/appearance';
import { LPC_COLS, LPC_H, LPC_ROWS, LPC_W, composeSheet } from './lpcComposer';
import { creatureOfEnemy, creatureWalkSheet } from './lpcMonsters';
import { sound } from './audio';
import { ARCHETYPES } from '../domain/monsters';
import { daylightAt, nowHours, type Daylight } from './dayCycle';
import { buildAnimals, buildCrops, buildOrchard, buildProps } from './villageProps';
import { hdBanner, hdBookSign, hdFacade, hdForgeSign, hdGround, hdPotionSign, hdRock, hdRoof, hdTavernSign, hdTree, hdWall, onHdArtLoad, type WallStyle } from './hdArt';
import {
  CLASS_PALETTES, MOB_COLORS, TS, makeCharacterSheet, makeGlowSprite,
  makeLanternSprite, makeMobSheet, makeTileset, tileCanvas,
} from './pixelArt';

const PLAYER = 'player';
const PITCH = THREE.MathUtils.degToRad(38);
const TILT = -0.32; // inclinação dos sprites em direção à câmera (look HD-2D)
const ROW: Record<FacingDir, number> = { down: 0, left: 1, right: 2, up: 3 };
const WALK_CYCLE = [0, 1, 2, 1];
const CAST_TIME = 0.6;
const KEYS: Record<string, FacingDir> = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
};

/**
 * Texturas feitas de canvas do `hdArt`. A arte em pixel art do time chega por `Image`, depois que a cena já está
 * montada: quando chega, o `hdArt` repinta os canvas e avisa aqui, e cada textura precisa ser marcada como suja
 * para a placa de vídeo reenviar a imagem.
 */
const canvasTextures = new Set<THREE.CanvasTexture>();
let watchingHdArt = false;

function tex(source: HTMLCanvasElement, repeat?: [number, number]): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(source);
  canvasTextures.add(t);
  if (!watchingHdArt) {
    watchingHdArt = true;
    onHdArtLoad(() => {
      for (const x of canvasTextures) x.needsUpdate = true;
    });
  }
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  return t;
}

/** 'lpc' = folha 9×9 de 64px (andar, feitiço, dano); 'proc' = folha 3×4 gerada por código; 'mob' = 2 quadros. */
type SheetKind = 'lpc' | 'proc' | 'mob';
type ActorView = { mesh: THREE.Mesh; texture: THREE.Texture; shadow: THREE.Mesh; label?: THREE.Sprite; labelLift?: number; kind: 'player' | 'npc' | 'mob'; sheet: SheetKind; size: number; lift: number };

/** Escala dos personagens na vila: menores que antes, para a vila parecer maior (T85). */
const CHAR_SCALE = 0.76;

// Modelos 3D opcionais dos prédios (exportados do Blockbench em .glb).
const BUILDING_MODELS = import.meta.glob<string>('../assets/models/*.glb', { eager: true, query: '?url', import: 'default' });
const LPC_ROW: Record<FacingDir, number> = { up: 0, left: 1, down: 2, right: 3 };

export type Village3DOptions = { lowPower?: boolean; /** Não reduzir a qualidade automaticamente. */ lockQuality?: boolean };

export class Village3D {
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.1, 220);
  private world: GridWorld;
  private views = new Map<string, ActorView>();
  private clickables: THREE.Object3D[] = [];
  private animated: Array<(t: number, dt: number) => void> = [];
  private camTarget = new THREE.Vector3();
  private held: FacingDir[] = [];
  /** Toque rápido: garante ao menos um passo mesmo se a tecla for solta antes do próximo quadro. */
  private tapped: FacingDir | null = null;
  private inputEnabled = true;
  private raf = 0;
  private last = 0;
  private hintTimer = 0;
  private lastHint: string | null = '';
  private disposers: Array<() => void> = [];
  private atlas = makeTileset();
  private lowPower: boolean;
  private castUntil = 0;
  /** Tela cheia por cima (batalha): para de desenhar a vila. */
  private hiddenByOverlay = false;
  private frameDt = 0;
  private walkPhase = new Map<string, number>();
  private movedAt = new Map<string, number>();
  private stepT = 0;
  private tiltShift: TiltShiftEffect | null = null;
  private moon!: THREE.DirectionalLight;
  /* Dia e noite pelo horário real (dayCycle.ts): o que muda com a luz do dia */
  private hemi!: THREE.HemisphereLight;
  /** 0 = noite, 1 = dia cheio. */
  daylight = 0;
  private dayCheckT = 0;
  private nightOnly: THREE.Object3D[] = [];
  private windowMats: THREE.MeshStandardMaterial[] = [];
  /** Prédios que ficam transparentes quando o herói passa atrás deles (a câmera olha do sul). */
  private occluders: { g: THREE.Group; x1: number; x2: number; y1: number; y2: number; k: number }[] = [];
  private fpsSamples: number[] = [];
  private qualityLocked = false;

  constructor(private host: HTMLElement, private data: WorldData, opts: Village3DOptions = {}) {
    this.lowPower = opts.lowPower ?? false;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.setPixelRatio(this.lowPower ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = !this.lowPower;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.touchAction = 'none';
    host.appendChild(this.renderer.domElement);

    this.composer = new EffectComposer(this.renderer, { frameBufferType: THREE.HalfFloatType });
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    const effects: Effect[] = [
      new BloomEffect({ luminanceThreshold: 0.62, luminanceSmoothing: 0.25, intensity: 1.5, mipmapBlur: true }),
      new VignetteEffect({ offset: 0.32, darkness: 0.62 }),
    ];
    // Sem desfoque de miniatura (tilt-shift): o que está longe fica nítido, para não quebrar a imersão.
    this.qualityLocked = opts.lockQuality ?? false;
    this.composer.addPass(new EffectPass(this.camera, ...effects));

    this.world = new GridWorld(data.map);
    this.buildWorld();
    this.buildActors();
    this.bindInput();

    const ro = new ResizeObserver(() => this.resize());
    ro.observe(host);
    this.disposers.push(() => ro.disconnect());
    this.resize();

    const p = this.world.renderPos(PLAYER);
    this.camTarget.set(p.x + 0.5, 0, p.y + 0.5);
    this.world.onPlayerChange = () => this.updateHint();
    this.world.onArrive = (pos) => this.emitInteract(pos);
    this.disposers.push(gameBus.on('cast', ({ color }) => this.castPower(color)));
    // Só no modo de teste: atalho para fotografar a vila (teletransporta o herói para uma casa livre)
    if (import.meta.env.VITE_MODO_TESTE === '1') {
      (window as unknown as { __tiquestVila: unknown }).__tiquestVila = {
        teleport: (x: number, y: number) => {
          const a = this.world.get(PLAYER);
          if (!a) return;
          a.pos = { x, y };
          a.from = { x, y };
          a.progress = 1;
          a.path = [];
          this.camTarget.set(x + 0.5, 0, y + 0.5);
        },
      };
    }
    this.disposers.push(gameBus.on('input', (on) => {
      this.inputEnabled = on;
      if (!on) this.held = [];
    }));
    this.disposers.push(gameBus.on('overlay', (on) => { this.hiddenByOverlay = on; }));
    this.updateHint();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  /* ───────────────────────── cenário ───────────────────────── */

  private buildWorld() {
    const { map } = this.data;
    const s = this.scene;
    s.background = new THREE.Color('#141632');
    s.fog = new THREE.Fog('#1b1d3f', 28, 70);

    // Luz noturna: céu azulado, lua fria e brilho quente das lanternas.
    this.hemi = new THREE.HemisphereLight('#7c86d8', '#2b2018', 0.9);
    s.add(this.hemi);
    const moon = new THREE.DirectionalLight('#aab8ff', 1.25);
    this.moon = moon;
    moon.position.set(map.width / 2 - 14, 30, map.height / 2 + 18);
    moon.target.position.set(map.width / 2, 0, map.height / 2);
    moon.castShadow = !this.lowPower;
    moon.shadow.mapSize.set(2048, 2048);
    Object.assign(moon.shadow.camera, { left: -32, right: 32, top: 32, bottom: -32, near: 1, far: 90 });
    moon.shadow.bias = -0.0008;
    s.add(moon, moon.target);

    // Chão da vila + gramado infinito em volta.
    const groundTex = tex(hdGround(map.tiles));
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(map.width, map.height), new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(map.width / 2, 0, map.height / 2);
    ground.receiveShadow = true;
    s.add(ground);
    const outer = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), new THREE.MeshStandardMaterial({ color: '#2c4a22', roughness: 1 }));
    outer.rotation.x = -Math.PI / 2;
    outer.position.set(map.width / 2, -0.02, map.height / 2);
    s.add(outer);

    for (const st of map.structures) this.buildStructure(st);
    this.buildTrees();
    // Vida da vila em voxel: plantação, pomar, objetos de rua e bichos (villageProps.ts)
    buildCrops(map, s);
    buildOrchard(map, s);
    for (const { g, p } of buildProps(map, s, this.animated)) this.occluders.push({ g, x1: p.x - 1.1, x2: p.x + p.w + 1.1, y1: p.y - 3.5, y2: p.y + p.h - 1, k: 1 });
    buildAnimals(map, s, this.animated);
    this.buildFences();
    this.buildRocks();
    this.buildBridge();
    this.buildAcademyBackdrop();
    this.buildLights();
    this.buildParticles();
  }

  private buildStructure(st: Structure) {
    if (st.kind === 'water') {
      const t = tex(tileCanvas(this.atlas, TILE.WATER), [st.w, st.h]);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(st.w, st.h), new THREE.MeshStandardMaterial({ map: t, emissive: '#1d4f9a', emissiveIntensity: 0.45, roughness: 0.25, metalness: 0.1 }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(st.x + st.w / 2, 0.015, st.y + st.h / 2);
      m.receiveShadow = true;
      this.scene.add(m);
      this.animated.push((time) => { t.offset.set(Math.sin(time * 0.4) * 0.05, -time * 0.12); });
      return;
    }
    if (st.kind === 'fountain') {
      const cx = st.x + st.w / 2;
      const cz = st.y + st.h / 2;
      const stone = new THREE.MeshStandardMaterial({ map: tex(hdWall('tower'), [2, 1]), roughness: 0.9 });
      const basin = new THREE.Mesh(new THREE.CylinderGeometry(st.w / 2, st.w / 2 + 0.1, 0.4, 8), stone);
      basin.position.set(cx, 0.2, cz);
      basin.castShadow = basin.receiveShadow = true;
      const water = new THREE.Mesh(new THREE.CylinderGeometry(st.w / 2 - 0.15, st.w / 2 - 0.15, 0.05, 8), new THREE.MeshStandardMaterial({ color: '#3a78c2', emissive: '#2a6fd0', emissiveIntensity: 0.8 }));
      water.position.set(cx, 0.41, cz);
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 1.2, 6), stone);
      pillar.position.set(cx, 0.9, cz);
      pillar.castShadow = true;
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 2.4, 2.2) }));
      orb.position.set(cx, 1.65, cz);
      const light = new THREE.PointLight('#5ee6d8', 6, 7, 1.6);
      light.position.copy(orb.position);
      this.scene.add(basin, water, pillar, orb, light);
      this.animated.push((time) => {
        orb.position.y = 1.65 + Math.sin(time * 1.6) * 0.08;
        light.intensity = 5.5 + Math.sin(time * 3.1) * 0.8;
      });
      return;
    }
    const depth = st.roofRows + st.wallRows;
    const modelUrl = Object.entries(BUILDING_MODELS).find(([path]) => path.endsWith(`/${st.placeId}.glb`))?.[1];
    if (modelUrl) {
      // Modelo do Blockbench: base no chão, centralizado no terreno do prédio, porta para +Z.
      const holder = new THREE.Group();
      holder.position.set(st.x + st.w / 2, 0, st.y + depth / 2);
      this.scene.add(holder);
      new GLTFLoader().load(modelUrl, (gltf) => {
        gltf.scene.traverse((o) => {
          o.userData.place = st.placeId;
          const mesh = o as THREE.Mesh;
          if (mesh.isMesh) {
            mesh.castShadow = mesh.receiveShadow = true;
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const m of mats) {
              const tm = (m as THREE.MeshStandardMaterial).map;
              if (tm) tm.magFilter = tm.minFilter = THREE.NearestFilter;
            }
          }
        });
        holder.add(gltf.scene);
      });
      holder.userData.place = st.placeId;
      this.clickables.push(holder);
      return;
    }
    // Prédio gerado por código: caixa com fachada pintada + telhado de duas águas (ou cone na torre).
    const tower = st.wallRows >= 5;
    const rows = tower ? st.wallRows : st.wallRows + 1;
    const style: WallStyle = tower ? 'tower' : st.placeId === 'taverna' || st.placeId === 'botica' ? 'timber' : 'stone';
    const facade = hdFacade(st.w, rows, st.door.x - st.x, style);
    const wallTile = hdWall(style);
    const side = new THREE.MeshStandardMaterial({ map: tex(wallTile, [depth, rows]), roughness: 0.95 });
    const back = new THREE.MeshStandardMaterial({ map: tex(wallTile, [st.w, rows]), roughness: 0.95 });
    const front = new THREE.MeshStandardMaterial({
      map: tex(facade.color), emissiveMap: tex(facade.glow), emissive: new THREE.Color(2.2, 1.6, 0.8), roughness: 0.9,
    });
    this.windowMats.push(front);
    const roofColor = st.roof === TILE.ROOF_RED ? 'red' : st.roof === TILE.ROOF_BLUE ? 'blue' : st.roof === TILE.ROOF_PURPLE ? 'purple' : 'stone';
    const roofMat = new THREE.MeshStandardMaterial({ map: tex(hdRoof(roofColor), [1, 1]), roughness: 0.85 });
    roofMat.map!.wrapS = roofMat.map!.wrapT = THREE.RepeatWrapping;

    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(st.w, rows, depth), [side, side, back, back, front, back]);
    body.position.set(0, rows / 2, 0);
    body.castShadow = body.receiveShadow = true;
    g.add(body);

    if (tower) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(Math.max(st.w, depth) * 0.78, 3.2, 4), roofMat);
      cone.rotation.y = Math.PI / 4;
      cone.position.set(0, rows + 1.6, 0);
      cone.castShadow = true;
      g.add(cone);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.2, 0.5) }));
      beacon.position.set(0, rows + 3.4, 0);
      g.add(beacon);
      this.animated.push((time) => { beacon.scale.setScalar(1 + Math.sin(time * 2.3) * 0.18); });
    } else {
      const over = 0.35;
      const hr = 1.2 + depth * 0.12;
      const shape = new THREE.Shape([new THREE.Vector2(-depth / 2 - over, 0), new THREE.Vector2(depth / 2 + over, 0), new THREE.Vector2(0, hr)]);
      const geo = new THREE.ExtrudeGeometry(shape, { depth: st.w + over * 2, bevelEnabled: false });
      geo.rotateY(Math.PI / 2);
      geo.translate(-(st.w + over * 2) / 2, 0, 0);
      const roof = new THREE.Mesh(geo, roofMat);
      roof.position.set(0, rows, 0);
      roof.castShadow = true;
      g.add(roof);
      if (st.placeId === 'ferreiro') {
        // Chaminé larga da fornalha, com fumaça subindo
        const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2, 0.9), side);
        chimney.position.set(-st.w / 2 + 1.1, rows + hr * 0.7, -depth / 4);
        chimney.castShadow = true;
        g.add(chimney);
        this.smoke(g, chimney.position.x, rows + hr * 0.7 + 1.1, chimney.position.z, '#5a5550');
      }
      if (st.placeId === 'taverna') {
        const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.2, 0.5), side);
        chimney.position.set(st.w / 2 - 1.2, rows + hr * 0.75, -depth / 4);
        chimney.castShadow = true;
        g.add(chimney);
      }
      if (st.placeId === 'academia') {
        // Torrinhas da Academia Arcana.
        for (const sx of [-1, 1]) {
          const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.6, rows + 1.8, 8), side);
          turret.position.set(sx * (st.w / 2), (rows + 1.8) / 2, depth / 2 - 0.4);
          turret.castShadow = true;
          const cap = new THREE.Mesh(new THREE.ConeGeometry(0.75, 1.6, 8), roofMat);
          cap.position.set(sx * (st.w / 2), rows + 1.8 + 0.8, depth / 2 - 0.4);
          cap.castShadow = true;
          g.add(turret, cap);
        }
      }
    }
    // Placas e estandartes na fachada.
    const doorX = st.door.x - st.x - st.w / 2 + 0.5;
    const front2 = depth / 2 + 0.03;
    const decal = (source: HTMLCanvasElement, w: number, h: number, x: number, y: number, glow = 0.15) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({
        map: tex(source), alphaTest: 0.5, side: THREE.DoubleSide, emissive: new THREE.Color(1, 0.85, 0.6), emissiveIntensity: glow,
      }));
      (m.material as THREE.MeshStandardMaterial).emissiveMap = (m.material as THREE.MeshStandardMaterial).map;
      m.position.set(x, y, front2);
      g.add(m);
      return m;
    };
    if (st.placeId === 'taverna') {
      const sign = decal(hdTavernSign(), 1.1, 0.82, doorX + 1, rows - 0.9, 0.25);
      sign.position.z += 0.25;
      this.animated.push((time) => { sign.rotation.x = Math.sin(time * 1.3) * 0.08; });
    }
    if (st.placeId === 'academia') for (const dx of [-1.5, 1.5]) decal(hdBanner('#5b3a8a'), 0.55, 1.4, doorX + dx, rows - 1.05);
    if (st.placeId === 'biblioteca') {
      for (const dx of [-1.5, 1.5]) decal(hdBanner('#2f4f8f', '#e8e1c8'), 0.5, 1.25, doorX + dx, rows - 1.1);
      // Antes era uma caixa branca acesa sobre a porta, que na tela virava um borrão sem desenho.
      const sign = decal(hdBookSign(), 1.2, 0.9, doorX, rows - 0.85, 0.25);
      sign.position.z += 0.25;
      this.animated.push((time) => { sign.rotation.x = Math.sin(time * 1.25 + 3) * 0.07; });
    }
    if (st.placeId === 'torre') decal(hdBanner('#8e2a1f'), 0.6, 1.5, doorX, rows - 1.3);
    if (st.placeId === 'ferreiro') {
      const sign = decal(hdForgeSign(), 1.1, 0.82, doorX + 1.3, rows - 0.9, 0.25);
      sign.position.z += 0.25;
      this.animated.push((time) => { sign.rotation.x = Math.sin(time * 1.1 + 1) * 0.07; });
      // Fornalha acesa ao lado da porta: brilho alaranjado que pulsa e faíscas da bigorna
      const forge = new THREE.PointLight('#ff7a2a', 10, 6, 1.6);
      forge.position.set(doorX - 1.4, 0.8, front2 + 0.6);
      g.add(forge);
      const anvil = new THREE.Group();
      const top = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.18, 0.3), new THREE.MeshStandardMaterial({ color: '#545c6e', metalness: 0.6, roughness: 0.4 }));
      top.position.y = 0.48;
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.4, 0.24), new THREE.MeshStandardMaterial({ color: '#3a3f4b', metalness: 0.5, roughness: 0.6 }));
      foot.position.y = 0.2;
      anvil.add(top, foot);
      anvil.position.set(doorX - 1.4, 0, front2 + 0.7);
      anvil.traverse((o) => { o.castShadow = true; });
      g.add(anvil);
      this.animated.push((time) => { forge.intensity = (this.daylight > 0.5 ? 6 : 10) + Math.sin(time * 9) * 1.2 + Math.sin(time * 23) * 0.8; });
    }
    if (st.placeId === 'botica') {
      const sign = decal(hdPotionSign(), 1.1, 0.82, doorX + 1.3, rows - 0.9, 0.25);
      sign.position.z += 0.25;
      this.animated.push((time) => { sign.rotation.x = Math.sin(time * 1.2 + 2) * 0.07; });
      for (const dx of [-1.8, 1.8]) decal(hdBanner('#2f5a3a', '#ff6b81'), 0.45, 1.1, doorX + dx, rows - 1.05);
    }

    g.position.set(st.x + st.w / 2, 0, st.y + depth / 2);
    g.traverse((o) => { o.userData.place = st.placeId; });
    // Só quando o herói está ATRÁS (ao norte da porta): na frente o prédio fica sólido
    this.occluders.push({ g, x1: st.x - 1.1, x2: st.x + st.w + 1.1, y1: st.y - 3.5, y2: st.y + depth - 1.5, k: 1 });
    this.clickables.push(g);
    this.scene.add(g);
  }

  /**
   * Luz do céu pela hora real: céu e névoa, luz ambiente, lua que vira sol, janelas acesas e lampiões só de noite,
   * vagalumes e lanternas flutuantes só de noite.
   */
  applyDaylight(d: Daylight) {
    this.daylight = d.light;
    const mix = (night: string, day: string, dusk: string) => {
      const c = new THREE.Color(night).lerp(new THREE.Color(day), d.light);
      return c.lerp(new THREE.Color(dusk), d.glow * 0.65);
    };
    const s = this.scene;
    (s.background as THREE.Color).copy(mix('#141632', '#8fc6f2', '#e88a5a'));
    if (s.fog instanceof THREE.Fog) s.fog.color.copy(mix('#1b1d3f', '#b8dcf5', '#d98a66'));
    this.hemi.color.copy(mix('#7c86d8', '#eaf4ff', '#ffc08a'));
    this.hemi.groundColor.copy(mix('#2b2018', '#6a5a3e', '#5a3a2a'));
    this.hemi.intensity = 0.9 + d.light * 0.9;
    this.moon.color.copy(mix('#aab8ff', '#fff3dc', '#ffb070'));
    this.moon.intensity = 1.25 + d.light * 1.6;
    for (const m of this.windowMats) m.emissiveIntensity = 0.25 + (1 - d.light) * 0.75;
    for (const o of this.nightOnly) o.visible = d.light < 0.55;
  }

  /** Herói atrás de um prédio: o prédio fica translúcido (volta ao normal quando ele sai). */
  private fadeOccluders(dt: number) {
    const p = this.world.renderPos(PLAYER);
    const px = p.x + 0.5;
    const py = p.y + 0.5;
    for (const o of this.occluders) {
      const behind = px > o.x1 && px < o.x2 && py > o.y1 && py < o.y2;
      const want = behind ? 0.3 : 1;
      if (Math.abs(o.k - want) < 0.01) continue;
      o.k += (want - o.k) * Math.min(1, dt * 8);
      if (Math.abs(o.k - want) < 0.01) o.k = want;
      o.g.traverse((m) => {
        const mesh = m as THREE.Mesh;
        if (!mesh.isMesh) return;
        for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          const sm = mat as THREE.MeshStandardMaterial;
          sm.transparent = o.k < 1 || sm.alphaTest > 0;
          sm.opacity = o.k;
          sm.depthWrite = o.k >= 1;
        }
      });
    }
  }

  /** Fumaça de chaminé: sopros cinza que sobem, crescem e somem. */
  private smoke(parent: THREE.Object3D, x: number, y: number, z: number, color: string) {
    const puffTex = tex(makeGlowSprite(color));
    const puffs: THREE.Sprite[] = [];
    for (let i = 0; i < 7; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false, opacity: 0.5 }));
      sp.userData.phase = i / 7;
      puffs.push(sp);
      parent.add(sp);
    }
    this.animated.push((time) => {
      for (const sp of puffs) {
        const k = (time * 0.18 + sp.userData.phase) % 1;
        sp.position.set(x + Math.sin(k * 5 + sp.userData.phase * 9) * 0.25 + k * 0.6, y + k * 3, z);
        const s = 0.4 + k * 1.3;
        sp.scale.set(s, s, 1);
        (sp.material as THREE.SpriteMaterial).opacity = 0.45 * (1 - k) * Math.min(1, k * 6);
      }
    });
  }

  private instanced(geo: THREE.BufferGeometry, mat: THREE.Material, items: THREE.Matrix4[], shadow = true) {
    if (items.length === 0) return;
    const m = new THREE.InstancedMesh(geo, mat, items.length);
    items.forEach((mx, i) => m.setMatrixAt(i, mx));
    m.castShadow = shadow && !this.lowPower;
    m.receiveShadow = true;
    this.scene.add(m);
  }

  private buildTrees() {
    const { tiles } = this.data.map;
    const mats = [0, 1].map((v) => new THREE.MeshStandardMaterial({ map: tex(hdTree(v as 0 | 1, 3 + v)), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1 }));
    const lists: THREE.Matrix4[][] = [[], []];
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(TILT, 0, 0));
    tiles.forEach((row, y) => row.forEach((id, x) => {
      if (id !== TILE.TREE) return;
      const h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      const r = h - Math.floor(h);
      const s = 1.6 + r * 0.7;
      const variant = r > 0.55 ? 1 : 0;
      lists[variant]!.push(new THREE.Matrix4().compose(new THREE.Vector3(x + 0.5 + (r - 0.5) * 0.3, (s * 1.5) / 2, y + 0.55), q, new THREE.Vector3(s, s * 1.5, 1)));
    }));
    const geo = new THREE.PlaneGeometry(1, 1);
    lists.forEach((items, i) => this.instanced(geo, mats[i]!, items));
  }

  private buildFences() {
    const { tiles } = this.data.map;
    const is = (x: number, y: number) => tiles[y]?.[x] === TILE.FENCE || tiles[y]?.[x] === TILE.GATE;
    const wood = new THREE.MeshStandardMaterial({ color: '#7a4f28', roughness: 1 });
    const posts: THREE.Matrix4[] = [];
    const rails: THREE.Matrix4[] = [];
    const id = new THREE.Quaternion();
    const rot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
    tiles.forEach((row, y) => row.forEach((t, x) => {
      if (t === TILE.GATE) {
        for (const dx of [-0.42, 0.42]) posts.push(new THREE.Matrix4().compose(new THREE.Vector3(x + 0.5 + dx, 0.85, y + 0.5), id, new THREE.Vector3(1.4, 2.8, 1.4)));
        rails.push(new THREE.Matrix4().compose(new THREE.Vector3(x + 0.5, 1.75, y + 0.5), id, new THREE.Vector3(1.15, 1.6, 1.4)));
        return;
      }
      if (t !== TILE.FENCE) return;
      posts.push(new THREE.Matrix4().compose(new THREE.Vector3(x + 0.5, 0.3, y + 0.5), id, new THREE.Vector3(1, 1, 1)));
      for (const h of [0.22, 0.42]) {
        if (is(x - 1, y) || is(x + 1, y)) rails.push(new THREE.Matrix4().compose(new THREE.Vector3(x + 0.5, h, y + 0.5), id, new THREE.Vector3(1, 1, 1)));
        if (is(x, y - 1) || is(x, y + 1)) rails.push(new THREE.Matrix4().compose(new THREE.Vector3(x + 0.5, h, y + 0.5), rot, new THREE.Vector3(1, 1, 1)));
      }
    }));
    this.instanced(new THREE.BoxGeometry(0.12, 0.6, 0.12), wood, posts);
    this.instanced(new THREE.BoxGeometry(1, 0.07, 0.07), wood, rails);
  }

  private buildRocks() {
    const { tiles } = this.data.map;
    const rock = new THREE.MeshStandardMaterial({ map: tex(hdRock(), [1, 1]), roughness: 1, flatShading: true });
    const items: THREE.Matrix4[] = [];
    tiles.forEach((row, y) => row.forEach((t, x) => {
      if (t !== TILE.ROCK && t !== TILE.CAVE) return;
      const h = Math.sin(x * 7.1 + y * 3.7) * 1000;
      const r = h - Math.floor(h);
      const height = t === TILE.CAVE ? 1.5 : 0.9 + r * 1.4;
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, r * 0.6, 0));
      items.push(new THREE.Matrix4().compose(new THREE.Vector3(x + 0.5, height / 2, y + 0.5), q, new THREE.Vector3(1.05, height, 1.05)));
      if (t === TILE.CAVE) {
        const mouth = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.95), new THREE.MeshBasicMaterial({ color: '#07060a' }));
        mouth.position.set(x + 0.5, 0.48, y - 0.04);
        mouth.rotation.y = Math.PI;
        const eyes = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.06), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.3, 0.2) }));
        eyes.position.set(x + 0.5, 0.62, y - 0.05);
        eyes.rotation.y = Math.PI;
        // A entrada fica voltada para o norte (onde chega o caminho).
        const g = new THREE.Group();
        g.add(mouth, eyes);
        g.traverse((o) => { o.userData.place = 'masmorra'; });
        this.clickables.push(g);
        this.scene.add(g);
        this.animated.push((time) => { (eyes.material as THREE.MeshBasicMaterial).color.setRGB(2 + Math.sin(time * 2) * 1.2, 0.25, 0.2); });
      }
    }));
    const geo = new THREE.DodecahedronGeometry(0.55, 0);
    geo.scale(1, 1 / 1.1, 1);
    this.instanced(geo, rock, items);
  }

  private buildBridge() {
    const { tiles } = this.data.map;
    const wood = new THREE.MeshStandardMaterial({ color: '#8a5a2b', roughness: 0.9 });
    tiles.forEach((row, y) => row.forEach((t, x) => {
      if (t !== TILE.BRIDGE) return;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.1, 1), wood);
      deck.position.set(x + 0.5, 0.06, y + 0.5);
      deck.receiveShadow = deck.castShadow = true;
      this.scene.add(deck);
      for (const dz of [-0.48, 0.48]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.08, 0.08), wood);
        rail.position.set(x + 0.5, 0.42, y + 0.5 + dz);
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.45, 0.1), wood);
        post.position.set(x + 0.5, 0.25, y + 0.5 + dz);
        rail.castShadow = post.castShadow = true;
        this.scene.add(rail, post);
      }
    }));
  }

  /** Silhueta da Academia ao norte, além da floresta (cenário). */
  private buildAcademyBackdrop() {
    const { map } = this.data;
    const stone = new THREE.MeshStandardMaterial({ color: '#2a2b45', roughness: 1 });
    const roof = new THREE.MeshStandardMaterial({ color: '#3a2a5a', roughness: 1 });
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.7, 0.8) });
    const towers: Array<[number, number, number]> = [[-9, 9, 1.3], [-5, 13, 1.6], [-1.5, 18, 1.9], [2, 14, 1.5], [6, 10, 1.3], [9.5, 7, 1.1], [-12, 6, 1]];
    const cx = map.width / 2;
    const z = -7;
    const hall = new THREE.Mesh(new THREE.BoxGeometry(18, 6, 4), stone);
    hall.position.set(cx, 3, z + 1);
    this.scene.add(hall);
    for (const [dx, h, r] of towers) {
      const t = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.1, h, 10), stone);
      t.position.set(cx + dx, h / 2, z);
      const c = new THREE.Mesh(new THREE.ConeGeometry(r * 1.35, h * 0.35, 10), roof);
      c.position.set(cx + dx, h + h * 0.175, z);
      this.scene.add(t, c);
      for (let k = 0; k < 3; k++) {
        const w = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.5), glow);
        w.position.set(cx + dx + (k - 1) * r * 0.5, h * (0.45 + k * 0.15), z + r + 0.02);
        this.scene.add(w);
      }
    }
  }

  private buildLights() {
    const lampGlow = tex(makeGlowSprite('#ffb347'));
    // Um lampião na porta de cada lugar e os postes soltos da rua (`map.lamps`).
    const spots = [
      ...this.data.map.places.map((p) => ({ x: p.door.x + 1.5, z: p.door.y + 1.35 })),
      ...this.data.map.lamps.map((l) => ({ x: l.x + 0.5, z: l.y + 0.5 })),
    ];
    for (const spot of spots) {
      const x = spot.x;
      const z = spot.z;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 1.5, 6), new THREE.MeshStandardMaterial({ color: '#2b2118' }));
      post.position.set(x, 0.75, z);
      post.castShadow = true;
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 0.22), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 1.8, 0.7) }));
      lamp.position.set(x, 1.6, z);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: lampGlow, color: new THREE.Color(1.6, 1.1, 0.6), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      halo.scale.set(1.4, 1.4, 1);
      halo.position.copy(lamp.position);
      const light = new THREE.PointLight('#ffb062', 9, 8, 1.7);
      light.position.set(x, 1.7, z);
      this.scene.add(post, lamp, halo, light);
      this.nightOnly.push(halo);
      const seed = x * 3.3 + z;
      // Lampiões acendem ao anoitecer e apagam de dia
      this.animated.push((time) => { light.intensity = (1 - this.daylight) * (8.2 + Math.sin(time * 7 + seed) * 0.6 + Math.sin(time * 13 + seed) * 0.4); });
    }
  }

  private buildParticles() {
    const { map } = this.data;
    // Lanternas flutuantes.
    const lantern = tex(makeLanternSprite());
    const lanterns: THREE.Sprite[] = [];
    const count = this.lowPower ? 14 : 30;
    for (let i = 0; i < count; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: lantern, color: new THREE.Color(1.9, 1.4, 0.9), transparent: true, depthWrite: false }));
      sp.scale.set(0.4, 0.5, 1);
      sp.position.set(4 + Math.random() * (map.width - 8), 3 + Math.random() * 7, -4 + Math.random() * (map.height + 2));
      sp.userData.speed = 0.12 + Math.random() * 0.15;
      sp.userData.phase = Math.random() * 10;
      lanterns.push(sp);
      this.scene.add(sp);
    }
    // Vagalumes.
    const n = this.lowPower ? 60 : 160;
    const pos = new Float32Array(n * 3);
    const base = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      base[i * 3] = 3 + Math.random() * (map.width - 6);
      base[i * 3 + 1] = 0.3 + Math.random() * 1.6;
      base[i * 3 + 2] = 3 + Math.random() * (map.height - 6);
    }
    pos.set(base);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const fireflies = new THREE.Points(geo, new THREE.PointsMaterial({
      map: tex(makeGlowSprite('#d9ff7a')), color: new THREE.Color(2.2, 2.6, 1.1), size: 0.22, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.scene.add(fireflies);
    this.nightOnly.push(fireflies, ...lanterns);
    this.animated.push((time, dt) => {
      for (const sp of lanterns) {
        sp.position.y += sp.userData.speed * dt;
        sp.position.x += Math.sin(time * 0.5 + sp.userData.phase) * 0.004;
        if (sp.position.y > 12) sp.position.y = 3;
      }
      for (let i = 0; i < n; i++) {
        pos[i * 3] = base[i * 3]! + Math.sin(time * 0.7 + i) * 0.35;
        pos[i * 3 + 1] = base[i * 3 + 1]! + Math.sin(time * 1.3 + i * 1.7) * 0.25;
        pos[i * 3 + 2] = base[i * 3 + 2]! + Math.cos(time * 0.6 + i * 0.9) * 0.35;
      }
      geo.attributes.position!.needsUpdate = true;
    });
  }

  /* ───────────────────────── personagens ───────────────────────── */

  private buildActors() {
    const { map, player, npcs, mobs } = this.data;
    const sheet = this.sheet;
    const shadowGeo = new THREE.CircleGeometry(0.32, 16);
    const shadowMat = new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.35, depthWrite: false });

    const loader = new THREE.TextureLoader();
    const addView = (this.addView = (id: string, kind: ActorView['kind'], source: HTMLCanvasElement | string, cols: number, rows: number, size: number, label?: string, lpc = false) => {
      let t: THREE.Texture;
      if (typeof source === 'string') {
        t = loader.load(source);
        t.magFilter = t.minFilter = THREE.NearestFilter;
        t.generateMipmaps = false;
        t.colorSpace = THREE.SRGBColorSpace;
      } else t = tex(source);
      t.repeat.set(1 / cols, 1 / rows);
      const mat = new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1, emissiveMap: t, emissive: new THREE.Color(0.55, 0.55, 0.6) });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
      mesh.rotation.x = TILT;
      mesh.castShadow = !this.lowPower;
      mesh.userData.actor = id;
      const shadow = new THREE.Mesh(shadowGeo, shadowMat);
      shadow.rotation.x = -Math.PI / 2;
      this.scene.add(mesh, shadow);
      this.clickables.push(mesh);
      const sheetKind: SheetKind = lpc || (kind !== 'mob' && typeof source === 'string') ? 'lpc' : kind === 'mob' ? 'mob' : 'proc';
      // Na folha LPC o personagem ocupa ~75% da altura do quadro e os pés ficam a ~4px da borda.
      const lift = sheetKind === 'lpc' ? -size * 0.06 : -0.04;
      const view: ActorView = { mesh, texture: t, shadow, kind, sheet: sheetKind, size, lift };
      if (label) view.label = this.makeLabel(label, kind === 'mob');
      this.views.set(id, view);
    });

    this.world.add({ id: PLAYER, kind: 'player', pos: { ...map.spawn }, speed: 4.5 });
    if (import.meta.env.DEV) (window as unknown as { __tiquestTeleport?: (x: number, y: number) => void }).__tiquestTeleport = (x, y) => { const e = this.world.get(PLAYER); if (e) e.pos = { x, y }; };
    // Herói com aparência LPC: a folha é montada no navegador e desenhada quando fica pronta.
    const look = (appearance: Appearance | undefined, classId: string, label: string | undefined, id: string) => {
      const kind = id === PLAYER ? 'player' : 'npc';
      if (!appearance) {
        addView(id, kind, sheet(classId, () => makeCharacterSheet(CLASS_PALETTES[classId] ?? CLASS_PALETTES.default!)), 3, 4, 1.25 * CHAR_SCALE, label);
        return;
      }
      const target = document.createElement('canvas');
      target.width = LPC_W;
      target.height = LPC_H;
      addView(id, kind, target, LPC_COLS, LPC_ROWS, 2.1 * CHAR_SCALE, label, true);
      const paint = (a: Appearance) =>
        composeSheet(a)
          .then((ready) => {
            const g = target.getContext('2d')!;
            g.clearRect(0, 0, LPC_W, LPC_H);
            g.drawImage(ready, 0, 0);
            this.views.get(id)!.texture.needsUpdate = true;
          })
          .catch((err) => console.error('Falha ao montar o herói', err));
      void paint(appearance);
      // O herói troca de visual na hora ao equipar ou tirar uma peça no Ferreiro.
      if (id === PLAYER) this.disposers.push(gameBus.on('look', (a) => void paint(a)));
    };
    look(player.appearance, player.classId, undefined, PLAYER);

    for (const [i, npc] of npcs.entries()) {
      const spot = map.npcSpots[i];
      if (!spot) continue;
      const id = `npc:${npc.id}`;
      this.world.add({ id, kind: 'npc', pos: { ...spot }, speed: 2, wander: { home: spot, radius: 1, every: 2.6, timer: Math.random() * 2 } });
      look(npc.appearance, npc.classId, `${npc.name} · Nv ${npc.level}`, id);
    }

    const a = map.mobArea;
    for (let y = a.y; y < a.y + a.h; y++) for (let x = a.x; x < a.x + a.w; x++) if (this.world.isFree({ x, y })) this.mobFree.push({ x, y });
    mobs.forEach((mob, i) => this.spawnMob(mob, i));
    // Chamado pontuado no GRTI (webhook → Realtime) entra na ponte sem recarregar a vila.
    this.disposers.push(gameBus.on('mobs', (list) => this.syncMobs(list)));
  }

  private addView: ((id: string, kind: ActorView['kind'], source: HTMLCanvasElement | string, cols: number, rows: number, size: number, label?: string, lpc?: boolean) => void) | null = null;
  private mobFree: Pos[] = [];
  private sheets = new Map<string, HTMLCanvasElement>();
  private sheet = (k: string, make: () => HTMLCanvasElement) => this.sheets.get(k) ?? this.sheets.set(k, make()).get(k)!;

  private spawnMob(mob: WorldMob, i: number) {
    const free = this.mobFree;
    if (!this.addView || i >= free.length) return;
    const pos = free.find((p) => this.world.isFree(p)) ?? free[(i * 7) % free.length]!;
    const id = `mob:${mob.id}`;
    const diff = MOB_COLORS[mob.difficulty] ? mob.difficulty : 'MEDIUM';
    const asleep = mob.state === 'aberto';
    // Adormecido (chamado em andamento) não passeia; acordado (chamado fechado) ronda a Torre.
    this.world.add({ id, kind: 'mob', pos: { ...pos }, speed: 1.5, ...(asleep ? {} : { wander: { home: pos, radius: 2, every: 1.1, timer: Math.random() } }) });
    // Curto para não encavalar: acordado mostra o XP; adormecido mostra "zZ".
    const label = asleep ? `zZ ${mob.points ?? ''} pts` : `${diff === 'BOSS' ? 'CHEFE ' : ''}+${mob.xp ?? 0} XP`;
    if (mob.archetype && mob.archetype in ARCHETYPES) {
      // Criatura LPC do tipo do chamado, com a arma na mão, andando pela ponte nas 4 direções.
      const target = document.createElement('canvas');
      target.width = LPC_W;
      target.height = LPC_H;
      this.addView(id, 'mob', target, LPC_COLS, LPC_ROWS, (diff === 'BOSS' ? 2.9 : 2.3) * CHAR_SCALE, label, true);
      creatureWalkSheet(creatureOfEnemy({ kind: 'boss', archetype: ARCHETYPES[mob.archetype] }))
        .then((sheet) => {
          if (!sheet || !this.views.has(id)) return;
          target.getContext('2d')!.drawImage(sheet, 0, 0);
          this.views.get(id)!.texture.needsUpdate = true;
        })
        .catch(() => undefined);
    } else this.addView(id, 'mob', this.sheet(`mob_${diff}`, () => makeMobSheet(MOB_COLORS[diff]!)), 2, 1, 1.05 * CHAR_SCALE, label);
    const v = this.views.get(id)!;
    v.labelLift = (i % 3) * 0.45;
    if (asleep) {
      const mat = v.mesh.material as THREE.MeshStandardMaterial;
      mat.transparent = true;
      mat.opacity = 0.5;
      mat.emissive = new THREE.Color(0.15, 0.15, 0.25);
      if (v.label) (v.label.material as THREE.SpriteMaterial).color = new THREE.Color(0.75, 0.75, 0.75);
    } else if (v.label) (v.label.material as THREE.SpriteMaterial).color = new THREE.Color(1, 0.95, 0.6);
  }

  private removeMob(id: string) {
    const v = this.views.get(id);
    if (v) {
      this.scene.remove(v.mesh, v.shadow);
      if (v.label) this.scene.remove(v.label);
      v.mesh.geometry.dispose();
      (v.mesh.material as THREE.Material).dispose();
      this.clickables = this.clickables.filter((c) => c !== v.mesh);
      this.views.delete(id);
    }
    this.world.actors.delete(id);
  }

  /** Atualiza os monstros da ponte: some quem saiu, entra quem chegou e troca quem mudou de estado. */
  private syncMobs(list: WorldMob[]) {
    const key = (m: WorldMob) => `${m.state}|${m.points}|${m.difficulty}`;
    const before = new Map(this.data.mobs.map((m) => [m.id, key(m)]));
    const next = new Set(list.map((m) => m.id));
    for (const m of this.data.mobs) if (!next.has(m.id) || before.get(m.id) !== key(list.find((x) => x.id === m.id)!)) this.removeMob(`mob:${m.id}`);
    list.forEach((m, i) => { if (!this.views.has(`mob:${m.id}`)) this.spawnMob(m, i); });
    this.data = { ...this.data, mobs: list };
  }

  private makeLabel(text: string, big = false): THREE.Sprite {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 96;
    const ctx = c.getContext('2d')!;
    // Fonte do jogo (Jersey 15) em múltiplos da grade de pixels dela: 36px → 3×, 48px → 4×
    const font = `${big ? 48 : 36}px "Jersey 15", system-ui, sans-serif`;
    const paint = () => {
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.font = font;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 10;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(20,12,6,.9)';
      ctx.strokeText(text, 256, 48);
      ctx.fillStyle = '#f6e3a1';
      ctx.fillText(text, 256, 48);
    };
    paint();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    // A fonte pode chegar depois do primeiro desenho: redesenha quando carregar
    document.fonts?.load(font).then(() => { paint(); t.needsUpdate = true; }).catch(() => undefined);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, depthTest: !big }));
    if (big) sp.scale.set(3.6, 0.68, 1);
    else sp.scale.set(2.6, 0.49, 1);
    sp.renderOrder = 10;
    this.scene.add(sp);
    return sp;
  }

  private syncActors(time: number) {
    for (const [id, v] of this.views) {
      const a = this.world.get(id)!;
      const p = this.world.renderPos(id);
      const x = p.x + 0.5;
      const z = p.y + 0.5;
      const size = v.size;
      const bob = v.sheet === 'mob' ? Math.abs(Math.sin(time * 3 + x)) * 0.06 : 0;
      v.mesh.position.set(x, size / 2 + v.lift + bob, z);
      v.shadow.position.set(x, 0.02, z + 0.05);
      // Entre uma casa e a próxima o passo chega a 1 por um instante: com folga de 0,1 s o pé não pisca no meio
      // de uma caminhada contínua
      if (a.progress < 1) this.movedAt.set(id, time);
      const moving = time - (this.movedAt.get(id) ?? -9) < 0.1;
      // Passos do herói na vila
      if (id === PLAYER && moving) {
        this.stepT -= this.frameDt;
        if (this.stepT <= 0) {
          sound.play('step', { vol: 0.22 });
          this.stepT = 0.34;
        }
      }
      if (v.sheet === 'mob') {
        v.texture.offset.set(Math.floor(time * 2.2 + x) % 2 / 2, 0);
      } else if (v.sheet === 'lpc') {
        // Andar: 8 quadros (1-8) ao longo do passo; parado: quadro 0. Feitiço: linhas 4-7, 7 quadros.
        let row = LPC_ROW[a.facing];
        let col = 0;
        if (id === PLAYER && time < this.castUntil) {
          row += 4;
          col = Math.min(6, Math.floor((1 - (this.castUntil - time) / CAST_TIME) * 7));
        } else if (moving) col = 1 + (Math.floor((this.walkPhase.get(id) ?? 0) * 8) % 8);
        v.texture.offset.set(col / LPC_COLS, 1 - (row + 1) / LPC_ROWS);
      } else {
        const col = moving ? WALK_CYCLE[Math.floor(a.progress * 4) % 4]! : 1;
        v.texture.offset.set(col / 3, 1 - (ROW[a.facing] + 1) / 4);
      }
      if (moving) this.walkPhase.set(id, ((this.walkPhase.get(id) ?? 0) + this.frameDt * a.speed / 2) % 1);
      v.label?.position.set(x, size * (v.sheet === 'lpc' ? 0.86 : 1) + 0.3 + (v.labelLift ?? 0), z);
    }
  }

  /* ───────────────────────── entrada e interação ───────────────────────── */

  private bindInput() {
    const typing = (e: KeyboardEvent) => (e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]');
    const down = (e: KeyboardEvent) => {
      if (!this.inputEnabled || typing(e)) return;
      const dir = KEYS[e.code];
      if (dir) {
        e.preventDefault();
        if (!this.held.includes(dir)) this.held.push(dir);
        if (!e.repeat) this.tapped = dir;
        this.world.cancelPath(PLAYER);
        return;
      }
      if (e.code === 'KeyE' || e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        this.emitInteract(this.world.facingPos(PLAYER));
      }
    };
    const up = (e: KeyboardEvent) => {
      const dir = KEYS[e.code];
      if (dir) this.held = this.held.filter((d) => d !== dir);
    };
    const blur = () => { this.held = []; };
    // Andar só pelo teclado (WASD/setas) ou pelo direcional da tela de toque: sem andar por clique.
    const pad = gameBus.on('pad', ({ dir, down }) => {
      if (!this.inputEnabled) return;
      if (down) {
        if (!this.held.includes(dir)) this.held.push(dir);
        this.tapped = dir;
        this.world.cancelPath(PLAYER);
      } else this.held = this.held.filter((d) => d !== dir);
    });
    const padInteract = gameBus.on('padInteract', () => {
      if (this.inputEnabled) this.emitInteract(this.world.facingPos(PLAYER));
    });
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    this.disposers.push(() => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
      pad();
      padInteract();
    });
  }

  private toInteract(t: Target | null): InteractTarget | null {
    if (!t) return null;
    if (t.kind === 'place') return { kind: 'place', id: t.id as never };
    return { kind: t.kind, id: t.id.slice(t.kind.length + 1) };
  }

  private emitInteract(pos: Pos) {
    const t = this.toInteract(this.world.targetAt(pos));
    if (!t) return;
    // Pequeno gesto de feitiço antes de abrir a janela.
    this.castUntil = performance.now() / 1000 + CAST_TIME;
    window.setTimeout(() => gameBus.emit('interact', t), CAST_TIME * 600);
  }

  private hintFor(t: InteractTarget | null): string | null {
    if (!t) return null;
    if (t.kind === 'place') return this.data.map.places.find((p) => p.id === t.id)?.action ?? null;
    if (t.kind === 'npc') return `Falar com ${this.data.npcs.find((n) => n.id === t.id)?.name ?? 'colega'}`;
    const m = this.data.mobs.find((x) => x.id === t.id);
    if (!m) return 'Monstro';
    return m.state === 'aberto' ? `Chamado em andamento: ${m.title}` : `Derrotar chamado: ${m.title} (+${m.xp ?? 0} XP)`;
  }

  private updateHint() {
    const hint = this.hintFor(this.toInteract(this.world.targetAt(this.world.facingPos(PLAYER))));
    if (hint !== this.lastHint) {
      this.lastHint = hint;
      gameBus.emit('hint', hint);
    }
  }

  /* ───────────────────────── laço principal ───────────────────────── */

  private resize() {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private loop = (now: number) => {
    this.raf = requestAnimationFrame(this.loop);
    if (document.hidden || this.hiddenByOverlay) {
      this.last = now;
      return;
    }
    const frame = (now - this.last) / 1000;
    const dt = Math.min(0.25, frame);
    this.last = now;
    const time = now / 1000;
    this.adaptQuality(frame);

    // Lógica em passos fixos: a velocidade do herói não depende dos quadros por segundo.
    const steps = Math.max(1, Math.ceil(dt / (1 / 60)));
    for (let i = 0; i < steps; i++) {
      const dir = this.held[this.held.length - 1] ?? this.tapped;
      if (this.inputEnabled && dir && !this.world.isMoving(PLAYER)) {
        this.world.tryStep(PLAYER, dir);
        this.tapped = null;
      }
      this.world.update(dt / steps);
    }
    this.hintTimer -= dt;
    if (this.hintTimer <= 0) {
      this.hintTimer = 0.25;
      this.updateHint();
    }
    this.frameDt = dt;
    this.fadeOccluders(dt);
    this.dayCheckT -= dt;
    if (this.dayCheckT <= 0) {
      this.dayCheckT = 5;
      this.applyDaylight(daylightAt(nowHours()));
    }
    this.syncActors(time);
    for (const f of [...this.animated]) f(time, dt);

    // Câmera: segue o herói com suavidade, em ângulo de diorama.
    const p = this.world.renderPos(PLAYER);
    const { width, height } = this.data.map;
    // Perto da borda sul a câmera para antes: a fileira de árvores da frente não cobre o herói
    const goal = new THREE.Vector3(THREE.MathUtils.clamp(p.x + 0.5, 6, width - 6), 0, THREE.MathUtils.clamp(p.y + 0.5, 4, height - 6));
    this.camTarget.lerp(goal, 1 - Math.pow(0.0015, dt));
    const dist = this.camera.aspect < 1 ? 26 : 20;
    this.camera.position.set(this.camTarget.x, this.camTarget.y + Math.sin(PITCH) * dist, this.camTarget.z + Math.cos(PITCH) * dist);
    this.camera.lookAt(this.camTarget.x, 0.6, this.camTarget.z);

    this.composer.render(dt);
  };

  /** Efeito visual de um poder: gesto de feitiço, anel de runas, faíscas subindo e clarão. */
  private castPower(color: string) {
    const now = performance.now() / 1000;
    this.castUntil = now + CAST_TIME;
    const p = this.world.renderPos(PLAYER);
    const x = p.x + 0.5;
    const z = p.y + 0.5;
    const c = new THREE.Color(color).multiplyScalar(2.4);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.5, 40), new THREE.MeshBasicMaterial({ color: c, transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, 0.05, z);
    const n = 70;
    const pos = new Float32Array(n * 3);
    const vel: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      pos.set([x + Math.cos(a) * 0.3, 0.3 + Math.random() * 0.6, z + Math.sin(a) * 0.3], i * 3);
      vel.push(Math.cos(a) * (0.6 + Math.random()), 1.2 + Math.random() * 1.8, Math.sin(a) * (0.6 + Math.random()));
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const sparks = new THREE.Points(geo, new THREE.PointsMaterial({ color: c, size: 0.16, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    const light = new THREE.PointLight(color, 14, 7, 1.6);
    light.position.set(x, 1.4, z);
    this.scene.add(ring, sparks, light);
    const start = now;
    const fx = (time: number, dt: number) => {
      const t = (time - start) / 1.2;
      if (t >= 1) {
        this.scene.remove(ring, sparks, light);
        ring.geometry.dispose();
        (ring.material as THREE.Material).dispose();
        geo.dispose();
        (sparks.material as THREE.Material).dispose();
        this.animated.splice(this.animated.indexOf(fx), 1);
        return;
      }
      ring.scale.setScalar(1 + t * 4);
      (ring.material as THREE.MeshBasicMaterial).opacity = 1 - t;
      for (let i = 0; i < n; i++) {
        pos[i * 3] = pos[i * 3]! + vel[i * 3]! * dt;
        pos[i * 3 + 1] = pos[i * 3 + 1]! + vel[i * 3 + 1]! * dt;
        pos[i * 3 + 2] = pos[i * 3 + 2]! + vel[i * 3 + 2]! * dt;
      }
      geo.attributes.position!.needsUpdate = true;
      (sparks.material as THREE.PointsMaterial).opacity = 1 - t;
      light.intensity = 14 * (1 - t);
    };
    this.animated.push(fx);
  }

  /** Começa em qualidade alta; se ficar lento de verdade, desliga sombras e reduz a resolução. */
  private adaptQuality(frame: number) {
    if (this.qualityLocked || this.lowPower || frame <= 0) return;
    this.fpsSamples.push(frame);
    if (this.fpsSamples.length < 90) return;
    const avg = this.fpsSamples.reduce((a, b) => a + b, 0) / this.fpsSamples.length;
    this.fpsSamples = [];
    if (avg > 1 / 28) {
      this.lowPower = true;
      this.renderer.setPixelRatio(1);
      this.renderer.shadowMap.enabled = false;
      this.moon.castShadow = false;
      if (this.tiltShift) this.tiltShift.blendMode.opacity.value = 0;
      this.resize();
    } else {
      this.qualityLocked = true; // máquina aguenta: para de medir
    }
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.disposers.forEach((f) => f());
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mat of mats) {
        for (const v of Object.values(mat)) if (v instanceof THREE.Texture) {
          if (v instanceof THREE.CanvasTexture) canvasTextures.delete(v);
          v.dispose();
        }
        mat.dispose();
      }
    });
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

/**
 * Qualidade inicial. `?qualidade=alta` ou `?qualidade=leve` na URL forçam um modo;
 * sem isso, celulares começam leves e o resto começa alto e se adapta.
 */
export function qualityPreference(): { lowPower: boolean; lockQuality: boolean } {
  const q = new URLSearchParams(window.location.search).get('qualidade');
  if (q === 'alta') return { lowPower: false, lockQuality: true };
  if (q === 'leve') return { lowPower: true, lockQuality: true };
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  return { lowPower: coarse, lockQuality: false };
}

export const TILE_PX = TS;

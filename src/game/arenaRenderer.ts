/**
 * Desenha a arena (Canvas 2D, visão de cima em pixel art). Só lê o estado do motor (domain/arena.ts).
 */
import { PICKUP_LIFE, RULES, nearestEnemy, type ArenaEvent, type ArenaScene, type ArenaState, type EnemyState, type Projectile } from '../domain/arena';
import { CLASSES } from '../domain/classes';
import type { Appearance } from '../domain/appearance';
import { ITEMS, lootInfo, type ItemId } from '../domain/items';
import { LPC_ANIM, LPC_DIR_ROW, LPC_FRAME, composeSheet, type LpcAnim } from './lpcComposer';
import { makeMonsterSheet, MONSTER_FRAME } from './monsterArt';
import { makeMobSheet } from './pixelArt';
import { shieldOf } from './weaponArt';
import { bonkSheet, bubbleSheet, crackSheet, flareSheet, glyphSheet, leafSheet, puffSheet, slashSheet, splashSheet, sparkSheet, thrustSheet, weaponFrames, type Sheet } from './combatSprites';
import { coinArt, flaskName, itemImage } from './itemArt';
import { ATTACK_MOTION, STAFF_CAST, heldPose, seqIndex, type AttackMotion, type HeldPose } from './weaponMotion';
import { CLASS_STYLE, MONSTER_STYLE, WEAPON_STYLE, bodyOffset, breathAt, deathFall, easePhase, fadeBlink, hitShove, hurtAlpha } from './animStyle';
import { handAt, hasLpcWeapon, loadWeapon, type WeaponSheets } from './lpcWeapons';
import { CREATURE_IDS, creatureOfEnemy, creatureOfSummon, loadCreature, type Creature, type CreatureId } from './lpcMonsters';
import type { WeaponId } from '../domain/types';
import type { Rarity } from '../domain/weapons';
import { SpellFx, type View } from './spellFx';
import { FLOOR_OF, FLOOR_TILE, piece, sceneReady, sceneryReady, TORCH_FRAMES, type ScenePiece } from './arenaScenery';

export type Camera = { scale: number; ox: number; oy: number };

/** Sprite de efeito no mundo: posição e largura em casas, tempo no relógio do jogo (congela na pausa de impacto). */
type FxSprite = { sheet: Sheet; x: number; y: number; angle: number; flip?: boolean; start: number; dur: number; w: number; ground?: boolean };

/** Acompanhamento de uma criatura entre quadros (para animar e para a queda ao morrer). */
type Track = { x: number; y: number; moving: boolean; movedAt: number; dist: number; state: string; since: number; cd: number; atk: number; creature: CreatureId; size: number; seen: number;
  /** Arquétipo do monstro: dá o peso do tombo quando ele morre (animStyle.deathFall). */
  follow?: number };

/** Tempo da animação de beber poção (s). */
const DRINK_TIME = 0.55;


/**
 * Quantas casas de largura a câmera mostra no mapa grande (caça, raid e Campo dos Chamados), onde ela segue o
 * herói em vez de caber a arena inteira. Era 19 — quase o tamanho da Arena da Torre, só que num mapa de 34 por
 * 22, então a luta acontecia num buraco de fechadura e o chefe aparecia já em cima. Em 24 dá para ver quase
 * toda a altura do mapa e de onde vem cada um.
 */
const VIEW_CAMPO = 24;
/**
 * Celular em pé: afastou junto (era 9,5), mas fica bem mais perto que no monitor — a tela é estreita e em
 * 24 casas o herói viraria um ponto.
 */
const VIEW_PORTRAIT = 11;

export class ArenaRenderer {
  private g: CanvasRenderingContext2D | null;
  private floor: HTMLCanvasElement | null = null;
  private heroSheet: HTMLCanvasElement | null = null;
  private mobSheets = new Map<string, HTMLCanvasElement>();
  private mapW = 18;
  private mapH = 11;
  private theme: ArenaScene = 'arena';
  /** false = o chão na tela é o desenhado por código, porque a textura ainda não tinha carregado. */
  private floorArt = false;
  private w = 0;
  private h = 0;
  private dpr = 1;
  cam: Camera = { scale: 40, ox: 0, oy: 0 };
  /** Sprites dos poderes, zonas, escudos e golpes dos chefes (spellFx.ts). */
  private spells = new SpellFx();

  /** Duelo (T150): o outro lutador tem o próprio desenhista (roupa, arma, efeitos), na mesma tela e câmera. */
  private rival: ArenaRenderer | null = null;
  /** Quando o herói caiu no duelo (ms), para o tombo. */
  private fellAt = 0;

  /** `main` = false: desenhista do rival, que não é dono do tamanho da tela. */
  constructor(private canvas: HTMLCanvasElement, private appearance: Appearance, main = true) {
    this.g = canvas.getContext?.('2d') ?? null;
    composeSheet(appearance).then((s) => (this.heroSheet = s)).catch(() => undefined);
    for (const id of CREATURE_IDS) this.creature(id);
    itemImage('pocao_vida'); // começa a carregar poções e frascos (primeiro arremesso já com o desenho certo)
    if (main) this.resize();
  }

  /** Duelo: quem está do outro lado. */
  setRival(appearance: Appearance) {
    this.rival = new ArenaRenderer(this.canvas, appearance, false);
  }

  /** Duelo: golpe ou poder do rival (`foe` = o lado dele), com os mesmos sprites do herói. */
  rivalEvent(e: ArenaEvent, foe: ArenaState) {
    const r = this.rival;
    if (!r) return;
    r.spellEvent(e, foe);
    if (e.t === 'attack') r.attackFx(e, foe.t);
    if (e.t === 'explode' && (e.kind === 'frasco' || e.kind === 'frasco_volatil')) r.splashFx(e.x, e.y, e.r, e.color, foe.t);
  }

  /** Área do rival no chão: disco vermelho por baixo do efeito, para saber de quem é sem ler a cor do poder. */
  private danger(x: number, y: number, r: number, k = 1) {
    const g = this.g!;
    const p = this.toScreen(x, y);
    g.save();
    g.beginPath();
    g.arc(p.x, p.y, r * this.cam.scale, 0, Math.PI * 2);
    g.fillStyle = `rgba(255,59,59,${0.16 * k})`;
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = `rgba(255,90,90,${0.75 * k})`;
    g.stroke();
    g.restore();
  }

  /** O rival de pé: anel vermelho no chão, o herói dele e a plaquinha com nome e vida. */
  private rivalHero(r: ArenaRenderer, foe: ArenaState, now: number) {
    const g = this.g!;
    const sc = this.cam.scale;
    const h = foe.hero;
    const p = this.toScreen(h.x, h.y);
    if (h.hp > 0) {
      this.aura(p.x, p.y - sc * 0.7, sc * 1.1, '#b066ff', now);
      g.strokeStyle = 'rgba(255,90,90,.9)';
      g.fillStyle = 'rgba(255,59,59,.2)';
      g.lineWidth = Math.max(2, sc * 0.05);
      g.beginPath();
      g.ellipse(p.x, p.y, sc * 0.5, sc * 0.22, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    r.hero(foe, now);
    if (h.hp <= 0) return;
    const bw = sc * 1.3;
    const top = p.y - sc * 1.85;
    g.fillStyle = 'rgba(0,0,0,.65)';
    g.fillRect(p.x - bw / 2 - 1, top - 1, bw + 2, 7);
    g.fillStyle = '#ff5a4d';
    g.fillRect(p.x - bw / 2, top, bw * Math.max(0, h.hp / h.maxHp), 5);
    if (h.shield > 0 && h.shieldUntil > foe.t) {
      g.fillStyle = '#9cc9ff';
      g.fillRect(p.x - bw / 2, top - 3, bw * Math.min(1, h.shield / Math.max(1, h.shieldMax)), 2);
    }
  }

  /** O herói no chão no fim da rodada: a queda do LPC, que acaba deitada. */
  private fallen(h: ArenaState['hero'], now: number) {
    if (!this.fellAt) this.fellAt = now;
    if (!this.heroSheet) return;
    const size = this.cam.scale * 2;
    const p = this.toScreen(h.x, h.y);
    const col = Math.min(5, Math.floor((now - this.fellAt) / 130));
    this.g!.drawImage(this.heroSheet, col * LPC_FRAME, LPC_ANIM.hurt.row * LPC_FRAME, LPC_FRAME, LPC_FRAME, p.x - size / 2, p.y - size * 0.86, size, size);
  }

  /** Trocou o equipamento no meio da luta (Inventário na pausa): monta a folha nova e troca quando ficar pronta. */
  setAppearance(appearance: Appearance) {
    if (JSON.stringify(appearance) === JSON.stringify(this.appearance)) return;
    this.appearance = appearance;
    composeSheet(appearance).then((s) => { if (this.appearance === appearance) this.heroSheet = s; }).catch(() => undefined);
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.max(1, Math.round(r.width * this.dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * this.dpr));
    this.floor = null;
  }

  /**
   * Faixas da tela cobertas pelos painéis (px): em cima a ficha do herói e o placar, embaixo a barra de poderes.
   * Com a câmera seguindo o herói, ela anda além da borda do mapa por essa altura, para o herói nunca ficar
   * escondido atrás de um painel quando encosta no muro de cima ou na borda de baixo.
   */
  hudInset = { top: 0, bottom: 0 };

  /** Celular em pé: câmera segue o herói com zoom; senão a arena inteira cabe na tela. */
  private updateCamera(s: ArenaState) {
    const portrait = this.h > this.w * 1.1;
    const big = s.w > 20;
    // Arena da Torre: cabe inteira na tela. Celular e mapa de caça: a câmera segue o herói.
    const viewW = portrait ? VIEW_PORTRAIT : big ? VIEW_CAMPO : s.w + 1.8;
    // Sobra em volta do chão para a muralha caber inteira: 0,9 tile de cada lado, 1,7 acima e 0,7 abaixo.
    const viewH = portrait ? (this.h / this.w) * viewW : big ? (this.h / this.w) * viewW : s.h + 2.4;
    const scale = Math.min(this.w / viewW, this.h / viewH);
    let cx = s.w / 2;
    let cy = s.h / 2;
    const follow = portrait || big;
    if (follow) {
      const halfW = this.w / scale / 2;
      const halfH = this.h / scale / 2;
      cx = Math.max(halfW - 0.3, Math.min(s.w - halfW + 0.3, s.hero.x));
      const padTop = 1.7 + this.hudInset.top / scale;
      const padBottom = 0.6 + this.hudInset.bottom / scale;
      cy = Math.max(halfH - padTop, Math.min(s.h - halfH + padBottom, s.hero.y));
      if (halfW * 2 > s.w + 0.6) cx = s.w / 2;
      if (halfH * 2 > s.h + padTop + padBottom) cy = (s.h + padBottom - padTop) / 2;
    }
    if (Math.abs(scale - this.cam.scale) > 0.01) this.floor = null;
    this.cam = { scale, ox: this.w / 2 - cx * scale, oy: this.h / 2 - cy * scale + (follow ? 0 : scale * 0.5) };
  }

  private view(): View {
    return { g: this.g!, toScreen: (x, y) => this.toScreen(x, y), scale: this.cam.scale };
  }

  /** Evento do motor para os sprites de poderes, escudos e golpes de chefe. */
  spellEvent(e: ArenaEvent, s: ArenaState) {
    if (e.t === 'cast' && this.muzzle) this.muzzleFire = { ...this.muzzle, t: this.lastNow };
    this.spells.event(e, s);
  }

  toScreen(x: number, y: number) {
    return { x: this.cam.ox + x * this.cam.scale, y: this.cam.oy + y * this.cam.scale };
  }

  toWorld(px: number, py: number) {
    return { x: (px - this.cam.ox) / this.cam.scale, y: (py - this.cam.oy) / this.cam.scale };
  }

  /** Muralha de pedra em pixel art em volta do chão: cantos, muro, laterais, portão e dois estandartes. */
  private rampart(s: ArenaState, o: { x: number; y: number }, sc: number) {
    const g = this.g!;
    const H = sc * 1.45;
    const side = sc * 0.9;
    const bot = sc * 0.7;
    const top = o.y + sc * 0.3;
    const left = o.x - side;
    const right = o.x + s.w * sc + side;
    const floorBottom = o.y + s.h * sc;
    const muro = piece('muro');
    const canto = piece('muro_canto');
    const curto = piece('muro_curto');
    const cw = canto ? (H * canto.naturalWidth) / canto.naturalHeight : 0;
    /** Repete a peça dentro de um retângulo, cortando a última em vez de esticá-la. */
    const strip = (img: HTMLImageElement, x: number, y: number, w: number, h: number, pw: number, ph: number) => {
      if (w <= 0 || h <= 0) return;
      g.save();
      g.beginPath();
      g.rect(x, y, w, h);
      g.clip();
      for (let ty = y; ty < y + h; ty += ph) for (let tx = x; tx < x + w; tx += pw) g.drawImage(img, tx, ty, pw, ph);
      g.restore();
    };
    // Muro do fundo, entre os dois cantos
    if (muro) strip(muro, left + cw, top - H, right - cw - (left + cw), H, (H * muro.naturalWidth) / muro.naturalHeight, H);
    // Laterais: painel estreito repetido até o pé do chão
    if (curto) {
      const ch = (side * curto.naturalHeight) / curto.naturalWidth;
      strip(curto, left, o.y, side, floorBottom + bot - o.y, side, ch);
      strip(curto, o.x + s.w * sc, o.y, side, floorBottom + bot - o.y, side, ch);
    }
    // Frente: só a fiada de cima do muro aparece, o resto fica fora da tela
    if (muro) strip(muro, left, floorBottom, right - left, bot, (H * muro.naturalWidth) / muro.naturalHeight, H);
    if (canto) {
      g.drawImage(canto, left, top - H, cw, H);
      g.save();
      g.translate(right, top - H);
      g.scale(-1, 1);
      g.drawImage(canto, 0, 0, cw, H);
      g.restore();
    }
    const portao = piece('portao');
    if (portao) {
      const ph = sc * 1.6;
      const pw = (ph * portao.naturalWidth) / portao.naturalHeight;
      g.drawImage(portao, o.x + (s.w / 2) * sc - pw / 2, top - ph, pw, ph);
    }
    const flag = piece('estandarte');
    if (flag) {
      const fh = sc * 1.2;
      const fw = (fh * flag.naturalWidth) / flag.naturalHeight;
      for (const fx of [s.w * 0.26, s.w * 0.74])
        g.drawImage(flag, o.x + fx * sc - fw / 2, top - H + sc * 0.08, fw, fh);
    }
  }

  /**
   * Repete a textura do cenário no chão inteiro, **espelhando** as cópias vizinhas (a da direita de cabeça para
   * a esquerda, a de baixo de cabeça para cima). A textura veio desenhada como um quadro, não como um ladrilho
   * que fecha sozinho: repetida crua, a borda direita encosta na esquerda e aparece uma linha a cada 4 casas.
   * Espelhado, cada emenda encontra o próprio reflexo e some.
   *
   * Quando o cenário tem mais de uma variante de chão (T143), cada bloco sorteia a sua: a caça ganha trilha de
   * terra, pedras e grama seca no meio da grama, e o salão da raid deixa de ser o mesmo ladrilho azul do começo
   * ao fim. O sorteio é por posição e sempre dá o mesmo resultado, senão o chão mudava a cada redesenho.
   */
  private tileFloor(g: CanvasRenderingContext2D, texturas: HTMLImageElement[], W: number, H: number, sc: number) {
    const span = (FLOOR_TILE / 32) * sc; // a textura cobre 4 por 4 casas
    // Variante mais comum que as outras: a limpa é o fundo e as marcadas são a exceção, senão o chão inteiro
    // vira trilha e mancha e cansa tanto quanto o tapete de antes.
    const sorteio = [0, 0, 1, 0, 2, 0, 3, 0, 1, 0, 0, 2, 0, 3, 0, 1];
    for (let j = 0; j * span < H * sc; j++)
      for (let i = 0; i * span < W * sc; i++) {
        const h = Math.abs(Math.sin(i * 12.9898 + j * 78.233) * 43758.5453) % 1;
        const tex = texturas[sorteio[Math.floor(h * sorteio.length)]! % texturas.length] ?? texturas[0]!;
        g.save();
        g.translate(i * span + (i % 2 ? span : 0), j * span + (j % 2 ? span : 0));
        g.scale(i % 2 ? -1 : 1, j % 2 ? -1 : 1);
        g.drawImage(tex, 0, 0, span, span);
        g.restore();
      }
  }

  /**
   * Desenha os enfeites do cenário. Quem escolhe onde cada um fica é o motor (`placeScenery`, em
   * `domain/arena.ts`), porque eles **barram o passo**: posição inventada aqui seria desenho num lugar e
   * parede noutro. Eles entram no mesmo desenho do chão, então o herói passa por cima — por isso o motor só
   * os põe nas beiradas.
   */
  private drawProps(g: CanvasRenderingContext2D, s: ArenaState, sc: number) {
    for (const o of s.scenery) {
      const img = piece(o.kind as ScenePiece);
      if (!img) continue;
      const pw = img.naturalWidth / 32;
      const ph = img.naturalHeight / 32;
      // A base do desenho encosta no ponto: o que é alto (coluna, pilar) cresce para cima, como na tela.
      g.drawImage(img, (o.x - pw / 2) * sc, (o.y - ph) * sc, pw * sc, ph * sc);
    }
  }

  private buildFloor(s: ArenaState) {
    const sc = this.cam.scale;
    const W = this.mapW;
    const H = this.mapH;
    const c = document.createElement('canvas');
    c.width = Math.ceil(W * sc);
    c.height = Math.ceil(H * sc);
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    if (sceneReady(this.theme)) {
      this.tileFloor(g, FLOOR_OF[this.theme].map((n) => piece(n)!), W, H, sc);
      this.drawProps(g, s, sc);
      this.floor = c;
      this.floorArt = true;
      return;
    }
    // Enquanto a textura não chega: o chão antigo desenhado por código, para a arena não abrir vazia.
    const field = this.theme !== 'arena';
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const tones = field ? ['#3f6b35', '#3a6331', '#44723a'] : ['#4a4f45', '#454a40', '#50554a'];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        g.fillStyle = tones[Math.floor(rnd() * 3)]!;
        g.fillRect(x * sc, y * sc, sc, sc);
        if (rnd() < (field ? 0.35 : 0.18)) {
          g.fillStyle = field ? 'rgba(120,170,80,.55)' : 'rgba(86,140,60,.45)';
          g.fillRect(x * sc + rnd() * sc * 0.7, y * sc + rnd() * sc * 0.7, sc * 0.12, sc * 0.25);
        }
      }
    this.floor = c;
    this.floorArt = false;
  }

  private lastNow = 0;
  private heroDist = 0;
  private heroLast = { x: 0, y: 0 };

  /** Raid em grupo (T93): onde estão os aliados (posição vinda do servidor). */
  allies: { x: number; y: number; name: string; appearance?: Appearance; facing?: keyof typeof LPC_DIR_ROW; moving?: boolean; at?: number; weapon?: WeaponId; act?: { kind: 'attack' | 'cast'; at: number; dir: keyof typeof LPC_DIR_ROW } }[] = [];
  private allySheets = new Map<string, HTMLCanvasElement | null>();
  private allyWeapons = new Map<string, WeaponSheets | null>();

  /** Aliado da raid: anel no chão e o nome (sem desenho novo de personagem). */
  /** Aliado da raid: o herói dele (corpo e roupa da aparência pública), andando ou parado, com o nome em cima. */
  private ally(a: ArenaRenderer['allies'][number]) {
    const g = this.g;
    if (!g) return;
    const sc = this.cam.scale;
    const p = this.toScreen(a.x, a.y);
    const key = a.appearance ? JSON.stringify(a.appearance) : '';
    let sheet: HTMLCanvasElement | null = null;
    if (a.appearance) {
      if (!this.allySheets.has(key)) {
        this.allySheets.set(key, null);
        composeSheet(a.appearance).then((sh) => this.allySheets.set(key, sh)).catch(() => undefined);
      }
      sheet = this.allySheets.get(key) ?? null;
    }
    g.save();
    if (sheet) {
      this.shadow(a.x, a.y, 0.8);
      const size = sc * 2;
      const walking = !!a.moving && this.lastNow - (a.at ?? 0) < 350;
      // Golpe ou magia do aliado: o corpo faz o gesto da arma (ou ergue as mãos), com a arma na mão.
      const wid = a.weapon;
      const ACT = 0.42;
      const ap = a.act ? (this.lastNow - a.act.at) / 1000 / ACT : 2;
      let anim: LpcAnim = 'walk';
      let col = walking ? 1 + (Math.floor(this.lastNow / 110) % 8) : 0;
      const dirKey = ap < 1 && a.act ? a.act.dir : a.facing ?? 'down';
      if (ap < 1 && a.act && wid) {
        const caster = wid === 'cajado' || wid === 'cajado_nodoso' || wid === 'frascos';
        const m = a.act.kind === 'cast' && caster ? STAFF_CAST : ATTACK_MOTION[wid];
        anim = m.anim;
        col = m.seq[Math.min(m.seq.length - 1, Math.floor(ap * m.seq.length))]!;
      }
      const dirRow = LPC_DIR_ROW[dirKey];
      const row = LPC_ANIM[anim].row + dirRow;
      const left = p.x - size / 2;
      const top = p.y - size * 0.86;
      let weapon: WeaponSheets | null = null;
      if (wid && a.appearance && hasLpcWeapon(wid)) {
        const wk = `${wid}:${a.appearance.body}`;
        if (!this.allyWeapons.has(wk)) {
          this.allyWeapons.set(wk, null);
          loadWeapon(wid, 'comum', a.appearance.body).then((w) => this.allyWeapons.set(wk, w)).catch(() => undefined);
        }
        weapon = this.allyWeapons.get(wk) ?? null;
      }
      this.layer(weapon, anim, 'bg', col, dirRow, left, top, size);
      g.drawImage(sheet, col * LPC_FRAME, row * LPC_FRAME, LPC_FRAME, LPC_FRAME, left, top, size, size);
      this.layer(weapon, anim, 'fg', col, dirRow, left, top, size);
    } else {
      g.strokeStyle = 'rgba(138, 255, 193, 0.9)';
      g.fillStyle = 'rgba(138, 255, 193, 0.18)';
      g.lineWidth = Math.max(2, sc * 0.06);
      g.beginPath();
      g.ellipse(p.x, p.y, sc * 0.42, sc * 0.2, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    g.font = `${Math.round(sc * 0.32)}px "Jersey 15", sans-serif`;
    g.textAlign = 'center';
    g.fillStyle = '#000';
    g.fillText(a.name, p.x + 1, p.y - sc * (sheet ? 1.75 : 0.55) + 1);
    g.fillStyle = '#8affc1';
    g.fillText(a.name, p.x, p.y - sc * (sheet ? 1.75 : 0.55));
    g.restore();
  }

  /** `foe` = o lado do rival, no duelo. */
  render(s: ArenaState, now: number, foe: ArenaState | null = null) {
    this.lastNow = now;
    const g = this.g;
    if (!g) return;
    if (s.w !== this.mapW || s.h !== this.mapH || s.scene !== this.theme) {
      this.mapW = s.w;
      this.mapH = s.h;
      this.theme = s.scene;
      this.floor = null;
    }
    this.updateCamera(s);
    const rival = foe ? this.rival : null;
    if (rival) Object.assign(rival, { cam: this.cam, lastNow: now, w: this.w, h: this.h, dpr: this.dpr, mapW: this.mapW, mapH: this.mapH });
    if (!this.floor || (!this.floorArt && sceneReady(this.theme))) this.buildFloor(s);
    const sc = this.cam.scale;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.imageSmoothingEnabled = false;
    g.fillStyle = '#1a140f';
    g.fillRect(0, 0, this.w, this.h);

    // Muralha em volta (pixel art; enquanto as peças não chegam, a muralha antiga desenhada por código)
    const o = this.toScreen(0, 0);
    g.fillStyle = '#2d2620';
    g.fillRect(o.x - sc * 0.9, o.y - sc * 1.45, s.w * sc + sc * 1.8, s.h * sc + sc * 2.15);
    const art = sceneryReady();
    if (art) this.rampart(s, o, sc);
    else {
      g.fillStyle = '#3d342b';
      for (let x = -0.5; x < s.w + 0.5; x += 1) g.fillRect(o.x + x * sc, o.y - sc * 1.1, sc * 0.9, sc * 0.55);
      g.fillStyle = '#4a3f33';
      g.fillRect(o.x - sc * 0.5, o.y - sc * 0.55, s.w * sc + sc, sc * 0.55);
    }
    // Tochas: com a arte, ladeiam o portão; o brilho no chão é o mesmo dos dois jeitos
    const torches = art ? [1.5, s.w / 2 - 2.2, s.w / 2 + 2.2, s.w - 1.5] : [1.5, s.w / 2, s.w - 1.5];
    const flame = piece(TORCH_FRAMES[Math.floor(now / 110) % 4]!);
    for (const tx of torches) {
      const p = this.toScreen(tx, -0.6);
      const f = 0.75 + Math.sin(now / 90 + tx) * 0.15;
      const grd = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, sc * 2.2);
      grd.addColorStop(0, `rgba(255,170,70,${0.35 * f})`);
      grd.addColorStop(1, 'rgba(255,170,70,0)');
      g.fillStyle = grd;
      g.fillRect(p.x - sc * 2.2, p.y - sc * 2.2, sc * 4.4, sc * 4.4);
      if (art && flame) {
        // A chama cresce para cima: o quadro é encostado pela base, senão a tocha pula no lugar.
        const h = sc * 1.15;
        const w = (h * flame.naturalWidth) / flame.naturalHeight;
        g.drawImage(flame, this.toScreen(tx, 0).x - w / 2, o.y - sc * 0.05 - h, w, h);
      } else {
        g.fillStyle = '#ffb347';
        g.fillRect(p.x - sc * 0.08, p.y - sc * 0.22 * f, sc * 0.16, sc * 0.22 * f);
      }
    }
    if (this.floor) g.drawImage(this.floor, o.x, o.y);

    // Zonas e avisos no chão (armadilha, runas, névoa, chuva de flechas...; sem sprite: círculo)
    const view = this.view();
    for (const z of s.zones) if (!this.spells.zone(view, z, s)) this.zone(z.x, z.y, z.r, z.color, now, (s.t - z.start) / (z.until - z.start));
    for (const st of s.strikes) {
      const p = this.toScreen(st.x, st.y);
      const k = Math.max(0, Math.min(1, 1 - (st.at - s.t) / 0.35));
      g.strokeStyle = st.color;
      g.globalAlpha = 0.5 + k * 0.5;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(p.x, p.y, st.r * sc * (1.4 - k * 0.4), 0, Math.PI * 2);
      g.stroke();
      g.globalAlpha = 1;
    }
    if (rival && foe) {
      for (const z of foe.zones) {
        if (z.dps > 0 || z.slow) this.danger(z.x, z.y, z.r);
        if (!rival.spells.zone(rival.view(), z, foe)) rival.zone(z.x, z.y, z.r, z.color, now, (foe.t - z.start) / (z.until - z.start));
      }
      for (const st of foe.strikes) this.danger(st.x, st.y, st.r, Math.max(0.35, Math.min(1, 1 - (st.at - foe.t) / 0.5)));
    }
    for (const e of s.enemies) if (e.attack) this.telegraph(e);
    for (const sp of s.spawns) this.spawnMarker(sp.x, sp.y, 1 - Math.max(0, sp.at - s.t) / 0.8, now);

    // Coletáveis
    for (const p of s.pickups) {
      const q = this.toScreen(p.x, p.y);
      // Cai quicando e só então fica flutuando; some piscando cada vez mais rápido (animStyle.fadeBlink)
      const idade = s.t - p.born;
      const quica = idade < 0.45 ? Math.abs(Math.cos(idade * 11)) * (1 - idade / 0.45) * sc * 0.45 : 0;
      const bob = Math.sin(now / 200 + p.id) * sc * 0.06 + quica;
      const pxSize = (src: number, target: number) => this.pxSizeOf(src, target);
      const indo = fadeBlink((s.mode === 'hunt' ? PICKUP_LIFE.hunt : PICKUP_LIFE.arena) - idade, 3);
      if (indo <= 0.02) continue;
      g.globalAlpha = indo;
      if (p.kind === 'gold' && itemImage(coinArt(p.amount))) {
        // O ouro mostra quanto caiu: moeda solta, pilha de três ou monte. Antes era um quadrado amarelo
        // desenhado por código e no chão ninguém sabia que era moeda. Fica menor que a poção de propósito:
        // em 24 px tomava a tela, e moeda espalhada pelo chão não pode competir com o item que importa.
        const w = pxSize(16, sc * 0.62);
        g.drawImage(itemImage(coinArt(p.amount))!, Math.round(q.x - w / 2), Math.round(q.y - w * 0.7 + bob), w, w);
      } else if (p.kind === 'gold') {
        g.fillStyle = '#7a5a10';
        g.fillRect(q.x - sc * 0.15, q.y - sc * 0.12 + bob, sc * 0.3, sc * 0.3);
        g.fillStyle = '#ffd36b';
        g.fillRect(q.x - sc * 0.12, q.y - sc * 0.1 + bob, sc * 0.24, sc * 0.24);
        g.fillStyle = '#fff1b0';
        g.fillRect(q.x - sc * 0.06, q.y - sc * 0.06 + bob, sc * 0.07, sc * 0.07);
      } else if (itemImage(p.kind)) {
        // Poção caída do monstro: o mesmo frasco da Botica, balançando no chão.
        // O desenho é de 16 px: ampliado por 2,2× (ou qualquer número quebrado) uns pixels saem com o dobro da
        // largura dos outros e o frasco vira um borrão. Por isso a escala é travada em número inteiro, e o
        // canto cai em pixel cheio da tela.
        const w = pxSize(16, sc * 0.8);
        g.drawImage(itemImage(p.kind)!, Math.round(q.x - w / 2), Math.round(q.y - w * 0.75 + bob), w, w);
      } else {
        const c = lootInfo(p.kind).color;
        g.fillStyle = '#160d1c';
        g.fillRect(q.x - sc * 0.16, q.y - sc * 0.22 + bob, sc * 0.32, sc * 0.4);
        g.fillStyle = c;
        g.fillRect(q.x - sc * 0.13, q.y - sc * 0.08 + bob, sc * 0.26, sc * 0.24);
        g.fillStyle = '#cfe6ff';
        g.fillRect(q.x - sc * 0.06, q.y - sc * 0.2 + bob, sc * 0.12, sc * 0.12);
      }
      g.globalAlpha = 1;
    }

    this.drawFx(s.t, true);
    this.spells.drawGround(view, s);
    if (rival && foe) {
      rival.drawFx(foe.t, true);
      rival.spells.drawGround(rival.view(), foe);
      rival.updateCorpses(foe);
    }

    this.updateCorpses(s);
    // Personagens em ordem de profundidade
    type Drawable = { y: number; draw: () => void };
    const list: Drawable[] = [];
    for (const e of s.enemies) if (!e.rival) list.push({ y: e.y, draw: () => this.enemy(e, s, now) });
    if (rival && foe) {
      for (const m of foe.summons) list.push({ y: m.y, draw: () => { this.danger(m.x, m.y, 0.42, 0.8); rival.summon(m, foe, now); } });
      list.push({ y: foe.hero.y, draw: () => this.rivalHero(rival, foe, now) });
    }
    for (const k of this.corpses) list.push({ y: k.y - 0.2, draw: () => this.corpse(k, s.t) });
    for (const m of s.summons) list.push({ y: m.y, draw: () => this.summon(m, s, now) });
    list.push({ y: s.hero.y, draw: () => this.hero(s, now) });
    for (const a of this.allies) list.push({ y: a.y, draw: () => this.ally(a) });
    list.sort((a, b) => a.y - b.y);
    for (const d of list) d.draw();

    this.drawFx(s.t, false);
    this.spells.drawTop(view, s);
    for (const p of s.projectiles) this.projectile(p, now, s.hero.weapon.rarity);
    if (rival && foe) {
      rival.drawFx(foe.t, false);
      rival.spells.drawTop(rival.view(), foe);
      for (const p of foe.projectiles) {
        // Disparo do rival: mancha vermelha no chão, embaixo dele
        const q = this.toScreen(p.x, p.y + 0.32);
        g.fillStyle = 'rgba(255,59,59,.45)';
        g.beginPath();
        g.ellipse(q.x, q.y, sc * 0.3, sc * 0.13, 0, 0, Math.PI * 2);
        g.fill();
        rival.projectile(p, now, foe.hero.weapon.rarity);
      }
    }
    if (this.projLife.size > 200) for (const id of [...this.projLife.keys()]) if (!s.projectiles.some((p) => p.id === id)) this.projLife.delete(id);
    this.offscreenArrow(s, now);
  }

  /** Seta na borda quando o monstro principal está fora da tela (celular). */
  private offscreenArrow(s: ArenaState, now: number) {
    const boss =
      s.enemies.find((e) => e.kind === 'boss') ??
      s.enemies.filter((e) => e.questId).sort((a, b) => Math.hypot(a.x - s.hero.x, a.y - s.hero.y) - Math.hypot(b.x - s.hero.x, b.y - s.hero.y))[0];
    if (!boss) return;
    const p = this.toScreen(boss.x, boss.y - 0.8);
    const m = 28;
    if (p.x > m && p.x < this.w - m && p.y > m && p.y < this.h - m) return;
    const g = this.g!;
    const cx = Math.max(m, Math.min(this.w - m, p.x));
    const cy = Math.max(m + 90, Math.min(this.h - m - 120, p.y));
    const a = Math.atan2(p.y - cy, p.x - cx);
    g.save();
    g.translate(cx, cy);
    g.rotate(a);
    g.globalAlpha = 0.7 + Math.sin(now / 150) * 0.3;
    g.fillStyle = boss.kind === 'boss' ? '#ff4d4d' : '#ffd36b';
    g.beginPath();
    g.moveTo(14, 0);
    g.lineTo(-8, -10);
    g.lineTo(-8, 10);
    g.closePath();
    g.fill();
    g.restore();
  }

  private zone(x: number, y: number, r: number, color: string, now: number, t: number) {
    const g = this.g!;
    const p = this.toScreen(x, y);
    const rad = r * this.cam.scale;
    const fade = t > 0.85 ? (1 - t) / 0.15 : Math.min(1, t * 6);
    g.globalAlpha = 0.18 * fade;
    g.fillStyle = color;
    g.beginPath();
    g.arc(p.x, p.y, rad, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = 0.7 * fade;
    g.strokeStyle = color;
    g.lineWidth = 2;
    g.setLineDash([6, 6]);
    g.lineDashOffset = -now / 40;
    g.beginPath();
    g.arc(p.x, p.y, rad, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
    g.globalAlpha = 1;
  }

  private telegraph(e: EnemyState) {
    const g = this.g!;
    const a = e.attack!;
    const k = 1 - Math.max(0, e.stateT) / a.total;
    const sc = this.cam.scale;
    const crit = a.critical;
    const ranged = a.kind === 'ranged';
    const base = crit ? 'rgba(255,40,40,' : ranged ? 'rgba(255,220,120,' : 'rgba(255,110,60,';
    const stroke = crit ? '#ff3b3b' : ranged ? '#ffd27a' : '#ff9f6b';
    for (const sh of a.shapes) {
      g.save();
      // Caminho da forma inteira
      const path = (grow: number) => {
        g.beginPath();
        if (sh.shape === 'circle') {
          const p = this.toScreen(sh.x, sh.y);
          g.arc(p.x, p.y, sh.r * sc * grow, 0, Math.PI * 2);
        } else if (sh.shape === 'ring') {
          const p = this.toScreen(sh.x, sh.y);
          const r1 = sh.r0 + (sh.r1 - sh.r0) * grow;
          g.arc(p.x, p.y, r1 * sc, 0, Math.PI * 2);
          g.moveTo(p.x + sh.r0 * sc, p.y);
          g.arc(p.x, p.y, sh.r0 * sc, 0, Math.PI * 2, true);
        } else if (sh.shape === 'cone') {
          const p = this.toScreen(sh.x, sh.y);
          const ang = Math.atan2(sh.dir.y, sh.dir.x);
          const half = (sh.angle / 2) * (Math.PI / 180);
          g.moveTo(p.x, p.y);
          g.arc(p.x, p.y, sh.range * sc * grow, ang - half, ang + half);
          g.closePath();
        } else if (sh.shape === 'line') {
          const p = this.toScreen(sh.x, sh.y);
          g.translate(p.x, p.y);
          g.rotate(Math.atan2(sh.dir.y, sh.dir.x));
          g.rect(0, (-sh.width / 2) * sc, sh.length * sc * grow, sh.width * sc);
          g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        } else {
          const o = this.toScreen(0, 0);
          g.rect(o.x, o.y, this.mapW * sc, this.mapH * sc);
          for (const c of sh.safes) {
            const p = this.toScreen(c.x, c.y);
            g.moveTo(p.x + c.r * sc, p.y);
            g.arc(p.x, p.y, c.r * sc, 0, Math.PI * 2, true);
          }
        }
      };
      path(1);
      g.fillStyle = `${base}${sh.shape === 'safe' ? 0.12 : 0.14})`;
      g.fill('evenodd');
      g.lineWidth = crit ? 3 : 2;
      g.strokeStyle = stroke;
      g.stroke();
      if (sh.shape === 'safe') {
        // Áreas seguras pulsando em verde; o perigo escurece conforme o golpe se aproxima.
        g.fillStyle = `rgba(255,40,40,${0.1 + k * 0.3})`;
        path(1);
        g.fill('evenodd');
        for (const c of sh.safes) {
          const p = this.toScreen(c.x, c.y);
          g.strokeStyle = '#8affc1';
          g.lineWidth = 3;
          g.beginPath();
          g.arc(p.x, p.y, c.r * sc, 0, Math.PI * 2);
          g.stroke();
        }
      } else {
        path(Math.max(0.05, k));
        g.fillStyle = `${base}${ranged ? 0.25 : 0.42})`;
        g.fill('evenodd');
      }
      g.restore();
    }
  }

  private spawnMarker(x: number, y: number, k: number, now: number) {
    const g = this.g!;
    const p = this.toScreen(x, y);
    const r = this.cam.scale * 0.45;
    g.strokeStyle = '#b066ff';
    g.lineWidth = 2;
    g.globalAlpha = 0.5 + Math.sin(now / 60) * 0.3;
    g.beginPath();
    g.ellipse(p.x, p.y, r * (1.4 - k * 0.6), r * 0.5 * (1.4 - k * 0.6), 0, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = 'rgba(176,102,255,.25)';
    g.fill();
    g.globalAlpha = 1;
  }

  /**
   * Maior múltiplo INTEIRO do desenho que cabe no tamanho pedido (nunca menor que 1×).
   *
   * Pixel art só continua pixel art em escala inteira: em 2,2× o navegador dá 2 px de tela para uns pixels do
   * desenho e 3 px para outros, e a imagem fica irregular mesmo com a suavização desligada.
   */
  private pxSizeOf(src: number, target: number): number {
    return src * Math.max(1, Math.round(target / src));
  }

  private shadow(x: number, y: number, w: number) {
    const g = this.g!;
    const p = this.toScreen(x, y);
    g.fillStyle = 'rgba(0,0,0,.35)';
    g.beginPath();
    g.ellipse(p.x, p.y, w * this.cam.scale * 0.5, w * this.cam.scale * 0.18, 0, 0, Math.PI * 2);
    g.fill();
  }

  /* ───────────── herói, arma LPC e escudo (camadas no mesmo quadro do corpo) ───────────── */

  private weaponKey = '';
  private weaponSheets: WeaponSheets | null = null;
  private shieldSheets: WeaponSheets | null = null;

  /** Carrega as camadas LPC da arma (e do escudo) quando a arma ou a raridade mudam. */
  private ensureWeapon(id: WeaponId, rarity: Rarity) {
    const key = `${id}:${rarity}`;
    if (key === this.weaponKey) return;
    this.weaponKey = key;
    this.weaponSheets = null;
    this.shieldSheets = null;
    const body = this.appearance.body;
    if (hasLpcWeapon(id)) loadWeapon(id, rarity, body).then((w) => this.weaponKey === key && (this.weaponSheets = w)).catch(() => undefined);
    const sh = shieldOf(id);
    if (sh && hasLpcWeapon(sh)) loadWeapon(sh, rarity, body).then((w) => this.weaponKey === key && (this.shieldSheets = w)).catch(() => undefined);
  }

  /** Uma camada (bg ou fg) de arma/escudo no quadro `col` da animação, alinhada ao corpo de 64 px. */
  private layer(sheets: WeaponSheets | null, anim: LpcAnim, which: 'bg' | 'fg', col: number, dirRow: number, left: number, top: number, size: number, lift = 0) {
    const L = sheets?.[anim];
    const img = L?.[which];
    if (!L || !img) return;
    const k = size / LPC_FRAME;
    const off = ((L.fs - LPC_FRAME) / 2) * k;
    this.g!.drawImage(img, col * L.fs, dirRow * L.fs, L.fs, L.fs, left - off, top - off - lift, L.fs * k, L.fs * k);
  }

  /**
   * Desenha um quadro de 64 px do corpo com o tronco descido `breath` pixels (expirando): as pernas ficam paradas
   * e o tronco cobre a emenda, como o idle de 2 quadros do LPC.
   */
  private breathe(img: CanvasImageSource, sx: number, sy: number, left: number, top: number, size: number, breath: number) {
    const g = this.g!;
    if (!breath) {
      g.drawImage(img, sx, sy, LPC_FRAME, LPC_FRAME, left, top, size, size);
      return;
    }
    const k = size / LPC_FRAME;
    const cut = 44; // cintura no quadro LPC
    g.drawImage(img, sx, sy + cut, LPC_FRAME, LPC_FRAME - cut, left, top + cut * k, size, (LPC_FRAME - cut) * k);
    g.drawImage(img, sx, sy, LPC_FRAME, cut, left, top + breath * k, size, cut * k);
  }

  /** Pixels das camadas (para achar a ponta do cajado em cada quadro). */
  private pixels = new Map<HTMLImageElement, ImageData | null>();
  private tips = new Map<string, { x: number; y: number } | null>();

  /**
   * Ponta do cajado no quadro, em pixels do quadro de 64 do corpo: o pixel mais à frente na direção do olhar
   * (estocada) ou o mais alto (conjurar: a gema). null se não der para ler a imagem.
   */
  private staffTip(anim: LpcAnim, col: number, dirRow: number): { x: number; y: number } | null {
    const L = this.weaponSheets?.[anim];
    if (!L) return null;
    const key = `${this.weaponKey}|${anim}|${col}|${dirRow}`;
    if (this.tips.has(key)) return this.tips.get(key)!;
    const dir = [[0, -1], [-1, 0], [0, 1], [1, 0]][dirRow]!;
    let best: { x: number; y: number; v: number } | null = null;
    for (const img of [L.bg, L.fg]) {
      if (!img) continue;
      let data = this.pixels.get(img);
      if (data === undefined) {
        try {
          const c = document.createElement('canvas');
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          const cg = c.getContext('2d');
          cg?.drawImage(img, 0, 0);
          data = cg?.getImageData(0, 0, c.width, c.height) ?? null;
        } catch {
          data = null;
        }
        this.pixels.set(img, data);
      }
      if (!data) continue;
      for (let y = 0; y < L.fs; y++) {
        for (let x = 0; x < L.fs; x++) {
          const i = ((dirRow * L.fs + y) * data.width + col * L.fs + x) * 4 + 3;
          if (!data.data[i]) continue;
          const v = anim === 'spellcast' ? -y : (x - L.fs / 2) * dir[0]! + (y - L.fs / 2) * dir[1]!;
          if (!best || v > best.v) best = { x, y, v };
        }
      }
    }
    const off = (L.fs - LPC_FRAME) / 2;
    const tip = best ? { x: best.x - off, y: best.y - off } : null;
    this.tips.set(key, tip);
    return tip;
  }

  /**
   * Ponta da mão esticada no quadro do corpo (pose de disparo): o pixel mais à frente na direção do olhar;
   * de frente e de costas, o mais afastado do centro acima da cintura (o braço abre). Em pixels do quadro de 64.
   */
  private bodyTip(col: number, row: number, dirRow: number): { x: number; y: number } | null {
    const sheet = this.heroSheet;
    if (!sheet) return null;
    const key = `body|${col}|${row}`;
    if (this.tips.has(key)) return this.tips.get(key)!;
    let tip: { x: number; y: number } | null = null;
    try {
      const data = sheet.getContext('2d')?.getImageData(col * LPC_FRAME, row * LPC_FRAME, LPC_FRAME, LPC_FRAME);
      if (data) {
        let best = -Infinity;
        for (let y = 0; y < LPC_FRAME; y++) {
          for (let x = 0; x < LPC_FRAME; x++) {
            if (!data.data[(y * LPC_FRAME + x) * 4 + 3]) continue;
            // De lado: o mais à frente. De frente/costas: o mais afastado do centro acima da cintura (o chapéu fica no meio)
            const v = dirRow === 1 ? -x : dirRow === 3 ? x : y < 44 ? Math.abs(x - LPC_FRAME / 2) : -Infinity;
            if (v > best) {
              best = v;
              tip = { x, y };
            }
          }
        }
      }
    } catch {
      tip = null;
    }
    this.tips.set(key, tip);
    return tip;
  }

  /** De onde sai a magia do herói (ponta do cajado, livro), em casas; e quando foi o último disparo. */
  private muzzle: { x: number; y: number } | null = null;
  private muzzleFire: { x: number; y: number; t: number } | null = null;
  private projFrom = new Map<number, { dx: number; dy: number; t: number }>();

  private hero(s: ArenaState, now: number) {
    const g = this.g!;
    const h = s.hero;
    const sc = this.cam.scale;
    this.shadow(h.x, h.y, 0.8);
    if (s.mode === 'duel' && h.hp <= 0) return this.fallen(h, now);
    this.fellAt = 0;
    const size = sc * 2;
    const k = size / LPC_FRAME;
    const dir = h.dir;
    const dirRow = LPC_DIR_ROW[dir];
    const wid = h.weapon.id;
    this.ensureWeapon(wid, h.weapon.rarity);
    const p = (s.t - h.anim.start) / Math.max(0.01, h.anim.dur);
    const attacking = h.anim.name === 'attack' && p < 1;
    const casting = h.anim.name === 'cast' && p < 1;
    const wf = attacking && h.anim.hit !== undefined ? (h.anim.hit - h.anim.start) / Math.max(0.01, h.anim.dur) : 0.5;

    // Animação do corpo: a da arma (com o quadro de contato no impacto). Conjurar: cajados, livro e frascos
    // erguem as mãos; as outras armas golpeiam. O manto não tem estocada/disparo no LPC: usa o conjurar.
    const robe = this.appearance.outfit === 'robe';
    const hasRobePose = (a: LpcAnim) => a !== 'thrust' && a !== 'shoot' ? true : this.appearance.body === 'female';
    // Identidade do movimento: o ritmo e o peso vêm da arma; o gesto de conjurar e o fôlego, da classe (animStyle.ts)
    const style = WEAPON_STYLE[wid];
    const cls = CLASS_STYLE[h.classId];
    let motion: AttackMotion | null = null;
    let windup = style.windup;
    let follow = style.follow;
    if (attacking || casting) {
      const m = ATTACK_MOTION[wid];
      // Conjurar: cajados e frascos erguem os braços; o livro usa o mesmo gesto do ataque (livro numa mão, a outra dispara)
      const caster = wid === 'cajado' || wid === 'cajado_nodoso' || wid === 'frascos';
      motion = casting && caster ? cls.cast : m;
      // O manto ganhou estocada e disparo (tools/complete_robe.py); só falta o disparo do arco no corpo masculino de manto
      if (robe && !hasRobePose(motion.anim)) motion = cls.cast;
      // Conjurando um poder, quem dita o ritmo é a classe, não a arma na mão
      if (motion === cls.cast) {
        windup = cls.castWindup;
        follow = cls.castFollow;
      }
    }
    const anim: LpcAnim = motion ? motion.anim : 'walk';
    // Andar: o quadro segue a distância percorrida (o pé acompanha o chão); na esquiva, o ciclo corre
    const moved = Math.hypot(h.x - this.heroLast.x, h.y - this.heroLast.y);
    if (moved < 1) this.heroDist += moved;
    this.heroLast = { x: h.x, y: h.y };
    // O tempo do golpe é deformado pela curva da arma, sem tirar o contato do lugar (easePhase)
    const cw = attacking ? wf : 0.5;
    const ep = motion ? easePhase(p, cw, windup, follow) : p;
    const col = motion ? motion.seq[seqIndex(motion.seq.length, motion.contact, ep, cw)]! : h.moving || h.roll ? 1 + (Math.floor(this.heroDist / (h.roll ? 0.22 : style.stride)) % 8) : 0;
    // Parado e sem golpe: respira no compasso da classe
    // Pancada: cambaleia para trás, encolhe o tronco e leva um clarão (quanto mais forte, mais)
    const shove = h.anim.name === 'hurt' ? hitShove(p, h.anim.power ?? 0.3) : { back: 0, crouch: 0, flash: 0 };
    const breath = Math.max(shove.crouch, !motion && !h.moving && !h.roll ? breathAt(now, cls) : 0);
    const row = LPC_ANIM[anim].row + dirRow;

    // Peso do golpe: recua e ergue no preparo, avança no contato — ou toma o coice (besta, arco).
    const aim = Math.atan2(h.aim.y, h.aim.x);
    const off = motion ? bodyOffset(style, p, cw) : { fwd: 0, rise: 0, side: 0 };
    // Conjurar: o corpo se ergue no auge do gesto, cada classe a seu modo
    const castRise = motion === cls.cast ? cls.castRise * Math.sin(Math.max(0, Math.min(1, p)) * Math.PI) : 0;
    const base = this.toScreen(h.x, h.y);
    const left = base.x - size / 2 + (Math.cos(aim) * off.fwd - Math.sin(aim) * off.side) * size + (h.anim.kx ?? 0) * shove.back * size;
    const top = base.y - size * 0.86 + (Math.sin(aim) * off.fwd + Math.cos(aim) * off.side) * size * 0.6 - (off.rise + castRise) * size + (h.anim.ky ?? 0) * shove.back * size * 0.6;

    const hurt = h.invulnUntil > s.t;
    // Esquiva: rastro de silhuetas e andar acelerado
    if (h.roll && this.heroSheet) {
      const rt = (s.t - h.roll.start) / 0.3;
      // O rastro é o próprio herói alguns quadros atrás: o quadro vem da distância andada (como o corpo), não
      // do relógio, senão as silhuetas patinam em vez de repetir o passo que o herói acabou de dar.
      const ciclo = Math.floor(this.heroDist / 0.22);
      for (let i = 3; i >= 1; i--) {
        const back = i * 0.35 * this.cam.scale;
        g.globalAlpha = 0.12 * (4 - i) * (1 - rt * 0.5);
        g.drawImage(this.heroSheet, (1 + ((ciclo - i + 8) % 8)) * LPC_FRAME, (LPC_ANIM.walk.row + dirRow) * LPC_FRAME, LPC_FRAME, LPC_FRAME, left - h.roll.dir.x * back, top - h.roll.dir.y * back, size, size);
      }
      g.globalAlpha = 1;
    }

    const drinking = h.drink && s.t - h.drink.start < DRINK_TIME ? h.drink : null;
    const showWeapon = !drinking;
    const hand = handAt(this.appearance.body, anim, dirRow, col);
    const held = wid === 'livro' || wid === 'frascos' ? heldPose(wid, attacking || casting ? p : -1, wf, casting) : null;
    // Piscada do dano: rápida no susto, desacelerando até a invulnerabilidade acabar
    if (hurt) g.globalAlpha = hurtAlpha(h.invulnUntil - s.t, RULES.hurtInvuln);
    if (h.roll) g.globalAlpha = 0.85;
    // Brilho da raridade em volta da mão da arma
    if (showWeapon && h.weapon.rarity !== 'comum') this.aura(left + hand.x * k, top + hand.y * k - size * 0.1, size * 0.34, h.weapon.rarity === 'epica' ? '#c77dff' : '#5ab0ff', now);
    this.spells.heroBack(this.view(), s);
    // Conjurar com cajado: o LPC deixa o cajado parado ao lado do corpo enquanto os braços se erguem; aqui o
    // cajado levita junto com o gesto e a gema acende (a magia sai dela).
    const staff = wid === 'cajado' || wid === 'cajado_nodoso';
    const p01 = Math.max(0, Math.min(1, p));
    const lift = staff && anim === 'spellcast' && (attacking || casting) ? Math.sin(p01 * Math.PI) * size * 0.09 : 0;
    this.muzzle = null;
    if (staff && showWeapon) {
      const tip = this.staffTip(anim, col, dirRow);
      if (tip) {
        const tx = left + tip.x * k;
        const ty = top + tip.y * k - lift;
        this.muzzle = this.toWorld(tx, ty);
        const glow = attacking || casting ? Math.max(0, 1 - Math.abs(p01 - (attacking ? wf : 0.55)) / 0.35) : 0;
        if (glow > 0) this.aura(tx, ty, size * (0.12 + 0.16 * glow), wid === 'cajado_nodoso' ? '#56e08a' : CLASSES[h.classId].hex, now, glow);
      }
    }
    // Livro: a magia sai da mão esticada (ponta do braço no quadro do corpo)
    if (wid === 'livro' && (attacking || casting) && anim === 'shoot') {
      // De lado: a ponta da mão esticada; de frente/costas o braço some no corpo: sai do peito, para a frente
      const side = dirRow === 1 || dirRow === 3;
      const tip = side ? this.bodyTip(col, row, dirRow) : { x: 32, y: dirRow === 2 ? 40 : 30 };
      if (tip) {
        this.muzzle = this.toWorld(left + tip.x * k, top + tip.y * k);
        const glow = Math.max(0, 1 - Math.abs(p01 - (attacking ? wf : 0.55)) / 0.3);
        if (glow > 0) this.aura(left + tip.x * k, top + tip.y * k, size * (0.1 + 0.14 * glow), CLASSES[h.classId].hex, now, glow);
      }
    }
    // Livro flutuando (só se algum gesto ainda usar): de costas fica atrás do corpo
    const bookBehind = !!held?.float && dir === 'up';
    if (showWeapon) this.layer(this.weaponSheets, anim, 'bg', col, dirRow, left, top, size, lift - breath * k);
    if (showWeapon && held && (bookBehind || (hand.hidden && !held.float))) this.held(wid as 'livro' | 'frascos', held, hand, left, top, size, aim, now);
    if (this.heroSheet) {
      this.breathe(this.heroSheet, col * LPC_FRAME, row * LPC_FRAME, left, top, size, breath);
      // Clarão do impacto: o mesmo quadro somado por cima, clareando o corpo
      if (shove.flash > 0) {
        const op = g.globalCompositeOperation;
        const al = g.globalAlpha;
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = al * shove.flash * 0.7;
        this.breathe(this.heroSheet, col * LPC_FRAME, row * LPC_FRAME, left, top, size, breath);
        g.globalCompositeOperation = op;
        g.globalAlpha = al;
      }
    } else {
      g.fillStyle = CLASSES[h.classId].hex;
      g.fillRect(base.x - sc * 0.3, base.y - sc * 1.2, sc * 0.6, sc * 1.2);
    }
    this.layer(this.shieldSheets, anim, 'fg', col, dirRow, left, top, size, -breath * k);
    if (showWeapon) this.layer(this.weaponSheets, anim, 'fg', col, dirRow, left, top, size, lift - breath * k);
    if (showWeapon && held && !bookBehind && (held.float || !hand.hidden)) this.held(wid as 'livro' | 'frascos', held, hand, left, top, size, aim, now);
    g.globalAlpha = 1;
    if (drinking) this.potion(drinking.id, (s.t - drinking.start) / DRINK_TIME, hand, left, top, size, dir);

    // Escudo (cúpula, chamas, muralha ou placas), reforços, lentidão e atordoamento
    g.globalAlpha = 1;
    this.spells.heroFront(this.view(), s);
    if (h.stunUntil > s.t) this.stars(base.x, base.y - sc * 1.7, now);
    if (h.perfectUntil > s.t) {
      g.strokeStyle = `rgba(255,211,107,${0.6 + Math.sin(now / 70) * 0.3})`;
      g.lineWidth = 2;
      g.beginPath();
      g.ellipse(base.x, base.y, sc * 0.55, sc * 0.2, 0, 0, Math.PI * 2);
      g.stroke();
    }
  }

  /** Livro (na mão andando; flutuando à frente ao conjurar) e frasco (na mão), presos à mão real do quadro. */
  private held(id: 'livro' | 'frascos', pose: HeldPose, hand: { x: number; y: number }, left: number, top: number, size: number, aim: number, now: number) {
    if (pose.hidden) return;
    const g = this.g!;
    const rarity: Rarity = this.weaponKey.endsWith('epica') ? 'epica' : this.weaponKey.endsWith('rara') ? 'rara' : 'comum';
    // Frasco: o mesmo frasco de laboratório da loja, com a espuma subindo no preparo. Livro: desenho próprio.
    const img = id === 'frascos' ? itemImage(flaskName(rarity, pose.frame)) : null;
    const sheet = id === 'livro' ? weaponFrames('livro', rarity) : null;
    if (!img && !sheet) return;
    const k = size / LPC_FRAME;
    let x = left + hand.x * k;
    let y = top + hand.y * k;
    let w = size * (id === 'livro' ? 0.3 : 0.3) * pose.scale;
    if (pose.float) {
      // Livro aberto flutuando à frente do peito, entre as mãos erguidas
      // Livro aberto flutuando à frente do peito, entre as mãos erguidas (a magia sai das páginas)
      x = left + 32 * k + Math.cos(aim) * size * 0.24;
      y = top + 37 * k + Math.sin(aim) * size * 0.07 + Math.sin(now / 200) * size * 0.02 - pose.flash * size * 0.03;
      w = size * 0.4 * pose.scale;
      this.muzzle = this.toWorld(x, y);
      if (pose.flash > 0) this.aura(x, y, size * 0.45 * pose.flash, '#b066ff', now, 1);
    } else if (id === 'frascos') y -= w * 0.25;
    else if (id === 'livro') y += size * 0.06; // na mão junto ao peito, abaixo do rosto
    g.save();
    g.translate(x, y);
    g.rotate(pose.tilt);
    if (img) g.drawImage(img, -w / 2, -w / 2, w, w);
    else if (sheet) g.drawImage(sheet.c, Math.min(sheet.n - 1, pose.frame) * 32, 0, 32, 32, -w / 2, -w / 2, w, w);
    g.restore();
  }

  /** Brilho das armas raras (azul) e épicas (roxo); `strength` 1 = clarão de disparo. */
  private aura(x: number, y: number, r: number, color: string, now: number, strength = 0) {
    const g = this.g!;
    if (r <= 0) return;
    const k = strength ? 1 : 0.75 + Math.sin(now / 180) * 0.25;
    const grd = g.createRadialGradient(x, y, 0, x, y, r * k);
    grd.addColorStop(0, strength ? '#ffffffcc' : `${color}66`);
    grd.addColorStop(strength ? 0.35 : 0, `${color}${strength ? 'aa' : '66'}`);
    grd.addColorStop(1, `${color}00`);
    g.fillStyle = grd;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }

  /** Beber poção: o frasco sai da mão real, sobe até a boca e inclina. */
  private potion(id: ItemId, t: number, hand: { x: number; y: number }, left: number, top: number, size: number, dir: keyof typeof LPC_DIR_ROW) {
    const spr = itemImage(id);
    if (!spr) return;
    const g = this.g!;
    const k = size / LPC_FRAME;
    const mouth = { x: dir === 'left' ? 27 : dir === 'right' ? 37 : 32, y: dir === 'up' ? 22 : 27 };
    const rise = Math.min(1, t / 0.35);
    const x = left + (hand.x + (mouth.x - hand.x) * rise) * k;
    const y = top + (hand.y + (mouth.y - hand.y) * rise) * k;
    const tilt = t < 0.35 ? 0 : Math.min(1, (t - 0.35) / 0.25) * (dir === 'left' ? -1 : 1) * 1.9;
    const ps = size * 0.24;
    g.save();
    g.translate(x, y);
    g.rotate(tilt);
    if (dir === 'up') g.globalAlpha = 0.6;
    g.drawImage(spr, -ps / 2, -ps / 2, ps, ps);
    g.restore();
  }

  /* ───────────── sprites de efeito no mundo (rastros, impactos, poeira) ───────────── */

  private fx: FxSprite[] = [];

  private addFx(f: Omit<FxSprite, 'sheet'> & { sheet: Sheet | null }) {
    if (!f.sheet) return;
    this.fx.push(f as FxSprite);
    if (this.fx.length > 60) this.fx.shift();
  }

  /** Efeito do golpe ou disparo no instante do contato, próprio de cada arma. */
  attackFx(e: Extract<ArenaEvent, { t: 'attack' }>, t: number) {
    const a = Math.atan2(e.dir.y, e.dir.x);
    const fin = e.step === 3;
    const flip = e.step === 2;
    const hand = { x: e.x + e.dir.x * 0.35, y: e.y + e.dir.y * 0.35 - 0.55 };
    const at = (d: number, lift = 0.55) => ({ x: e.x + e.dir.x * d, y: e.y + e.dir.y * d - lift });
    const tip = at(e.reach * 0.75);
    // Magia: sai da ponta/gema do cajado ou das páginas do livro (posição real do último quadro desenhado)
    const mz = this.muzzle;
    if (mz && (e.weapon === 'livro' || e.weapon === 'cajado' || e.weapon === 'cajado_nodoso')) this.muzzleFire = { ...mz, t: this.lastNow };
    const spot = mz ?? { x: hand.x + e.dir.x * 0.5, y: hand.y + e.dir.y * 0.5 - 0.3 };
    switch (e.weapon) {
      case 'espada_escudo':
        // A espada LPC já traz o próprio rastro; o finalizador ganha um segundo corte, mais claro.
        if (fin) this.addFx({ sheet: slashSheet(e.color), ...at(0.2), angle: a, flip: !flip, start: t, dur: 0.2, w: (e.reach + 0.3) * 1.45 });
        if (e.hit) this.addFx({ sheet: sparkSheet('#ffe680'), ...tip, angle: 0, start: t, dur: 0.22, w: fin ? 1.4 : 1 });
        break;
      case 'maca_escudo':
        // Pancada de cima para baixo: poeira curta no chão e estrela de impacto, na cor da classe.
        this.addFx({ sheet: crackSheet(e.color), ...at(e.reach * 0.65, 0), angle: 0, start: t, dur: 0.35, w: fin ? 1.8 : 1.3, ground: true });
        if (e.hit) this.addFx({ sheet: bonkSheet(e.color), ...tip, angle: 0, start: t, dur: 0.26, w: fin ? 1.6 : 1.2 });
        break;
      case 'martelo':
        // O martelo bate no chão: a rachadura fica deitada no chão, à frente do herói, com a fenda acesa na cor
        // da classe — o mesmo martelo na mão do Ferreiro e do Cavaleiro deixa marca de ofício diferente.
        this.addFx({ sheet: crackSheet(e.color), ...at(e.reach * 0.7, 0), angle: 0, start: t, dur: fin ? 0.75 : 0.55, w: fin ? 3.6 : 2.6, ground: true });
        if (e.hit) this.addFx({ sheet: bonkSheet(e.color), ...tip, angle: 0, start: t, dur: 0.2, w: 1.2 });
        break;
      case 'lanca':
        this.addFx({ sheet: thrustSheet(e.color), x: hand.x + e.dir.x * e.reach * 0.5, y: hand.y + e.dir.y * e.reach * 0.5, angle: a, start: t, dur: 0.18, w: e.reach * 1.1 });
        if (e.hit) this.addFx({ sheet: sparkSheet('#ffffff'), ...at(e.reach * 0.9), angle: 0, start: t + 0.03, dur: 0.2, w: 0.9 });
        break;
      case 'besta':
        this.addFx({ sheet: puffSheet(), x: hand.x + e.dir.x * 0.35, y: hand.y + e.dir.y * 0.35, angle: 0, start: t, dur: 0.3, w: 0.7 });
        break;
      case 'arco_longo':
        this.addFx({ sheet: flareSheet('#cfe6ff'), x: hand.x + e.dir.x * 0.2, y: hand.y + e.dir.y * 0.2, angle: 0, start: t, dur: 0.16, w: 0.7 });
        break;
      case 'livro':
        this.addFx({ sheet: glyphSheet(e.color), x: spot.x, y: spot.y - 0.1, angle: 0, start: t, dur: 0.45, w: 1.1 });
        break;
      case 'cajado':
        this.addFx({ sheet: flareSheet(e.color), x: spot.x, y: spot.y, angle: 0, start: t, dur: 0.24, w: fin ? 1.4 : 1 });
        break;
      case 'cajado_nodoso':
        this.addFx({ sheet: leafSheet(), x: spot.x, y: spot.y, angle: 0, start: t, dur: 0.4, w: 1.1 });
        break;
      case 'frascos':
        break;
    }
  }

  /** Frasco quebrando no chão: respingos, cacos e poça da cor do líquido. */
  splashFx(x: number, y: number, r: number, _color: string, t: number) {
    void _color;
    const rarity: Rarity = this.weaponKey.endsWith('epica') ? 'epica' : this.weaponKey.endsWith('rara') ? 'rara' : 'comum';
    const liquid = rarity === 'epica' ? '#c77dff' : rarity === 'rara' ? '#5ab0ff' : '#3fd0c9';
    this.addFx({ sheet: splashSheet(liquid), x, y: y + 0.1, angle: 0, start: t, dur: 0.55, w: Math.max(1.6, r * 2.2), ground: true });
  }

  /** Bolhas da poção subindo em volta do herói. */
  drinkFx(id: ItemId, x: number, y: number, t: number) {
    this.addFx({ sheet: bubbleSheet(ITEMS[id].color), x, y: y - 0.75, angle: 0, start: t + 0.15, dur: 0.6, w: 0.9 });
  }

  private drawFx(t: number, ground: boolean) {
    const g = this.g!;
    const sc = this.cam.scale;
    this.fx = this.fx.filter((f) => t < f.start + f.dur);
    for (const f of this.fx) {
      if (!!f.ground !== ground || t < f.start) continue;
      const i = Math.min(f.sheet.n - 1, Math.floor(((t - f.start) / f.dur) * f.sheet.n));
      const p = this.toScreen(f.x, f.y);
      const w = f.w * sc;
      const h = (w * f.sheet.fh) / f.sheet.fw;
      g.save();
      g.translate(p.x, p.y);
      g.rotate(f.angle);
      if (f.flip) g.scale(1, -1);
      g.drawImage(f.sheet.c, i * f.sheet.fw, 0, f.sheet.fw, f.sheet.fh, -w / 2, -h / 2, w, h);
      g.restore();
    }
  }

  /* ───────────── monstros e invocações: criaturas LPC animadas ───────────── */

  private creatures = new Map<CreatureId, Creature | null>();
  private tracks = new Map<string, Track>();
  private corpses: { c: Creature; x: number; y: number; start: number; size: number; follow: number }[] = [];

  /** Criatura carregada (ou null enquanto carrega: usa o desenho antigo como reserva). */
  private creature(id: CreatureId): Creature | null {
    if (!this.creatures.has(id)) {
      this.creatures.set(id, null);
      loadCreature(id).then((c) => this.creatures.set(id, c)).catch(() => undefined);
    }
    return this.creatures.get(id) ?? null;
  }

  /** Acompanha posição e estado de cada criatura entre os quadros (andando? desde quando ataca?). */
  private track(key: string, x: number, y: number, state: string, t: number, creature: CreatureId, size: number): Track {
    let tr = this.tracks.get(key);
    if (!tr) {
      tr = { x, y, moving: false, movedAt: -9, dist: 0, state, since: t, cd: 0, atk: -9, creature, size, seen: t };
      this.tracks.set(key, tr);
    }
    // "Andando" com folga de 0,12 s: em tela rápida nem todo desenho tem passo novo, e a perna não deve piscar
    const step = Math.hypot(x - tr.x, y - tr.y);
    if (step > 0.0008) tr.movedAt = t;
    if (step < 1) tr.dist += step;
    tr.moving = t - tr.movedAt < 0.12;
    tr.x = x;
    tr.y = y;
    if (tr.state !== state) {
      tr.state = state;
      tr.since = t;
    }
    tr.creature = creature;
    tr.size = size;
    tr.seen = t;
    return tr;
  }

  /** Corpo + arma da criatura num quadro (camada de trás, corpo, camada da frente). */
  private drawCreature(c: Creature, x: number, y: number, size: number, anim: LpcAnim, dirRow: number, col: number, filter = 'none', alpha = 1, breath = 0) {
    const g = this.g!;
    const p = this.toScreen(x, y);
    const left = p.x - size / 2;
    const top = p.y - size * 0.86;
    g.filter = filter;
    g.globalAlpha = alpha;
    if (c.layout) {
      // Folha compacta: quadro cw×ch com o corpo de 64 px embaixo (o resto é espaço para o golpe)
      const { cw, ch, rows } = c.layout;
      const row = rows[anim as 'walk' | 'slash' | 'hurt'] ?? rows.walk ?? 0;
      const k = size / 64;
      g.drawImage(c.sheet, col * cw, (row + (anim === 'hurt' ? 0 : dirRow)) * ch, cw, ch, left - ((cw - 64) / 2) * k, top - (ch - 64) * k, cw * k, ch * k);
    } else {
      const k = size / LPC_FRAME;
      this.layer(c.weapon, anim, 'bg', col, dirRow, left, top, size, -breath * k);
      this.breathe(c.sheet, col * LPC_FRAME, (LPC_ANIM[anim].row + dirRow) * LPC_FRAME, left, top, size, breath);
      this.layer(c.weapon, anim, 'fg', col, dirRow, left, top, size, -breath * k);
    }
    g.filter = 'none';
    g.globalAlpha = 1;
  }

  /** Quem morreu desde o último quadro cai no chão (animação de queda do LPC) e some devagar. */
  private updateCorpses(s: ArenaState) {
    const alive = new Set<string>([...s.enemies.map((e) => e.id), ...s.summons.map((m) => `s${m.id}`)]);
    for (const [key, tr] of this.tracks) {
      if (alive.has(key)) continue;
      this.tracks.delete(key);
      const c = this.creatures.get(tr.creature);
      if (c && !key.startsWith('s')) this.corpses.push({ c, x: tr.x, y: tr.y, start: s.t, size: tr.size, follow: tr.follow ?? 1 });
    }
    this.corpses = this.corpses.filter((k) => s.t - k.start < 1.6);
  }

  private corpse(k: { c: Creature; x: number; y: number; start: number; size: number; follow: number }, t: number) {
    // O tombo tem o peso do bicho: o Colosso desaba devagar, o Bug some num estalo (animStyle.deathFall)
    const { frame, alpha } = deathFall(t - k.start, k.follow);
    this.drawCreature(k.c, k.x, k.y, k.size, 'hurt', 0, Math.min(5, Math.floor(frame * 5.999)), 'none', alpha * (k.c.ghost ? 0.75 : 1));
  }

  private enemy(e: EnemyState, s: ArenaState, now: number) {
    const t = s.t;
    const sc = this.cam.scale;
    const boss = e.kind === 'boss' || e.kind === 'elite';
    const cid = creatureOfEnemy(e);
    const c = this.creature(cid);
    if (!c) return this.enemyFallback(e, t, now);
    // Tamanho: chefe da Torre bem maior que o herói; elites um pouco maiores; comuns e lacaios do tamanho do herói.
    const size = sc * 2 * (e.kind === 'boss' ? 1.55 : e.kind === 'elite' ? 1.25 : 0.95) * (e.kind === 'boss' ? Math.min(1.15, c.scale) : c.scale);
    this.shadow(e.x, e.y, e.kind === 'boss' ? 1.4 : e.kind === 'elite' ? 1.1 : 0.7);
    const tr = this.track(e.id, e.x, e.y, e.state, t, cid, size);
    // Olha para o herói
    const dx = s.hero.x - e.x;
    const dy = s.hero.y - e.y;
    const dir: keyof typeof LPC_DIR_ROW = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
    // Animação: anda perseguindo; no aviso do golpe prepara (fica no quadro antes do contato); depois acerta.
    const m = c.motion;
    let anim: LpcAnim = 'walk';
    // Passo pela distância percorrida: o pé acompanha o chão (sem patinar nem andar para trás)
    // + um ritmo mínimo (4 quadros/s), para os grandes e lentos não parecerem congelados
    const stride = 0.14 * (size / sc);
    let col = tr.moving && e.stunUntil <= t ? 1 + (Math.floor(tr.dist / stride + now / 250) % 8) : 0;
    const idle = !tr.moving && e.state === 'chase';
    // Ritmo e peso do golpe: cada arquétipo tem o seu (animStyle.MONSTER_STYLE)
    const ms = MONSTER_STYLE[e.archetype.id];
    tr.follow = ms.follow;
    let push = 0;
    if (e.state === 'windup' && e.attack) {
      const k = Math.max(0, Math.min(1, 1 - e.stateT / e.attack.total));
      anim = m.anim;
      col = m.seq[Math.min(m.contact - 1, Math.floor(Math.pow(k, ms.windup) * m.contact))]!;
      // Recua um pouco enquanto arma o bote
      push = -ms.lunge * 0.35 * k * k;
    } else if (e.state === 'recover' && t - tr.since < 0.4) {
      const el = (t - tr.since) / 0.4;
      anim = m.anim;
      col = m.seq[Math.min(m.seq.length - 1, m.contact + Math.floor(Math.pow(el, ms.follow) * (m.seq.length - m.contact)))]!;
      // Avança sobre o herói no golpe e volta ao lugar
      push = ms.lunge * Math.max(0, 1 - el / 0.6);
    }
    // Levou dano: recua um tranco para longe do herói
    if (e.hitFlash > 0) push -= ms.lunge * 0.8 * (e.hitFlash / 0.12);
    const far = Math.max(0.001, Math.hypot(dx, dy));
    const filter = e.hitFlash > 0 ? 'brightness(2.6) saturate(0)' : e.slowUntil > t ? (e.slowMult === 0 ? 'sepia(1) hue-rotate(70deg) saturate(3)' : 'sepia(.6) hue-rotate(160deg) saturate(2)') : 'none';
    if (c.ghost) this.aura(this.toScreen(e.x, e.y).x, this.toScreen(e.x, e.y - 0.9).y, size * 0.45, e.archetype.color, now);
    this.drawCreature(c, e.x + (dx / far) * push, e.y + (dy / far) * push, size, anim, LPC_DIR_ROW[dir], col, filter, c.ghost ? 0.78 : 1, idle ? breathAt(now, ms, e.x * 0.7) : 0);
    this.enemyMarks(e, t, now, size * 0.62, boss);
  }

  /** Marca, dano contínuo, atordoamento e barra de vida em cima do monstro. */
  private enemyMarks(e: EnemyState, t: number, now: number, size: number, boss: boolean) {
    const g = this.g!;
    const sc = this.cam.scale;
    const p = this.toScreen(e.x, e.y);
    if (e.markUntil > t) {
      g.strokeStyle = '#c6ff5e';
      g.lineWidth = 2;
      const my = p.y - size * 0.6;
      const mr = size * 0.42;
      g.beginPath();
      g.arc(p.x, my, mr, 0, Math.PI * 2);
      g.moveTo(p.x - mr - 4, my);
      g.lineTo(p.x - mr + 4, my);
      g.moveTo(p.x + mr - 4, my);
      g.lineTo(p.x + mr + 4, my);
      g.stroke();
    }
    if (e.dots.length) {
      g.fillStyle = '#b066ff';
      for (let i = 0; i < 3; i++) g.fillRect(p.x + Math.sin(now / 130 + i * 2) * size * 0.3, p.y - size * (0.3 + ((now / 600 + i / 3) % 1) * 0.6), 3, 3);
    }
    if (e.stunUntil > t) this.stars(p.x, p.y - size * 1.05, now);
    if (e.kind === 'elite') {
      // Barra de vida e etiqueta dos elites (chamados aparecem como "Chamado")
      const bw = sc * 1.4;
      g.fillStyle = 'rgba(0,0,0,.65)';
      g.fillRect(p.x - bw / 2, p.y - size - 6, bw, 5);
      g.fillStyle = e.questId ? '#ffd36b' : '#c77dff';
      g.fillRect(p.x - bw / 2, p.y - size - 6, bw * (e.hp / e.maxHp), 5);
      g.font = `${Math.round(sc * 0.32)}px "Jersey 15", sans-serif`;
      g.textAlign = 'center';
      g.fillStyle = e.questId ? '#ffd36b' : '#e0c3ff';
      g.fillText(e.questId ? (e.label ?? 'Chamado') : 'Elite', p.x, p.y - size - 9);
      g.textAlign = 'start';
    } else if (!boss && e.hp < e.maxHp) {
      g.fillStyle = 'rgba(0,0,0,.6)';
      g.fillRect(p.x - sc * 0.35, p.y - size - 4, sc * 0.7, 4);
      g.fillStyle = '#ff6b6b';
      g.fillRect(p.x - sc * 0.35, p.y - size - 4, sc * 0.7 * (e.hp / e.maxHp), 4);
    }
  }

  /** Desenho antigo (gerado por código), usado só enquanto a criatura LPC carrega. */
  private enemyFallback(e: EnemyState, t: number, now: number) {
    const g = this.g!;
    const sc = this.cam.scale;
    const boss = e.kind === 'boss' || e.kind === 'elite';
    const size = (e.kind === 'boss' ? 2.4 : e.kind === 'elite' ? 1.8 : 0.95) * sc;
    this.shadow(e.x, e.y, boss ? (e.kind === 'boss' ? 1.6 : 1.2) : 0.7);
    const p = this.toScreen(e.x, e.y);
    const frame = Math.floor(now / 380 + e.x) % 2;
    const sheet = boss ? makeMonsterSheet(e.archetype.id) : this.mobSheet(e.archetype.color);
    const fsz = boss ? MONSTER_FRAME : 16;
    const bob = Math.sin(now / 260 + e.y * 3) * sc * 0.05;
    if (sheet) {
      if (e.hitFlash > 0) g.filter = 'brightness(2.8) saturate(0)';
      g.drawImage(sheet, frame * fsz, 0, fsz, fsz, p.x - size / 2, p.y - size * 0.92 + bob, size, size);
      g.filter = 'none';
    }
    this.enemyMarks(e, t, now, size, boss);
  }

  private mobSheet(color: string): HTMLCanvasElement | null {
    let s = this.mobSheets.get(color);
    if (!s) {
      try {
        s = makeMobSheet(color);
      } catch {
        return null;
      }
      this.mobSheets.set(color, s);
    }
    return s;
  }

  private summon(m: ArenaState['summons'][number], s: ArenaState, now: number) {
    const g = this.g!;
    const sc = this.cam.scale;
    const left = m.until - s.t;
    // Acabando: pisca cada vez mais rápido e mais fraca, até sumir (animStyle.fadeBlink)
    const indo = fadeBlink(left, 1.5);
    if (indo <= 0.02) return;
    const cid = creatureOfSummon(m.kind);
    const c = this.creature(cid);
    const size = sc * 2 * 0.95 * (c ? c.scale : m.kind === 'golem' ? 1.4 : 1);
    this.shadow(m.x, m.y, m.kind === 'golem' ? 1.1 : 0.6);
    if (!c) return this.summonFallback(m.kind, m.x, m.y, m.color, now);
    const tr = this.track(`s${m.id}`, m.x, m.y, 'summon', s.t, cid, size);
    // A invocação acerta quando a recarga reinicia: o golpe começa já no contato e segue até o fim.
    if (m.cd > tr.cd + 0.05) tr.atk = s.t;
    tr.cd = m.cd;
    const n = nearestEnemy(s, m);
    const dx = n ? n.x - m.x : 1;
    const dy = n ? n.y - m.y : 0;
    const dir: keyof typeof LPC_DIR_ROW = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
    const mo = c.motion;
    let anim: LpcAnim = 'walk';
    // Passo pela distância andada (como o herói e os monstros): pelo relógio, o pé patina no chão
    const stride = 0.14 * (size / sc);
    let col = tr.moving ? 1 + (Math.floor(tr.dist / stride + now / 250) % 8) : 0;
    const el = s.t - tr.atk;
    if (el < 0.35) {
      anim = mo.anim;
      const from = Math.max(0, mo.contact - 1);
      // Golem é pesado e o espírito é rápido: o acompanhamento do golpe segue o porte da invocação
      const peso = m.kind === 'golem' ? 1.6 : c.ghost ? 0.7 : 1;
      const k = Math.pow(el / 0.35, peso);
      col = mo.seq[Math.min(mo.seq.length - 1, from + Math.floor(k * (mo.seq.length - from)))]!;
    }
    if (c.ghost) {
      // Espírito da rede: lobo de luz, translúcido e brilhante
      const p = this.toScreen(m.x, m.y - 0.9);
      this.aura(p.x, p.y, size * 0.5, m.color, now);
      g.globalCompositeOperation = 'source-over';
    }
    this.drawCreature(c, m.x, m.y, size, anim, LPC_DIR_ROW[dir], col, c.ghost ? 'saturate(.6) brightness(1.25)' : 'none', (c.ghost ? 0.72 : 1) * indo, tr.moving || el < 0.35 ? 0 : breathAt(now, CLASS_STYLE[s.hero.classId], m.x));
  }

  /** Desenho antigo das invocações, só enquanto a criatura LPC carrega. */
  private summonFallback(kind: string, x: number, y: number, color: string, now: number) {
    const g = this.g!;
    const sc = this.cam.scale;
    const p = this.toScreen(x, y);
    if (kind === 'golem') {
      const sheet = makeMonsterSheet('api503');
      if (sheet) {
        g.filter = 'hue-rotate(160deg) saturate(1.3) brightness(1.1)';
        const size = sc * 1.7;
        // Cada um no seu tempo: sem a fase pela posição, a fila inteira pisca em uníssono
        g.drawImage(sheet, (Math.floor(now / 380 + x * 0.7 + y * 0.3) % 2) * MONSTER_FRAME, 0, MONSTER_FRAME, MONSTER_FRAME, p.x - size / 2, p.y - size * 0.92, size, size);
        g.filter = 'none';
      }
      return;
    }
    if (kind === 'automato') {
      // Torre de engrenagens
      const s = sc * 0.5;
      g.fillStyle = '#3b2f48';
      g.fillRect(p.x - s * 0.6, p.y - s * 0.5, s * 1.2, s * 0.5);
      g.fillStyle = '#6d4fa0';
      g.fillRect(p.x - s * 0.4, p.y - s * 1.3, s * 0.8, s * 0.85);
      g.save();
      g.translate(p.x, p.y - s * 1.55);
      g.rotate(now / 300);
      g.fillStyle = color;
      for (let i = 0; i < 6; i++) {
        g.rotate(Math.PI / 3);
        g.fillRect(-s * 0.08, -s * 0.45, s * 0.16, s * 0.2);
      }
      g.beginPath();
      g.arc(0, 0, s * 0.3, 0, Math.PI * 2);
      g.fill();
      g.restore();
      return;
    }
    // Espírito (lobo de luz)
    const s = sc * 0.55;
    const bob = Math.sin(now / 120 + x) * s * 0.08;
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = color;
    g.globalAlpha = 0.85;
    g.fillRect(p.x - s * 0.6, p.y - s * 0.75 + bob, s * 1.1, s * 0.5);
    g.fillRect(p.x + s * 0.3, p.y - s * 1.05 + bob, s * 0.45, s * 0.45);
    g.fillRect(p.x + s * 0.35, p.y - s * 1.25 + bob, s * 0.12, s * 0.2);
    g.fillRect(p.x + s * 0.58, p.y - s * 1.25 + bob, s * 0.12, s * 0.2);
    g.fillRect(p.x - s * 0.55, p.y - s * 0.3 + bob, s * 0.15, s * 0.3);
    g.fillRect(p.x + s * 0.25, p.y - s * 0.3 + bob, s * 0.15, s * 0.3);
    g.fillRect(p.x - s * 0.85, p.y - s * 0.85 + bob, s * 0.3, s * 0.12);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#ffffff';
    g.fillRect(p.x + s * 0.55, p.y - s * 0.92 + bob, s * 0.1, s * 0.1);
  }

  /** Vida inicial de cada projétil (para o arco do frasco). */
  private projLife = new Map<number, number>();

  private projectile(pr: Projectile, now: number, rarity: Rarity) {
    const g = this.g!;
    const sc = this.cam.scale;
    const p = this.toScreen(pr.x, pr.y);
    const ang = Math.atan2(pr.vy, pr.vx);
    const r = pr.r * sc;
    // Magia do herói nasce na ponta do cajado/no livro e desliza até o caminho real em 0,18 s
    if (pr.owner === 'hero' && !this.projFrom.has(pr.id)) {
      const f = this.muzzleFire;
      this.projFrom.set(pr.id, f && now - f.t < 150 ? { dx: f.x - pr.x, dy: f.y - (pr.y - 0.22), t: now } : { dx: 0, dy: 0, t: now });
      if (this.projFrom.size > 120) for (const id of [...this.projFrom.keys()].slice(0, 60)) this.projFrom.delete(id);
    }
    const from = pr.owner === 'hero' ? this.projFrom.get(pr.id) : undefined;
    const fade = from ? Math.max(0, 1 - (now - from.t) / 180) : 0;
    const shown = fade > 0 ? { ...pr, x: pr.x + from!.dx * fade, y: pr.y + from!.dy * fade } : pr;
    // Flechas, virotes, orbes de magia (herói e monstros) com sprite (spellFx.ts)
    if (this.spells.projectile(this.view(), shown, now)) return;
    if (pr.owner === 'hero' && (pr.kind === 'frasco' || pr.kind === 'frasco_volatil')) {
      const img = itemImage(flaskName(rarity, 1));
      if (img) {
        // Arremesso em parábola: sai da altura da mão, sobe e cai onde explode; sombra no chão.
        if (!this.projLife.has(pr.id)) this.projLife.set(pr.id, pr.life);
        const k = Math.max(0, Math.min(1, 1 - pr.life / this.projLife.get(pr.id)!));
        const lift = (0.35 * (1 - k) + 1.2 * Math.sin(k * Math.PI)) * sc;
        g.fillStyle = 'rgba(0,0,0,.3)';
        g.beginPath();
        g.ellipse(p.x, p.y + sc * 0.3, sc * 0.18 * (1 - k * 0.3), sc * 0.07, 0, 0, Math.PI * 2);
        g.fill();
        const w = sc * (pr.kind === 'frasco_volatil' ? 0.7 : 0.55);
        g.save();
        g.translate(p.x, p.y - lift);
        g.rotate(now / 70);
        g.drawImage(img, -w / 2, -w / 2, w, w);
        g.restore();
        return;
      }
    }
    g.save();
    g.translate(p.x, p.y);
    if (pr.kind === 'flecha' || pr.kind === 'virote' || pr.kind === 'flecha_perfurante' || pr.kind === 'rastreio' || pr.kind === 'rajada') {
      g.rotate(ang);
      g.fillStyle = '#e6e6e6';
      g.fillRect(-r * 2, -1, r * 3.2, 2);
      g.fillStyle = pr.color;
      g.fillRect(r * 1.0, -2.5, r * 0.9, 5);
      g.fillRect(-r * 2.2, -3, r * 0.6, 6);
    } else if (pr.kind === 'frasco' || pr.kind === 'frasco_volatil') {
      g.rotate(now / 80);
      g.fillStyle = '#160d1c';
      g.fillRect(-r * 0.75, -r * 0.9, r * 1.5, r * 1.8);
      g.fillStyle = pr.color;
      g.fillRect(-r * 0.6, -r * 0.2, r * 1.2, r * 0.95);
      g.fillStyle = '#cfe6ff';
      g.fillRect(-r * 0.3, -r * 0.8, r * 0.6, r * 0.6);
    } else if (pr.kind === 'folha' || pr.kind === 'raiz') {
      g.rotate(now / 60);
      g.fillStyle = pr.color;
      g.fillRect(-r, -r * 0.4, r * 2, r * 0.8);
      g.fillStyle = '#d6ffe6';
      g.fillRect(-r * 0.2, -r * 0.4, r * 0.4, r * 0.8);
    } else if (pr.owner === 'enemy' && pr.kind === 'impressora') {
      g.rotate(now / 90);
      g.fillStyle = '#f4f1e8';
      g.fillRect(-r, -r * 1.2, r * 2, r * 2.4);
      g.fillStyle = '#c9c3b2';
      g.fillRect(-r * 0.6, -r * 0.6, r * 1.2, 2);
    } else {
      g.globalCompositeOperation = 'lighter';
      const grd = g.createRadialGradient(0, 0, 0, 0, 0, r * 2.2);
      grd.addColorStop(0, '#ffffff');
      grd.addColorStop(0.3, pr.color);
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grd;
      g.fillRect(-r * 2.2, -r * 2.2, r * 4.4, r * 4.4);
    }
    g.restore();
  }

  private stars(x: number, y: number, now: number) {
    const g = this.g!;
    g.fillStyle = '#ffe680';
    for (let i = 0; i < 3; i++) {
      const a = now / 200 + (i * Math.PI * 2) / 3;
      const sx = x + Math.cos(a) * 12;
      const sy = y + Math.sin(a) * 4;
      g.fillRect(sx - 1, sy - 3, 2, 6);
      g.fillRect(sx - 3, sy - 1, 6, 2);
    }
  }
}

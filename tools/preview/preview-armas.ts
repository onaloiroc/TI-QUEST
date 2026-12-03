// Harness de filmagem (só no servidor de desenvolvimento; não entra no jogo). Ver tools/preview/README.md.
import { createArena, IDLE_INPUT, step, type ArenaState } from '../../src/domain/arena';
import { CLASS_LOOK } from '../../src/domain/appearance';
import { SEED_CHARACTERS, SEED_QUESTS } from '../../src/domain/seed';
import { monsterFromQuest } from '../../src/domain/monsters';
import { ArenaRenderer } from '../../src/game/arenaRenderer';
import { composeSheet } from '../../src/game/lpcComposer';
import type { ClassId, WeaponId } from '../../src/domain/types';
import type { Rarity } from '../../src/domain/weapons';

const q = new URLSearchParams(location.search);
const out = document.getElementById('out')!;
const stage = document.getElementById('stage') as HTMLCanvasElement;
const h3 = (t: string) => { const e = document.createElement('h3'); e.textContent = t; out.appendChild(e); };
const row = () => { const d = document.createElement('div'); d.className = 'row'; out.appendChild(d); return d; };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const WC: Partial<Record<WeaponId, ClassId>> = { livro: 'arquimago', cajado: 'oraculo_ia', cajado_nodoso: 'druida_redes', frascos: 'alquimista_dados', arco_longo: 'arqueiro_nuvem', espada_escudo: 'guardiao_firewall' };
const DT = 1 / 120;

function snap(r: ArenaRenderer, s: ArenaState, strip: HTMLElement, label: string, z: number) {
  r.render(s, s.t * 1000);
  const p = r.toScreen(s.hero.x, s.hero.y - 0.6);
  const sc = r.cam.scale;
  const dpr = stage.width / stage.getBoundingClientRect().width;
  const w = 3.4 * sc, h = 3 * sc;
  const c = document.createElement('canvas'); c.width = Math.round(w * z); c.height = Math.round(h * z);
  const g = c.getContext('2d')!; g.imageSmoothingEnabled = false;
  g.drawImage(stage, (p.x - w / 2) * dpr, (p.y - h / 2) * dpr, w * dpr, h * dpr, 0, 0, c.width, c.height);
  g.fillStyle = '#fff'; g.font = '11px sans-serif'; g.fillText(label, 3, 12);
  strip.appendChild(c);
}

async function film(id: WeaponId, rarity: Rarity, dir: { x: number; y: number }, mode: 'combo' | 'cast' | 'walk' | 'idle') {
  const classId = WC[id]!;
  const character = { ...SEED_CHARACTERS[0]!, id: 'p', classId, weapon: id };
  const appearance = CLASS_LOOK[classId];
  await composeSheet(appearance);
  const r = new ArenaRenderer(stage, appearance);
  const s = createArena({ character, level: 10, monster: monsterFromQuest(SEED_QUESTS[4]!), seed: 1, weaponRarity: { [id]: rarity }, practice: true });
  s.minionT = 999; s.hero.mana = s.hero.maxMana = 999;
  const boss = s.enemies[0]!;
  boss.criticalT = 999; boss.attackCd = 999; boss.hp = boss.maxHp = 1e9;
  s.hero.x = 9; s.hero.y = 5.5;
  const place = () => { boss.x = s.hero.x + dir.x * 4; boss.y = s.hero.y + dir.y * 3; boss.attackCd = 999; };
  place(); r.render(s, 0); await wait(500); r.render(s, 0);
  h3(`${id} (${rarity}) · ${mode} · mirando ${dir.x > 0 ? 'direita' : dir.x < 0 ? 'esquerda' : dir.y > 0 ? 'baixo' : 'cima'}`);
  const strip = row();
  const frames = Number(q.get('n') ?? 16), every = Number(q.get('dt') ?? 0.07);
  let k = 0;
  const power = s.hero.powerIds[0]!;
  for (let i = 0; i < 3000 && k < frames; i++) {
    place();
    const inp = { ...IDLE_INPUT, aim: { x: boss.x, y: boss.y }, attack: mode === 'combo', cast: mode === 'cast' && i === 0 ? power : null, move: mode === 'walk' ? dir : { x: 0, y: 0 } };
    step(s, inp, DT);
    if (mode === 'walk') { s.hero.x = 9; s.hero.y = 5.5; }
    if (s.t >= k * every) { snap(r, s, strip, `${Math.round(s.t * 1000)} ${s.hero.anim.name}${s.hero.combo ? ' c' + s.hero.combo.step : ''}`, Number(q.get('z') ?? 1)); k++; }
  }
}

(async () => {
  try {
    const ws = (q.get('w') ?? 'livro,cajado,cajado_nodoso').split(',') as WeaponId[];
    const dirs = { r: { x: 1, y: 0 }, l: { x: -1, y: 0 }, d: { x: 0, y: 1 }, u: { x: 0, y: -1 } };
    for (const w of ws) for (const d of (q.get('d') ?? 'r,d,u').split(',') as (keyof typeof dirs)[]) await film(w, (q.get('r') ?? 'comum') as Rarity, dirs[d], (q.get('m') ?? 'combo') as 'combo' | 'cast' | 'walk' | 'idle');
  } catch (err) { h3(String(err)); console.error(err); }
  document.title = 'ready';
})();

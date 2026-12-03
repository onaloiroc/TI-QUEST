// Harness de filmagem (só no servidor de desenvolvimento; não entra no jogo). Ver tools/preview/README.md.
import { createArena, IDLE_INPUT, step, type ArenaEvent, type ArenaState, type Shape } from '../../src/domain/arena';
import { CLASS_LOOK } from '../../src/domain/appearance';
import { SEED_CHARACTERS, SEED_QUESTS } from '../../src/domain/seed';
import { ARCHETYPES, monsterFromQuest, type MonsterArchetypeId } from '../../src/domain/monsters';
import { powersOf } from '../../src/domain/powers';
import { ArenaRenderer } from '../../src/game/arenaRenderer';
import { composeSheet } from '../../src/game/lpcComposer';
import { CLASS_WEAPONS } from '../../src/domain/weapons';
import type { ClassId } from '../../src/domain/types';

const q = new URLSearchParams(location.search);
const out = document.getElementById('out')!;
const stage = document.getElementById('stage') as HTMLCanvasElement;
const h3 = (t: string) => { const e = document.createElement('h3'); e.textContent = t; out.appendChild(e); };
const row = () => { const d = document.createElement('div'); d.className = 'row'; out.appendChild(d); return d; };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const DT = 1 / 120;

function snap(r: ArenaRenderer, s: ArenaState, strip: HTMLElement, cx: number, cy: number, wT: number, hT: number, label: string, z: number) {
  r.render(s, s.t * 1000);
  const p = r.toScreen(cx, cy);
  const sc = r.cam.scale;
  const dpr = stage.width / stage.getBoundingClientRect().width;
  const c = document.createElement('canvas'); c.className = 'shot';
  c.width = Math.round(wT * sc * z); c.height = Math.round(hT * sc * z);
  const g = c.getContext('2d')!; g.imageSmoothingEnabled = false;
  g.drawImage(stage, (p.x - (wT * sc) / 2) * dpr, (p.y - (hT * sc) / 2) * dpr, wT * sc * dpr, hT * sc * dpr, 0, 0, c.width, c.height);
  g.fillStyle = '#fff'; g.font = '11px sans-serif'; g.fillText(label, 3, 12);
  strip.appendChild(c);
}

function feed(r: ArenaRenderer, s: ArenaState, ev: ArenaEvent[]) {
  for (const e of ev) { if (e.t === 'attack') r.attackFx(e, s.t); r.spellEvent(e, s); }
}

async function filmClass(classId: ClassId) {
  const character = { ...SEED_CHARACTERS[0]!, id: 'p', classId, weapon: CLASS_WEAPONS[classId][0]! };
  const appearance = CLASS_LOOK[classId];
  await composeSheet(appearance);
  for (const pw of powersOf(classId)) {
    const r = new ArenaRenderer(stage, appearance);
    const s = createArena({ character, level: 10, monster: monsterFromQuest(SEED_QUESTS[4]!), seed: 3, practice: true });
    s.minionT = 999;
    s.hero.x = 6; s.hero.y = 5.5; s.hero.mana = s.hero.maxMana = 999;
    const boss = s.enemies[0]!;
    boss.criticalT = 999; boss.attackCd = 999; boss.hp = boss.maxHp = 1e9; boss.x = 9.5; boss.y = 5.5;
    const shieldy = pw.effects.some((f) => f.type === 'shield');
    r.render(s, 0); await wait(500); r.render(s, 0);
    h3(`${classId} · ${pw.name} (${pw.id})`);
    const strip = row();
    const times = shieldy ? [0.05, 0.2, 0.6, 1.2, 1.7, 2.3, 3.0] : pw.effects.some((f) => f.type === 'zone') ? [0.05, 0.25, 0.6, 1.2, 2.0, 3.0, 4.6] : [0.02, 0.1, 0.2, 0.32, 0.45, 0.65, 0.9];
    let k = 0;
    for (let i = 0; i < 4000 && k < times.length; i++) {
      boss.x = 9.5; boss.y = 5.5;
      if (shieldy && s.t > 1.0 && s.t < 1.05) { boss.attackCd = 0; boss.x = 7; }
      if (shieldy && s.t > 1.6 && boss.state !== 'windup') boss.attackCd = 0;
      if (shieldy) boss.x = 7;
      const ev = step(s, { ...IDLE_INPUT, aim: { x: 9.5, y: 5.5 }, cast: i === 0 ? pw.id : null }, DT);
      feed(r, s, ev);
      if (s.t >= times[k]!) { snap(r, s, strip, 7.6, 5.0, 8, 5.5, `${Math.round(s.t * 1000)}ms`, Number(q.get('z') ?? 0.55)); k++; }
    }
  }
}

function forced(s: ArenaState, pattern: string, a: MonsterArchetypeId): { shapes: Shape[]; total: number; kind: 'melee' | 'heavy' | 'charge'; critical: boolean } {
  const e = s.enemies[0]!; const h = s.hero;
  const dir = { x: Math.sign(h.x - e.x) || 1, y: 0 };
  switch (pattern) {
    case 'swipe': return { shapes: [{ shape: 'cone', x: e.x, y: e.y, dir, range: e.r + 1.8, angle: 110 }], total: 0.55, kind: 'melee', critical: false };
    case 'slam': return { shapes: [{ shape: 'circle', x: e.x, y: e.y, r: e.r + 1.4 }], total: 0.8, kind: 'heavy', critical: false };
    case 'ring': return { shapes: [{ shape: 'ring', x: e.x, y: e.y, r0: e.r + 0.9, r1: e.r + 3.4 }], total: 1, kind: 'heavy', critical: false };
    case 'beam': return { shapes: [{ shape: 'line', x: e.x, y: e.y, dir, length: 14, width: 1 }], total: 0.9, kind: 'melee', critical: false };
    case 'rain': return { shapes: [0, 1.6, -1.2].map((k, i) => ({ shape: 'circle' as const, x: h.x + k, y: h.y + (i === 2 ? -0.8 : 0.5), r: 1.1 })), total: 1, kind: 'melee', critical: false };
    case 'charge': return { shapes: [{ shape: 'line', x: e.x, y: e.y, dir, length: 6, width: e.r * 2 + 0.3 }], total: 0.8, kind: 'charge', critical: false };
    default: {
      void a;
      const safe = ['impressora', 'bug', 'latencia', 'api503'].includes(a);
      return safe
        ? { shapes: [{ shape: 'safe', safes: [{ x: 3, y: 3, r: 1.5 }, { x: 14, y: 8, r: 1.3 }] }], total: 1.8, kind: 'heavy', critical: true }
        : { shapes: [{ shape: 'circle', x: h.x, y: h.y, r: 2.6 }], total: 1.3, kind: 'heavy', critical: true };
    }
  }
}

async function filmBoss(a: MonsterArchetypeId, patterns: string[]) {
  const classId: ClassId = 'guardiao_firewall';
  const character = { ...SEED_CHARACTERS[0]!, id: 'p', classId, weapon: CLASS_WEAPONS[classId][0]! };
  const appearance = CLASS_LOOK[classId];
  await composeSheet(appearance);
  for (const pat of patterns) {
    const r = new ArenaRenderer(stage, appearance);
    const s = createArena({ character, level: 10, monster: { ...monsterFromQuest(SEED_QUESTS[4]!), archetype: ARCHETYPES[a] }, seed: 3, practice: true });
    s.minionT = 999;
    s.hero.x = 10.5; s.hero.y = 5.5; s.hero.hp = s.hero.maxHp = 1e9;
    const e = s.enemies[0]!;
    e.criticalT = 999; e.hp = e.maxHp = 1e9; e.x = 7; e.y = 5.5;
    r.render(s, 0); await wait(500); r.render(s, 0);
    const f = forced(s, pat, a);
    e.state = 'windup'; e.stateT = f.total; e.attack = { pattern: pat === 'critical' ? 'critical' : pat, name: pat, kind: f.kind, shapes: f.shapes, mult: 1, total: f.total, critical: f.critical };
    h3(`${ARCHETYPES[a].name} (${a}) · ${pat}`);
    const strip = row();
    const times = [f.total * 0.5, f.total - 0.02, f.total + 0.06, f.total + 0.16, f.total + 0.3, f.total + 0.5, f.total + 0.8];
    let k = 0;
    const whole = pat === 'critical' && f.shapes[0]!.shape === 'safe';
    for (let i = 0; i < 4000 && k < times.length; i++) {
      e.x = 7; e.y = 5.5; if (e.state !== 'windup') e.attackCd = 999;
      s.hero.x = 10.5; s.hero.y = 5.5;
      const ev = step(s, { ...IDLE_INPUT }, DT);
      feed(r, s, ev);
      if (s.t >= times[k]!) { snap(r, s, strip, whole ? 9 : 8.5, 5.4, whole ? 18 : 9, whole ? 11 : 6, `${Math.round(s.t * 1000)}ms`, Number(q.get('z') ?? (whole ? 0.3 : 0.5))); k++; }
    }
  }
}

const COMMON_NAMES: Record<string, string> = { pacote: 'Pacote Corrompido', cookie: 'Cookie Velho', log: 'Log Infinito', spam: 'Spam Alado', driver: 'Driver Fantasma' };

async function filmFoe(id: string) {
  const classId: ClassId = 'guardiao_firewall';
  const character = { ...SEED_CHARACTERS[0]!, id: 'p', classId, weapon: CLASS_WEAPONS[classId][0]! };
  const appearance = CLASS_LOOK[classId];
  await composeSheet(appearance);
  const arch = (id in ARCHETYPES ? id : 'esquecido') as MonsterArchetypeId;
  const mk = () => {
    const s = createArena({ character, level: 10, monster: { ...monsterFromQuest(SEED_QUESTS[4]!), archetype: ARCHETYPES[arch] }, seed: 7, practice: true });
    s.minionT = 999;
    const e = s.enemies[0]!;
    if (COMMON_NAMES[id]) { e.kind = 'common'; e.archetype = { ...ARCHETYPES.esquecido, name: COMMON_NAMES[id]!, ranged: false, special: null }; e.r = 0.45; }
    if (id === 'lacaio') { e.kind = 'minion'; e.r = 0.45; }
    e.criticalT = 999; e.hp = e.maxHp = 1e9;
    s.hero.hp = s.hero.maxHp = 1e9; s.hero.x = 11; s.hero.y = 5.5;
    e.x = 6; e.y = 5.5;
    return s;
  };
  const z = Number(q.get('z') ?? 0.42);
  // 1) comportamento livre
  {
    const r = new ArenaRenderer(stage, appearance); const s = mk();
    r.render(s, 0); await wait(600); r.render(s, 0);
    h3(`${id} · comportamento (6 s)`); const strip = row();
    let k = 0;
    for (let i = 0; i < 6 * 120 && k < 12; i++) {
      s.hero.x = 11; s.hero.y = 5.5;
      feed(r, s, step(s, { ...IDLE_INPUT, aim: { x: s.enemies[0]!.x, y: s.enemies[0]!.y } }, DT));
      if (s.t >= k * 0.5 + 0.1) { snap(r, s, strip, 8.5, 5.2, 10, 6.5, `${s.t.toFixed(1)}s ${s.enemies[0]?.state ?? ''}`, z); k++; }
    }
  }
  // 1b) andar quadro a quadro (o pé tem que acompanhar o chão) e herói parado respirando
  {
    const r = new ArenaRenderer(stage, appearance); const s = mk();
    s.enemies[0]!.x = 3; s.enemies[0]!.attackCd = 999; s.enemies[0]!.specialT = 999;
    r.render(s, 0); await wait(300); r.render(s, 0);
    h3(`${id} · andar quadro a quadro (1/20 s)`); const strip = row();
    let k = 0;
    for (let i = 0; i < 4 * 120 && k < 16; i++) {
      s.hero.x = 13; s.hero.y = 5.5; s.enemies[0]!.attackCd = 999;
      feed(r, s, step(s, { ...IDLE_INPUT }, DT));
      if (s.t >= k * 0.05 + 0.3) { const e = s.enemies[0]!; snap(r, s, strip, e.x, e.y - 0.6, 2.6, 2.8, `${Math.round(s.t * 1000)}`, z * 2.2); k++; }
    }
  }
  // 2) ataque em câmera lenta: do começo do preparo até 0,9 s depois do golpe
  {
    const r = new ArenaRenderer(stage, appearance); const s = mk();
    r.render(s, 0); await wait(300); r.render(s, 0);
    h3(`${id} · ataque (câmera lenta)`); const strip = row();
    let k = 0, t0 = -1;
    for (let i = 0; i < 12 * 120 && k < 14; i++) {
      s.hero.x = 9.2; s.hero.y = 5.5;
      const e = s.enemies[0]!;
      feed(r, s, step(s, { ...IDLE_INPUT }, DT));
      if (t0 < 0 && e.state === 'windup') t0 = s.t;
      if (t0 >= 0 && s.t - t0 >= k * 0.09) { snap(r, s, strip, 7.8, 5.2, 6.5, 4.4, `${Math.round((s.t - t0) * 1000)}ms ${e.state}${e.attack ? ':' + e.attack.pattern : ''}`, z * 1.35); k++; }
    }
  }
  // 3) morte
  {
    const r = new ArenaRenderer(stage, appearance); const s = mk();
    // Segundo monstro longe e parado: o combate não acaba quando o filmado morre
    const keep = { ...s.enemies[0]!, id: 'keep', x: 17, y: 10, attackCd: 999, hp: 1e9, maxHp: 1e9 };
    s.enemies.push(keep);
    r.render(s, 0); await wait(300); r.render(s, 0);
    h3(`${id} · morte`); const strip = row();
    const e = s.enemies[0]!; e.attackCd = 999; e.hp = 1; e.maxHp = 100;
    s.hero.x = e.x + 1.2; s.hero.y = e.y;
    let k = 0, t0 = -1;
    for (let i = 0; i < 4 * 120 && k < 8; i++) {
      keep.x = 17; keep.y = 10; keep.attackCd = 999;
      const alive = s.enemies.includes(e);
      if (alive && s.phase === 'fight') feed(r, s, step(s, { ...IDLE_INPUT, attack: true, aim: { x: e.x, y: e.y } }, DT)); else s.t += DT; // depois da morte o relógio anda à mão
      if (t0 < 0 && !s.enemies.includes(e)) t0 = s.t;
      if (t0 >= 0 && s.t - t0 >= k * 0.15) { snap(r, s, strip, e.x + 0.6, e.y - 0.3, 5, 3.4, `${Math.round((s.t - t0) * 1000)}ms`, z * 1.4); k++; }
    }
  }
}

(async () => {
  try {
    if (q.get('foe')) {
      for (const f of q.get('foe')!.split(',')) await filmFoe(f);
    } else if (q.get('boss')) {
      for (const a of q.get('boss')!.split(',') as MonsterArchetypeId[]) await filmBoss(a, (q.get('p') ?? 'slam,ring,critical').split(','));
    } else {
      for (const c of (q.get('c') ?? 'arquimago').split(',') as ClassId[]) await filmClass(c);
    }
  } catch (err) { h3(String(err)); console.error(err); }
  document.title = 'ready';
})();

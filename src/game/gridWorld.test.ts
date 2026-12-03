import { describe, expect, it } from 'vitest';
import { GridWorld } from './gridWorld';
import { buildVillage } from './villageMap';

const map = buildVillage();
const library = map.places.find((p) => p.id === 'biblioteca')!;

function world() {
  const w = new GridWorld(map, () => 0.5);
  w.add({ id: 'player', kind: 'player', pos: { ...map.spawn }, speed: 5 });
  return w;
}

function run(w: GridWorld, seconds: number) {
  for (let t = 0; t < seconds; t += 1 / 60) w.update(1 / 60);
}

describe('GridWorld', () => {
  it('anda uma casa e interpola a posição', () => {
    const w = world();
    expect(w.tryStep('player', 'up')).toBe(true);
    w.update(0.1);
    const r = w.renderPos('player');
    expect(r.y).toBeCloseTo(map.spawn.y - 0.5);
    run(w, 0.2);
    expect(w.get('player')!.pos).toEqual({ x: map.spawn.x, y: map.spawn.y - 1 });
    expect(w.isMoving('player')).toBe(false);
  });

  it('não atravessa paredes nem outros personagens', () => {
    const w = world();
    w.add({ id: 'npc:a', kind: 'npc', pos: { x: map.spawn.x + 1, y: map.spawn.y }, speed: 2 });
    expect(w.tryStep('player', 'right')).toBe(false);
    expect(w.get('player')!.facing).toBe('right');
    expect(w.targetAt(w.facingPos('player'))).toEqual({ kind: 'npc', id: 'npc:a' });
  });

  it('caminho até uma porta termina de frente para ela e dispara a interação', () => {
    const w = world();
    const arrived: string[] = [];
    w.onArrive = (p) => arrived.push(w.targetAt(p)?.id ?? '?');
    expect(w.goTo('player', library.door)).toBe(true);
    run(w, 10);
    expect(arrived).toEqual(['biblioteca']);
    expect(w.facingPos('player')).toEqual(library.door);
  });

  it('caminho evita o rio e usa a ponte', () => {
    const w = world();
    const path = w.findPath(map.spawn, { x: 42, y: 17 })!;
    expect(path.length).toBeGreaterThan(0);
    expect(path.some((p) => p.x === 36 && p.y === 17)).toBe(true);
  });

  it('o arvoredo não fecha o caminho: dá para chegar em toda porta, poste e colega', () => {
    const w = world();
    const alvos = [
      ...map.places.map((p) => ({ nome: p.id, pos: p.door })),
      ...map.npcSpots.map((p, i) => ({ nome: `colega ${i}`, pos: p })),
      ...map.lamps.map((p, i) => ({ nome: `poste ${i}`, pos: p })),
    ];
    const longe = alvos.filter((a) => !w.findPath(map.spawn, a.pos)?.length).map((a) => a.nome);
    expect(longe).toEqual([]);
  });

  it('nenhum objeto da vila cai em cima de porta ou da ponte', () => {
    // A ponte é o único atalho pelo rio: um barril em cima dela corta a vila em duas.
    const proibido = new Set([...map.places.map((p) => `${p.door.x},${p.door.y}`), '36,17', '37,17', '38,17', '35,17']);
    const emcima: string[] = [];
    for (const p of map.props)
      for (let y = p.y; y < p.y + p.h; y++)
        for (let x = p.x; x < p.x + p.w; x++) if (proibido.has(`${x},${y}`)) emcima.push(`${p.kind} em ${x},${y}`);
    expect(emcima).toEqual([]);
  });

  it('quem passeia não sai do raio da casa de origem', () => {
    let seed = 1;
    const w = new GridWorld(map, () => ((seed = (seed * 16807) % 2147483647) / 2147483647));
    const home = map.npcSpots[1]!;
    w.add({ id: 'npc:g', kind: 'npc', pos: { ...home }, speed: 3, wander: { home, radius: 1, every: 0.2, timer: 0 } });
    for (let i = 0; i < 600; i++) {
      w.update(1 / 30);
      const p = w.get('npc:g')!.pos;
      expect(Math.abs(p.x - home.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(p.y - home.y)).toBeLessThanOrEqual(1);
    }
  });
});

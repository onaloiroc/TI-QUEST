import { describe, expect, it } from 'vitest';
import { buildVillage, directionTo, isWalkable, placeAt, reachable, TILE } from './villageMap';

const map = buildVillage();

describe('Vila da Guilda', () => {
  it('tem dimensões consistentes', () => {
    expect(map.tiles).toHaveLength(map.height);
    expect(map.tiles.every((r) => r.length === map.width)).toBe(true);
  });

  it('é determinística', () => {
    expect(buildVillage().tiles).toEqual(map.tiles);
  });

  it('o ponto de partida é caminhável', () => {
    expect(isWalkable(map, map.spawn)).toBe(true);
  });

  it('toda porta tem uma casa vizinha alcançável a partir do início', () => {
    const r = reachable(map, map.spawn);
    for (const p of map.places) {
      const neighbors = [
        { x: p.door.x, y: p.door.y + 1 },
        { x: p.door.x, y: p.door.y - 1 },
        { x: p.door.x + 1, y: p.door.y },
        { x: p.door.x - 1, y: p.door.y },
      ];
      expect(neighbors.some((n) => r.has(`${n.x},${n.y}`)), `porta de ${p.id}`).toBe(true);
    }
  });

  it('portas bloqueiam a passagem e são identificadas', () => {
    for (const p of map.places) {
      expect(isWalkable(map, p.door)).toBe(false);
      expect(placeAt(map, p.door)?.id).toBe(p.id);
    }
    expect(map.places.map((p) => p.id).sort()).toEqual(['academia', 'arena', 'biblioteca', 'botica', 'ferreiro', 'masmorra', 'taverna', 'torre']);
  });

  it('colegas e área dos monstros ficam em casas alcançáveis', () => {
    const r = reachable(map, map.spawn);
    for (const [cls, pos] of Object.entries(map.npcSpots)) expect(r.has(`${pos.x},${pos.y}`), cls).toBe(true);
    const a = map.mobArea;
    let walkable = 0;
    for (let y = a.y; y < a.y + a.h; y++) for (let x = a.x; x < a.x + a.w; x++) if (r.has(`${x},${y}`)) walkable++;
    expect(walkable).toBeGreaterThanOrEqual(8);
  });

  it('a ponte atravessa o rio', () => {
    expect(map.tiles[17]![36]).toBe(TILE.BRIDGE);
    expect(reachable(map, map.spawn).has('42,17')).toBe(true);
  });

  it('direção entre vizinhos', () => {
    expect(directionTo({ x: 1, y: 1 }, { x: 1, y: 0 })).toBe('up');
    expect(directionTo({ x: 1, y: 1 }, { x: 2, y: 1 })).toBe('right');
    expect(directionTo({ x: 1, y: 1 }, { x: 3, y: 1 })).toBeNull();
  });

  it('cada lugar com porta tem um prédio 3D correspondente (exceto arena e masmorra)', () => {
    const buildings = map.structures.filter((s) => s.kind === 'building');
    expect(buildings.map((b) => b.placeId).sort()).toEqual(['academia', 'biblioteca', 'botica', 'ferreiro', 'taverna', 'torre']);
    for (const b of buildings) expect(map.places.find((p) => p.id === b.placeId)?.door).toEqual(b.door);
  });
});

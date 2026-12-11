import { describe, expect, it } from 'vitest';

import { knob, STICK, stickDir, stickVector } from './stick';

describe('direcional de toque: força', () => {
  it('dedo parado dentro da zona morta não anda', () => {
    // O defeito que motivou a zona morta: dedo em vidro treme sozinho e o herói saía andando parado.
    expect(stickVector(0, 0).force).toBe(0);
    expect(stickVector(STICK.dead - 1, 0).force).toBe(0);
    expect(stickVector(8, 8).force).toBe(0);
  });

  it('a força começa em zero na borda da zona morta, sem pulo', () => {
    // O engasgo de antes: passava do limite e a velocidade já saía num quinto do máximo.
    expect(stickVector(STICK.dead, 0).force).toBe(0);
    expect(stickVector(STICK.dead + 1, 0).force).toBeLessThan(0.1);
  });

  it('cresce até 1 no raio e não passa disso', () => {
    expect(stickVector(STICK.radius, 0).force).toBeCloseTo(1, 5);
    expect(stickVector(STICK.radius * 3, 0).force).toBe(1);
    expect(stickVector(0, 500).y).toBeCloseTo(1, 5);
  });

  it('o meio do curso dá meia força', () => {
    const meio = (STICK.dead + STICK.radius) / 2;
    expect(stickVector(meio, 0).force).toBeCloseTo(0.5, 5);
  });

  it('guarda o ângulo: na diagonal cheia os dois lados valem o mesmo', () => {
    const v = stickVector(200, 200);
    expect(v.force).toBe(1);
    expect(v.x).toBeCloseTo(v.y, 5);
    expect(Math.hypot(v.x, v.y)).toBeCloseTo(1, 5);
  });
});

describe('direcional de toque: punho na tela', () => {
  it('segue o dedo enquanto ele está dentro do raio', () => {
    expect(knob(10, -5)).toEqual({ x: 10, y: -5 });
  });

  it('para no raio quando o dedo passa dele', () => {
    const k = knob(300, 0);
    expect(k.x).toBe(STICK.radius);
    // O raio do desenho é o mesmo do cálculo: senão o punho encosta na borda antes de a força chegar ao fim.
    expect(stickVector(300, 0).force).toBe(1);
  });
});

describe('direcional de toque: quatro lados da vila', () => {
  it('dentro da zona morta não escolhe lado nenhum', () => {
    expect(stickDir(0, 0)).toBe(null);
    expect(stickDir(5, 5)).toBe(null);
  });

  it('o maior lado manda', () => {
    expect(stickDir(50, 10)).toBe('right');
    expect(stickDir(-50, 10)).toBe('left');
    expect(stickDir(10, 50)).toBe('down');
    expect(stickDir(10, -50)).toBe('up');
  });

  it('histerese: perto da diagonal mantém o lado que já valia', () => {
    // 'up' continua valendo mesmo com o dedo um pouco mais para a direita: sem isto o herói tremia no lugar.
    expect(stickDir(21, -20, 'up')).toBe('up');
    expect(stickDir(21, -20, 'right')).toBe('right');
  });

  it('mas troca quando o dedo vai mesmo para o outro lado', () => {
    expect(stickDir(50, -5, 'up')).toBe('right');
    expect(stickDir(-50, -5, 'right')).toBe('left');
  });

  it('o dedo voltando para a zona morta solta a direção', () => {
    expect(stickDir(2, -3, 'up')).toBe(null);
  });
});

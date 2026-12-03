/**
 * Ciclo de dia e noite da vila pelo horário real do computador.
 *
 *   04:30–06:30 amanhecer · 06:30–17:00 dia · 17:00–19:00 entardecer · 19:00–04:30 noite
 *
 * `light` vai de 0 (noite) a 1 (dia cheio); `glow` (0..1) é o laranja do amanhecer e do entardecer.
 */
export type DayPhase = 'madrugada' | 'amanhecer' | 'dia' | 'entardecer' | 'noite';

export type Daylight = { light: number; glow: number; phase: DayPhase; hours: number };

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function daylightAt(hours: number): Daylight {
  const h = ((hours % 24) + 24) % 24;
  const up = smooth(4.5, 6.5, h);
  const down = 1 - smooth(17, 19, h);
  const light = Math.min(up, down);
  // Laranja forte no meio da transição, nada no dia cheio nem na noite
  const glow = h < 12 ? Math.max(0, 1 - Math.abs(h - 5.6) / 1.1) : Math.max(0, 1 - Math.abs(h - 18) / 1.2);
  const phase: DayPhase = h < 4.5 ? 'madrugada' : h < 6.5 ? 'amanhecer' : h < 17 ? 'dia' : h < 19 ? 'entardecer' : 'noite';
  return { light, glow, phase, hours: h };
}

/**
 * Hora atual em horas decimais. No modo de teste, `?hora=13.5` na URL fixa a hora (para ver o dia de noite).
 */
export function nowHours(date = new Date()): number {
  if (import.meta.env.VITE_MODO_TESTE === '1' && typeof location !== 'undefined') {
    const forced = new URLSearchParams(location.search).get('hora');
    if (forced !== null && !Number.isNaN(Number(forced))) return Number(forced);
  }
  return date.getHours() + date.getMinutes() / 60;
}

export const PHASE_LABEL: Record<DayPhase, string> = {
  madrugada: 'Madrugada', amanhecer: 'Amanhecer', dia: 'Dia', entardecer: 'Entardecer', noite: 'Noite',
};

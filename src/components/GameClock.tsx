import { useEffect, useState } from 'react';
import { daylightAt, nowHours, PHASE_LABEL } from '../game/dayCycle';

/** Relógio da vila: a hora real do computador e o período do dia (o céu da vila segue a mesma hora). */
export default function GameClock() {
  const [h, setH] = useState(nowHours);
  useEffect(() => {
    const id = window.setInterval(() => setH(nowHours()), 15000);
    return () => window.clearInterval(id);
  }, []);
  const d = daylightAt(h);
  const hh = String(Math.floor(d.hours)).padStart(2, '0');
  const mm = String(Math.floor((d.hours % 1) * 60)).padStart(2, '0');
  const sun = d.light > 0.5;
  return (
    <p className="flex items-center justify-end gap-1.5 font-tome text-sm text-parchment" title="Horário real: o céu da vila acompanha">
      <span aria-hidden className={`inline-block h-3 w-3 ${sun ? 'bg-[#ffd36b] shadow-[0_0_6px_#ffd36b]' : 'bg-[#cfd8ff] shadow-[0_0_6px_#aab8ff]'}`} style={{ clipPath: sun ? 'polygon(30% 0,70% 0,100% 30%,100% 70%,70% 100%,30% 100%,0 70%,0 30%)' : 'polygon(40% 0,100% 0,70% 20%,60% 50%,70% 80%,100% 100%,40% 100%,10% 80%,0 50%,10% 20%)' }} />
      <span>{hh}:{mm}</span>
      <span className="text-xs text-parchment/70">· {PHASE_LABEL[d.phase]}</span>
    </p>
  );
}

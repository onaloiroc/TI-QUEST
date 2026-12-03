import { useNavigate } from 'react-router-dom';
import { Crown, UserCircle2 } from 'lucide-react';
import PxIcon from '../components/PxIcon';
import { useGame } from '../store/gameStore';
import { CLASSES } from '../domain/classes';
import { CLASS_LOOK } from '../domain/appearance';
import SpritePreview from '../components/SpritePreview';
import { levelFromXp, totalXp } from '../domain/progression';
import { ClassBadge, Panel, classColor } from '../components/ui';
import { GM_USER } from '../domain/seed';
import capa from '../assets/ui/gpt_capa.png';

export default function Characters() {
  const characters = useGame((s) => s.characters);
  const ledger = useGame((s) => s.ledger);
  const session = useGame((s) => s.session);
  const loginAsPlayer = useGame((s) => s.loginAsPlayer);
  const loginAsGameMaster = useGame((s) => s.loginAsGameMaster);
  const navigate = useNavigate();
  const isGM = session.role === 'GAME_MASTER';

  return (
    <div className="space-y-6">
      {/* Capa: vila da guilda à noite (arte do time feita no ChatGPT, tools/import_gpt_art.py) */}
      <header className="hud-frame relative overflow-hidden !p-0">
        <img src={capa} alt="Vila da guilda à noite, com o servidor-rack como altar na praça" className="block h-48 w-full object-cover [image-rendering:pixelated] sm:h-64" />
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-4 pb-3 pt-10">
          <h1 className="font-display text-4xl text-[#ffd36b] [text-shadow:0_3px_0_#000] sm:text-5xl">TI QUEST</h1>
          <p className="text-sm text-parchment/85">Escolha seu herói. Perfis de demonstração: em produção a entrada virá do login corporativo (D08).</p>
        </div>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {characters.map((c) => {
          const cls = CLASSES[c.classId];
          const lvl = levelFromXp(totalXp(ledger, c.id));
          const selected = session.characterId === c.id;
          return (
            <article
              key={c.id}
              className={`px-card flex flex-col p-3 transition ${selected ? 'px-card-sel' : 'hover:brightness-110'}`}
            >
              <div className="flex items-start gap-4">
                <div className={`grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-xl bg-black/40 ring-2 ${classColor.ring[cls.color]}`}>
                  <SpritePreview appearance={c.appearance ?? CLASS_LOOK[c.classId]} size={64} crop="portrait" mode="idle" />
                </div>
                <div className="min-w-0">
                  <h2 className={`truncate text-lg font-bold ${classColor.text[cls.color]}`}>{c.employeeDisplayName}</h2>
                  <p className="truncate text-xs text-slate-400">{c.jobTitle}</p>
                  <p className="mt-1 font-display text-xs text-neon-amber">Nível {lvl}</p>
                </div>
              </div>
              <div className="mt-3"><ClassBadge classId={c.classId} /></div>
              {c.title && <p className="mt-2 text-xs text-slate-500">“{c.title}”</p>}
              <div className="mt-auto flex gap-2 pt-4">
                <button
                  className="px-btn flex-1 px-3 py-1 text-sm"
                  onClick={() => {
                    loginAsPlayer(c.id);
                    navigate('/mundo');
                  }}
                >
                  Jogar
                </button>
                <button className="px-btn px-2 py-1" onClick={() => navigate(`/character/${c.id}`)} aria-label={`Ver perfil de ${c.employeeDisplayName}`}>
                  <UserCircle2 className="h-4 w-4" />
                </button>
              </div>
            </article>
          );
        })}

        <button
          onClick={() => navigate('/criar')}
          className="px-card grid min-h-[220px] place-items-center p-5 text-parchment/60 transition hover:text-[#ffd36b]"
        >
          <span className="flex flex-col items-center gap-2"><PxIcon name="mais" className="h-8 w-8" /> Novo personagem</span>
        </button>
      </div>

      <Panel title="Acesso de gestão">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="grid h-12 w-12 place-items-center rounded-xl bg-neon-amber/15 text-neon-amber ring-2 ring-neon-amber/50">
              <Crown className="h-6 w-6" />
            </div>
            <div>
              <p className="font-semibold text-white">{GM_USER.displayName}</p>
              <p className="text-xs text-slate-400">{GM_USER.jobTitle} · configura, atribui e valida. Não é player comum.</p>
            </div>
          </div>
          <button
            className="btn-amber"
            onClick={() => {
              loginAsGameMaster();
              navigate('/');
            }}
          >
            {isGM ? 'Continuar como GM' : 'Entrar como Game Master'}
          </button>
        </div>
      </Panel>

    </div>
  );
}

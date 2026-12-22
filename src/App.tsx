import { Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import Characters from './pages/Characters';
import CharacterProfile from './pages/CharacterProfile';
import ComingSoon from './pages/ComingSoon';
import Grimoire from './pages/Grimoire';
import World from './pages/World';
import Guild from './pages/Guild';
import CharacterCreator from './pages/CharacterCreator';
import SkillTreePage from './pages/SkillTree';
import Missions from './pages/Missions';
import GmConsole from './pages/GmConsole';
import PdiPage from './pages/Pdi';
import { useGame } from './store/gameStore';

function GmOnly({ children }: { children: JSX.Element }) {
  // Guarda apenas de UI. localStorage não é autorização real (seção 14.5).
  const isGM = useGame((s) => s.session.role === 'GAME_MASTER');
  return isGM ? children : <Navigate to="/characters" replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="mundo" element={<World />} />
      <Route path="criar" element={<CharacterCreator />} />
      <Route path="criar/:id" element={<CharacterCreator />} />
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="characters" element={<Characters />} />
        <Route path="character/:id" element={<CharacterProfile />} />
        <Route path="missions" element={<Missions />} />
        <Route path="pdi" element={<PdiPage />} />
        <Route path="skills" element={<SkillTreePage />} />
        <Route path="skills/:id" element={<SkillTreePage />} />
        <Route path="grimorio" element={<Grimoire />} />
        <Route path="battle/pve" element={<Navigate to="/mundo" replace />} />
        <Route path="battle/pvp" element={<Navigate to="/mundo" replace />} />
        <Route path="rewards" element={<ComingSoon title="Conquistas" phase="P1" description="Títulos, badges e cosméticos. Sem recompensas reais (D06)." />} />
        <Route path="leaderboard" element={<ComingSoon title="Temporada" phase="P1" description="Placar recreativo com configurações de privacidade (D12)." />} />
        <Route path="gm" element={<GmOnly><GmConsole /></GmOnly>} />
        <Route path="guilda" element={<GmOnly><Guild /></GmOnly>} />
        <Route path="reports" element={<GmOnly><ComingSoon title="Relatórios" phase="Fase 6" description="Tendência, andamento de PDI, qualidade e participação recreativa — separados." /></GmOnly>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

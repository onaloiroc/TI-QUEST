/**
 * Monstros da Torre do Arauto. Cada chamado aberto vira um monstro; o tipo sai do assunto do chamado
 * e a força sai da dificuldade da missão. Nomes e textos são fictícios (sem dados reais do chamado).
 */
import type { Element, Quest } from './types';
import { difficultyFromPoints } from './tickets';

export type MonsterArchetypeId = 'impressora' | 'autenticacao' | 'bug' | 'latencia' | 'inventario' | 'api503' | 'esquecido';

export type MonsterArchetype = {
  id: MonsterArchetypeId;
  name: string;
  epithet: string;
  weakness: Element;
  /** Ataca de longe (projéteis) ou de perto (golpe com aviso no chão). */
  ranged: boolean;
  /** Velocidade em casas por segundo. */
  speed: number;
  /** Habilidade especial: some e reaparece, chama lacaios ou golpe em área extra. */
  special: 'blink' | 'summon' | 'slam' | 'slow' | null;
  attackName: string;
  criticalName: string;
  /** Cor dos projéteis e avisos. */
  color: string;
  /** Palavras do título do chamado que identificam o tipo (sem acento, minúsculas). */
  keywords: string[];
};

export const ARCHETYPES: Record<MonsterArchetypeId, MonsterArchetype> = {
  impressora: {
    id: 'impressora', name: 'Impressora Fantasma', epithet: 'assombra o andar com folhas em branco', weakness: 'engenho',
    ranged: true, speed: 1.6, special: null, attackName: 'Rajada de Papel', criticalName: 'Atolamento Total', color: '#f4f1e8',
    keywords: ['impressora', 'periferico', 'scanner', 'toner'],
  },
  autenticacao: {
    id: 'autenticacao', name: 'Serpente do Loop', epithet: 'morde a própria cauda a cada login', weakness: 'luz',
    ranged: false, speed: 2.4, special: 'blink', attackName: 'Bote do Token', criticalName: 'Bloqueio de Conta', color: '#57c9a2',
    keywords: ['autentica', 'gpo', 'login', 'senha', 'acesso', 'identidade', ' ad '],
  },
  bug: {
    id: 'bug', name: 'Bug Intermitente', epithet: 'some quando alguém olha', weakness: 'sabedoria',
    ranged: false, speed: 2.8, special: 'blink', attackName: 'Mordida Nula', criticalName: 'Exceção Não Tratada', color: '#ff5ad1',
    keywords: ['bug', 'erro', 'excecao', 'painel', 'sistema', 'tela'],
  },
  latencia: {
    id: 'latencia', name: 'Espectro da Latência', epithet: 'arrasta cada pacote pela névoa', weakness: 'natureza',
    ranged: true, speed: 1.4, special: 'slow', attackName: 'Orbe de Névoa', criticalName: 'Timeout', color: '#7ef0ff',
    keywords: ['rede', 'latencia', 'lentidao', 'wifi', 'internet', 'vpn', 'switch'],
  },
  inventario: {
    id: 'inventario', name: 'Mímico do Almoxarifado', epithet: 'conta o que não existe', weakness: 'sabedoria',
    ranged: false, speed: 1.8, special: 'summon', attackName: 'Mordida de Tampa', criticalName: 'Inventário Fantasma', color: '#e8c14a',
    keywords: ['inventario', 'almoxarifado', 'estoque', 'patrimonio', 'notebook'],
  },
  api503: {
    id: 'api503', name: 'Colosso 503', epithet: 'guarda o portal das integrações', weakness: 'arcano',
    ranged: false, speed: 1.3, special: 'slam', attackName: 'Punho de Timeout', criticalName: 'Indisponibilidade Total', color: '#ff8a3d',
    keywords: ['api', '503', 'integra', 'webhook', 'rastreamento'],
  },
  esquecido: {
    id: 'esquecido', name: 'Ticket Esquecido', epithet: 'cresce a cada dia sem resposta', weakness: 'luz',
    ranged: true, speed: 1.5, special: 'summon', attackName: 'Lembrete Cortante', criticalName: 'SLA Estourado', color: '#d12b4a',
    keywords: [],
  },
};

/**
 * Força do monstro: vida, dano e ritmo. `pace` multiplica o intervalo entre ataques e o preparo do golpe
 * (menor = ataca mais vezes e avisa com menos tempo; o preparo nunca fica abaixo de 0,35 s).
 */
export type MonsterStats = { maxHp: number; damage: number; pace?: number };

/** Força do monstro principal por dificuldade da missão [PROPOSTO — balancear no piloto]. */
export const MONSTER_STATS: Record<Quest['difficulty'], MonsterStats> = {
  EASY: { maxHp: 1100, damage: 16, pace: 0.9 },
  MEDIUM: { maxHp: 1900, damage: 22, pace: 0.8 },
  HARD: { maxHp: 3000, damage: 29, pace: 0.7 },
  BOSS: { maxHp: 5000, damage: 34, pace: 0.66 },
};

const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Escolhe o tipo de monstro a partir do título e da região do chamado. */
export function archetypeFor(text: string): MonsterArchetype {
  const t = ` ${plain(text)} `;
  for (const a of Object.values(ARCHETYPES)) if (a.keywords.some((k) => t.includes(k))) return a;
  return ARCHETYPES.esquecido;
}

export type Monster = { questId: string; title: string; difficulty: Quest['difficulty']; archetype: MonsterArchetype } & MonsterStats;

/** Monstro de um chamado. Com pontuação, a força vem dos pontos (8+ = chefe); `hpMult` enfraquece após derrotas. */
export function monsterFromQuest(q: Pick<Quest, 'id' | 'title' | 'region' | 'difficulty' | 'points'>, hpMult = 1): Monster {
  const difficulty = q.points !== undefined ? difficultyFromPoints(q.points) : q.difficulty;
  const st = MONSTER_STATS[difficulty];
  return { questId: q.id, title: q.title, difficulty, archetype: archetypeFor(`${q.title} ${q.region}`), maxHp: Math.round(st.maxHp * hpMult), damage: st.damage, pace: st.pace };
}

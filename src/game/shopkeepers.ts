/**
 * Donos dos lugares da vila (T114).
 *
 * Antes toda porta abria o painel sozinha: a praça tinha colegas andando à toa e nenhum rosto atrás do balcão,
 * e o usuário resumiu como "cidade fantasma". Agora cada lugar tem alguém parado na porta, que se apresenta e
 * só então abre a janela — o botão de entrar continua a um clique de distância, então quem já conhece o
 * caminho não perde tempo.
 *
 * O visual sai do mesmo montador LPC do herói (`composeSheet`), então o dono respira e anda com a mesma
 * identidade de classe dos outros (`CLASS_STYLE`). Nada aqui vira XP nem avaliação: é cenário e conversa.
 */
import type { ClassId } from '../domain/types';
import type { Rarity } from '../domain/weapons';
import { CLASS_LOOK, normalizeAppearance, type Appearance } from '../domain/appearance';
import type { PlaceId } from './villageMap';

/**
 * O que o dono enxerga do herói ao falar. Só leitura, e só o que já aparece na interface — nada daqui vira
 * regra de jogo: a conversa comenta o estado, não o muda.
 */
export type VillageState = {
  level: number;
  /** Pontos de habilidade ainda não gastos. */
  skillPoints: number;
  /** Pontos de atributo ainda não distribuídos. */
  attrPoints: number;
  gold: number;
  /** Poções de vida + de mana na mochila. */
  potions: number;
  elixirs: number;
  /** Raridade da arma que está na mão. */
  rarity: Rarity;
  /** Chamados fechados e pontuados, esperando virar monstro. */
  prontos: number;
  /** Chamados ainda em andamento. */
  abertos: number;
};

/** Fala que só aparece quando a situação do herói pede. A primeira que casar é a que ele diz. */
export type Tip = { when: (s: VillageState) => boolean; line: (s: VillageState) => string };

export type Shopkeeper = {
  place: PlaceId;
  /** Nome que aparece em cima da cabeça e no topo da caixa de fala. */
  name: string;
  /** O que ele é na guilda, dito na primeira linha. */
  role: string;
  /** Classe só para o jeito de se mexer (respiração e cadência); não dá poder nenhum. */
  classId: ClassId;
  look: Appearance;
  /** Texto do botão que abre o painel do lugar. */
  enter: string;
  /** Falas de apresentação, uma por linha da caixa. */
  lines: string[];
  /**
   * Frases soltas que ele diz sozinho, em balão, enquanto o herói anda pela vila. Sem condição nenhuma: são
   * curtas de propósito, porque o balão tem duas linhas.
   */
  chatter: string[];
  /** Dicas que dependem do estado do herói. Entram no fim da conversa, no máximo duas. */
  tips: Tip[];
  /**
   * Casa fixa, quando a vaga escolhida sozinha ao lado da porta não serve. Só vale se estiver livre; se
   * estiver ocupada, o dono volta a nascer ao lado da porta.
   */
  spot?: { x: number; y: number };
};

/** As dicas que casam com a situação, da mais específica para a mais geral, no máximo `max`. */
export function tipsFor(dono: Shopkeeper, st: VillageState, max = 2): string[] {
  return dono.tips.filter((t) => t.when(st)).slice(0, max).map((t) => t.line(st));
}

/** Base da classe com uns ajustes, para dois donos nunca saírem idênticos a um colega da praça. */
const look = (base: ClassId, patch: Partial<Appearance> = {}): Appearance =>
  normalizeAppearance({ ...CLASS_LOOK[base], ...patch });

export const SHOPKEEPERS: Shopkeeper[] = [
  {
    place: 'taverna',
    name: 'Brida',
    role: 'taverneira da guilda',
    classId: 'paladino_suporte',
    look: look('paladino_suporte', { body: 'female', skin: 'light', hair: 'long', hairColor: 'ginger', beard: false, outfitColor: 'maroon', cape: null }),
    enter: 'Ver o quadro de chamados',
    lines: [
      'Senta aí. Sou a Brida, taverneira da guilda — e quem anota chamado que chega fora do horário.',
      'O quadro ali do fundo tem tudo que foi aberto no seu nome. Chamado fechado e pontuado vira monstro lá fora.',
      'Bebida é por conta da casa. Chamado reaberto, não.',
    ],
    chatter: [
      'Chamado que chega às seis da tarde não é chamado, é cilada.',
      'Tem gente que fecha o chamado e esquece de pontuar.',
      'A cerveja é sempre a mesma. O chamado é que muda.',
      'Quadro do fundo, sempre. É lá que está o seu nome.',
    ],
    tips: [
      { when: (s) => s.prontos > 0, line: (s) => (s.prontos === 1
        ? 'Tem um chamado seu fechado e pontuado. Lá fora já virou monstro — e monstro parado não dá XP.'
        : `Tem ${s.prontos} chamados seus prontos. Lá fora já viraram monstro — e monstro parado não dá XP.`) },
      { when: (s) => s.prontos === 0 && s.abertos > 0, line: (s) => (s.abertos === 1
        ? 'Seu chamado ainda está em andamento. Dá para treinar contra ele, mas XP só quando fechar.'
        : `Seus ${s.abertos} chamados ainda estão em andamento. Dá para treinar contra eles, mas XP só quando fecharem.`) },
      { when: (s) => s.prontos === 0 && s.abertos === 0, line: () => 'Quadro limpo. Aproveita para descer à Masmorra ou treinar na Arena.' },
    ],
  },
  {
    place: 'academia',
    name: 'Mestre Aurélio',
    role: 'reitor da Academia Arcana',
    classId: 'oraculo_ia',
    look: look('oraculo_ia', { skin: 'light', hair: 'long', hairColor: 'white', beard: true, outfitColor: 'navy', cape: 'navy' }),
    enter: 'Entrar na Academia',
    lines: [
      'Bem-vindo à Academia Arcana. Aurélio, reitor, e já fui estagiário como você.',
      'Aqui se estuda o que a guilda cobra na prova: a trilha do seu PDI, passo por passo.',
      'Ninguém decora feitiço na véspera. Nem documentação.',
    ],
    chatter: [
      'Estudar antes sai mais barato que refazer depois.',
      'O PDI não anda sozinho.',
      'Prova não é pegadinha. É conferência.',
      'Já perdi a conta dos que juravam que sabiam.',
    ],
    tips: [
      { when: (s) => s.level < 3, line: () => 'Você ainda está começando. A trilha do seu PDI é o caminho mais curto para subir — e o único que vale nota.' },
      { when: (s) => s.level >= 3, line: () => 'Marco de PDI concluído também rende ponto de atributo. Nem todo mundo descobre isso a tempo.' },
    ],
  },
  {
    place: 'biblioteca',
    name: 'Edwiges',
    role: 'bibliotecária',
    classId: 'arquimago',
    look: look('arquimago', { hair: 'messy1', hairColor: 'gray', hat: null, glasses: true, outfitColor: 'blue' }),
    enter: 'Abrir o Grimório',
    lines: [
      'Silêncio, por favor. Edwiges, bibliotecária desta casa há mais tempo do que o sistema guarda registro.',
      'O Grimório é onde seus feitiços ficam escritos. Ler é de graça; aprender custa ponto.',
      'E devolva no prazo. O último que não devolveu virou um chamado em aberto.',
    ],
    chatter: [
      'Silêncio, por favor.',
      'Devolve no prazo.',
      'Livro aberto não é livro lido.',
      'Isto aqui é mais antigo que o sistema.',
    ],
    tips: [
      { when: (s) => s.skillPoints > 0, line: (s) => `Você tem ${s.skillPoints} ponto${s.skillPoints > 1 ? 's' : ''} de habilidade parado${s.skillPoints > 1 ? 's' : ''}. Ponto guardado não lança feitiço nenhum.` },
      { when: (s) => s.attrPoints > 0, line: (s) => `E ${s.attrPoints} ponto${s.attrPoints > 1 ? 's' : ''} de atributo por distribuir. Isso é na sua ficha, não aqui.` },
      { when: (s) => s.skillPoints === 0 && s.attrPoints === 0, line: () => 'Nada parado. Volte quando a caça render ponto novo.' },
    ],
  },
  {
    place: 'torre',
    name: 'Sibila',
    role: 'arauta da Torre',
    classId: 'arqueiro_nuvem',
    look: look('arqueiro_nuvem', { hairColor: 'black', cape: 'purple', outfitColor: 'navy' }),
    enter: 'Subir a Torre do Arauto',
    lines: [
      'Subiu tudo isso só para falar comigo? Sou a Sibila, arauta — daqui de cima eu vejo o que está para cair.',
      'A Torre mostra o que a guilda inteira anda fazendo: quem subiu, quem fechou, quem está devendo.',
      'Quando eu toco o sino, alguém esqueceu de avisar que ia mexer em produção.',
    ],
    chatter: [
      'Daqui de cima eu vejo o que está para cair.',
      'Alguém mexeu em produção de novo.',
      'O sino não toca à toa.',
      'Subiu tudo isso só para olhar a vista?',
    ],
    tips: [
      { when: (s) => s.prontos > 1, line: (s) => `${s.prontos} chamados seus prontos ao mesmo tempo. Dá para enfrentar todos de uma vez no Campo dos Chamados.` },
      { when: (s) => s.level >= 5, line: (s) => `Nível ${s.level}. Já aparece no quadro da guilda — para o bem e para o mal.` },
      { when: () => true, line: () => 'A Torre mostra quem subiu, quem fechou e quem está devendo. Olhe antes da revisão semanal.' },
    ],
  },
  {
    place: 'masmorra',
    // Uma casa à direita do pátio: ao lado da porta ele ficava em cima da trilha que desce para a boca (T145).
    spot: { x: 44, y: 22 },
    name: 'Gorm',
    role: 'vigia da Masmorra',
    classId: 'guardiao_firewall',
    look: look('guardiao_firewall', { skin: 'brown', beard: true, hair: 'messy1', hairColor: 'gray', cape: 'charcoal', outfitColor: 'gray' }),
    enter: 'Descer à Masmorra',
    lines: [
      'Para aí. Gorm, vigia desta entrada — lá embaixo é a Masmorra dos Incidentes.',
      'O que mora aí não é chamado de ninguém: nasce sozinho e volta sempre. Serve para treinar e juntar moeda.',
      'Desce quantas vezes quiser, mas a casa tem limite diário. Eu conto.',
    ],
    chatter: [
      'Lá embaixo não tem nome. Tem número.',
      'Eu conto quantas vezes você desce.',
      'Incidente não avisa que vai nascer.',
      'Volta inteiro que eu agradeço.',
    ],
    tips: [
      { when: (s) => s.potions === 0, line: () => 'Sem uma poção na mochila? A Botica fica ali. Não sou eu que te carrego de volta.' },
      { when: (s) => s.potions > 0 && s.rarity === 'comum', line: () => 'Com arma comum dá para descer, mas dói mais. O Osmar resolve isso por moeda.' },
      { when: (s) => s.potions > 0 && s.rarity !== 'comum', line: () => 'Equipado desse jeito, desce quantas vezes o dia deixar. O limite diário é da casa, não meu.' },
    ],
  },
  {
    place: 'arena',
    name: 'Reinaldo',
    role: 'mestre de armas',
    classId: 'cavaleiro_hardware',
    look: look('cavaleiro_hardware', { beard: true, hairColor: 'gray', cape: 'red' }),
    enter: 'Entrar na Arena',
    lines: [
      'Reinaldo, mestre de armas. Se chegou até a cerca, é porque quer apanhar com propósito.',
      'Aqui é duelo: você contra a sombra de um colega ou de um campeão da casa, os dois nivelados. Não vale XP, vale medalha.',
      'Quem não treina na areia, aprende no chamado do cliente.',
    ],
    chatter: [
      'Levanta a guarda.',
      'Erra aqui, não no cliente.',
      'Areia é barata. Chamado reaberto, não.',
      'Mais um que acha que esquiva é de graça.',
    ],
    tips: [
      { when: (s) => s.rarity === 'comum', line: () => 'Treinar com arma comum ensina mais. Só não leve ela para o chamado de verdade.' },
      { when: (s) => s.abertos > 0, line: (s) => (s.abertos === 1
        ? 'Aquele seu chamado em andamento serve de saco de pancada aqui. Treino não vale XP nem tira nada de você.'
        : `Seus ${s.abertos} chamados em andamento servem de saco de pancada aqui. Treino não vale XP nem tira nada de você.`) },
      { when: () => true, line: () => 'Vigor acaba. Esquiva com a barra vazia é queda, não esquiva.' },
    ],
  },
  {
    place: 'ferreiro',
    name: 'Osmar',
    role: 'ferreiro da guilda',
    classId: 'ferreiro_codigo',
    look: look('ferreiro_codigo', { beard: true, hair: 'messy1', hairColor: 'black', outfitColor: 'charcoal', glasses: false }),
    enter: 'Entrar na Forja',
    lines: [
      'Cuidado com a bigorna. Osmar, ferreiro — eu forjo, eu vendo, e eu não visto ninguém.',
      'Peça comprada vai para a mochila. Para vestir, abra o Inventário na tecla I.',
      'Já me pediram elmo que resiste a deploy de sexta. Ainda estou tentando.',
    ],
    chatter: [
      'Cuidado com a bigorna.',
      'Peça comprada não veste sozinha.',
      'Martelo conserta muita coisa. Pressa, não.',
      'Elmo que resista a deploy de sexta eu ainda não fiz.',
    ],
    tips: [
      { when: (s) => s.rarity === 'comum' && s.gold >= 35, line: (s) => `Sua arma ainda é comum e você tem ${s.gold} moedas. Dá para sair daqui melhor do que entrou.` },
      { when: (s) => s.rarity === 'comum' && s.gold < 35, line: () => 'Arma comum e bolso curto. Desce à Masmorra umas vezes que o ouro aparece.' },
      { when: (s) => s.rarity !== 'comum', line: () => 'Essa aí já tem história. Equipamento é no Inventário, tecla I — eu só vendo.' },
    ],
  },
  {
    place: 'botica',
    name: 'Marta',
    role: 'boticária',
    classId: 'alquimista_dados',
    look: look('alquimista_dados', { hair: 'long', hairColor: 'chestnut', outfitColor: 'forest' }),
    enter: 'Entrar na Botica',
    lines: [
      'Entra, entra, mas não encosta nos vidros. Marta, boticária da guilda.',
      'Poção de vida, de mana e elixir. Levar na mochila custa moeda; precisar e não ter custa mais caro.',
      'Elixir é para emergência. Como aquele backup que ninguém testou.',
    ],
    chatter: [
      'Não encosta nos vidros.',
      'Poção vencida também é poção. Mas não venda isso por aí.',
      'Elixir é para emergência.',
      'Mais um que lembra da poção depois de apanhar.',
    ],
    tips: [
      { when: (s) => s.potions === 0, line: () => 'Mochila sem nenhuma poção. Sai daqui com pelo menos duas, me faz esse favor.' },
      { when: (s) => s.potions > 0 && s.potions < 3, line: (s) => (s.potions === 1
        ? 'Uma poção só na mochila. Para chamado de chefe isso acaba no primeiro susto.'
        : `Duas poções na mochila. Para chamado de chefe isso acaba no primeiro susto.`) },
      { when: (s) => s.elixirs === 0 && s.level >= 4, line: () => 'E nenhum elixir. É caro, eu sei — mas é o backup que você torce para nunca precisar.' },
    ],
  },
];

export const SHOPKEEPER_BY_PLACE = new Map(SHOPKEEPERS.map((k) => [k.place, k]));

/** Id do ator na vila. O prefixo separa o dono do colega de verdade, que vem da lista de personagens. */
export const keeperId = (place: PlaceId) => `dono:${place}`;
export const isKeeperId = (id: string) => id.startsWith('dono:');
export const keeperFromId = (id: string) => SHOPKEEPER_BY_PLACE.get(id.slice('dono:'.length) as PlaceId) ?? null;

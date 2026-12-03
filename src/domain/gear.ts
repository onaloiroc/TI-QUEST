/**
 * Equipamentos do herói (além da arma): elmo, armadura, botas, luvas, capa, amuleto e anel, na pegada
 * "medieval da TI". Comprados com moedas no Ferreiro (a loja) e equipados no Inventário, um por espaço. Bônus pequenos e só na arena/caça:
 * como moedas e itens, são recreativos e nunca viram XP nem avaliação (D06).
 */
import type { Rarity } from './weapons';

export type GearSlot = 'elmo' | 'armadura' | 'luvas' | 'botas' | 'capa' | 'amuleto' | 'anel';
export const GEAR_SLOTS: GearSlot[] = ['elmo', 'armadura', 'luvas', 'botas', 'capa', 'amuleto', 'anel'];
export const GEAR_SLOT_LABEL: Record<GearSlot, string> = {
  elmo: 'Elmo', armadura: 'Armadura', luvas: 'Luvas', botas: 'Botas', capa: 'Capa', amuleto: 'Amuleto', anel: 'Anel',
};

export type GearId =
  | 'capuz_plantao' | 'elmo_nasal' | 'elmo_headset' | 'elmo_deploy_sexta' | 'coroa_sysadmin' | 'grande_elmo_datacenter'
  | 'gibao_cabo' | 'brigantina_patch' | 'cota_rj45' | 'loriga_legiao' | 'couraca_rack'
  | 'luvas_antiestaticas' | 'bracadeiras_velcro' | 'manoplas_overclock'
  | 'sandalias_homeoffice' | 'botas_campo' | 'botas_cano_alto' | 'grevas_rack'
  | 'capa_plantao' | 'capa_legado' | 'manto_mudancas' | 'manto_cio'
  | 'amuleto_pendrive' | 'cruz_ping' | 'talisma_cadeado' | 'estrela_uptime' | 'relicario_backup' | 'amuleto_crawler'
  | 'anel_cobre' | 'anel_fibra' | 'anel_token' | 'sinete_root';

/** Bônus de um equipamento (frações: 0.05 = +5%). */
export type GearBonus = {
  /** Vida máxima. */
  hp?: number;
  /** Mana máxima. */
  mana?: number;
  /** Mana recuperada por segundo, somada à regra base. */
  manaRegen?: number;
  /** Redução de dano recebido. */
  armor?: number;
  /** Chance de crítico. */
  crit?: number;
  /** Velocidade de ataque. */
  attackSpeed?: number;
  /** Velocidade de movimento. */
  speed?: number;
  /** Dano, cura e escudo dos poderes. */
  power?: number;
};

export type GearDef = {
  id: GearId;
  slot: GearSlot;
  rarity: Rarity;
  name: string;
  /** Uma linha com a piada de TI da peça. */
  lore: string;
  price: number;
  bonus: GearBonus;
};

/** Catálogo [PROPOSTO — balancear no piloto]. Cada espaço tem peças de todas as raridades; a comum tem 1 bônus, a rara 2 e a épica 3.
 * Bônus reduzidos a 60% em 02/12/2026 (T89): com as 7 peças épicas o chefe ficava fácil no nível 1. */
export const GEAR: Record<GearId, GearDef> = {
  capuz_plantao: {
    id: 'capuz_plantao', slot: 'elmo', rarity: 'comum', name: 'Capuz do Plantão', price: 40,
    lore: 'Couro grosso e um bolso para o celular de sobreaviso. Feito para os chamados da madrugada.',
    bonus: { hp: 7 },
  },
  elmo_headset: {
    id: 'elmo_headset', slot: 'elmo', rarity: 'rara', name: 'Elmo-Headset', price: 140,
    lore: 'Elmo de ferro com fone e microfone embutidos: ouve o usuário sem baixar a guarda.',
    bonus: { hp: 15, armor: 0.02 },
  },
  coroa_sysadmin: {
    id: 'coroa_sysadmin', slot: 'elmo', rarity: 'epica', name: 'Coroa do Sysadmin', price: 320,
    lore: 'As pedras são LEDs de status. Enquanto estiverem verdes, o reino dorme tranquilo.',
    bonus: { hp: 21, armor: 0.02, power: 0.03 },
  },
  gibao_cabo: {
    id: 'gibao_cabo', slot: 'armadura', rarity: 'comum', name: 'Gibão de Cabo Trançado', price: 40,
    lore: 'Sobras de cabo de rede trançadas em camadas. Não para espada, mas segura um tropeço.',
    bonus: { armor: 0.02 },
  },
  cota_rj45: {
    id: 'cota_rj45', slot: 'armadura', rarity: 'rara', name: 'Cota de Malha RJ45', price: 140,
    lore: 'Cada anel da malha é um conector crimpado à mão, no padrão T568B.',
    bonus: { armor: 0.04, hp: 6 },
  },
  couraca_rack: {
    id: 'couraca_rack', slot: 'armadura', rarity: 'epica', name: 'Couraça do Rack', price: 320,
    lore: 'Placas de rack de 19 polegadas com trilhas de circuito gravadas. Refrigeração por convecção.',
    bonus: { armor: 0.07, hp: 12 },
  },
  amuleto_pendrive: {
    id: 'amuleto_pendrive', slot: 'amuleto', rarity: 'comum', name: 'Amuleto do Pendrive', price: 40,
    lore: 'Um pendrive de 4 GB num cordão de couro. Ninguém sabe o que tem dentro, mas todos têm medo de formatar.',
    bonus: { mana: 9 },
  },
  talisma_cadeado: {
    id: 'talisma_cadeado', slot: 'amuleto', rarity: 'rara', name: 'Talismã do Cadeado', price: 140,
    lore: 'Cadeado de bronze com a chave guardada em outro cofre. Segurança em camadas.',
    bonus: { mana: 15, manaRegen: 0.3 },
  },
  relicario_backup: {
    id: 'relicario_backup', slot: 'amuleto', rarity: 'epica', name: 'Relicário do Backup', price: 320,
    lore: 'Guarda uma fita de backup testada e restaurada. A cópia que já salvou o reino uma vez.',
    bonus: { mana: 24, manaRegen: 0.6, power: 0.05 },
  },
  anel_cobre: {
    id: 'anel_cobre', slot: 'anel', rarity: 'comum', name: 'Anel de Cobre Crimpado', price: 40,
    lore: 'Um fio de cobre enrolado no dedo. Conduz bem e não deixa o golpe escapar.',
    bonus: { attackSpeed: 0.02 },
  },
  anel_token: {
    id: 'anel_token', slot: 'anel', rarity: 'rara', name: 'Anel do Token 2FA', price: 140,
    lore: 'Os números no aro mudam a cada 30 segundos. Só quem o usa sabe o próximo golpe.',
    bonus: { crit: 0.02, attackSpeed: 0.03 },
  },
  sinete_root: {
    id: 'sinete_root', slot: 'anel', rarity: 'epica', name: 'Sinete do Root', price: 320,
    lore: 'O selo de quem tem acesso total. Use com moderação e registre tudo no log.',
    bonus: { crit: 0.04, attackSpeed: 0.05, speed: 0.03 },
  },
  elmo_nasal: {
    id: 'elmo_nasal', slot: 'elmo', rarity: 'comum', name: 'Elmo Nasal do N1', price: 70,
    lore: 'Simples, de ferro e com protetor de nariz: aguenta o primeiro atendimento do dia, e o segundo também.',
    bonus: { armor: 0.01 },
  },
  elmo_deploy_sexta: {
    id: 'elmo_deploy_sexta', slot: 'elmo', rarity: 'rara', name: 'Elmo do Deploy de Sexta', price: 200,
    lore: 'Os chifres crescem em quem sobe para produção na sexta às 17h. Dá coragem, não juízo.',
    bonus: { hp: 12, power: 0.02 },
  },
  grande_elmo_datacenter: {
    id: 'grande_elmo_datacenter', slot: 'elmo', rarity: 'epica', name: 'Grande Elmo do Data Center', price: 420,
    lore: 'Fechado como uma sala-cofre: frio, silencioso e com controle de acesso na viseira.',
    bonus: { hp: 18, armor: 0.03, mana: 9 },
  },
  brigantina_patch: {
    id: 'brigantina_patch', slot: 'armadura', rarity: 'comum', name: 'Brigantina dos Patches', price: 80,
    lore: 'Remendada a cada atualização de segurança. Ninguém lembra a cor original.',
    bonus: { hp: 9 },
  },
  loriga_legiao: {
    id: 'loriga_legiao', slot: 'armadura', rarity: 'rara', name: 'Loriga da Legião do Service Desk', price: 220,
    lore: 'Placas em fila, como os chamados: uma cobre a outra e ninguém fica para trás.',
    bonus: { armor: 0.03, attackSpeed: 0.02 },
  },
  luvas_antiestaticas: {
    id: 'luvas_antiestaticas', slot: 'luvas', rarity: 'comum', name: 'Luvas Antiestáticas', price: 50,
    lore: 'Regra número um da bancada: nunca toque na placa sem elas.',
    bonus: { attackSpeed: 0.01 },
  },
  bracadeiras_velcro: {
    id: 'bracadeiras_velcro', slot: 'luvas', rarity: 'rara', name: 'Braçadeiras de Velcro', price: 150,
    lore: 'Feitas das fitas que organizam o rack. Prendem o braço e os cabos soltos.',
    bonus: { attackSpeed: 0.02, crit: 0.01 },
  },
  manoplas_overclock: {
    id: 'manoplas_overclock', slot: 'luvas', rarity: 'epica', name: 'Manoplas do Overclock', price: 360,
    lore: 'Placas de aço no braço inteiro. Esquentam, mas batem mais rápido que o clock de fábrica.',
    bonus: { attackSpeed: 0.02, crit: 0.02, power: 0.02 },
  },
  sandalias_homeoffice: {
    id: 'sandalias_homeoffice', slot: 'botas', rarity: 'comum', name: 'Sandálias do Home Office', price: 30,
    lore: 'Da cama à reunião em trinta segundos. A câmera nunca mostra os pés.',
    bonus: { speed: 0.02 },
  },
  botas_campo: {
    id: 'botas_campo', slot: 'botas', rarity: 'comum', name: 'Botas do Técnico de Campo', price: 60,
    lore: 'Couro gasto de tanto subir escada de prédio sem elevador.',
    bonus: { hp: 6 },
  },
  botas_cano_alto: {
    id: 'botas_cano_alto', slot: 'botas', rarity: 'rara', name: 'Botas de Cano Alto do Cabeamento', price: 160,
    lore: 'Para andar no entreforro e no piso elevado sem tropeçar em cabo.',
    bonus: { speed: 0.02, armor: 0.01 },
  },
  grevas_rack: {
    id: 'grevas_rack', slot: 'botas', rarity: 'epica', name: 'Grevas do Rack', price: 360,
    lore: 'Botas de placa no mesmo grafite da couraça, com LED lilás no tornozelo.',
    bonus: { armor: 0.02, speed: 0.02, hp: 9 },
  },
  capa_plantao: {
    id: 'capa_plantao', slot: 'capa', rarity: 'comum', name: 'Capa do Plantão', price: 60,
    lore: 'Verde-escura e quente: a madrugada no NOC é fria.',
    bonus: { hp: 6 },
  },
  capa_legado: {
    id: 'capa_legado', slot: 'capa', rarity: 'rara', name: 'Capa do Sistema Legado', price: 170,
    lore: 'Rasgada e remendada. Ninguém sabe quem fez, mas ninguém tem coragem de desligar.',
    bonus: { armor: 0.02, mana: 6 },
  },
  manto_mudancas: {
    id: 'manto_mudancas', slot: 'capa', rarity: 'rara', name: 'Manto do Comitê de Mudanças', price: 220,
    lore: 'Só quem passou pelo comitê pode usar. A aprovação vem bordada na barra.',
    bonus: { manaRegen: 0.2, power: 0.02 },
  },
  manto_cio: {
    id: 'manto_cio', slot: 'capa', rarity: 'epica', name: 'Manto do CIO', price: 400,
    lore: 'Roxo e dourado, com o orçamento do ano costurado no forro.',
    bonus: { hp: 12, power: 0.03, manaRegen: 0.2 },
  },
  cruz_ping: {
    id: 'cruz_ping', slot: 'amuleto', rarity: 'comum', name: 'Cruz do Ping', price: 60,
    lore: 'Sempre responde, mesmo quando ninguém perguntou.',
    bonus: { mana: 7 },
  },
  estrela_uptime: {
    id: 'estrela_uptime', slot: 'amuleto', rarity: 'rara', name: 'Estrela do Uptime 99,9%', price: 200,
    lore: 'Brilha 364 dias por ano. No outro, tem janela de manutenção.',
    bonus: { manaRegen: 0.3, hp: 6 },
  },
  amuleto_crawler: {
    id: 'amuleto_crawler', slot: 'amuleto', rarity: 'epica', name: 'Amuleto do Web Crawler', price: 380,
    lore: 'Uma aranha de bronze que percorre cada link e acha o que ninguém achou.',
    bonus: { crit: 0.02, power: 0.02, manaRegen: 0.2 },
  },
  anel_fibra: {
    id: 'anel_fibra', slot: 'anel', rarity: 'comum', name: 'Anel de Fibra Óptica', price: 70,
    lore: 'Um fio de luz em volta do dedo. Não dobre demais.',
    bonus: { speed: 0.01 },
  },
};

export const GEAR_LIST: GearDef[] = Object.values(GEAR);

export function gearOfSlot(slot: GearSlot): GearDef[] {
  return GEAR_LIST.filter((g) => g.slot === slot);
}

/** O que o herói tem e o que está usando em cada espaço. */
export type GearSet = { owned: GearId[]; equipped: Partial<Record<GearSlot, GearId>> };
export const EMPTY_GEAR: GearSet = { owned: [], equipped: {} };

/** Soma os bônus das peças equipadas (ignora ids desconhecidos e peças em espaço errado). */
export function gearBonus(equipped: Partial<Record<GearSlot, GearId>>): Required<GearBonus> {
  const out: Required<GearBonus> = { hp: 0, mana: 0, manaRegen: 0, armor: 0, crit: 0, attackSpeed: 0, speed: 0, power: 0 };
  for (const slot of GEAR_SLOTS) {
    const def = GEAR[equipped[slot] as GearId];
    if (!def || def.slot !== slot) continue;
    for (const k of Object.keys(out) as (keyof GearBonus)[]) out[k] += def.bonus[k] ?? 0;
  }
  return out;
}

/** Bônus no formato que o motor da arena recebe (`extra` de createArena/createHunt). */
export function gearExtra(equipped: Partial<Record<GearSlot, GearId>>) {
  const b = gearBonus(equipped);
  return { hp: b.hp, mana: b.mana, manaRegen: b.manaRegen, damageReduction: b.armor, critBonus: b.crit, attackSpeed: b.attackSpeed, speed: b.speed, power: b.power };
}

/** Textos curtos dos bônus, para a interface. */
export function describeBonus(b: GearBonus): string[] {
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const out: string[] = [];
  if (b.hp) out.push(`+${b.hp} de vida`);
  if (b.mana) out.push(`+${b.mana} de mana`);
  if (b.manaRegen) out.push(`+${String(b.manaRegen).replace('.', ',')} de mana/s`);
  if (b.armor) out.push(`${pct(b.armor)} menos dano`);
  if (b.crit) out.push(`+${pct(b.crit)} de crítico`);
  if (b.attackSpeed) out.push(`+${pct(b.attackSpeed)} de velocidade de ataque`);
  if (b.speed) out.push(`+${pct(b.speed)} de velocidade`);
  if (b.power) out.push(`+${pct(b.power)} nos poderes`);
  return out;
}

/** Compra: só se não tiver a peça e houver moedas. Devolve o novo conjunto e o custo, ou null. */
export function buyGear(set: GearSet, gold: number, id: GearId): { set: GearSet; cost: number } | null {
  const def = GEAR[id];
  if (!def || set.owned.includes(id) || gold < def.price) return null;
  return { set: { owned: [...set.owned, id], equipped: { ...set.equipped } }, cost: def.price };
}

/** Equipa uma peça que o herói tem (no espaço dela) ou esvazia um espaço (id null). */
export function equipGear(set: GearSet, slot: GearSlot, id: GearId | null): GearSet | null {
  if (id === null) {
    const equipped = { ...set.equipped };
    delete equipped[slot];
    return { owned: set.owned, equipped };
  }
  const def = GEAR[id];
  if (!def || def.slot !== slot || !set.owned.includes(id)) return null;
  return { owned: set.owned, equipped: { ...set.equipped, [slot]: id } };
}

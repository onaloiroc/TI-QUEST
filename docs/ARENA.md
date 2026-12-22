# Arena — combate em tempo real contra os chamados

Cada chamado do técnico vira um **monstro** na ponte da Torre do Arauto. Na arena o herói **anda livremente,
ataca à vontade gastando mana**, usa os poderes da classe (com tempo de recarga) e bebe poções.

> **Regra do XP (T45):** chamado **fechado e pontuado** no GRTI vira um monstro **acordado**. Derrotá-lo dá
> **10 XP por ponto do chamado**, uma única vez. Quanto mais pontos, mais forte o monstro:
> 1–2 fraco · 3–5 comum · 6–7 perigoso · **8+ chefe**. Chamado em andamento fica **adormecido** (só treino).
> Cada derrota deixa o monstro 25% mais fraco (até metade da vida): o XP não depende de habilidade no jogo.
> Moedas e itens continuam sendo só do jogo (D06).
>
> **Campo dos Chamados (T46):** quando a pessoa acumula chamados prontos, entra num mapa **só dela** com
> todos eles de uma vez (Torre → "Entrar no Campo dos Chamados"). Cada um tem a força da pontuação (60% da
> vida da Torre, porque vêm juntos), etiqueta "+N XP" e, ao cair, já garante o XP, mesmo se o herói morrer
> depois. Derrotou todos = "Campo limpo". Alguns monstros comuns enchem a barra de habilidade. Cada um vê só
> os próprios chamados (no GRTI, o técnico responsável).
>
> **Monstros passivos (T48):** no Campo dos Chamados e na caça, nenhum monstro ataca sozinho. Eles passeiam;
> a luta começa quando o herói acerta um deles, e só aquele reage (sem puxar os vizinhos). Golpes em área
> puxam só quem foi atingido. Se o herói se afastar muito, o monstro desiste.
>
> **Chamado novo na hora (T47):** o GRTI envia um webhook no instante em que o chamado fechado é pontuado
> (manual ou IA); o monstro aparece no mapa do técnico sem recarregar. Começa daqui pra frente (`go_live_at`).

Código: motor em `src/domain/arena.ts` (puro e testado), classes em `src/domain/classes.ts`, poderes em
`src/domain/powers.ts`, itens em `src/domain/items.ts`, monstros em `src/domain/monsters.ts`,
tela em `src/pages/Arena.tsx`, desenho em `src/game/arenaRenderer.ts`, armas em `src/game/weaponArt.ts`,
efeitos em `src/game/battleVfx.ts` (números, tremida) e `src/game/spellFx.ts` (sprites de poderes, escudos e golpes dos chefes, T72).

## Controles

| Ação | Computador | Celular |
|---|---|---|
| Andar | WASD ou setas | arrastar na metade esquerda da tela (joystick) |
| Mirar | mouse | automático (inimigo mais próximo) |
| Ataque básico (combo de 3) | segurar clique ou J | segurar o botão da arma |
| Esquiva | Espaço, Shift ou botão direito | botão de vento |
| Poderes | teclas 1–4 (miram no cursor) | botões de poder |
| Poções | Q (vida), E (mana), R (elixir) | botões à direita |
| Pausar / fugir | Esc | botão de pausa |

## Sensação de combate
- **Combo de 3 golpes:** o 1º e o 2º alternam o lado; o 3º (finalizador) causa quase o dobro de dano,
  empurra, atordoa por um instante e **devolve 5 de mana** quando acerta. O combo reinicia se você parar
  de atacar por ~0,6 s. Enquanto ataca ou conjura, o herói anda pela metade da velocidade.
- **Esquiva (rolamento):** 0,3 s, bem mais rápida que correr, com recarga de 0,85 s. Fica invulnerável no
  meio do rolamento. Se um golpe teria acertado nesse instante, é **esquiva perfeita**: câmera lenta,
  +8 de mana, recarga quase zerada e o próximo ataque básico é crítico garantido (aro dourado no chão).
- **Preparo da arma (T61):** a mana sai no clique, mas o golpe só encosta (ou o projétil só sai) depois do
  preparo de cada arma: livro 0,08 s; espada 0,10 s; cajados 0,11 s; lança, besta e frascos 0,12 s; maça 0,13 s;
  martelo 0,17 s; arco 0,18 s (mais rápido com velocidade de ataque). Esquivar no preparo cancela o golpe.
  O corpo a corpo tem 0,25 casa de folga de alcance para o alvo que se mexeu nesse instante.
- **Comandos guardados:** poder ou esquiva apertados durante um golpe ficam guardados por 0,15 s e saem
  assim que possível.
- **Ao apanhar:** 0,45 s de invulnerabilidade e um empurrão para longe do golpe (o herói pisca).
- **Impacto:** pausa curtinha nos críticos, no finalizador e nos golpes fortes; câmera lenta na esquiva
  perfeita e na vitória; tremor de tela que acumula e se acalma sozinho.
- **Números:** danos no mesmo alvo no mesmo instante viram um número só; dano contínuo aparece em lilás.

## Vigor da esquiva (T89)
A esquiva gasta **vigor** (barra verde, embaixo da mana): 100 no máximo, 34 por esquiva, e volta 26 por segundo
depois de 0,6 s sem esquivar. Dá para encadear duas esquivas; sem vigor, a barra pisca e avisa "sem vigor!".
Esquiva perfeita devolve 18 de vigor (além da mana).

## Mana, poções e moedas
- Cada **ataque básico gasta 2 de mana**; cada poder tem seu custo. A mana volta sozinha (2,5 por segundo).
  Atacando sem parar, a mana acaba. Aí entram as poções, ou é preciso esperar recuperar.
- **Poções**: Vida (+60), Mana (+60), Elixir do Sysadmin (enche as duas). Cada herói começa com 50 moedas,
  3 poções de vida e 3 de mana.
- **Moedas** caem dos lacaios e do monstro principal. Ao vencer, o monstro de um chamado dá a **recompensa
  do dia** (moedas pela dificuldade + uma poção; o chefe também dá elixir). Lutar de novo contra o mesmo
  chamado no mesmo dia dá só 5 moedas, para não virar "farm".
- **Botica** (menu → Botica, tecla B): compra poções com moedas.
- **Treino** libera os 4 poderes, empresta poções e não gasta nem guarda nada.
- Próximo passo (com a Fase 2 do Danilo): missão validada pelo Mestre também dar moedas e itens, além do XP.

## O monstro
- Persegue o herói e **avisa todo golpe no chão** antes de bater. Formas: **leque** (cone à frente),
  **pancada** (círculo em volta), **onda em anel** (seguro bem perto ou bem longe), **investida** (faixa;
  o monstro atravessa), **raio** (faixa longa), **rajada** (linha fina, solta projéteis) e **chuva**
  (três círculos onde você está e para onde parece ir).
- Escolhe o golpe pela distância, **nunca repete o anterior** e alivia os golpes fortes quando sua vida
  está baixa.
- A cada 11 segundos prepara um **golpe crítico** (2,5× o dano): ou um círculo enorme em você, ou a
  **arena inteira vermelha com dois círculos seguros** para onde é preciso correr.
- Chama **lacaios** a cada 6 segundos, até 5 ao mesmo tempo, com um aviso lilás no chão antes de nascerem.
- Cada tipo tem um jeito próprio: a Impressora atira 3 folhas, o Bug e a Serpente somem e reaparecem
  ao lado do herói, o Espectro deixa névoa que deixa lento, o Mímico e o Ticket Esquecido chamam
  lacaios extras e o Colosso golpeia o chão em área.
- Atordoar um chefe dura metade do tempo e cancela o golpe que ele estava preparando.

| Dificuldade | Vida | Dano |
|---|---|---|
| Fraco | 800 | 11 |
| Comum | 1300 | 15 |
| Perigoso | 2000 | 19 |
| Chefe | 3600 | 24 |

| Monstro | Assunto do chamado | Fraqueza | Criatura (LPC) e a referência de TI | Arma |
|---|---|---|---|---|
| Impressora Fantasma | impressora, periférico, scanner, toner | Engenho | esqueleto "papel" com capuz de toner | arco (atira as folhas) |
| Serpente do Loop | autenticação, GPO, login, senha, acesso | Luz | homem-lagarto com cauda (a serpente) | lança |
| Bug Intermitente | bug, erro, exceção, painel, sistema | Sabedoria | **besouro** magenta (o bug de verdade) | mandíbulas |
| Espectro da Latência | rede, latência, Wi-Fi, VPN, switch | Natureza | vampira translúcida que "suga a banda" | cajado de cristal |
| Mímico do Almoxarifado | inventário, almoxarifado, estoque, patrimônio | Sabedoria | homem-rato: "rato de almoxarifado" (e mouse) | martelo |
| Colosso 503 | API, 503, integração, webhook | Arcano | **golem em brasa** (servidor superaquecido): ergue os braços e esmaga o chão | punhos |
| Ticket Esquecido | qualquer outro assunto | Luz | zumbi com armadura vermelha ("processo zumbi") | besta |

Os chefes humanoides usam peças extras (capas, ombreiras, braçais de placa) para não parecerem básicos.
Comuns da caça: Pacote Corrompido (besouro verde), Cookie Velho (troll cor de biscoito), Log Infinito (esqueleto verde),
Spam Alado (morcego) e Driver Fantasma (esqueleto azulado e translúcido). Lacaios: esqueletos.
Invocações: **Golem de Compilação** (golem de pedra e cristal que soca o chão), **Autômato** (esqueleto de latão
com besta) e **Espírito da Rede** (lobos espectrais, os *watchdogs*). Todos animados (T66): andam, preparam o golpe
enquanto o aviso cresce no chão, acertam no contato e caem ao morrer.

Dano no ponto fraco: ×1,5. Inimigo **marcado**: +25% de dano. Crítico: 5% de chance, dano ×2.
O dano cresce com o atributo do elemento da classe e com o nível.

## Armas (equipamento) e poderes (classe)
- **Os poderes são da classe** e não mudam com a arma (níveis 1, 3, 5 e 8).
- **A arma define o ataque básico**: corpo a corpo ou à distância, dano, velocidade, alcance e animação.
- Cada classe usa **2–3 tipos de arma**; a primeira é a **favorita (+10% de dano)**. Todas as armas comuns
  da classe ficam liberadas desde o início; a arma inicial é escolhida na criação do herói.
- **Raridade:** Comum → Rara (+15% de dano, +10% de velocidade) → Épica (+30% de dano, +10% de velocidade
  e um efeito especial). A troca de arma e as melhorias ficam no **Ferreiro** (menu da vila, tecla F).
- **Melhorias vêm de missões validadas pelo Mestre**: missões médias e difíceis dão Rara; chefes e projetos
  difíceis dão Épica (ou o que estiver no campo `weaponReward` da missão). O herói escolhe qual arma da
  classe recebe a melhoria. Funciona sozinho quando a validação da Fase 2 aprovar a missão.

| Tipo | Ataque | Dano | Golpes/s | Comum → Rara → Épica | Efeito épico |
|---|---|---|---|---|---|
| Livro de Magia | À distância | 9 | 2.2 | Livro do Aprendiz → Livro Rúnico → Grimório Ancestral | A magia ricocheteia para mais um inimigo. |
| Cajado | À distância | 12 | 1.8 | Cajado de Carvalho → Cajado do Fluxo → Cajado da Grande Automação | O orbe explode em área ao acertar. |
| Cajado Nodoso | À distância | 13 | 1.8 | Galho Vivo → Cajado de Fibra → Raiz da Topologia | As folhas deixam o alvo lento. |
| Espada e Escudo | Corpo a corpo | 13 | 2 | Espada de Treino → Espada de Regras → Lâmina do Perímetro | O golpe final do combo dá um escudo. |
| Maça e Escudo | Corpo a corpo | 12 | 1.8 | Maça de Ferro → Maça do Atendimento → Maça do SLA Eterno | Cada golpe que acerta recupera um pouco de vida. |
| Martelo | Corpo a corpo | 17 | 1.5 | Martelo de Bancada → Martelo de Refatoração → Martelo do Deploy Final | O golpe final atordoa mais e alcança mais longe. |
| Lança | Corpo a corpo | 15 | 1.7 | Lança de Patrulha → Lança de Manutenção → Lança da Placa-Mãe | Alcance maior. |
| Besta | À distância | 13 | 1.7 | Besta Leve → Besta de Depuração → Besta do Breakpoint | Os virotes atravessam os inimigos. |
| Arco Longo | À distância | 13 | 1.7 | Arco Curto → Arco Longo do Céu → Arco da Tempestade | As flechas atravessam os inimigos. |
| Frascos | À distância | 13 | 1.4 | Frascos de Ensaio → Frascos de Consulta → Frascos de Transmutação | Explosão maior que deixa os inimigos lentos. |

### Como cada arma se mexe (T62, T63)
As armas são camadas LPC desenhadas quadro a quadro sobre o corpo: ficam sempre na mão. Cada golpe tem
preparo, contato e acompanhamento, e o quadro de contato cai no mesmo instante do dano.

| Arma | Sprite (LPC) | Movimento | Impacto |
|---|---|---|---|
| Espada e Escudo | espada *arming* + escudo *kite* | corte de baixo para cima, com o rastro da própria espada; o escudo acompanha o braço | faíscas; o 3º golpe ganha um segundo corte |
| Maça e Escudo | maça + escudo redondo | ergue por cima da cabeça e esmaga à frente | poeira no chão e estrela de impacto |
| Martelo | martelo (ferramenta) | ergue e esmaga, fica um instante no chão | rachadura, poeira e pedrinhas |
| Lança | lança | recolhe e estoca em linha | linhas de velocidade e faísca na ponta |
| Besta | besta | mira, dispara (o virote sai) e baixa | fumaça na boca |
| Arco Longo | arco + flecha | puxa a corda até a orelha e solta | estalo de luz na mão |
| Cajado | cajado diamante com cristal | ergue e aponta para o alvo | clarão do orbe |
| Cajado Nodoso | cajado nodoso | ergue e aponta para o alvo | folhas voando |
| Livro de Magia | desenho próprio (não há no LPC) | na mão ao andar; ao atacar abre, folheia e flutua à frente | glifos de código subindo |
| Frascos | desenho próprio | na mão real do herói; agita, arremessa por cima e um novo aparece | (o próprio frasco explode) |

Conjurar poder: cajados, livro e frascos erguem as mãos (cajado simples LPC); as outras armas golpeiam.
De manto (sem estocada no LPC), os cajados atacam com o movimento de conjurar.
Poções: o frasco sai da mão real, sobe até a boca e inclina; bolhas da cor da poção sobem em volta do herói.
Frascos do Alquimista (T67): o Erlenmeyer fica na mão, espuma no preparo, é arremessado em **parábola** (girando,
com sombra no chão) e quebra em cacos, respingos e poça da cor do líquido. Poções e frascos usam o pacote
"RPG potions 16x16" (Bonsaiheldin e Borka223, CC-BY-SA 3.0): o mesmo desenho na Botica, nos botões da arena,
no chão quando cai do monstro, na mão e no ar.

## Equipamentos (T60, T75)
Além da arma, o herói usa **elmo, armadura, luvas, botas, capa, amuleto e anel** (32 peças). O **Ferreiro é a loja**:
compra com moedas e a peça vai para a mochila. **Vestir, tirar e trocar de arma é no Inventário** (tecla I).
São recreativos como as moedas: valem só na arena e na caça. Código em `src/domain/gear.ts`.
As peças vestidas **aparecem no herói** (vila e arena), em todas as animações: são camadas LPC adaptadas (T64);
capa e botas do Ferreiro substituem a capa e o calçado da criação.

| Espaço | Comum | Rara | Épica |
|---|---|---|---|
| Elmo | Capuz do Plantão, Elmo Nasal do N1 | Elmo-Headset, Elmo do Deploy de Sexta | Coroa do Sysadmin, Grande Elmo do Data Center |
| Armadura | Gibão de Cabo Trançado, Brigantina dos Patches | Cota de Malha RJ45, Loriga da Legião do Service Desk | Couraça do Rack |
| Luvas | Luvas Antiestáticas | Braçadeiras de Velcro | Manoplas do Overclock |
| Botas | Sandálias do Home Office, Botas do Técnico de Campo | Botas de Cano Alto do Cabeamento | Grevas do Rack |
| Capa | Capa do Plantão | Capa do Sistema Legado, Manto do Comitê de Mudanças | Manto do CIO |
| Amuleto | Amuleto do Pendrive, Cruz do Ping | Talismã do Cadeado, Estrela do Uptime 99,9% | Relicário do Backup, Amuleto do Web Crawler |
| Anel | Anel de Cobre Crimpado, Anel de Fibra Óptica | Anel do Token 2FA | Sinete do Root |

Comum: 1 bônus pequeno (30–80 moedas); rara: 2 (140–220); épica: 3 (320–420). Bônus exatos no Ferreiro e em `gear.ts`.

Cada raridade é um **modelo diferente** de arma (LPC): Espada curta → **espada longa** → **espada de luz**;
Lança → **lança longa** → **lança-dragão**; Arco → **arco recurvo** → **arco grande**; Maça → **mangual**.

## Arena dos Duelos (T150)

Duelo 1x1 em melhor de 3, no prédio da Arena. O rival é a **sombra** de um colega (roupa e arma públicas dele), a sua
própria ou um dos dez campeões da casa, sempre controlada pelo jogo: o colega não participa nem é avisado.

- **Nivelado:** nível 10, arma comum, atributos da classe, todos os poderes; sem equipamento, refino, nível de
  habilidade ou poção. Números em `DUEL` e `CLASS_DUEL_DAMAGE` (`src/domain/duel.ts`).
- **Forças:** Aprendiz, Veterana e Lendária mudam reação, esquiva, mira e descanso. Vida e dano são iguais.
- **Leitura:** tudo o que é do rival tem vermelho no chão (anel, área dos poderes, sombra dos disparos).
- **Placar:** cinco duelos por dia valem medalha; vencer uma força vale também as de baixo. Só a própria pessoa vê.
- **Motor:** dois `ArenaState` espelhados. Mexeu em poder, arma ou dano? Rode `src/domain/duel.test.ts`, que põe as
  dez classes para lutar entre si e falha se uma passar de 85% ou ficar abaixo de 15% de vitórias.

## Sons (T68)
Efeitos e ambientes de pacotes **CC0** do OpenGameArt (rubberduck, artisticdude, Kenney, Wolfgang_, PagDev,
JaggedStone), preparados por `tools/build_audio.py` e tocados por `src/game/audio.ts` (Web Audio):
- cada arma tem o próprio som (corte e lâmina, pancada, martelada no chão, estalo do arco, gatilho da besta,
  magia, frasco quebrando); cada criatura tem voz (ogro, gigante, sombra, fera, inseto, gosma, lobo);
- esquiva, poção (rolha e goles), moedas, sino da esquiva perfeita e do ponto, gongo da vitória e da derrota;
- ambiente: **vila** à noite (grilos e lanternas) com passos do herói e **arena** (masmorra e tochas);
- botão de som (liga/desliga) na vila e na arena; o som só começa depois do primeiro clique (regra do navegador).

| Classe | Armas (★ favorita, +10%) |
|---|---|
| Arquimago da Automação | ★ Livro de Magia, Cajado |
| Guardião do Firewall | ★ Espada e Escudo, Lança |
| Caçador de Bugs | ★ Besta, Arco Longo |
| Ferreiro de Código | ★ Martelo, Maça e Escudo |
| Druida das Redes | ★ Cajado Nodoso, Livro de Magia |
| Paladino do Suporte | ★ Maça e Escudo, Espada e Escudo |
| Alquimista de Dados | ★ Frascos, Livro de Magia |
| Arqueiro da Nuvem | ★ Arco Longo, Besta |
| Oráculo da IA | ★ Livro de Magia, Cajado |
| Cavaleiro do Hardware | ★ Lança, Martelo, Espada e Escudo |


### Poderes por classe

### Arquimago da Automação
| Nv | Poder | Mana | Recarga | Efeito | Na TI |
|---|---|---|---|---|---|
| 1 | Feitiço do Fluxo | 10 | 2s | Runa que atravessa a fila de inimigos e deixa dano contínuo por 3 s. | Automação de rotinas (n8n, scripts) |
| 3 | Gatilho Automático | 22 | 14s | Invoca um autômato que dispara sozinho no inimigo mais próximo por 10 s. | Gatilhos e agendamentos |
| 5 | Loop Infinito | 26 | 10s | Círculo rúnico no ponto escolhido que causa dano e deixa os inimigos lentos por 4 s. | Rotinas recorrentes e filas |
| 8 ★ | Grande Automação | 55 | 30s | Chuva de 8 runas sobre a área escolhida. | Inovação aplicada com automação |

### Guardião do Firewall
| Nv | Poder | Mana | Recarga | Efeito | Na TI |
|---|---|---|---|---|---|
| 1 | Golpe de Bloqueio | 8 | 3s | Golpe largo de espada que empurra os inimigos para trás. | Bloqueio de ameaças |
| 3 | Escudo Firewall | 18 | 12s | Escudo de 50 por 6 s que devolve metade do dano absorvido. | Firewall e regras de acesso |
| 5 | Quarentena | 24 | 12s | Onda de luz que atordoa todos por perto por 1,5 s. | Contenção de incidentes |
| 8 ★ | Bastião | 50 | 35s | Escudo de 140, metade do dano recebido por 8 s e onda atordoante. | Resposta a incidentes |

### Caçador de Bugs
| Nv | Poder | Mana | Recarga | Efeito | Na TI |
|---|---|---|---|---|---|
| 1 | Virote Rastreador | 8 | 2.5s | Virote que persegue o alvo e o marca: +25% de dano recebido por 5 s. | Reproduzir e rastrear defeitos |
| 3 | Rajada de Testes | 14 | 5s | Leque de 5 virotes. | Casos de teste |
| 5 | Armadilha de Breakpoint | 20 | 10s | Armadilha no chão que prende e fere quem pisar por 5 s. | Depuração com breakpoints |
| 8 ★ | Teste de Regressão | 45 | 30s | Por 6 s: ataques 2,5× mais rápidos e todos críticos. | Testes automatizados |

### Ferreiro de Código
| Nv | Poder | Mana | Recarga | Efeito | Na TI |
|---|---|---|---|---|---|
| 1 | Martelada de Refatoração | 9 | 3s | Golpe pesado à frente que atordoa por 0,6 s. | Refatoração |
| 3 | Forja Quente | 16 | 14s | Por 8 s: +50% de dano e ataques mais rápidos. | Boas práticas de código |
| 5 | Merge Sísmico | 24 | 10s | Tremor em volta que fere e deixa os inimigos lentos. | Integração de código (merge) |
| 8 ★ | Golem de Compilação | 50 | 35s | Golem de ferro que luta ao seu lado por 14 s. | Arquitetura de sistemas |

### Druida das Redes
| Nv | Poder | Mana | Recarga | Efeito | Na TI |
|---|---|---|---|---|---|
| 1 | Raiz de Cabo | 9 | 3s | Cabo vivo que prende o alvo por 1,5 s. | Cabeamento estruturado |
| 3 | Malha Mesh | 18 | 12s | Recupera 6 de vida por segundo por 6 s e você corre mais rápido. | Wi-Fi e redes mesh |
| 5 | Tempestade de Pacotes | 26 | 10s | Nuvem de raios no ponto escolhido por 4 s. | Análise de tráfego |
| 8 ★ | Espírito da Rede | 50 | 35s | Dois lobos espirituais caçam os inimigos por 12 s. | Monitoramento de rede |

### Paladino do Suporte
| Nv | Poder | Mana | Recarga | Efeito | Na TI |
|---|---|---|---|---|---|
| 1 | Golpe do Atendimento | 8 | 3s | Golpe de maça que cura você em metade do dano causado. | Atendimento ao usuário |
| 3 | Cura Remota | 22 | 10s | Recupera 40% da vida. | Acesso remoto |
| 5 | Base de Conhecimento | 24 | 12s | Círculo sagrado em você por 5 s: fere inimigos e cura você. | Base de conhecimento |
| 8 ★ | Juramento do SLA | 55 | 40s | Cura total, escudo de 80 e +40% de dano por 8 s. | Cumprimento de SLA |

### Alquimista de Dados
| Nv | Poder | Mana | Recarga | Efeito | Na TI |
|---|---|---|---|---|---|
| 1 | Frasco Volátil | 10 | 2.5s | Frasco que explode em área ao cair. | Limpeza de dados |
| 3 | Consulta Lenta | 18 | 9s | Nuvem tóxica que fere e deixa lento por 5 s. | Otimização de consultas SQL |
| 5 | Elixir de Insight | 0 | 18s | Recupera 30 de mana e dá 35% de chance de crítico por 8 s. | Dashboards e indicadores |
| 8 ★ | Transmutação ETL | 50 | 30s | Dez frascos chovem sobre a área e deixam lentos. | Pipelines de ETL |

### Arqueiro da Nuvem
| Nv | Poder | Mana | Recarga | Efeito | Na TI |
|---|---|---|---|---|---|
| 1 | Flecha Perfurante | 9 | 2.5s | Flecha forte que atravessa todos os inimigos na linha. | Administração de contas na nuvem |
| 3 | Chuva de Flechas | 20 | 9s | Flechas caem sobre a área escolhida por 3 s. | Armazenamento e compartilhamento |
| 5 | Salto Elástico | 10 | 6s | Salto rápido na direção do movimento e corrida acelerada por 3 s. | Escalabilidade |
| 8 ★ | Tempestade na Nuvem | 50 | 30s | Oito raios caem sobre a área e atordoam. | Governança de nuvem |

### Oráculo da IA
| Nv | Poder | Mana | Recarga | Efeito | Na TI |
|---|---|---|---|---|---|
| 1 | Prompt Certeiro | 8 | 2s | Três centelhas rápidas que perseguem o alvo. | Engenharia de prompt |
| 3 | Visão Preditiva | 16 | 14s | Marca todos os inimigos por perto (+25% de dano) e dá 30% de crítico por 6 s. | Avaliação de respostas da IA |
| 5 | Alucinação | 24 | 12s | Onda de ilusões que atordoa por 2 s. | Uso responsável de IA |
| 8 ★ | Singularidade | 50 | 35s | Vórtice que puxa os inimigos e causa dano por 5 s. | Automação com IA |

### Cavaleiro do Hardware
| Nv | Poder | Mana | Recarga | Efeito | Na TI |
|---|---|---|---|---|---|
| 1 | Investida | 10 | 5s | Avança com a lança e fere tudo no caminho. | Atendimento em campo |
| 3 | Giro da Lança | 12 | 5s | Giro completo que fere e empurra quem estiver em volta. | Manutenção preventiva |
| 5 | Armadura de Placa-Mãe | 18 | 14s | Escudo de 60 e 40% menos dano recebido por 8 s. | Montagem e componentes |
| 8 ★ | Sobrecarga de Tensão | 50 | 35s | Descarga elétrica que atordoa todos por perto; seus ataques ficam mais rápidos por 8 s. | Elétrica e energia (nobreak) |

## Balanceamento
`src/domain/arena.test.ts` tem um "jogador automático" que luta sozinho (foge dos avisos e acerta a
esquiva em metade das vezes, como uma pessoa) e garante que todas as 10 classes, no nível 1, vencem
monstros Fracos, e que o Chefe no nível 1 é longo e caro em poções. Na última simulação:
- nível 1: Fraco em ~20 s sem poções; Comum em 30–60 s com algumas; Perigoso apertado; Chefe raro;
- nível 5: tudo vencível; o Chefe leva 50–90 s e muitas poções.
Uma pessoa erra mais o posicionamento que o robô, então na prática deve ser um pouco mais difícil.

Os números são **proposta** (pendência D22). Para ajustar, mude `RULES` (`arena.ts`), `MONSTER_STATS`
(`monsters.ts`), o dano das armas (`classes.ts`) e dos poderes (`powers.ts`) e rode `npm test`.

## Arte
- Heróis: camadas LPC com as animações de andar, conjurar, golpear, estocar e disparar (`docs/ARTE.md`).
- Armas e escudos na arena: camadas LPC adaptadas (`tools/build_lpc_weapons.py` → `src/assets/lpc/weapons/`,
  carregadas por `lpcWeapons.ts`), desenhadas atrás e na frente do corpo no mesmo quadro.
- Ícones das armas (Ferreiro, criação, HUD): pixel art própria por raridade, com detalhes de TI (`weaponArt.ts`).
- Animações de combate: sequência de quadros e contato de cada arma em `weaponMotion.ts`; livro, frasco,
  rastros e impactos em `combatSprites.ts`.
- Ícones do Ferreiro: recortados dos próprios sprites LPC (`lpcIcons.ts`), iguais ao que o herói usa.
- Monstros, lacaios e invocações: criaturas LPC com a arma na mão (`tools/build_lpc_monsters.py` →
  `src/assets/lpc/monsters/`, carregadas por `lpcMonsters.ts`), também na ponte da Torre na vila.
- Projéteis e arena: gerados por código.

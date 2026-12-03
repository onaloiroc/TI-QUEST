# Decisões técnicas — TI QUEST

Registro das hipóteses assumidas na implementação (instrução prioritária do GDD). Cada item referencia a pendência correspondente (D01–D20) quando houver.

## Fase 0 / Fase 1

| # | Decisão | Motivo | Pendência |
|---|---|---|---|
| T01 | React 18 + Vite 6 + TS strict (`noUncheckedIndexedAccess`) + Tailwind 3 + Zustand 5 | Stack proposta no GDD §14.1; versões estáveis e compatíveis entre si | — |
| T02 | `src/domain` sem dependência de React | CombatEngine/Progression precisam ser puras e testáveis (§14.2) e reaproveitáveis em um backend Node futuro | D17 |
| T03 | **XP não é armazenado no personagem** — é sempre `Σ ledger` | Fonte única da verdade; impossível divergir do histórico auditável | — |
| T04 | Ledger idempotente por `characterId + sourceType + sourceId` | "A mesma missão não pode premiar XP duas vezes" (§17.7). Missão em grupo credita cada participante uma vez | D15 |
| T05 | XP de `QUEST`/`ADJUSTMENT` exige `approvedBy`; valor negativo só em `ADJUSTMENT` com justificativa | XP operacional só após validação (§14.2); estorno documentado, nunca apagar | D15 |
| T06 | Curva de XP: acumulado para o nível n = `50·n·(n−1)`; nível máximo 60 | Simples, previsível, testável | **D01** |
| T07 | Atributos = base da classe + 1 por nível acima do 1 (teto 100) | Placeholder até a árvore de skills (Fase 4) influenciar atributos | D10 |
| T08 | Persistência: `localStorage`, chave `ti-quest:state`, `version: 1`; versão incompatível → recarrega a seed | Protótipo sem servidor e sem quebrar a UI após mudança de schema | — |
| T09 | Sessão demo: escolher perfil de jogador ou "Game Master" — sem senha | Perfis locais demo | **D08** |
| T10 | Na criação, o usuário escolhe a classe; depois disso **só o GM altera** | GDD: "classe vinculada ao cargo cadastrado pelo GM". Criação aberta facilita a demo | D14 |
| T11 | Avatares: 8 ícones originais com gradiente (sem upload, sem retratos) | Evita assets de terceiros e dados pessoais | **D19**, D07 |
| T12 | Histórico de XP visível só ao dono e ao GM; nível/classe são públicos | Governança §11.2 | **D20**, D12 |
| T13 | Danilo = "Líder Técnico", sem privilégios; aviso explícito no perfil | Regra de hierarquia §2.1 | **D14** |
| T14 | Fuso de exibição `America/Fortaleza`; timestamps em ISO 8601 | §14.4 | D13 |
| T15 | Seed: ledger inicial gerado pela mesma função `grantXp` usada em produção | A demo não pode "furar" a regra de validação | — |
| T16 | Rotas futuras existem com placeholder "Não implementado · Fase X" | Navegação completa sem simular funcionalidade inexistente | — |
| T17 | Sem logotipo oficial; nome "Grupo Ramos" apenas em texto | Logo depende de arquivo e regras de uso | **D07** |

## Perguntas de negócio ainda abertas (prioridade alta)

- **D01** Tabela de XP por tipo/dificuldade de missão.
- **D02** Pesos do checklist semanal (20/25/25/20/10).
- **D04 / D18** Sistema de chamados de origem (GRTI?) e forma de acesso — ver `INTEGRACAO_GRTI.md`.
- **D08** Login: SSO corporativo (Google/Microsoft) ou contas próprias.
- **D20** Política de visibilidade dos dados individuais.

## Integração com o GRTI (após análise do repositório `DevGarb/GRTI`)

| # | Decisão | Motivo |
|---|---|---|
| T18 | GRTI = fonte da verdade operacional; TI QUEST só **lê** eventos validados | Evita dois sistemas de pontuação concorrentes |
| T19 | Integração via **outbox no Postgres + pull pelo n8n**, não pelos webhooks atuais | Webhooks são disparados pelo navegador e não cobrem o fechamento por IA nem o POP→chamado |
| T20 | Login futuro = Supabase Auth do GRTI; `admin` → GM, `tecnico`/`desenvolvedor` → Player | Resolve D08 sem nova base de usuários |
| T21 | TI QUEST não concede recompensa financeira; o MVP em R$ continua só no GRTI | D06 e para não duplicar premiação |

Pendência **D21** (XP de chamado `Fechado` no GRTI entra automático ou passa pelo GM): **decidida pela T45**: o chamado fechado e pontuado acorda o monstro, e o XP entra ao derrotá-lo, sem nova validação do GM.

## Fase 3 — Arena em tempo real contra os chamados (substitui a batalha por turnos)

| # | Decisão | Motivo |
|---|---|---|
| T22 | Combate **em tempo real**: andar livre, ataque básico à vontade gastando mana, poderes com recarga | Pedido do gestor: jogabilidade mais dinâmica que o turno |
| T23 | Tipo do monstro vem do **assunto** do chamado; força vem da **dificuldade** da missão | Não exige dado novo do GRTI |
| T24 | Golpes do monstro **avisados no chão** antes de bater | Desviar é habilidade; nada de dano "surpresa" |
| T25 | **10 classes** escolhidas pelo gestor, cada uma com arma e ataque (corpo a corpo ou distância) | Substitui as 4 classes iniciais; "Líder Técnico" saiu por soar como cargo |
| T26 | Classes antigas migram: Tecnomante → Arquimago, Guardião → Cavaleiro do Hardware, Engenheiro → Ferreiro de Código, Líder Técnico → Caçador de Bugs | Dados salvos continuam válidos; o GM reatribui se quiser |
| T27 | Ataque básico custa 2 de mana; mana volta 2,5/s | Mana pesa e as poções têm valor, sem travar quem fica sem |
| T28 | Moedas e poções por herói; recompensa do monstro de cada chamado **uma vez por dia** | Evita "farm"; tudo recreativo, fora do ledger |
| T29 | Treino libera os 4 poderes, empresta poções e não guarda saque | Personagens da demo são nível 1–2 |
| T30 | Armas desenhadas por código e presas à mão do herói | As armas LPC têm animações de tamanho diferente; arte própria fica uniforme |
| T31 | Motor puro e determinístico (semente no estado) com jogador automático nos testes | Balanceamento verificável |

| T32 | Pacote de sensação: pausa de impacto, câmera lenta, tremor por trauma, i-frames e empurrão ao apanhar, números somados | Referências: eclipse-game, flare-engine, LittleJS |
| T33 | Esquiva com invulnerabilidade no meio e esquiva perfeita; combo de 3 golpes com finalizador que devolve mana | Habilidade do jogador; mantém o ataque básico gastando mana (pedido do gestor) |
| T34 | Avisos em cone, linha, anel, chuva e área segura; escolha ponderada sem repetir golpe | Variedade de padrões do chefe |
| T35 | Do rAthena só ideias de mecânica (IA por estados/condições, conjuração, estados negativos); nada de sprites ou código | Arte do Ragnarok é da Gravity; código do rAthena é GPL-3 |

| T36 | Poderes ficam na classe; a arma é equipamento e define só o ataque básico | Decisão do gestor (entrevista) |
| T37 | Cada classe usa 2–3 tipos de arma; a favorita dá +10%; as comuns da classe vêm liberadas | Mantém a fantasia da classe sem limitar o estilo de jogo |
| T38 | Raridade Comum/Rara/Épica vinda de missões validadas (regra padrão ou `weaponReward` na missão) | Progressão do equipamento ligada ao trabalho real, não a moedas |
| T39 | Orbe virou Livro de Magia | Pedido do gestor |

| T40 | Atributos de combate separados dos atributos da TI (PDI); pontos do mês guardam só o número | Evita confundir jogo com avaliação; nenhum dado de saúde no jogo |
| T41 | Pontos de habilidade só pela caça, com limite diário (30) aplicado no servidor quando houver | O jogo não pode competir com o expediente |
| T42 | Telemetria das provas: aviso + aceite, só durante a prova, indício para conversa (não punição automática), retenção de 90 dias | LGPD e boa-fé |
| T43 | Gabarito das provas fora do cliente no servidor; nota calculada no banco | Evita consulta ao gabarito pelo navegador |
| T44 | Outbox do GRTI ganha `ticket.assigned`; título do chamado desligado por padrão | Monstro nasce ao atribuir; título pode ter nome de pessoa |
| T45 | XP de chamado = **10 × pontos**, coletado ao **derrotar o monstro** do chamado fechado (uma vez); força pela pontuação, **8+ = chefe**; chamado aberto fica adormecido (treino); cada derrota enfraquece 25% (mín. 50%); chamados saem da caça | Pedido do gestor: XP na hora da vitória, ligado ao trabalho real; o teto continua sendo o chamado fechado no GRTI |
| T46 | **Campo dos Chamados**: mapa individual com todos os chamados prontos da pessoa; XP garantido por abate; vida a 60% da Torre; derrotas no campo enfraquecem 25% (mín. 50%) | Quem fecha muitos chamados resolve tudo numa caçada só; cada técnico vê só os seus |
| T47 | Integração por **webhook instantâneo**: gatilho no GRTI (chamado fechado + pontuado, manual ou IA) grava na outbox e faz POST assinado (HMAC) via `pg_net` para a edge function; reenvio a cada 2 min pelo `pg_cron`; o jogo recebe pelo Realtime. Começa **daqui pra frente** (`go_live_at`), sem importar chamados antigos. n8n vira opcional | Pedido do gestor: o monstro aparece assim que o chamado é pontuado; a outbox garante auditoria e reenvio |
| T48 | **Monstros passivos**: só reage quem leva dano; sem agressão por proximidade nem em grupo | Pedido do gestor: começar a luta quando quiser, um monstro por vez |


## Equipamentos e animações de combate

| # | Decisão | Motivo |
|---|---|---|
| T60 | **Equipamentos** além da arma: elmo, armadura, amuleto e anel, 3 peças por espaço (Comum/Rara/Épica), comprados com moedas no Ferreiro, na pegada "medieval da TI" (Elmo-Headset, Cota de Malha RJ45, Sinete do Root…). Bônus pequenos (o conjunto épico inteiro: +55 de vida, 15% menos dano, +7% de crítico, +8% de velocidade de ataque). Recreativos: nunca viram XP. Guardados em `gear` sem subir a versão dos dados salvos (falta = vazio) | Dar destino às moedas e identidade TI ao equipamento, sem conflitar com a migração v11 do ramo de missões |
| T61 | **Preparo da arma**: o ataque básico gasta a mana no clique, mas o dano (ou o projétil) sai depois do preparo de cada arma (0,08 s no livro até 0,18 s no arco). A esquiva cancela o golpe preparado. Golpe corpo a corpo tem 0,25 casa de folga de alcance | A animação fica coerente: o número de dano aparece quando a arma encosta. A folga compensa o alvo que se mexe no preparo (o robô dos testes ficou com os mesmos tempos de antes) |
| T62 | **Animação por arma**: cada arma tem sequência de quadros e quadro de contato sincronizados com o motor (maça e martelo erguem e esmagam), impacto próprio (faíscas, rachadura no chão, fumaça, glifos, folhas) e beber poção tem animação | Pedido do time: animação coerente com a arma e os itens |
| T63 | **Armas LPC na arena** (substitui T30 na arena): as armas e escudos vêm do Universal LPC, adaptados por `tools/build_lpc_weapons.py` (raridade por variante de metal + brilho "LED"), desenhados atrás/na frente do corpo no mesmo quadro. Livro e frascos seguem desenhados por código, presos à posição real da mão (anel LPC). Os ícones continuam com arte própria | A arma desenhada à parte e girada ficava "solta" da mão; a camada LPC é feita para cada quadro do corpo. Licenças com atribuição (créditos no jogo) |

| T64 | **Equipamentos visíveis no herói**: cada peça é uma camada LPC adaptada (`tools/build_lpc_gear.py`) que entra na montagem do herói (`resolveLayers`) com a ordem certa (armadura por cima da roupa e por baixo da cabeça; elmo por cima do cabelo, no lugar do chapéu). A vila troca o visual na hora em que se equipa no Ferreiro | Pedido do time: a peça comprada tem que aparecer no personagem, em todas as animações |
| T68 | **Sons e vila nítida**: efeitos por arma e voz por criatura, ambiente da vila e da arena (CC0), botão de som; o desfoque de miniatura (tilt-shift) da vila saiu | Pedido do time: imersão (o desfoque no que está longe quebrava a imersão) |
| T69 | **Arte mais rica**: cada raridade é um modelo diferente de arma LPC; armaduras viram conjuntos (braços, ombreiras, grevas, botas, crista); chefes com capas e peças; golem, besouro e morcego do OpenGameArt para o Colosso, o Golem de Compilação, o Bug e comuns. Pinterest/Google só como referência de estilo: arquivos só de licença livre | Pedido do time: sprites menos básicos, sem copiar arte com direitos (CONTRIBUTING §4.7) |
| T70 | **Inventário e interface em pixel art**: painel Inventário (tecla I) com o herói ao vivo e o que veste (arma e escudo LPC na mão), espaços de equipamento em volta e mochila por categoria; menus, janelas e HUD com o kit Golden UI e ícones da Kyrise; fontes pixeladas (Pixelify Sans e uma gótica pixelada). Som da versão num arquivo só passa a decodificar o áudio embutido sem `fetch` | Pedido do time: ver o que tem fora da loja, e menus com cara de jogo medieval em pixel (não "de site") |
| T71 | **Fonte única do jogo: Jersey 15** (pixel, embutida, OFL) em toda a interface e no canvas; sem itálico/negrito falsos, mínimo 12px. Substitui Inter, Orbitron, IM Fell, Pixelify e a gótica pixelada | Pedido do time: um padrão de fonte pixel que dê para ler. A Pixelify confundia 5 com S nos números |
| T72 | **Poderes e golpes de chefe com sprites** (`spellFx.ts`): efeitos do Flare (CC-BY-SA) pixelizados na densidade do LPC + arte própria (escudos, ossos, pedra com lava, espinhos, presas). O motor só ganha a origem nos eventos (`src`, `eruption`, `shieldHit`, `shieldSrc`) — nenhuma regra de combate mudou | Pedido do time: poderes visuais, não "cores em formatos"; armadilha que parece armadilha; esqueleto que ergue ossos e chefe que ergue pedra |
| T73 | **Projéteis seguem a arma de quem atira**: monstro com arco solta flecha, com besta solta virote, com cajado solta orbe; herói e Autômato também usam flecha/virote em pixel, na altura da mão e com sombra | Revisão dos inimigos um a um: o esqueleto puxava a flecha no arco e soltava folhas brancas; a besta soltava bolas de luz |
| T74 | **Janelas em madeira velha escura** (arte própria em pixel) no lugar da pedra clara do Golden UI | Pedido do time: o fundo do inventário estava claro demais; madeira com marcações medievais |
| T75 | **Ferreiro = loja; Inventário = vestir.** Comprar só põe na mochila (não veste sozinho). Catálogo de 32 peças em 7 espaços (novos: luvas, botas, capa), todas camadas LPC; capa e botas do Ferreiro substituem as da criação | Pedido do time: equipar só pelo inventário e mais opções na loja |
| T76 | **Cajado e livro com gesto coerente**: cajado aponta e dispara da ponta (e levita ao conjurar); livro numa mão e a outra dispara; manto completo nas poses de estocada e disparo | O time achou as animações sem nexo: o cajado do LPC fica parado enquanto os braços se mexem, e o livro flutuava sem relação com as mãos |
| T77 | **Ícones de habilidade em pixel** (recortados do efeito da arena) e **placas de leitura** nos cards | Os ícones de traço fino não combinavam com o medieval; o veio e os pregos da madeira atrapalhavam a leitura |
| T78 | **Arte do time feita no ChatGPT** (kit de janelas, botões, 41 ícones de habilidade e capa), importada por `tools/import_gpt_art.py` (recorte do fundo verde, redução para a grade de pixel). Originais em `tools/art_src/gpt` | O usuário gerou e aprovou a arte ("podemos usar ele mesmo"); substitui a madeira desenhada por código e os ícones recortados dos efeitos |
| T89 | **Monstros mais duros e vigor da esquiva.** Vida/dano/ritmo por dificuldade (Fraco 1100/16, Médio 1900/22, Difícil 3000/29, Chefe 5000/34; `pace` encurta intervalo e preparo, nunca abaixo de 0,35 s); lacaios 45/9; bônus de equipamento a 60%. Esquiva gasta **vigor** (100, 34 por esquiva, volta 26/s depois de 0,6 s; esquiva perfeita devolve 18) | O time achou fácil. Robô de testes, nível 1 sem equipamento: chefe caía em 29/30 lutas com 57% de vida; agora Fraco sempre vence com ~70% de vida, Difícil ~50%, chefe pede nível alto ou equipamento (nv8: 23/30) |
| T82 | **Mais arte do time (ChatGPT)**: barras da HUD em ferro (vida, mana, vigor, escudo), ícones pequenos (moeda, cadeado, pausa, fechar, +/−...), brasões das 10 classes e ícones do menu | Trocar os ícones de traço fino que sobravam |
| T83 | **Animação mais fluida**: o desenho da arena interpola entre os passos do motor (`src/game/interp.ts`; liso em telas de 120/144 Hz); passo do andar pela distância percorrida + ritmo mínimo (o pé acompanha o chão, os grandes não congelam, nada anda para trás); quem está parado respira (tronco desce 1 pixel do LPC); vila sem o quadro parado entre uma casa e outra | O time achou as animações travadas. Causas achadas: sem interpolação, "andando" medido entre desenhos (a perna piscava), quadro de andar ligado à posição x (andava para trás indo para a esquerda), herói e monstros congelados quando parados |
| T84 | **Vila mais viva e com horário real.** Rua dos Ofícios ao sul da estrada com a **Forja do Ferreiro** (chaminé com fumaça, fornalha acesa, bigorna) e a **Botica** (placa de poção): andar até a porta e apertar E abre a loja (o menu continua). Céu, luz, lampiões, janelas, vagalumes e lanternas seguem a **hora do computador** (`src/game/dayCycle.ts`: amanhecer 4h30–6h30, dia, entardecer 17h–19h, noite); relógio na HUD. Prédio fica translúcido quando o herói passa atrás | Pedido do time: lobby mais vivo, lojas no mapa e horário de acordo com a vida real |
| T85 | **Vila maior e viva**: mapa de 48×34 para 62×46 (a vila antiga fica igual no canto); arredores com plantação cercada (trigo, repolho, cenoura) e espantalho, celeiro com feno, pasto com vacas, ovelhas e porcos, galinheiros com galinhas soltas, poço, lago com patos e bancos, pomar, moinho com pás girando; feira na praça, barris, caixotes, canteiros, placas; estradas com meio-fio e trilhas de terra. Tudo em voxel desenhado por código (`villageProps.ts`); bichos andam sozinhos, só visuais. Bonecos a 76% do tamanho | O time achou os bonecos grandes demais para o mapa e pediu ruas mais bem desenhadas, cercas e animais, "algo mais vivo" em 3D |
| T86 | **Bichos da vila em pixel art.** As 5 espécies (vaca, ovelha, porco, galinha, pato) deixaram de ser blocos desenhados por código e viraram sprites, no mesmo esquema dos bonecos: plano inclinado para a câmera, folha de 3 quadros por 4 direções (baixo, esquerda, direita, cima), e a direita sai espelhando a esquerda na importação. O `import_gpt_art.py` ganhou `animals()`; a arte de cenário da arena entrou como original, ainda sem uso | Bicho é criatura, e criatura em HD-2D é sprite, igual aos bonecos: os blocos da T85 destoavam do pixel art 16 bits do resto do jogo |
| T87 | **Prédio é 3D com textura de pixel art, não sprite.** Primeiro os 13 objetos da vila também viraram sprites, e ficou errado: em HD-2D só personagem e bicho são planos; cenário e construção continuam em 3D. Os objetos voltaram ao voxel da T85 e, no lugar deles, as casas ganharam **9 tiles de 32×32** (`src/assets/ui/predios`: parede timber/stone/tower, telha red/blue/purple/stone, porta, janela) que o `hdArt.ts` repinta sobre os canvas das faces assim que a imagem chega (`onHdArtLoad`, com o desenho por código como reserva até lá); o brilho da janela e da porta continua pintado por código, que é ele quem acende à noite. O mapa voltou de 62×46 para **48×34** e os arredores de fazenda (plantação, celeiro, pasto, lago, pomar, moinho) saíram: a vila é só as casas e as ruas. `herds` fica vazio, mas o render dos bichos continua pronto | O usuário achou o mapa grande demais e a parte do celeiro estranha ("vamos deixar só as casas mesmo"), e apontou o erro de fundo: "eles são em 3D, só que com pixel art" |
| T88 | **Arena murada e vila com arvoredo.** A arena trocou a muralha de retângulos por pixel art (`src/assets/ui/arena`, módulo `arenaScenery.ts`): muro, canto, laterais, portão no meio e dois estandartes em volta do chão, com as 4 tochas animadas ladeando o portão; a câmera abriu 0,9 tile de cada lado, 1,7 acima e 0,7 abaixo para a muralha caber. Na vila, o gramado que sobrou da fazenda ganhou arvoredo e pedras espalhados por semente fixa (só onde o quadrado de 3×3 é gramado puro, longe de porta, colega, poste e área de monstro), 7 postes de lampião na beira das estradas (`map.lamps`), mais 14 objetos de rua e uma placa de livro na Biblioteca | A arena era o chão liso com uma faixa marrom; a vila tinha ficado com gramado vazio depois que os arredores saíram (T87), e a Biblioteca mostrava uma caixa branca acesa no lugar do livro |
| T90 | **Retratos dos monstros, faixas de fim de luta e HUD que não se sobrepõe.** Os 7 chefes e as duas invocações com rosto (golem e espírito) ganharam retrato de 48×48 em `src/assets/ui/retratos`, usado na lista da Torre e no canto da barra de vida do chefe (`MonsterFace`). O fim de luta virou faixa de pano: dourada na vitória, rasgada na derrota (`Ribbon`, `src/assets/ui/faixas`), com o texto no meio em corpo proporcional à largura da própria faixa. Os painéis de cima pararam de se cobrir: na vila o herói e a temporada entraram na mesma linha (`justify-between`, relógio sozinho no celular) e, na arena, a barra do chefe recebeu recuo do tamanho dos painéis laterais a partir de `sm` | O usuário mandou a arte e apontou que "dependendo da resolução fica uma em cima da outra": abaixo de ~1128 px o painel do herói cobria o começo da barra do chefe, e abaixo de ~550 px os dois painéis da vila se encavalavam |
| T79 | Missões e Meu PDI sem herói escolhido pedem o herói na própria página (antes voltavam calados para Personagens); menu da vila ganha **Painel** (vai para Minhas missões sem trocar de herói) | O único jeito de escolher herói era "Jogar", e sair da vila deslogava: os links do painel pareciam quebrados |
| T80 | **Backend na VPS**: API própria (`server/api`, Node 22 + Fastify + Postgres da VPS, em container), login com a conta do GRTI (token conferido no Auth do GRTI; Mestre = `has_role_in_org` admin da T.I, sem chave de serviço na VPS), webhook do GRTI direto para a API (HMAC), tempo real por `LISTEN/NOTIFY` + SSE. Regras de jogo reaproveitam `src/domain`. Substitui o caminho Supabase (`server/supabase`) | Pedido do gestor: servidor e banco na VPS da empresa; um só login; nada de segredo do GRTI fora do GRTI |
| T81 | Deploy conforme o inventário da VPS: **stack do Docker Swarm atrás do Traefik existente** (HTTP/2 já ativo na borda; sem Nginx novo), banco `tiquest` com usuário próprio no **Postgres 14 compartilhado** (`postgres_postgres`). Riscos de segurança da VPS registrados em `server/vps/MAPA_VPS.md` | A VPS já roda tudo em Swarm + Traefik; uma peça a menos para manter e atualizar |
| T67 | **Poções e arremesso**: poções e frascos vêm de um pacote CC-BY-SA (OpenGameArt) recolorido; o frasco arremessado faz parábola com sombra e quebra em respingos e poça; poções caídas e botões da arena usam o mesmo desenho | O arremesso parecia um quadrado voando reto; a poção era um retângulo colorido |
| T66 | **Monstros e invocações LPC**: os 7 monstros de chamado, os comuns, os lacaios e as invocações (golem, autômato, lobos) viram criaturas LPC com arma (`tools/build_lpc_monsters.py`), escolhidas por referência de TI. A animação segue o estado do motor: anda, prepara o golpe durante o aviso no chão, acerta no contato e cai ao morrer. A vila usa as mesmas criaturas na ponte | Pedido do time: monstros com animação de ataque, iguais em qualidade aos heróis, e invocações menos básicas |
| T65 | **Ícone = peça vestida**: os ícones de armas e equipamentos são recortados dos próprios sprites LPC já adaptados (elmo sobre uma cabeça, anel na mão, armadura de frente). Livro e frascos mantêm o desenho próprio | O item vendido no Ferreiro tem que ser igual ao que aparece no herói |

Pendência: **D22** — números do combate e preços da Botica são proposta; balancear no piloto.

## Fase 4 — Árvore de skills

| # | Decisão | Motivo | Pendência |
|---|---|---|---|
| T49 | Árvore de 6 nós por classe a partir da trilha da classe (`skillTrack`), uma árvore para cada uma das 10 classes: raiz → dois ramos de dois nós → supremo que exige os dois ramos | Usa os nomes já definidos; forma simples de ler e testar | D10 |
| T50 | Ranks por linha: raiz 3, ramos 3 e 2, supremo 1. Nível mínimo 1 / 2 / 4 / 6. Custo 1 ponto por rank (supremo 2). Cada rank dá +2 no atributo do nó (teto 100) | Dá função real aos atributos (substitui o placeholder de T07 em parte) e mantém o supremo como meta de médio prazo | **D10** |
| T51 | Pontos disponíveis = `skillPoints` do personagem (pontos iniciais) + 1 por nível acima do 1 − pontos gastos. O saldo é sempre calculado, nunca guardado | Mesmo princípio do XP (T03): impossível divergir; subir de nível já libera pontos | **D10** |
| T52 | Só o próprio jogador aprende skills. O GM vê todas as árvores e pode zerar uma (devolve os pontos). Trocar a classe zera a árvore | Classe é do GM (T10); a árvore depende da classe | D14 |
| T53 | Efeito em combate (`combatEffect`) aponta para os poderes da arena, mas ainda é só texto | Aplicar na arena exige balancear junto com a D22; evita simular funcionalidade (T16) | D22 |

A árvore (pontos por nível do herói, bônus nos atributos da ficha) é separada dos **níveis de habilidade** dos poderes, que sobem com pontos da caça (T41). No mundo: árvore na tecla **V**, níveis de habilidade na **K**.

Lembrete: skill é progressão do jogo; não certifica competência, cargo nem promoção (GDD §7.1). O aviso aparece na tela.

## Fase 2 — Missões e checklist

| # | Decisão | Motivo | Pendência |
|---|---|---|---|
| T54 | Ciclo da missão: atribuída/disponível → **em andamento** (jogador inicia) → **aguardando validação** (jogador envia a entrega) → **aprovada**, **ajustes pedidos** (volta para o jogador) ou **rejeitada**. O GM pode cancelar o que não terminou. Regras em `domain/missions.ts` | GDD §4.1. "Ajustes pedidos" evita rejeitar o que só precisa de complemento | — |
| T55 | Entrega em texto, com mínimo de 20 caracteres quando a missão exige evidência. Sem anexos no protótipo | Evidência demonstrativa (GDD Fase 2); anexo exige backend | — |
| T56 | Pedir ajustes, rejeitar e cancelar exigem justificativa (mín. 10 caracteres); aprovar aceita comentário opcional. Toda decisão fica em `quest.history`, que só cresce | Rastreabilidade (§4.1) sem burocracia na aprovação | — |
| T57 | Aprovar credita `xpReward` a **cada** participante pelo ledger (`sourceType: QUEST`, `approvedBy` = GM). Aprovar de novo é recusado pelo status e, se passar, o ledger barra o duplicado | Aceite da Fase 2: XP exatamente uma vez (T04) | D01 |
| T58 | XP de missão nova vem da tabela de exemplo Fácil 100 / Média 200 / Difícil 300 / Chefe 500, e o GM pode trocar o valor | Precisa de um padrão até D01 ser decidida | **D01** |
| T59 | Agenda agrupada pela segunda-feira da semana no horário de Fortaleza (UTC−3 fixo). "Atrasada" = prazo vencido com a missão ainda na vez do jogador | Aguardando validação não é atraso do jogador | — |
| T60 | Checklist semanal com a rubrica de piloto 20/25/25/20/10 em `domain/checklist.ts`. Critério pode ser marcado **não se aplica** (com motivo) e sai da conta. Rascunho editável; validado trava. Exige justificativa geral para validar | Regras de equidade do §8.2 (ausência não pune) | **D02** |
| T61 | Checklist **não gera XP** nem entra em ranking. Só o GM registra; a pessoa vê apenas os próprios checklists validados | D01/D02 em aberto e dado individual (D20) | D01, D20 |

Novas pendências:
- **D24** Contestação do jogador e reabertura de checklist validado (o GDD pede "ajuste documentado pelo GM").
- **D25** Quem mais pode validar missões ("verificador autorizado" do §4.1) e se o mesmo jogador pode validar a missão de um colega.

## Missões ligadas ao PDI

As decisões antigas desta seção sobre chamado do GRTI (XP direto no fechamento, reabertura decidida pelo GM e simulação da outbox no Console GM) foram **substituídas pela T45 e pela T47**: o XP de chamado vem ao derrotar o monstro, e a integração é pelo webhook, com simulador no Console da Guilda. Chamado (TICKET ou BOSS) não passa pelo ciclo de missão nem pela fila de validação do GM.

| # | Decisão | Motivo | Pendência |
|---|---|---|---|
| T62 | Marco do PDI ligado a missões por `linkedPdiMilestoneId`. O status do marco é **calculado**: concluído quando todas as missões ligadas forem aprovadas; em andamento enquanto houver missão aberta; sem missão, vale o rascunho. Canceladas e rejeitadas não contam | Mesmo princípio do XP: derivado, nunca guardado | — |
| T63 | Ao cadastrar missão, o GM pode escolher um marco do PDI de quem vai recebê-la (a missão vira tipo PDI) | O PDI anda pelas missões validadas | — |

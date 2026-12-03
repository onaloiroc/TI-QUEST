# Arte do TI QUEST — ferramentas grátis e como elas se combinam

Estilo da Season 1: **HD-2D**. Os personagens são **sprites** em pixel art; o cenário é **3D** com texturas em pixel art.
Densidade: **32 pixels por casa do mapa** (personagens em quadros de 64×64).

| O quê | Ferramenta (grátis) | Onde entra no jogo |
|---|---|---|
| Personagens e animações | **Universal LPC** (camadas) + tela **Criar Herói** do jogo | `src/assets/lpc/` (camadas) montadas no navegador |
| Retoques em sprites (cor, acessório, expressão) | **Pixelorama** ou **LibreSprite** | o mesmo PNG, mantendo a grade de quadros |
| Prédios 3D | **Blockbench** | `src/assets/models/<lugar>.glb` (ver `src/assets/models/LEIAME.md`) |
| Texturas de parede, telhado, chão | Pixelorama/LibreSprite, ou código em `src/game/hdArt.ts` | `hdArt.ts` hoje; trocável por PNG |

## Personagens (LPC) e a tela de criação

As camadas LPC (corpo, cabeça, olhos, 6 cabelos, barba, túnica, couro, manto, calça, sapato, bota, capa,
chapéu de mago, óculos) ficam em `src/assets/lpc/`, uma folha por camada, preparadas por:

```
python3 -I tools/build_lpc_layers.py <repo_lpc> src/assets/lpc
```

O jogo **monta o herói no navegador** (`src/game/lpcComposer.ts`) a partir da aparência escolhida na tela
**Criar Herói** (`/criar`), recolorindo pele, cabelo e tecidos com as paletas oficiais do LPC.
Para acrescentar uma peça nova: inclua no `tools/build_lpc_layers.py`, rode o script e exponha a opção em
`src/domain/appearance.ts`.

Formato de cada folha (quadros 64×64, 13 colunas × 21 linhas):

| Linhas | Animação | Quadros |
|---|---|---|
| 0–3 | andar (cima, esquerda, baixo, direita) | 9 (o 0 é parado) |
| 4–7 | lançar feitiço (mesma ordem) | 7 |
| 8 | levar dano | 6 |
| 9–12 | golpe (espada, martelo, maça) | 6 |
| 13–16 | estocada (lança, besta) | 8 |
| 17–20 | disparo (arco) | 13 |

O manto de mago não tem estocada nem disparo no LPC; nesses casos o herói usa a animação de feitiço.

## Armas
Pixel art original em `src/game/weaponArt.ts` (32×32, empunhadura embaixo, ponta para cima). A arena prende
a arma à mão do herói e gira para animar o ataque. Para trocar o desenho de uma arma, edite a função dela
ou substitua por um PNG 32×32 feito no Pixelorama/LibreSprite.

Cada raridade tem desenho próprio (Comum: ferro e couro; Rara: LED azul e cabo de rede; Épica: brilho roxo e ouro).
O arco é exceção: desenhado de lado (pontas em cima e embaixo), empunhado no meio.

Hoje esses desenhos servem ao livro e aos frascos (que não existem no LPC). As outras armas usam ícones recortados do próprio sprite LPC (abaixo), para o item vendido ser igual ao que aparece na mão.

### Armas na mão do herói (LPC)
Uma arma desenhada à parte e girada fica "solta" da mão, porque a mão do sprite muda de lugar a cada quadro.
Por isso a arena usa as armas do **Universal LPC**: cada uma é desenhada quadro a quadro sobre o corpo, com
uma camada atrás (`bg`) e outra na frente (`fg`). Preparadas por:

```
python3 -I tools/build_lpc_weapons.py <repo_lpc> src/assets/lpc/weapons
```

O script recorta só as animações usadas, adapta à pegada TI (raridade pela variante de metal do LPC; nas
Raras e Épicas o brilho do metal vira "LED" azul/lilás; peças sem variantes são recoloridas), monta o cajado
diamante com o cristal, calcula a posição da mão em cada quadro (centro do anel LPC) e acrescenta os autores
em `src/assets/lpc/credits.json`.

| Arma | Camadas LPC |
|---|---|
| Espada e Escudo | espada *arming* + escudo *kite* |
| Maça e Escudo | maça + escudo redondo |
| Martelo | ferramenta martelo |
| Lança · Besta · Arco | lança · besta · arco *normal* + flecha |
| Cajado · Cajado Nodoso | cajado diamante + cristal · cajado nodoso (conjurar: cajado simples) |

Livro e frascos não existem no LPC: são desenhados por código e presos à posição real da mão.

### Equipamentos no corpo do herói (LPC)
Elmo, armadura, amuleto e anel são camadas LPC no mesmo layout do herói (13×21 quadros de 64 px),
montadas junto com o corpo, então aparecem em todas as animações. Preparadas por:

```
python3 -I tools/build_lpc_gear.py <repo_lpc> src/assets/lpc
```

| Peça | Base LPC | Adaptação |
|---|---|---|
| Capuz do Plantão | capuz de pano | couro marrom |
| Elmo-Headset | elmo *barbuta* | fones e microfone desenhados na posição da orelha de cada quadro (brinco LPC) |
| Coroa do Sysadmin | coroa dourada | ponta com LED verde |
| Gibão de Cabo Trançado | armadura de couro | azul de cabo de rede |
| Cota de Malha RJ45 | cota de malha | aço com brilho de LED azul |
| Couraça do Rack | armadura de placa | grafite com LED lilás |
| Amuleto / Talismã / Relicário | pingente caixa / oval / amuleto com pedra | azul-pendrive / bronze com LED / latão e pedra roxa |
| Anéis | anel LPC | cobre / prata com LED verde / ouro com LED roxo |

O recolor é por mapa de luz (cada peça tem uma rampa de cores). Elmo, capuz e coroa substituem o chapéu de mago.

### Monstros e invocações (LPC)
As criaturas humanoides do LPC (esqueleto, zumbi, goblin, orc, troll, minotauro, homem-rato, homem-lagarto,
vampiro…) têm as mesmas animações dos heróis e seguram as mesmas armas. Montadas por:

```
python3 -I tools/build_lpc_monsters.py <repo_lpc> src/assets/lpc/monsters
```

Cada criatura é uma folha completa (corpo, cabeça, cauda/asas, roupa recolorida) e usa uma arma de
`build_lpc_weapons.py`. Escolhas com referência de TI (bug = inseto com asas de libélula, rato de almoxarifado,
vampiro que suga a banda, processo zumbi, *watchdogs*) estão em `docs/ARENA.md`. O desenho antigo de
`monsterArt.ts` só aparece enquanto a imagem carrega.

### Criaturas de fora do gerador (OpenGameArt)
`tools/build_extra_monsters.py` converte para a arena (quadros de 64×96, andar/golpe/queda) e recolore:
**golem** (William.Thompsonj) para o Colosso 503 (em brasa) e o Golem de Compilação (pedra e cristal),
**besouro** (Redshrike) para o Bug e o Pacote Corrompido, **morcego** (Evert) para o Spam Alado.
Rode depois de `build_lpc_monsters.py`.

### Sons
`tools/build_audio.py` escolhe, normaliza e converte para MP3 mono os efeitos e ambientes de pacotes CC0 do
OpenGameArt (lista e links no topo do script). O estalo do arco é sintetizado em `src/game/audio.ts`.

### Interface em pixel art
`tools/build_ui.py` recorta o kit **Golden UI** (Michele "Buch" Bucelli, CC-BY-SA 3.0): moldura dos painéis e do HUD
(`.hud-frame`), barra de título com parafusos (`.px-title`), botões (`.px-btn`), espaços de item (`.px-slot`) e as
silhuetas dos espaços de equipamento; e os ícones do menu do pacote da **Kyrise** (CC-BY 4.0). As classes ficam em
`src/index.css` (border-image em 9 partes, sem suavização). Fonte **única**: **Jersey 15**
(SIL OFL 1.1, embutida em `src/assets/fonts/`, sem Google Fonts). Todas as classes antigas (`font-sans`, `font-tome`,
`font-gothic`, `font-fell`, `font-display`, `font-mono`) apontam para ela, e os textos do canvas (dano, nomes na vila)
também. `size-adjust: 125%` deixa a fonte nítida em 12px (cada pixel dela cai num pixel da tela); sem negrito nem itálico
falsos (borram os pixels) e nada menor que 12px. Ela foi escolhida por distinguir 5/S, 2/Z e 0/O: a Pixelify confundia.

### Madeira velha nas janelas (T74)
Fundo das janelas, barra de título e espaços de item em **madeira escura** desenhada por código
(`tools/build_wood_ui.py`): tábuas com veio, nós, juntas e pregos; borda com faixa de ferro, cantoneiras rebitadas
e losangos entalhados; título em viga com friso dourado; espaço de item com aro de ferro (dourado quando escolhido).
O miolo das tábuas se repete (`border-image ... round`), sem esticar. Botões dourados continuam do Golden UI.

### Cajado, livro e manto (T76)
- **Cajado**: as duas mãos apontam o cajado (estocada do LPC), a magia sai da **ponta** e o cajado volta suave
  para a vertical. Ao conjurar poderes, o LPC deixa o cajado parado enquanto os braços se erguem: aqui ele
  **levita** com o gesto e a gema acende. A ponta/gema é achada nos pixels do próprio quadro.
- **Livro**: aberto **numa mão, junto ao peito**; o **outro braço se estica e dispara** (pose de disparo do LPC).
  A magia sai da mão esticada.
- **Manto**: o LPC não tem estocada nem disparo para o manto; `tools/complete_robe.py` completa essas linhas com
  a manga longa e a saia longa do LPC, pintadas com as cores do próprio manto.
- Magias do herói (centelha, orbe, folha, Fluxo, Prompt) viram orbe animado com rastro, saindo da ponta/da mão.

### Ícones de habilidade, barra e placas de leitura (T77)
- `tools/build_power_icons.py`: os 40 ícones de habilidade em pixel, **recortados do próprio efeito** da arena
  (armadilha de urso, ameia, placa de circuito, golem, lobo, chamas, raio…) ou do pacote da Kyrise (pergaminho,
  gema, poção, livro). Substituem os ícones de traço fino. A barra usa as casas com aro de ferro.
- **Placa de leitura** (`.px-card`, `plaque.png`): cards de item (Ferreiro, Botica, Torre, Atributos, Skills) numa
  placa lisa e escura com aro de ferro, para o texto não se misturar com o veio da madeira; aro dourado no destaque.
  O fundo das janelas ficou mais calmo (sem pregos, veio suave).

### Arte do time feita no ChatGPT (T78)
O time gera arte no ChatGPT com fundo verde #00FF00 e sem texto (prompts em `docs/PASSAGEM.md`) e o
`tools/import_gpt_art.py` encaixa: tira o verde ligado à borda e os vãos de verde puro presos na arte, separa as
peças, e reduz cada bloco de pixel da imagem para 1 pixel do jogo (mediana só dos pixels da arte). Em uso: moldura
das janelas (`gpt_panel`), título, botões (normal/cursor/pressionado), placas de leitura, espaços de item, os 41
ícones de habilidade (`ui/powers`, 40×40) e a capa da tela inicial. Crédito: "Time TI QUEST (arte gerada com
ChatGPT)". Os scripts antigos (`build_wood_ui.py`, `build_power_icons.py`) ficam como reserva.

### Fluidez (T83)
- **Interpolação**: o motor anda a 60 passos/s; o desenho põe cada personagem e projétil entre o passo anterior e o
  atual (`src/game/interp.ts`), então o movimento fica liso em qualquer tela.
- **Andar pela distância**: o quadro de andar avança com a distância percorrida (passada proporcional ao tamanho) mais
  um ritmo mínimo de 4 quadros/s. O pé não patina, e golem e chefes lentos não ficam parados num quadro.
- **Respiração**: parado, o tronco (acima da cintura do quadro LPC) desce 1 pixel num ritmo calmo; arma e escudo vão
  junto. Cada monstro respira no seu tempo.
- **Vila**: o herói anda de casa em casa; uma folga de 0,1 s evita o quadro parado entre um passo e outro.
- Conferir com `tools/preview/` (`foe=...` tem "andar quadro a quadro"; `preview-armas` tem `m=idle`).

### Vila: Rua dos Ofícios e horário real (T84)
- `villageMap.ts`: Forja do Ferreiro (pedra, telhado cinza) e Botica (enxaimel, telhado vermelho) ao sul da estrada,
  com a rua passando na frente das portas. Porta + E abre o Ferreiro e a Botica.
- `village3d.ts`: chaminé com fumaça (`smoke`), fornalha com luz que pulsa, bigorna, placas novas (`hdForgeSign`,
  `hdPotionSign` em `hdArt.ts`); prédio translúcido com o herói atrás (`fadeOccluders`).
- `dayCycle.ts`: luz do dia pela hora real (cor do céu e da névoa, luz ambiente, lua que vira sol, janelas e
  lampiões, vagalumes e lanternas só de noite); `GameClock` na HUD. No modo teste, `?hora=18` fixa a hora.

### Arredores da vila em voxel (T85)
`src/game/villageProps.ts` monta em blocos (sem arte de terceiros) o que o mapa (`villageMap.ts`: `props`, `herds`,
tiles `CROP`/`SOIL`/`DIRT`/`ORCHARD`/`PROP`) pede: plantação, pomar, barril, caixote, feno, poço (balde sobe e desce),
banco, barraca da feira, placa, canteiro, espantalho, cocho, galinheiro, celeiro, moinho (pás giram); e bichos que
passeiam, comem e bicam (vaca, ovelha, porco, galinha, pato no lago). Celeiro e moinho ficam translúcidos com o herói
atrás (materiais próprios). Chão: terra arada, trilha de terra e meio-fio de pedra nas estradas (`hdArt.ts`).
No modo teste, `window.__tiquestVila.teleport(x, y)` leva o herói a uma casa (para fotografar).

### Poções e frascos
Vêm do pacote **"RPG potions 16x16"** do OpenGameArt (Bonsaiheldin; frascos com máscara de líquido por Borka223;
CC-BY-SA 3.0, créditos no jogo). O líquido é pintado na máscara com sombra e brilho:

```
python3 -I tools/build_potions.py <potions_9.png> src/assets/items
```

Vida = frasco redondo vermelho, Mana = garrafa azul, Elixir do Sysadmin = frasco grande âmbar e Frascos do
Alquimista = Erlenmeyer na cor da raridade, com 3 quadros de espuma.

### Animações de combate
| Arquivo | O que tem |
|---|---|
| `src/game/lpcWeapons.ts` | Carrega as camadas LPC da arma/escudo e dá a posição da mão em cada quadro |
| `src/game/weaponMotion.ts` | Ordem dos quadros e quadro de contato de cada arma (maça e martelo tocam o golpe ao contrário: erguem e esmagam) |
| `src/game/combatSprites.ts` | Livro (folheando), frasco (borbulhando), rastros, impactos (faíscas, pancada, rachadura no chão, fumaça, glifos de código, folhas, clarão) e poções |
| `src/game/lpcIcons.ts` | Ícones do Ferreiro recortados dos próprios sprites LPC (`src/assets/lpc/icons/`): o item vendido é igual ao vestido |

Retoques feitos no Pixelorama/LibreSprite devem manter essa grade.

### Efeitos dos poderes, escudos e golpes dos chefes (T72)
`src/game/spellFx.ts` desenha com sprites (nada de "círculo colorido") tudo o que os poderes e os chefes fazem; o
motor (`domain/arena.ts`) só informa a origem de cada evento (`src` = id do poder; `eruption` = golpe do monstro com as
formas do aviso; `shieldHit` = escudo segurou/quebrou).

- **Efeitos do Flare** (`tools/build_flare_fx.py`, CC-BY-SA 3.0, flareteam/flare-game): armadilha de urso, gelo,
  abrolhos, terremoto, runas, névoas, raios, faíscas, onda de energia, cura, brilhos, anel de partículas, corte em arco
  (8 direções), flechas caindo/cravadas e orbe. São renders 3D: o script monta a tira com a âncora do Flare
  (`tools/flare_anim.py`), recolore e **pixeliza na densidade do LPC** (32 px por casa, poucas cores, transparência
  em degraus).
- **Arte própria em pixel** (`tools/build_shield_fx.py`): cúpulas de escudo (favo de hexágonos e brilho correndo),
  chamas do Firewall, placa de circuito da Placa-Mãe, ameia do Bastião, cacos do escudo e as erupções que brotam do
  chão em 5 quadros: **ossos** (esqueleto/Impressora), **estalagmite com lava** (Colosso 503), **espinhos de
  sangue** (Ticket Esquecido) e **presas** (Serpente).

| Quem | O que aparece |
|---|---|
| Armadilha de Breakpoint | armadilha de urso abre no chão; quem pisa fica com a mandíbula fechada nos pés; fecha no fim |
| Escudos | cúpula + extra por poder: anel de chamas (Firewall), muralha de ameias (Bastião), placas de circuito orbitando (Placa-Mãe), halo dourado (Juramento); barrinha do escudo, clarão ao segurar golpe, cacos ao quebrar, pisca no fim |
| Zonas | runas girando (Loop, Base de Conhecimento), névoa (Consulta Lenta, Névoa da Latência), nuvem com raios (Tempestade de Pacotes), flechas caindo e cravando (Chuva de Flechas), vórtice (Singularidade) |
| Ondas e golpes | terremoto com pedras (Merge Sísmico), corte em arco na cor do poder (cones), raios caindo (Grande Automação, Tempestade na Nuvem, Sobrecarga), cura e brilhos na conjuração |
| Reforços | mãos em chamas (Forja), brilhos (Regressão, Elixir, Visão), faíscas (Sobrecarga), cura contínua (Mesh) |
| Projéteis | flecha e virote em pixel (penas na cor do dono; a Impressora atira flechas com folha de papel), girados na direção do voo, na altura da mão e com sombra; magia de monstro vira orbe com rastro |
| Chefes | o golpe sai do chão em onda, no formato do aviso: ossos, pedras com lava, gelo, pregos, espinhos de sangue, presas, faíscas de glitch |

### Licença e créditos (obrigatório)
A arte LPC é livre para uso, inclusive comercial, **com atribuição**: o jogo mostra os autores em
**Menu → Créditos**, lidos de `src/assets/lpc/credits.json` (gerado pelo script). Algumas peças são CC-BY-SA/GPL:
desenhos derivados delas seguem a mesma licença. Não remova a tela de créditos.

## Prédios (Blockbench)
Exportar como **glTF binário (.glb)**, base no chão, porta virada para +Z, 1 unidade = 1 casa.
Basta colocar o arquivo com o nome do lugar (`taverna.glb`, `biblioteca.glb`, `torre.glb`, `academia.glb`) e recompilar:
o jogo usa o modelo no lugar do prédio gerado por código, mantendo porta, interação e luzes.

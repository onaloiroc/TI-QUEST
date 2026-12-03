# Passagem de trabalho — equipamentos, combate, arte em pixel e vila

Estado em 03/12/2026, para continuar num chat novo. **Leia isto inteiro antes de mexer.**

## Onde está o trabalho

| O quê | Onde |
|---|---|
| Repositório do time (oficial) | `DevGarb/TI-QUEST` — a `main` já tem equipamentos/combate (PR #1), missões e PDI do Danilo (PR #2) e ajustes do Gabriel (PR #3, #4) |
| **Trabalho mais novo (ainda não está na `main`)** | fork `onaloiroc/TI-QUEST`, branch **`claude/gracious-fermat-ezl8jr`**: 4 commits em cima da `main` atual, sem conflito |
| Branch de trabalho combinada com o time | `Gabriel-TI` no `DevGarb/TI-QUEST`, com PR para a `main` (ver `CLAUDE.md`) |

O que está só no fork (commits em cima de `8f73154`, a `main` de 02/12):
1. **Vigor da esquiva e monstros mais duros** (T89) + arte do ChatGPT na HUD, ícones, brasões e menu (T82).
2. **Animação mais fluida** (T83): interpolação, passo pela distância, respiração.
3. **Forja e Botica no mapa + dia/noite pelo horário real** (T84).
4. **Vila maior e viva** (T85): mapa 62×46, fazenda, pasto, lago, pomar, moinho, bichos.
5. **Bichos em pixel art** (T86): as 5 espécies viraram sprites da arte do ChatGPT, no lugar dos blocos.
6. **Prédios com textura de pixel art e vila menor** (T87): 9 tiles de 32×32 nas paredes, telhados, porta e
   janela; mapa de volta a 48×34, sem os arredores de fazenda. Os objetos soltos voltaram ao voxel.
7. **Arena murada e vila com arvoredo** (T88): muralha, portão, estandartes e tochas animadas em volta da arena;
   bosque, pedras, postes de lampião e mais objetos de rua na vila; placa de livro na Biblioteca.
8. **Retratos, faixas e HUD sem sobreposição** (T90): rosto do monstro na Torre e na barra do chefe, faixa de pano
   no fim da luta, e os painéis de cima deixaram de se cobrir em tela estreita.

### Primeiro passo no chat novo: levar o fork para a `Gabriel-TI`

```bash
git fetch https://github.com/DevGarb/TI-QUEST.git Gabriel-TI main
```

```bash
git checkout -B Gabriel-TI FETCH_HEAD
```

```bash
git pull --no-edit https://github.com/onaloiroc/TI-QUEST.git claude/gracious-fermat-ezl8jr
```

```bash
git push https://github.com/DevGarb/TI-QUEST.git Gabriel-TI
```

Depois o usuário abre o PR `Gabriel-TI` → `main` (ele revisa e faz o merge; **nunca aprovar nem fazer merge**).
Sessões na nuvem não conseguem enviar para o `DevGarb` quando o fork (mesmo nome de repositório) está anexado: nesse
caso o usuário roda os comandos acima no PowerShell dele, numa pasta com o clone.

## Como testar

```bash
npm install
```

```bash
npm run dev:teste
```

Abra `http://localhost:3000` e clique em **Jogar**. No modo teste: 9999 moedas, raridade livre no Ferreiro, selo
"MODO TESTE", `?hora=18` no endereço fixa a hora do dia, e no console `window.__tiquestVila.teleport(x, y)` leva o
herói a uma casa do mapa e `window.__tiquestBus.emit('interact', { kind: 'place', id: 'torre' })` abre um lugar.

Versão de teste num arquivo só (feita na nuvem): https://claude.ai/artifact/VEq9x5AZvRmr6cBgiC6u6U (privada do
usuário; atualizada até o commit `9816809`).

## Regra de ouro da arte (pedido explícito do usuário)

**Não improvisar arte por código quando o resultado vai destoar do padrão.** O padrão visual é pixel art 16 bits
(LPC + arte do time gerada no ChatGPT). Quando uma peça pede desenho de verdade (casas, prédios, animais em pixel,
cenários, retratos, faixas, ícones), **diga ao usuário e mande um prompt pronto para o ChatGPT** (modelo abaixo).
Ele gera, entrega, e a sessão importa. Desenho por código só para coisas simples que combinam (efeitos, brilhos).

Cuidado com **o que é sprite e o que é 3D**: em HD-2D só personagem e bicho são plano inclinado; cenário, objeto
solto e construção continuam em 3D, e o pixel art entra neles como **textura**. Converter os objetos da vila em
sprite (T87) foi erro e teve de ser desfeito.

### Como pedir ao ChatGPT (o usuário cola no chat dele)

Primeira mensagem do chat (fixa o estilo):

```text
Vamos criar arte para um jogo 2D em pixel art chamado TI QUEST: um RPG medieval de fantasia em que tudo faz referência à área de TI (servidores, cabos de rede, chamados, firewall, backup). Visual de jogo de 16 bits, como os sprites LPC (Liberated Pixel Cup): pixels nítidos e grandes, sem anti-aliasing, sem desfoque, sem degradê suave, contorno escuro de 1 pixel, paleta limitada e quente. Luz vindo de cima à esquerda.
Regras para TODAS as imagens deste chat:
- Pixel art de verdade: cada "pixel" deve ser um bloco quadrado bem definido e alinhado a uma grade.
- Fundo de uma cor só, verde chroma puro (#00FF00), sem sombra no chão, sem cenário.
- Nenhum texto, letra, número ou marca d'água na imagem.
- Objetos separados uns dos outros, com espaço entre eles, alinhados numa grade regular.
Responda só "ok" e espere os pedidos.
```

Depois, um pedido por imagem, sempre "Mesmas regras." + o que se quer, em grade. Nunca pedir "no estilo de" jogos ou
artistas. **Arquivos:** imagens mandadas enquanto a sessão está trabalhando chegam só como visualização, sem arquivo;
peça para o usuário reenviar numa mensagem nova quando a sessão estiver parada.

Importar: originais em `tools/art_src/gpt/` e `python3 -I tools/import_gpt_art.py tools/art_src/gpt src/assets/ui`
(tira o verde da borda e os vãos presos, separa as peças, reduz cada bloco de pixel para 1 pixel). Para grades novas,
acrescentar uma chamada `grid_icons(...)` em `main()` com a ordem dos nomes. Crédito: "Time TI QUEST (arte gerada com
ChatGPT)" em `credits.json`.

## Como o usuário trabalha

- Fala português informal, digita rápido. Testa visualmente e dá retorno curto. Gosta de **ver prints/filmagens**.
- Quer **pixel art medieval com referências de TI**, legível, imersivo. Rejeita "cara de site" e ícones modernos.
- Trabalha com Victor e Danilo. Fecha o dia subindo tudo e abrindo PR para a `main`.

## O que foi feito (decisões T60–T85 em `docs/DECISIONS.md`; T79–T80 são do Gabriel)

| Tema | Onde |
|---|---|
| Equipamentos: 32 peças em 7 espaços, visíveis no herói (LPC). Ferreiro só vende; vestir é no Inventário | `domain/gear.ts`, `tools/build_lpc_gear.py`, `pages/GearPanel.tsx`, `pages/InventoryPanel.tsx` |
| Armas LPC na mão, animação por arma; cajado dispara da ponta, livro numa mão e a outra dispara | `game/weaponMotion.ts`, `game/arenaRenderer.ts`, `tools/complete_robe.py` |
| Monstros/invocações LPC; projéteis seguem a arma; poderes com sprites; chefes erguem ossos/pedra/gelo do chão | `game/lpcMonsters.ts`, `game/spellFx.ts`, `tools/build_flare_fx.py`, `tools/build_shield_fx.py` |
| Interface: fonte Jersey 15, janelas/botões/placas/ícones/barras/brasões/capa da arte do ChatGPT | `index.css`, `tools/import_gpt_art.py`, `components/PxIcon.tsx`, `components/ui.tsx` |
| Vigor da esquiva (barra verde) e monstros mais duros, medidos com o robô de testes | `domain/arena.ts` (`RULES.stamina*`), `domain/monsters.ts` (`MONSTER_STATS` com `pace`) |
| Fluidez: interpolação do desenho, passo pela distância, respiração | `game/interp.ts`, `game/arenaRenderer.ts` |
| Vila: Forja e Botica com porta interativa; dia/noite pela hora real e relógio; mapa 62×46 com fazenda | `game/villageMap.ts`, `game/village3d.ts`, `game/dayCycle.ts`, `game/villageProps.ts`, `components/GameClock.tsx` |

## Pendente (em ordem)

1. **Mais variedade de tile de prédio.** As casas já usam os 9 tiles de 32×32 de `src/assets/ui/predios`
   (T87), mas são poucos: toda parede de pedra é igual, e a telha só tem 4 cores. Vale pedir ao ChatGPT uma
   grade nova com parede de tijolo, parede de taipa, telha de palha, porta de taverna e janela com vitral, e
   acrescentar os nomes em `TILES` no `import_gpt_art.py`. Os 13 PNGs de `src/assets/ui/vila` saíram do
   repositório junto com a volta ao voxel; a grade original continua em `tools/art_src/gpt/tiquest_vila_objetos.png`
   e `props()` ainda importa.

2. **Faltam ainda da arte do ChatGPT**: nada urgente. Cenário da arena (T88), retratos dos 7 chefes + golem e
   espírito e as faixas de vitória e derrota (T90) já entraram. O que renderia agora é mais variedade de tile de
   prédio (hoje toda parede de pedra é igual e a telha só tem 4 cores).

3. **Skins de arma** (modelos alternativos do LPC: katana, rapieira, sabre, cimitarra, alabarda, tridente, foice,
   machado, mangual, cajados variados), vendidas no Ferreiro e escolhidas no Inventário; campo opcional no estado.
4. **Pose de defesa com escudo** (herói erguendo o escudo físico com faísca de bloqueio).
5. **Balanceamento** no piloto (D22): o conjunto épico completo ainda deixa o chefe fácil no nível 1 (23/30 vitórias
   do robô). Ajustar `MONSTER_STATS` e os bônus de `gear.ts` com o time.

## Verificação antes de entregar

```bash
npm run lint
```

```bash
npm test
```

```bash
npm run typecheck
```

E filmar o que mudou com `tools/preview/` (`README.md` de lá): poderes, inimigos (inclui "andar quadro a quadro"),
armas (`m=idle` para respiração). Para a vila, `teleport` + print no modo teste.

## Pipeline de arte (só para regenerar os assets; o jogo já tem tudo em `src/assets`)

```bash
git clone --depth 1 --filter=blob:none --sparse https://github.com/LiberatedPixelCup/Universal-LPC-Spritesheet-Character-Generator.git lpc
```

```bash
git -C lpc sparse-checkout set sheet_definitions palette_definitions spritesheets/body spritesheets/head spritesheets/hair spritesheets/torso spritesheets/legs spritesheets/feet spritesheets/arms spritesheets/hat spritesheets/neck spritesheets/cape spritesheets/shoulders spritesheets/shield spritesheets/weapon spritesheets/tools spritesheets/facial spritesheets/eyes spritesheets/beards spritesheets/torso/waist
```

```bash
git clone --depth 1 --filter=blob:none --sparse https://github.com/flareteam/flare-game.git flare
```

```bash
git -C flare sparse-checkout set mods/fantasycore/images/powers mods/fantasycore/animations/powers
```

Ordem dos scripts (Python 3 + Pillow, sempre com `python3 -I`):
`build_lpc_layers.py` → `complete_robe.py` → `build_lpc_weapons.py` → `build_lpc_gear.py` → `build_lpc_monsters.py`
→ `build_extra_monsters.py` → `build_flare_fx.py` → `build_shield_fx.py` → `build_wood_ui.py` →
`build_power_icons.py` → `import_gpt_art.py`. Cada um explica o uso no topo e acrescenta os créditos em
`src/assets/lpc/credits.json`. O OpenGameArt bloqueia acesso automático de algumas sessões: baixar pelo navegador.

# TI QUEST — guia para o Claude Code

RPG gamificado da TI do Grupo Ramos (PDI). React 18 + TypeScript (strict) + Vite + Tailwind + Zustand; vila em
three.js (`src/game/village3d.ts`), arena em Canvas 2D (`src/game/arenaRenderer.ts`) com motor puro e testado
(`src/domain/arena.ts`). Arte LPC/OpenGameArt/Flare adaptada por scripts em `tools/`.

**Leia `docs/PASSAGEM.md` antes de começar**: estado atual, o que está pendente e como testar.

## Comandos

```bash
npm install
npm run dev          # http://localhost:3000
npm run dev:teste    # modo de teste: 9999 moedas, botões de raridade no Ferreiro
npm test             # Vitest
npm run lint
npm run typecheck
npm run build
```

Backend (VPS): `server/api` (Fastify + Postgres), testes com `cd server/api && npm test` (precisa de Postgres).
Deploy: `server/vps/DEPLOY.md`.

## Regras do time

- **Repositório:** `DevGarb/TI-QUEST`. **Nunca envie direto para a `main`**: todo trabalho vai por **PR** para a
  `main`, e o usuário revisa e faz o merge.
- **Branch de trabalho:** `Gabriel-TI`. Antes de começar, `git fetch origin main` e traga a `main` para a branch
  (o Victor e o Danilo também fazem merge nela). Depois do merge de um PR, atualize a `Gabriel-TI` a partir da `main`.
- Não suba a versão dos dados salvos (`STORAGE_VERSION`, hoje v12) sem combinar com o time.
  Estado novo entra como campo opcional com padrão.
- Decisões numeradas em `docs/DECISIONS.md` (Danilo usa T49–T56; este trabalho usa T60 em diante). Toda mudança
  de regra ou de visual importante ganha uma linha lá. Arte e scripts: `docs/ARTE.md`. Combate: `docs/ARENA.md`.
- **Arte só com licença livre** (LPC, OpenGameArt, Flare, CC0/CC-BY/CC-BY-SA/OGA-BY) e crédito em
  `src/assets/lpc/credits.json` (aparece em Menu → Créditos). Pinterest/Google/ChatGPT só como referência de estilo,
  ou imagens que o próprio usuário gerou e entregou. Nunca copiar arte com direitos (CONTRIBUTING §4.7).
- Itens, moedas e equipamentos são recreativos: **nunca viram XP nem avaliação**.

## Padrões visuais (pedidos do usuário)

- **Não improvisar arte por código que destoe do padrão.** Se uma peça pede desenho (casas, animais, cenário,
  retratos, ícones), diga ao usuário e mande um prompt pronto para o ChatGPT; ele gera e entrega, e a sessão importa
  com `tools/import_gpt_art.py` (modelo de prompt em `docs/PASSAGEM.md`).

- Pixel art medieval com referências de TI (nomes como "Elmo do Deploy de Sexta", "Manto do CIO").
- **Fonte única**: Jersey 15 (embutida). Nada de itálico/negrito falso; mínimo 12 px.
- Janelas em madeira escura (`.hud-frame`), títulos `.px-title`, botões `.px-btn`, espaços `.px-slot`, e
  **cards de leitura em placa** (`.px-card`, `.px-card-sel`) para o texto não se misturar com a madeira.
- **Ferreiro só vende; vestir e trocar arma é no Inventário** (tecla I). Comprar não veste sozinho.
- Ícones em pixel (nunca ícones de traço fino de biblioteca): habilidades em `src/assets/ui/powers`.
- Animações coerentes com a arma: conferir quadro a quadro com os harnesses de `tools/preview/` antes de entregar.

## Testar visualmente

`tools/preview/README.md`: harnesses que filmam poderes, inimigos e armas quadro a quadro (precisam do
`npm run dev` rodando). O usuário gosta de ver prints/filmagens do que mudou.

# tiquest-api

Backend do TI QUEST na VPS (T80): Node 22 + Fastify + Postgres. Deploy: [`../vps/DEPLOY.md`](../vps/DEPLOY.md).

```bash
npm install
cp .env.example .env          # preencher
npm run dev                   # http://localhost:8080
npm test                      # precisa de Postgres: TEST_DATABASE_URL=postgres://postgres@localhost:5432/postgres
npm run build && npm start
```

Autenticação: `Authorization: Bearer <access token do GRTI>` (no SSE, `?token=`).

| Rota | Quem | O que faz |
|---|---|---|
| `GET /health` | todos | banco no ar e conexões SSE |
| `GET /api/me` | logado | usuário, se é Mestre e o herói |
| `POST /api/characters` | logado | cria o próprio herói (um por pessoa) |
| `GET /api/characters` | logado | heróis ativos (aparecem na vila) |
| `GET /api/ledger` | dono / Mestre | XP do herói |
| `GET /api/tickets` | dono / Mestre | chamados-monstro com estado (pronto, coletado, aberto) e XP |
| `POST /api/tickets/:id/claim` | dono | derrotou o monstro: XP = 10 × pontos, uma vez |
| `POST /api/grti/events` | GRTI (HMAC) | webhook do chamado (atribuído, fechado, pontuado, reaberto) |
| `GET /api/stream` | dono | SSE: avisa na hora quando um chamado dele muda |
| `POST /api/gm/months/:mes/close` | Mestre | fecha o mês (só faltas injustificadas) |
| `GET /api/months`, `POST /api/months/:id/claim` | dono | check-in do mês |
| `POST /api/hunt` | dono | pontos de habilidade, limite de 30/dia no servidor |
| `GET /api/exams` | logado | provas **sem gabarito** |
| `POST /api/exams/:id/attempts` | dono | envia a prova; nota calculada aqui |
| `GET /api/gm/attempts`, `POST /api/gm/attempts/:id/review` | Mestre | validação das provas |

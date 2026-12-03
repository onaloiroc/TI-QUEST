# Harnesses de filmagem (testes visuais)

Páginas que montam uma arena de mentira e fotografam quadro a quadro, para conferir animações antes de entregar.
Não entram no jogo: só funcionam com o servidor de desenvolvimento.

```bash
npm run dev
```

Depois abra no navegador (ou use os scripts `.cjs` com Playwright, que salvam PNG na pasta atual).

## Poderes, chefes e inimigos — `preview-poderes.html`

| Parâmetro | O que filma |
|---|---|
| `?c=arquimago,guardiao_firewall` | os 4 poderes de cada classe (7 quadros cada) |
| `?boss=impressora,api503&p=slam,ring,critical` | golpes de chefe forçados (`swipe`, `slam`, `ring`, `beam`, `rain`, `charge`, `critical`) |
| `?foe=impressora,pacote,lacaio` | inimigo agindo sozinho: comportamento (6 s), andar quadro a quadro, ataque em câmera lenta e morte |
| `&z=0.6` | zoom |

Classes: `arquimago`, `guardiao_firewall`, `cacador_bugs`, `ferreiro_codigo`, `druida_redes`, `paladino_suporte`,
`alquimista_dados`, `arqueiro_nuvem`, `oraculo_ia`, `cavaleiro_hardware`.
Chefes: `impressora`, `autenticacao`, `bug`, `latencia`, `inventario`, `api503`, `esquecido`.
Comuns: `pacote`, `cookie`, `log`, `spam`, `driver`; e `lacaio`.

## Armas — `preview-armas.html`

| Parâmetro | Valores |
|---|---|
| `w` | `livro`, `cajado`, `cajado_nodoso`, `frascos`, `arco_longo`, `espada_escudo` (lista) |
| `d` | direções: `r` direita, `l` esquerda, `d` baixo, `u` cima (lista) |
| `m` | `combo` (segura o ataque), `cast` (conjura o 1º poder), `walk`, `idle` (parado: respiração) |
| `n`, `dt` | número de quadros e intervalo em segundos (ex.: `n=12&dt=0.05`) |
| `z`, `r` | zoom; raridade (`comum`, `rara`, `epica`) |

## Scripts

```bash
node tools/preview/pw.cjs "c=arquimago" "foe=bug"
```

```bash
node tools/preview/pa.cjs "w=livro,cajado&d=r,d&z=2.2&n=12&dt=0.05"
```

Precisam do Playwright (`npm i -D playwright` e `npx playwright install chromium` na primeira vez).

`inline.py` + `smoke.cjs`: usados na sessão de nuvem para gerar a versão num arquivo só (artifact). No
computador local não precisa: rode `npm run dev:teste` e teste em `http://localhost:3000`.

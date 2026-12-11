# Versões do TI QUEST

A versão aparece no canto inferior esquerdo da vila e na tela de entrada (`v1.0.0 · <commit>`) e em `/api/version`
(`release`). Cada PR sobe a versão no `package.json` com `npm run versao -- patch` (correção) ou `-- minor` (novidade)
e acrescenta uma linha aqui. `major` só quando o Mestre combinar (mudança grande de regra ou de temporada).

## 1.2.0 — 2026-12-11
O jogo no celular, em pé e deitado: não dá mais para dar zoom (nem de pinça nem de dois toques, no Android e no
iPhone), a interface cabe e se lê em 375×812 e em 812×375, e andar virou direcional livre — o dedo encosta em
qualquer ponto da metade esquerda e o controle nasce ali, com zona morta e força que sobe lisa, em vez dos quatro
botõezinhos da vila. O botão de interagir deixou de cobrir os poderes, o painel do herói deixou de tapar o placar
da caça e o resumo da caçada deixou de ser cortado deitado (T146).

## 1.1.0 — 2026-12-10
Vila e arena mais legíveis: entrada da masmorra aberta (o rochedo fica translúcido quando o herói chega perto e a
boca não some mais por cima do herói nem do Gorm, que saiu da trilha), poste fora do meio da rua, quatro variantes
de chão na caça e na raid, e ponteiro próprio — luva de couro na interface e espada na arena, as duas com quadro de
clique (T142–T145).

## 1.0.0 — 2026-12-09
Primeira versão numerada. Junta tudo o que está no ar até o PR #21: vila ao vivo, raid em grupo com XP dividido pelo
dano, atributos do zero (sem Fibonacci) com ponto de atributo na caça, um herói por computador, atualização que tira
todo mundo e pede login na versão nova, antiabuso no servidor, vila com identidade (T110–T133).

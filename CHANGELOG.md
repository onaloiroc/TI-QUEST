# Versões do TI QUEST

A versão aparece no canto inferior esquerdo da vila e na tela de entrada (`v1.0.0 · <commit>`) e em `/api/version`
(`release`). Cada PR sobe a versão no `package.json` com `npm run versao -- patch` (correção) ou `-- minor` (novidade)
e acrescenta uma linha aqui. `major` só quando o Mestre combinar (mudança grande de regra ou de temporada).

## 1.5.0 — 2026-12-22
Arena dos Duelos aberta: luta 1x1 em melhor de 3 contra a sombra de um colega, a sua própria ou um dos dez campeões da
casa, com três forças (Aprendiz, Veterana e Lendária). Os dois entram nivelados: mesmo nível, arma comum, todos os
poderes da classe, sem poção nem equipamento. Vale medalha por classe (30 no total) e título para usar na ficha; não dá
XP, moeda nem item. Cinco duelos por dia valem medalha, o resto é treino (T150).

## 1.4.0 — 2026-12-13
Menu da vila em três grupos (Herói, Vila, Jogo), com aviso em número nos botões que têm algo esperando
(pontos de atributo, de habilidade e da árvore; chamados para coletar e missões com ajuste pedido), a tecla de atalho
no canto do ícone e quatro botões por linha no celular (T148).
Ferreiro: as melhorias de missão que não servem para nenhuma arma (já Rara ou Épica) viram uma linha só, com o motivo,
e cada botão diz o que acontece ("Arco Longo → Rara" ou "Besta · já é Rara").
Masmorra com preço de entrada por nível (100, 200, 300, 400 e 500 moedas de início), ajustado pelo Mestre na coluna
"Entrada" do Console → Masmorra (T149).

## 1.3.0 — 2026-12-13
Níveis da Masmorra: na entrada dos Campos de Caça o herói escolhe o nível (1 a 5 de início), e cada nível deixa
os monstros com mais vida, mais dano, mais rápidos para andar e atacar e em maior número, pagando mais moedas e
material. O Mestre ajusta tudo e cria novos níveis no Console → Masmorra (T147).
Correção: os pontos de atributo gastos não somem mais ao sair e voltar (o gasto salva na hora, o save pendente
sai mesmo com a página fechando, e os pontos da caça seguem o número do servidor).

## 1.2.0 — 2026-12-13
Refino do Ferreiro: equipamentos e armas sobem de +0 a +5 gastando o material do tipo da peça e moedas, e o Mestre
ajusta o preço e o benefício de cada nível no Console → Ferreiro (T146). Inventário dentro da masmorra (tecla I) para
vestir e tirar peças no meio da luta; Árvore de Skills salva no servidor (não some mais ao sair e voltar); câmera da
caça que não esconde o herói atrás dos painéis.

## 1.1.0 — 2026-12-10
Vila e arena mais legíveis: entrada da masmorra aberta (o rochedo fica translúcido quando o herói chega perto e a
boca não some mais por cima do herói nem do Gorm, que saiu da trilha), poste fora do meio da rua, quatro variantes
de chão na caça e na raid, e ponteiro próprio — luva de couro na interface e espada na arena, as duas com quadro de
clique (T142–T145).

## 1.0.0 — 2026-12-09
Primeira versão numerada. Junta tudo o que está no ar até o PR #21: vila ao vivo, raid em grupo com XP dividido pelo
dano, atributos do zero (sem Fibonacci) com ponto de atributo na caça, um herói por computador, atualização que tira
todo mundo e pede login na versão nova, antiabuso no servidor, vila com identidade (T110–T133).

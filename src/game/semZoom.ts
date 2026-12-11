/**
 * Trava de zoom no celular (T146).
 *
 * A marca do `index.html` (`user-scalable=no, maximum-scale=1`) e o `touch-action` do `index.css` dão conta do
 * Chrome do Android. O Safari do iPhone é o caso que sobra: ele ignora `user-scalable=no` desde o iOS 10 e, em
 * versão mais antiga, também não respeita `touch-action` para a pinça. O que ele respeita são os eventos de
 * gesto dele mesmo (`gesturestart`/`gesturechange`/`gestureend`, só da WebKit), e barrar os três encerra o
 * assunto: no meio de uma esquiva, dois dedos no vidro deixam de arrastar e ampliar a tela inteira.
 *
 * Fica no documento, não numa tela: o jogo e as páginas de fora dele usam a mesma marca de viewport, então a
 * regra tem de valer igual nas duas, senão o zoom volta ao sair da vila e não volta mais ao entrar.
 */
const GESTOS = ['gesturestart', 'gesturechange', 'gestureend'] as const;

/** Liga a trava. Devolve a função que desfaz, para o teste e para o HMR. */
export function instalaSemZoom(doc: Document = document): () => void {
  const barra = (e: Event) => e.preventDefault();
  for (const g of GESTOS) doc.addEventListener(g, barra, { passive: false });
  return () => {
    for (const g of GESTOS) doc.removeEventListener(g, barra);
  };
}

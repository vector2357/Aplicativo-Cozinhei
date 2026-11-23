type Ouvinte = () => void;

const ouvintes = new Set<Ouvinte>();

/**
 * Chamada por toda mutação do repositório, e pela semente. Sem ela o estado
 * global fica no dado velho.
 *
 * Este módulo não importa nada de propósito. Ele fica **abaixo** do repositório
 * na ordem de dependências, e é o que permite ao estado global importar o
 * repositório sem fechar um ciclo: quem avisa não conhece quem escuta.
 */
export function notificarMudanca(): void {
  for (const ouvinte of ouvintes) ouvinte();
}

/** Registra interesse nas mutações. Devolve como cancelar. */
export function assinarMudancas(ouvinte: Ouvinte): () => void {
  ouvintes.add(ouvinte);
  return () => {
    ouvintes.delete(ouvinte);
  };
}

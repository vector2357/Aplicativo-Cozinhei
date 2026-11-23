import { useSyncExternalStore } from 'react';

import {
  type ContextoDoDono,
  type DonoDosDados,
  listarExecucoes,
  obterContextoDoDono,
} from '@/features/execucoes/repositorio';
import type { EstadoDoCarregamento } from '@/hooks/useCarregamento';
import type { Execucao } from '@/types/dominio';

/**
 * O conjunto de dados do dono, num objeto só. É a fonte única da verdade das
 * telas de dados: nenhuma delas guarda cópia, e todas derivam daqui.
 *
 * `execucoes` é a lista crua, em ordem decrescente. Tudo que as telas mostram —
 * pratos, histórico por mês, estatísticas, resumo — é derivado dela, e por isso
 * não está aqui: guardar derivado deixaria a contagem descolar do histórico.
 */
export type InstantaneoDasExecucoes = {
  /** `null` antes de qualquer carga, e depois de sair da conta. */
  dono: DonoDosDados | null;
  estado: EstadoDoCarregamento;
  execucoes: Execucao[];
  contexto: ContextoDoDono;
};

const CONTEXTO_VAZIO: ContextoDoDono = { insightEscrito: null, receitasGuia: [] };

const VAZIO: InstantaneoDasExecucoes = {
  dono: null,
  estado: 'carregando',
  execucoes: [],
  contexto: CONTEXTO_VAZIO,
};

let instantaneo: InstantaneoDasExecucoes = VAZIO;
const ouvintes = new Set<() => void>();

// Cada carga leva um número. Só a mais recente pode publicar: sem isto, uma
// leitura lenta do dono anterior sobrescreveria a do dono atual — o mesmo
// defeito que o `useCarregamento` evita com a bandeira `atual`.
let geracao = 0;

function publicar(proximo: InstantaneoDasExecucoes): void {
  instantaneo = proximo;
  for (const ouvinte of ouvintes) ouvinte();
}

export const lerInstantaneo = (): InstantaneoDasExecucoes => instantaneo;

function assinar(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte);
  return () => {
    ouvintes.delete(ouvinte);
  };
}

/** O instantâneo corrente, com re-render a cada publicação. */
export function useInstantaneo(): InstantaneoDasExecucoes {
  return useSyncExternalStore(assinar, lerInstantaneo, lerInstantaneo);
}

/**
 * Lê tudo do dono e publica. Chamada pelo provider quando o dono muda, e a cada
 * mutação avisada pelo repositório.
 *
 * Publica `carregando` antes de ir ao banco, e é de propósito: é o que apaga o
 * conjunto do dono anterior na hora de trocar de conta, em vez de mostrar os
 * dados de quem saiu enquanto os do novo não chegam.
 */
export async function carregar(dono: DonoDosDados): Promise<void> {
  const minha = ++geracao;
  publicar({ ...VAZIO, dono, estado: 'carregando' });

  try {
    // As duas leituras são independentes e vão juntas: o contexto do dono é uma
    // pergunta de banco, e serializá-la atrás das execuções só somaria espera.
    const [execucoes, contexto] = await Promise.all([
      listarExecucoes(dono),
      obterContextoDoDono(dono),
    ]);

    if (minha !== geracao) return;
    publicar({ dono, estado: 'pronto', execucoes, contexto });
  } catch {
    if (minha !== geracao) return;
    // Sem dados e com o estado de erro: a tela tem o "tentar de novo", e meia
    // lista seria pior que lista nenhuma — pareceria perda de dados.
    publicar({ ...VAZIO, dono, estado: 'erro' });
  }
}

/**
 * Esquece o conjunto carregado. Sair da conta passa por aqui, e os testes
 * também: sem isto o instantâneo de um teste vazaria para o seguinte, e uma
 * tela montada já nasceria com dados em vez do estado de carregamento.
 */
export function esquecerTudo(): void {
  geracao += 1;
  publicar(VAZIO);
}

/**
 * Memoriza um derivado por lista de execuções.
 *
 * É isto que faz o perfil e a evolução compartilharem **o mesmo** cálculo de
 * estatísticas, e os pratos e a evolução o mesmo agrupamento: a chave é a
 * identidade da lista, que só muda quando uma carga publica outra. O `WeakMap`
 * solta o cache junto com a lista, então não há o que limpar.
 */
const derivados = new WeakMap<Execucao[], Map<string, unknown>>();

export function derivar<T>(
  execucoes: Execucao[],
  chave: string,
  calcular: (lista: Execucao[]) => T,
): T {
  let porChave = derivados.get(execucoes);
  if (!porChave) {
    porChave = new Map();
    derivados.set(execucoes, porChave);
  }

  if (!porChave.has(chave)) porChave.set(chave, calcular(execucoes));
  return porChave.get(chave) as T;
}

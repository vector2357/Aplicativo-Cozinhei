import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo } from 'react';

import { useAuth, useUsuario } from '@/features/auth/AuthContext';
import { assinarMudancas } from '@/features/execucoes/avisoDeMudanca';
import {
  type Estatisticas,
  estatisticasDe,
  execucoesDoPratoEm,
  historicoPorMesDe,
  pratosDe,
  recentesDe,
  resumoDoMesDe,
} from '@/features/execucoes/derivacoes';
import {
  carregar,
  derivar,
  esquecerTudo,
  type InstantaneoDasExecucoes,
  useInstantaneo,
} from '@/features/execucoes/estadoDasExecucoes';
import {
  atualizarExecucao,
  criarExecucao,
  donoDe,
  type DonoDosDados,
  removerExecucao,
} from '@/features/execucoes/repositorio';
import type { EstadoDoCarregamento } from '@/hooks/useCarregamento';
import { modoConectado } from '@/services/supabase';
import type {
  Execucao,
  MesDeExecucoes,
  Prato,
  RascunhoExecucao,
  ReceitaGuia,
  ResumoMes,
} from '@/types/dominio';

/**
 * A mesma forma que o `useCarregamento` devolve às telas. É deliberado: o estado
 * global entra no lugar dele sem mexer no JSX dos três estados obrigatórios —
 * vazio, carregando e erro continuam escritos onde estavam.
 */
export type Selecao<T> = {
  estado: EstadoDoCarregamento;
  /** Os dados, quando `estado` é `pronto`. `null` nos outros casos. */
  dados: T | null;
  /** Tenta de novo. É o que o botão do estado de erro chama. */
  recarregar: () => void;
};

type ExecucoesContextValor = {
  instantaneo: InstantaneoDasExecucoes;
  recarregar: () => void;
  mutacoes: {
    criar: (rascunho: RascunhoExecucao) => Promise<Execucao>;
    atualizar: (
      id: string,
      rascunho: Omit<RascunhoExecucao, 'prato'>,
    ) => Promise<Execucao | null>;
    remover: (id: string) => Promise<void>;
  };
};

const ExecucoesContext = createContext<ExecucoesContextValor | null>(null);

/**
 * O dono do conjunto de execuções, para a aplicação inteira.
 *
 * Mora dentro do `AuthProvider` porque é de lá que vem o dono, e as linhas são
 * por dono: trocar de conta troca o conjunto inteiro. Fica **fora** do portão
 * da splash de propósito — prender a abertura até o banco responder atrasaria o
 * aplicativo sem ganho, e as telas já sabem mostrar o estado de carregamento.
 */
export function ExecucoesProvider({ children }: { children: ReactNode }) {
  const { autenticado, sessaoVerificada } = useAuth();
  const usuario = useUsuario();
  const instantaneo = useInstantaneo();

  // Quem pode ser lido, e quando.
  //
  // `sessaoVerificada` evita a carga descartada: sem ela o provider leria pelo
  // usuário de exemplo e releria um instante depois, quando a sessão guardada
  // chegasse.
  //
  // O modo decide o resto. No conectado, ler sem sessão é uma consulta que a
  // política de RLS recusa — e que sairia a cada abertura, com o usuário ainda
  // na tela de entrada. No local não há a quem pedir autorização, e o recuo do
  // `useUsuario` para o usuário de exemplo é o que mantém o aplicativo
  // demonstrável sem credencial, inclusive num link direto para uma execução.
  const podeCarregar = sessaoVerificada && (autenticado || !comServidor());
  const dono = podeCarregar ? donoDe(usuario) : null;

  const recarregar = useCallback(() => {
    if (dono) void carregar(dono);
  }, [dono]);

  useEffect(() => {
    // Sair da conta passa por aqui: o conjunto de quem saiu não pode ficar em
    // memória esperando o próximo login.
    if (!dono) {
      esquecerTudo();
      return;
    }

    void carregar(dono);
    // Toda mutação do repositório passa por aqui — inclusive a semente, que o
    // `AuthContext` dispara fora de qualquer tela. É o que faz uma aba montada
    // reler depois de um salvamento em outra.
    return assinarMudancas(() => {
      void carregar(dono);
    });
  }, [dono]);

  const mutacoes = useMemo(
    () => ({
      criar: (rascunho: RascunhoExecucao) => criarExecucao(exige(dono), rascunho),
      atualizar: (id: string, rascunho: Omit<RascunhoExecucao, 'prato'>) =>
        atualizarExecucao(exige(dono), id, rascunho),
      remover: (id: string) => removerExecucao(exige(dono), id),
    }),
    [dono],
  );

  const valor = useMemo<ExecucoesContextValor>(
    () => ({ instantaneo, recarregar, mutacoes }),
    [instantaneo, recarregar, mutacoes],
  );

  return <ExecucoesContext.Provider value={valor}>{children}</ExecucoesContext.Provider>;
}

/**
 * Se há servidor configurado, sem deixar a pergunta derrubar a renderização.
 *
 * `modoConectado()` lê a configuração, e uma credencial inválida faz o cliente
 * estourar na construção. Lançar daqui derrubaria a árvore inteira e travaria a
 * abertura — que é exatamente o invariante do portão da splash. Na dúvida,
 * assume que há servidor: só ler depois de entrar é o lado seguro de errar.
 */
function comServidor(): boolean {
  try {
    return modoConectado();
  } catch {
    return true;
  }
}

/**
 * As telas que escrevem só existem atrás da guarda de rota, então em execução o
 * dono está sempre presente. Lançar aqui é o que impede uma escrita silenciosa
 * no nome do usuário de exemplo se essa guarda for furada algum dia.
 */
function exige(dono: DonoDosDados | null): DonoDosDados {
  if (!dono) throw new Error('não há usuário autenticado para gravar execuções');
  return dono;
}

function useContexto(): ExecucoesContextValor {
  const contexto = useContext(ExecucoesContext);
  if (!contexto) {
    throw new Error('os seletores de execuções precisam estar dentro de <ExecucoesProvider>');
  }
  return contexto;
}

/** A lista crua, para quem precisa dela inteira. */
export function useExecucoes(): Selecao<Execucao[]> & { dono: DonoDosDados | null } {
  const { instantaneo, recarregar } = useContexto();
  const { estado, execucoes, dono } = instantaneo;

  return {
    estado,
    dados: estado === 'pronto' ? execucoes : null,
    recarregar,
    dono,
  };
}

/**
 * O caminho de toda seleção derivada.
 *
 * A memorização é por **identidade da lista**, e não por consumidor: duas telas
 * montadas que pedem a mesma chave recebem o mesmo objeto, calculado uma vez.
 * É o que faz o perfil e a evolução pararem de contar as mesmas estatísticas
 * duas vezes.
 */
function useSelecao<T>(chave: string, calcular: (lista: Execucao[]) => T): Selecao<T> {
  const { instantaneo, recarregar } = useContexto();
  const { estado, execucoes } = instantaneo;

  const dados = useMemo(
    () => (estado === 'pronto' ? derivar(execucoes, chave, calcular) : null),
    [estado, execucoes, chave, calcular],
  );

  return { estado, dados, recarregar };
}

export const usePratos = (): Selecao<Prato[]> => useSelecao('pratos', pratosDe);

export const useHistoricoPorMes = (): Selecao<MesDeExecucoes[]> =>
  useSelecao('historicoPorMes', historicoPorMesDe);

export const useEstatisticas = (): Selecao<Estatisticas> =>
  useSelecao('estatisticas', estatisticasDe);

export const useExecucoesRecentes = (): Selecao<Execucao[]> =>
  useSelecao('recentes', recentesDe);

/** Uma execução pelo id. `dados` é `null` quando o id não existe. */
export function useExecucao(id: string | undefined): Selecao<Execucao> {
  const calcular = useCallback(
    (lista: Execucao[]) => lista.find((execucao) => execucao.id === id) ?? null,
    [id],
  );
  const { estado, dados, recarregar } = useSelecao(`execucao:${id}`, calcular);
  return { estado, dados, recarregar };
}

/** Um prato pelo id, com a tira de evolução montada. */
export function usePrato(id: string | undefined): Selecao<Prato> {
  const { estado, dados, recarregar } = usePratos();
  const prato = useMemo(
    () => dados?.find((candidato) => candidato.id === id) ?? null,
    [dados, id],
  );
  return { estado, dados: prato, recarregar };
}

export function useExecucoesDoPrato(pratoId: string | undefined): Selecao<Execucao[]> {
  const calcular = useCallback(
    (lista: Execucao[]) => execucoesDoPratoEm(lista, pratoId ?? ''),
    [pratoId],
  );
  return useSelecao(`doPrato:${pratoId}`, calcular);
}

/**
 * O resumo do mês. Fora do `useSelecao` porque não se deriva só das execuções:
 * a frase escrita que acompanha o conjunto de exemplo vem do contexto do dono.
 */
export function useResumoDoMes(): Selecao<ResumoMes> {
  const { instantaneo, recarregar } = useContexto();
  const { estado, execucoes, contexto } = instantaneo;

  const dados = useMemo(
    () =>
      estado === 'pronto'
        ? derivar(execucoes, 'resumoDoMes', (lista) =>
            resumoDoMesDe(lista, contexto.insightEscrito),
          )
        : null,
    [estado, execucoes, contexto],
  );

  return { estado, dados, recarregar };
}

/** As receitas-guia do dono. Não são derivadas: vêm prontas do contexto. */
export function useReceitasGuia(): ReceitaGuia[] {
  return useContexto().instantaneo.contexto.receitasGuia;
}

/** As três escritas, já com o dono amarrado. */
export const useMutacoes = (): ExecucoesContextValor['mutacoes'] => useContexto().mutacoes;

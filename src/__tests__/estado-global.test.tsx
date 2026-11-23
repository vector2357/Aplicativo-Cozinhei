import { act, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthProvider } from '@/features/auth/AuthContext';
import * as bancoLocal from '@/features/execucoes/bancoLocal';
import {
  estatisticasDe,
  historicoPorMesDe,
  pratosDe,
  recentesDe,
  resumoDoMesDe,
} from '@/features/execucoes/derivacoes';
import { derivar, esquecerTudo, lerInstantaneo } from '@/features/execucoes/estadoDasExecucoes';
import {
  ExecucoesProvider,
  useEstatisticas,
  useExecucoes,
  useHistoricoPorMes,
  useMutacoes,
  usePratos,
} from '@/features/execucoes/ExecucoesContext';
import { EXECUCOES, INSIGHT_DO_MES, USUARIO_EXEMPLO } from '@/features/execucoes/fixtures';
import { garantirDadosDoDono } from '@/features/execucoes/repositorio';
import type { Execucao } from '@/types/dominio';

const METRICAS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

/** O dono que as telas usam sob o `AuthProvider` sem sessão aplicada. */
const DONO = USUARIO_EXEMPLO.email;

const comSessao = ({ children }: { children: React.ReactNode }) => (
  <SafeAreaProvider initialMetrics={METRICAS}>
    <AuthProvider>
      <ExecucoesProvider>{children}</ExecucoesProvider>
    </AuthProvider>
  </SafeAreaProvider>
);

// ---------------------------------------------------------------------------
// As derivações, sem React no meio. São funções puras de uma lista em ordem
// decrescente, que é o que as duas fontes de dados garantem.
// ---------------------------------------------------------------------------

describe('derivações', () => {
  const umaDe = (sobre: Partial<Execucao>): Execucao => ({
    id: 'e-1',
    pratoId: 'p-1',
    prato: 'Bolo de cenoura',
    mes: 'agosto de 2026',
    tentativa: '01',
    data: '19 ago',
    tempo: '1h05',
    custo: 10,
    nota: 3,
    chips: [],
    ...sobre,
  });

  it('agrupa por mês fechando um mês quando o próximo começa', () => {
    const meses = historicoPorMesDe([
      umaDe({ id: 'a', mes: 'agosto de 2026' }),
      umaDe({ id: 'b', mes: 'agosto de 2026' }),
      umaDe({ id: 'c', mes: 'julho de 2026' }),
    ]);

    expect(meses.map((mes) => mes.rotulo)).toEqual(['agosto de 2026', 'julho de 2026']);
    expect(meses[0].execucoes).toHaveLength(2);
  });

  it('conta as tentativas do prato e põe a evolução em ordem cronológica', () => {
    const pratos = pratosDe([
      umaDe({ id: 'c', nota: 4 }),
      umaDe({ id: 'b', nota: 3 }),
      umaDe({ id: 'a', nota: 2 }),
    ]);

    expect(pratos).toHaveLength(1);
    expect(pratos[0].tentativas).toBe(3);
    // A lista chega da mais recente para a mais antiga; a evolução é o contrário.
    expect(pratos[0].evolucao).toEqual([2, 3, 4]);
  });

  it('a lista vazia não divide por zero em nenhum número', () => {
    expect(estatisticasDe([])).toEqual({
      execucoes: 0,
      pratos: 0,
      notaMedia: 0,
      custoTotal: 0,
    });
    expect(resumoDoMesDe([], null).notaMedia).toBe(0);
  });

  it('a frase escrita do insight ganha da derivada, quando vem de fora', () => {
    const comDefeito = [
      umaDe({ id: 'a', chips: [{ texto: 'massa crua', tipo: 'defeito' }] }),
      umaDe({ id: 'b', chips: [{ texto: 'massa crua', tipo: 'defeito' }] }),
    ];

    expect(resumoDoMesDe(comDefeito, null).insight.destaque).toBe('massa crua');
    expect(resumoDoMesDe(comDefeito, INSIGHT_DO_MES).insight).toEqual(INSIGHT_DO_MES);
  });

  it('só conta o mês corrente no resumo, que é o da execução mais recente', () => {
    const resumo = resumoDoMesDe(
      [
        umaDe({ id: 'a', mes: 'agosto de 2026', nota: 5 }),
        umaDe({ id: 'b', mes: 'julho de 2026', nota: 1 }),
      ],
      null,
    );

    expect(resumo.execucoes).toBe(1);
    expect(resumo.notaMedia).toBe(5);
    expect(resumo.periodo).toBe('agosto até aqui');
  });

  it('recentes são as duas primeiras, e menos quando não há duas', () => {
    expect(recentesDe(EXECUCOES)).toHaveLength(2);
    expect(recentesDe([umaDe({})])).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// A memorização por identidade da lista: é o que faz duas telas montadas
// compartilharem o cálculo em vez de repeti-lo.
// ---------------------------------------------------------------------------

describe('derivar', () => {
  it('calcula uma vez por lista e por chave', () => {
    const lista: Execucao[] = [];
    const calcular = jest.fn(() => 'valor');

    expect(derivar(lista, 'chave', calcular)).toBe('valor');
    expect(derivar(lista, 'chave', calcular)).toBe('valor');
    expect(calcular).toHaveBeenCalledTimes(1);

    // Chave diferente é outro derivado, e volta a calcular.
    derivar(lista, 'outra', calcular);
    expect(calcular).toHaveBeenCalledTimes(2);

    // Lista diferente é outro conjunto, mesmo com o mesmo conteúdo.
    derivar([], 'chave', calcular);
    expect(calcular).toHaveBeenCalledTimes(3);
  });

  it('guarda `null` como resultado, em vez de recalcular a cada pedido', () => {
    const lista: Execucao[] = [];
    const calcular = jest.fn(() => null);

    derivar(lista, 'nula', calcular);
    derivar(lista, 'nula', calcular);
    expect(calcular).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// O provider e os seletores.
// ---------------------------------------------------------------------------

/** Mostra quantas execuções o seletor cru enxerga, e expõe as mutações. */
let mutacoesVivas: ReturnType<typeof useMutacoes> | null = null;
let recarregarVivo: (() => void) | null = null;

function SondaHistorico() {
  const { estado, dados } = useHistoricoPorMes();
  mutacoesVivas = useMutacoes();
  if (estado !== 'pronto' || !dados) return <Text>histórico carregando</Text>;
  const quantas = dados.reduce((total, mes) => total + mes.execucoes.length, 0);
  return <Text>histórico com {quantas}</Text>;
}

describe('ExecucoesProvider', () => {
  beforeAll(async () => {
    await garantirDadosDoDono(DONO, true);
  });

  it('serve o mesmo objeto de estatísticas a dois consumidores', async () => {
    const vistos: unknown[] = [];

    function Sonda() {
      const { estado, dados } = useEstatisticas();
      if (estado === 'pronto') vistos.push(dados);
      return <Text>{estado}</Text>;
    }

    await render(
      <>
        <Sonda />
        <Sonda />
      </>,
      { wrapper: comSessao },
    );

    await screen.findAllByText('pronto');

    expect(vistos.length).toBeGreaterThanOrEqual(2);
    // Mesma referência: o perfil e a evolução param de contar duas vezes.
    expect(vistos[vistos.length - 1]).toBe(vistos[vistos.length - 2]);
  });

  it('pratos e evolução partem do mesmo agrupamento', async () => {
    const vistos: unknown[] = [];

    function SondaPratos() {
      const { estado, dados } = usePratos();
      if (estado === 'pronto') vistos.push(dados);
      return <Text>{estado}</Text>;
    }

    await render(
      <>
        <SondaPratos />
        <SondaPratos />
      </>,
      { wrapper: comSessao },
    );

    await screen.findAllByText('pronto');
    expect(vistos[vistos.length - 1]).toBe(vistos[vistos.length - 2]);
  });

  it('uma mutação alcança um seletor que ninguém remontou', async () => {
    await render(<SondaHistorico />, { wrapper: comSessao });

    const antes = await screen.findByText(/histórico com/);
    const quantasAntes = Number(/(\d+)/.exec(antes.props.children.join(''))?.[1]);
    expect(quantasAntes).toBe(EXECUCOES.length);

    await act(async () => {
      await mutacoesVivas?.criar({
        prato: 'Pão de queijo',
        tempoMinutos: 40,
        custo: 9,
        nota: 4,
      });
    });

    expect(await screen.findByText(`histórico com ${quantasAntes + 1}`)).toBeTruthy();
  });

  it('a lista crua chega com o dono, e em ordem decrescente', async () => {
    function Sonda() {
      const { estado, dados, dono } = useExecucoes();
      if (estado !== 'pronto' || !dados) return <Text>carregando</Text>;
      return <Text>{`${dono} tem ${dados.length}, a 1a é ${dados[0].prato}`}</Text>;
    }

    await render(<Sonda />, { wrapper: comSessao });

    // A execução criada no caso anterior é a mais recente de todas.
    expect(await screen.findByText(new RegExp(`^${DONO} tem \\d+, a 1a é `))).toBeTruthy();
  });

  /**
   * O estado de erro é o que as sete telas mostram com o "tentar de novo". Sem
   * este caminho elas exibiriam lista vazia numa falha de leitura, que é o pior
   * resultado possível: parece perda de dados.
   */
  it('falha na leitura vira estado de erro, e não lista vazia', async () => {
    const quebrado = jest
      .spyOn(bancoLocal, 'lerExecucoes')
      .mockImplementation(() => {
        throw new Error('dublê: disco indisponível');
      });

    function Sonda() {
      const { estado, dados } = useEstatisticas();
      return <Text>{`${estado}/${dados === null ? 'sem dados' : 'com dados'}`}</Text>;
    }

    await render(<Sonda />, { wrapper: comSessao });

    expect(await screen.findByText('erro/sem dados')).toBeTruthy();

    quebrado.mockRestore();
  });

  it('recarregar depois da falha traz o conjunto de volta', async () => {
    const quebrado = jest
      .spyOn(bancoLocal, 'lerExecucoes')
      .mockImplementationOnce(() => {
        throw new Error('dublê: disco indisponível');
      });

    function Sonda() {
      const { estado, dados, recarregar } = useEstatisticas();
      recarregarVivo = recarregar;
      return <Text>{estado === 'pronto' ? `execuções: ${dados?.execucoes}` : estado}</Text>;
    }

    await render(<Sonda />, { wrapper: comSessao });
    expect(await screen.findByText('erro')).toBeTruthy();

    await act(async () => {
      recarregarVivo?.();
    });

    expect(await screen.findByText(/execuções: \d+/)).toBeTruthy();
    quebrado.mockRestore();
  });

  it('esquecer tudo devolve o instantâneo ao início, sem dono', () => {
    esquecerTudo();

    expect(lerInstantaneo()).toEqual({
      dono: null,
      estado: 'carregando',
      execucoes: [],
      contexto: { insightEscrito: null, receitasGuia: [] },
    });
  });

  it('os seletores recusam viver fora do provider, em vez de ficar em silêncio', async () => {
    function Solta() {
      usePratos();
      return null;
    }

    const calado = jest.spyOn(console, 'error').mockImplementation(() => {});
    await expect(render(<Solta />)).rejects.toThrow(
      'os seletores de execuções precisam estar dentro de <ExecucoesProvider>',
    );
    calado.mockRestore();
  });
});

afterAll(() => {
  // O instantâneo deste arquivo não fica em memória para o próximo.
  esquecerTudo();
});

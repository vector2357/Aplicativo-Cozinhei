import type {
  Execucao,
  MesDeExecucoes,
  Prato,
  ResumoMes,
} from '@/types/dominio';

/** Quantas execuções o bloco "continuar de onde parou" mostra. */
const QUANTOS_RECENTES = 2;

/** Os quatro números que o perfil e a evolução mostram. */
export type Estatisticas = {
  execucoes: number;
  pratos: number;
  notaMedia: number;
  custoTotal: number;
};

/**
 * Todas as funções deste arquivo recebem as execuções já lidas e **em ordem
 * decrescente** — da mais recente para a mais antiga, que é a ordem que as duas
 * fontes de dados garantem. Várias dependem disso: o agrupamento por mês fecha
 * um mês quando o próximo começa, e "a última vez" é sempre o primeiro item.
 */

/** As últimas execuções, para "continuar de onde parou". */
export const recentesDe = (execucoes: Execucao[]): Execucao[] =>
  execucoes.slice(0, QUANTOS_RECENTES);

/** O histórico agrupado por mês, do mais recente ao mais antigo. */
export function historicoPorMesDe(execucoes: Execucao[]): MesDeExecucoes[] {
  const meses: MesDeExecucoes[] = [];

  for (const execucao of execucoes) {
    const atual = meses[meses.length - 1];
    // Já vêm em ordem inversa: mês novo só começa quando o anterior termina.
    if (atual && atual.rotulo === execucao.mes) atual.execucoes.push(execucao);
    else meses.push({ rotulo: execucao.mes, execucoes: [execucao] });
  }

  return meses;
}

// Derivados das execuções: guardar deixaria a contagem descolar do histórico.
export function pratosDe(execucoes: Execucao[]): Prato[] {
  const porPrato = new Map<string, Execucao[]>();

  for (const execucao of execucoes) {
    const lista = porPrato.get(execucao.pratoId);
    if (lista) lista.push(execucao);
    else porPrato.set(execucao.pratoId, [execucao]);
  }

  const pratos: Prato[] = [];
  for (const [id, daquelePrato] of porPrato) {
    // Vêm da mais recente para a mais antiga; a evolução é o contrário.
    const cronologicas = [...daquelePrato].reverse();
    const notas = cronologicas.map((execucao) => execucao.nota);

    pratos.push({
      id,
      nome: daquelePrato[0].prato,
      tentativas: daquelePrato.length,
      notaMedia: notas.reduce((soma, nota) => soma + nota, 0) / notas.length,
      evolucao: notas,
      ultimaVez: daquelePrato[0].data,
      defeitoRecorrente: defeitoQueMaisVolta(daquelePrato),
    });
  }

  return pratos.sort((a, b) => b.tentativas - a.tentativas);
}

/** As execuções de um prato, da mais recente para a mais antiga. */
export const execucoesDoPratoEm = (execucoes: Execucao[], pratoId: string): Execucao[] =>
  execucoes.filter((execucao) => execucao.pratoId === pratoId);

// Sem `tempoTotal`: somar "1h05" pede um campo em minutos que só vem com o banco.
export function estatisticasDe(execucoes: Execucao[]): Estatisticas {
  const soma = execucoes.reduce((total, execucao) => total + execucao.nota, 0);

  return {
    execucoes: execucoes.length,
    pratos: new Set(execucoes.map((execucao) => execucao.pratoId)).size,
    notaMedia: execucoes.length ? soma / execucoes.length : 0,
    custoTotal: execucoes.reduce((total, execucao) => total + execucao.custo, 0),
  };
}

/** As execuções do mês corrente — o mês da execução mais recente. */
function doMesCorrenteEm(execucoes: Execucao[]): Execucao[] {
  // As linhas já vêm em ordem: o mês corrente é o da primeira.
  const mesCorrente = execucoes[0]?.mes ?? '';
  return execucoes.filter((execucao) => execucao.mes === mesCorrente);
}

/**
 * O resumo do mês. Os números são contados, nunca escritos.
 *
 * `insightEscrito` é a frase que acompanha o conjunto de exemplo, e vem de fora
 * porque saber se este dono o carrega é pergunta de banco, não de derivação.
 * Com `null`, a frase sai dos dados — que é o caso de uma conta real.
 */
export function resumoDoMesDe(
  execucoes: Execucao[],
  insightEscrito: ResumoMes['insight'] | null,
): ResumoMes {
  const mesCorrente = execucoes[0]?.mes ?? '';
  const doMes = doMesCorrenteEm(execucoes);
  const soma = doMes.reduce((total, execucao) => total + execucao.nota, 0);

  return {
    periodo: mesCorrente ? `${mesCorrente.split(' de ')[0]} até aqui` : 'este mês',
    execucoes: doMes.length,
    notaMedia: doMes.length ? soma / doMes.length : 0,
    insight: insightEscrito ?? insightDerivado(doMes),
  };
}

// A frase de um histórico real é derivada do defeito que mais volta. Quem
// interpreta o fato é a etapa da análise — aqui ele já sai pronto dos dados,
// como manda a regra de produto.
function insightDerivado(doMes: Execucao[]): ResumoMes['insight'] {
  const defeito = defeitoQueMaisVolta(doMes);
  if (!defeito) {
    return { antes: 'ainda não há um defeito que se repita neste mês.', destaque: '', depois: '' };
  }

  return { antes: 'o defeito que mais volta neste mês é ', destaque: defeito, depois: '.' };
}

/** O defeito que mais aparece num conjunto de execuções, se algum repetir. */
export function defeitoQueMaisVolta(execucoes: Execucao[]): string | undefined {
  const contagem = new Map<string, number>();

  for (const execucao of execucoes) {
    for (const chip of execucao.chips) {
      if (chip.tipo !== 'defeito') continue;
      contagem.set(chip.texto, (contagem.get(chip.texto) ?? 0) + 1);
    }
  }

  let campeao: string | undefined;
  let vezes = 1; // aparecer uma vez só não é recorrência
  for (const [texto, quantas] of contagem) {
    if (quantas > vezes) {
      campeao = texto;
      vezes = quantas;
    }
  }

  return campeao;
}

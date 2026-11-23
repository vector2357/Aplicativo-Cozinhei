import { notificarMudanca } from '@/features/execucoes/avisoDeMudanca';
import { donoSemeado, inserirExecucao, registrarDono } from '@/features/execucoes/bancoLocal';
import {
  type Estatisticas,
  estatisticasDe,
  execucoesDoPratoEm,
  historicoPorMesDe,
  pratosDe,
  recentesDe,
  resumoDoMesDe,
} from '@/features/execucoes/derivacoes';
import { EXECUCOES, INSIGHT_DO_MES, RECEITAS_GUIA } from '@/features/execucoes/fixtures';
import { fonte } from '@/features/execucoes/fonteDeDados';
import { apagarFoto } from '@/services/camera';
import { modoConectado } from '@/services/supabase';
import type {
  ChipAvaliacao,
  Execucao,
  MesDeExecucoes,
  Prato,
  RascunhoExecucao,
  ReceitaGuia,
  ResumoMes,
  Usuario,
} from '@/types/dominio';
import {
  formatarDataCurta,
  formatarMes,
  formatarTempo,
  formatarTentativa,
} from '@/utils/formato';

/** Quem é o dono das linhas: o e-mail do usuário autenticado, normalizado. */
export type DonoDosDados = string;

export const donoDe = (usuario: Usuario): DonoDosDados => usuario.email.trim().toLowerCase();

// Duas execuções gravadas no mesmo milissegundo empatariam no `ORDER BY`, e o
// desempate do SQLite é arbitrário — a lista trocaria de ordem sem motivo. Um
// contador que só sobe elimina o empate sem precisar de outra coluna.
let ultimoCriadoEm = 0;

function proximoCriadoEm(): number {
  ultimoCriadoEm = Math.max(Date.now(), ultimoCriadoEm + 1);
  return ultimoCriadoEm;
}

/**
 * Se este dono carrega o conjunto de exemplo. Ele só existe no modo local — no
 * servidor uma conta é real, e inventar 21 execuções nela seria mentir.
 *
 * Duas coisas dependem desta mesma resposta: a frase escrita do insight do mês
 * e as receitas-guia. As duas acompanham a semente, e nenhuma tem fluxo de
 * criação ainda.
 */
const comConjuntoDeExemplo = (dono: DonoDosDados): boolean =>
  !modoConectado() && Boolean(donoSemeado(dono));

/**
 * Prepara o banco para um dono que entra pela primeira vez. Chamada pelo
 * `AuthContext` antes de a sessão valer, para que as telas já encontrem dados.
 * Reentrante: restaurar a sessão não semeia de novo.
 */
export async function garantirDadosDoDono(
  dono: DonoDosDados,
  semearExemplo: boolean,
): Promise<void> {
  // No servidor uma conta nova começa vazia de verdade: a semente é um recurso
  // do modo local, para o aplicativo ter o que mostrar sem backend nenhum.
  // Semear no remoto inventaria 21 execuções que o usuário nunca cozinhou.
  if (modoConectado()) return;

  if (donoSemeado(dono) !== null) return;

  registrarDono(dono, semearExemplo);
  if (!semearExemplo) return;

  // As execuções vêm da mais recente para a mais antiga, e `criado_em` ordena
  // ao contrário — daí o decremento. O `- 1` garante que qualquer execução
  // criada depois fique acima de todas elas.
  const base = Date.now() - 1;
  EXECUCOES.forEach((execucao, indice) => inserirExecucao(dono, execucao, base - indice));

  notificarMudanca();
}

// A única porta de leitura: todo o resto do arquivo deriva daqui. Quem decide
// se as linhas vêm do SQLite ou do Postgres é `fonte()`, e nada acima desta
// função precisa saber qual das duas respondeu.
async function todas(dono: DonoDosDados): Promise<Execucao[]> {
  return fonte().lerExecucoes(dono);
}

/**
 * O que não se deriva das execuções e muda com o dono, não com os dados.
 *
 * Existe porque as duas pontas são perguntas de banco, e o estado global precisa
 * delas uma vez por carga — não uma vez por tela que as consome.
 */
export type ContextoDoDono = {
  /** A frase escrita do insight do mês, ou `null` quando ela sai dos dados. */
  insightEscrito: ResumoMes['insight'] | null;
  receitasGuia: ReceitaGuia[];
};

export async function obterContextoDoDono(dono: DonoDosDados): Promise<ContextoDoDono> {
  const comExemplo = comConjuntoDeExemplo(dono);

  return {
    insightEscrito: comExemplo ? INSIGHT_DO_MES : null,
    // Importar receita-guia é de etapa posterior, e sem fluxo de criação uma
    // tabela própria seria peso morto: só o conjunto de exemplo as tem.
    receitasGuia: comExemplo ? RECEITAS_GUIA : [],
  };
}

/** Uma execução pelo id. `null` quando não existe — o id vem da rota. */
export async function buscarExecucao(id: string, dono: DonoDosDados): Promise<Execucao | null> {
  return (await todas(dono)).find((execucao) => execucao.id === id) ?? null;
}

/** Todas as execuções, da mais recente para a mais antiga. */
export async function listarExecucoes(dono: DonoDosDados): Promise<Execucao[]> {
  return todas(dono);
}

/** As últimas execuções, para "continuar de onde parou". */
export async function listarExecucoesRecentes(dono: DonoDosDados): Promise<Execucao[]> {
  return recentesDe(await todas(dono));
}

/** O histórico agrupado por mês, do mais recente ao mais antigo. */
export async function listarHistoricoPorMes(dono: DonoDosDados): Promise<MesDeExecucoes[]> {
  return historicoPorMesDe(await todas(dono));
}

export async function listarPratos(dono: DonoDosDados): Promise<Prato[]> {
  return pratosDe(await todas(dono));
}

/** Um prato pelo id, com a tira de evolução montada. `null` se não existir. */
export async function buscarPrato(id: string, dono: DonoDosDados): Promise<Prato | null> {
  const pratos = await listarPratos(dono);
  return pratos.find((prato) => prato.id === id) ?? null;
}

/** As execuções de um prato, da mais recente para a mais antiga. */
export async function listarExecucoesDoPrato(
  pratoId: string,
  dono: DonoDosDados,
): Promise<Execucao[]> {
  return execucoesDoPratoEm(await todas(dono), pratoId);
}

/** As receitas-guia importadas pelo usuário. */
export async function listarReceitasGuia(dono: DonoDosDados): Promise<ReceitaGuia[]> {
  return (await obterContextoDoDono(dono)).receitasGuia;
}

export async function obterResumoDoMes(dono: DonoDosDados): Promise<ResumoMes> {
  const execucoes = await todas(dono);
  const { insightEscrito } = await obterContextoDoDono(dono);
  return resumoDoMesDe(execucoes, insightEscrito);
}

export async function obterEstatisticas(dono: DonoDosDados): Promise<Estatisticas> {
  return estatisticasDe(await todas(dono));
}

/** Cria uma execução a partir do rascunho da ficha, e devolve o que gravou. */
export async function criarExecucao(
  dono: DonoDosDados,
  rascunho: RascunhoExecucao,
): Promise<Execucao> {
  const execucoes = await todas(dono);
  const nome = rascunho.prato.trim();
  const mesmoPrato = execucoes.filter(
    (execucao) => normalizar(execucao.prato) === normalizar(nome),
  );
  const agora = new Date();

  const execucao: Execucao = {
    id: novoId('e'),
    // Nome já registrado reaproveita o prato: é isso que numera a tentativa e
    // faz a tira de evolução crescer em vez de começar de novo.
    pratoId: mesmoPrato[0]?.pratoId ?? novoId('p'),
    prato: nome,
    mes: formatarMes(agora),
    tentativa: formatarTentativa(mesmoPrato.length + 1),
    data: formatarDataCurta(agora),
    tempo: formatarTempo(rascunho.tempoMinutos),
    custo: rascunho.custo,
    nota: rascunho.nota,
    chips: chipsDe(rascunho),
    foto: rascunho.foto,
  };

  await fonte().inserirExecucao(dono, execucao, proximoCriadoEm());
  notificarMudanca();
  return execucao;
}

/**
 * Altera o que a edição permite mexer. O prato fica fora de propósito: trocá-lo
 * moveria a execução de série e renumeraria duas sequências de tentativas, o
 * que é transação de servidor. `null` quando o id não existe.
 */
export async function atualizarExecucao(
  dono: DonoDosDados,
  id: string,
  rascunho: Omit<RascunhoExecucao, 'prato'>,
): Promise<Execucao | null> {
  const atual = await buscarExecucao(id, dono);
  if (!atual) return null;

  const execucao: Execucao = {
    ...atual,
    tempo: formatarTempo(rascunho.tempoMinutos),
    custo: rascunho.custo,
    nota: rascunho.nota,
    chips: chipsDe(rascunho),
    foto: rascunho.foto,
  };

  await fonte().atualizarExecucao(dono, execucao);

  // A foto antiga sai do disco quando deixa de ser a da execução. Sem isto cada
  // troca deixaria um arquivo órfão que o usuário não tem como achar nem apagar.
  // A comparação é o que protege a edição que não mexeu na foto: ali o rascunho
  // traz o mesmo endereço, e nada é apagado.
  if (atual.foto && atual.foto !== rascunho.foto) await apagarFoto(atual.foto);

  notificarMudanca();
  return execucao;
}

/** Apaga a execução. Id desconhecido não é erro: a lista já não o tem. */
export async function removerExecucao(dono: DonoDosDados, id: string): Promise<void> {
  // Lida antes de apagar: depois não há de onde descobrir qual arquivo era dela.
  const execucao = await buscarExecucao(id, dono);

  await fonte().apagarExecucao(dono, id);
  if (execucao?.foto) await apagarFoto(execucao.foto);

  notificarMudanca();
}

// Único o bastante para um banco de um aparelho só; no servidor quem gera é o
// Postgres. O prefixo mantém a leitura dos ids igual à dos dados de exemplo.
const novoId = (prefixo: string): string =>
  `${prefixo}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// Nome de prato compara sem acento nem caixa: "Bolo de cenoura" e "bolo de
// cenoura" são o mesmo prato, e precisam cair na mesma série de tentativas.
const normalizar = (texto: string): string =>
  texto.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function chipsDe(rascunho: Pick<RascunhoExecucao, 'qualidade' | 'defeito'>): ChipAvaliacao[] {
  const chips: ChipAvaliacao[] = [];
  const qualidade = rascunho.qualidade?.trim();
  const defeito = rascunho.defeito?.trim();

  if (qualidade) chips.push({ texto: qualidade, tipo: 'qualidade' });
  if (defeito) chips.push({ texto: defeito, tipo: 'defeito' });

  return chips;
}

export type { Estatisticas };

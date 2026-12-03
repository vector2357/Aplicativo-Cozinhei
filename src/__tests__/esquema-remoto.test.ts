import fs from 'fs';
import path from 'path';

import { entrarRemoto } from '@/features/auth/autenticacaoRemota';
import * as bancoRemoto from '@/features/execucoes/bancoRemoto';
import type { Execucao } from '@/types/dominio';

jest.mock('@/services/supabase');

const falso = jest.requireMock('@/services/supabase') as typeof import('@/services/__mocks__/supabase');

// O dublê do Supabase aceita qualquer coluna, e o servidor de verdade não: uma
// coluna que o código pede e nenhuma migração cria só aparece em execução, como
// `42703 column ... does not exist`, e derruba todas as telas de dados de uma
// vez. Esta suíte confere o código contra o esquema que as migrações montam.

const PASTA = path.join(__dirname, '..', '..', 'supabase', 'migrations');
const TIPOS = 'text|uuid|numeric|jsonb|bigint|integer|boolean|timestamptz|date';

/** As migrações em ordem: o esquema é a soma delas, nunca uma só. */
const MIGRACOES = fs
  .readdirSync(PASTA)
  .filter((nome) => /^\d{4}_.+\.sql$/.test(nome))
  .sort();

/** As colunas de `public.execucoes` depois de aplicar as migrações dadas. */
function colunasDoEsquema(migracoes: string[]): Set<string> {
  const colunas = new Set<string>();

  for (const nome of migracoes) {
    const sql = fs
      .readFileSync(path.join(PASTA, nome), 'utf8')
      .split(/\r?\n/)
      .map((linha) => linha.replace(/--.*$/, ''))
      .join('\n');

    const criacao = /create table (?:if not exists )?public\.execucoes\s*\(([\s\S]*?)\n\);/i.exec(sql);
    for (const [, coluna] of criacao?.[1].matchAll(new RegExp(`^\\s*([a-z_]+)\\s+(?:${TIPOS})\\b`, 'gim')) ?? []) {
      colunas.add(coluna);
    }

    for (const [, alteracao] of sql.matchAll(/alter table (?:only )?public\.execucoes\b([\s\S]*?);/gi)) {
      for (const [, coluna] of alteracao.matchAll(/add column (?:if not exists )?([a-z_]+)/gi)) colunas.add(coluna);
      for (const [, coluna] of alteracao.matchAll(/drop column (?:if exists )?([a-z_]+)/gi)) colunas.delete(coluna);
    }
  }

  return colunas;
}

/** Todas as colunas que o app cita ao ler, gravar, alterar e remover. */
async function colunasUsadasPeloApp(): Promise<Set<string>> {
  falso.reiniciarBackendFalso();
  falso.ligarBackendFalso();
  falso.semearConta('marina@exemplo.com', 'senha-boa', 'Marina');
  await entrarRemoto({ email: 'marina@exemplo.com', senha: 'senha-boa' });

  const execucao: Execucao = {
    id: 'e-contrato',
    pratoId: 'p-contrato',
    prato: 'Bolo de cenoura',
    mes: 'dezembro de 2026',
    tentativa: '01',
    data: '02 dez',
    tempo: '1h10',
    custo: 13.5,
    nota: 4,
    chips: [],
    foto: 'file:///documentos/foto.jpg',
  };

  await bancoRemoto.inserirExecucao('dono', execucao, 1);
  await bancoRemoto.lerExecucoes('dono');
  await bancoRemoto.atualizarExecucao('dono', execucao);
  await bancoRemoto.apagarExecucao('dono', execucao.id);

  const usadas = new Set<string>();
  for (const chamada of falso.chamadasFeitas()) {
    expect(chamada.tabela).toBe('execucoes');
    Object.keys(chamada.carga ?? {}).forEach((coluna) => usadas.add(coluna));
    chamada.colunas?.forEach((coluna) => usadas.add(coluna));
  }
  return usadas;
}

describe('contrato entre o app e o esquema do banco remoto', () => {
  it('as migrações estão numeradas e começam pela criação da tabela', () => {
    expect(MIGRACOES[0]).toBe('0001_execucoes.sql');
    expect(colunasDoEsquema(MIGRACOES.slice(0, 1)).has('usuario_id')).toBe(true);
  });

  it('toda coluna que o app lê ou grava existe depois de todas as migrações', async () => {
    const esquema = colunasDoEsquema(MIGRACOES);
    const usadas = await colunasUsadasPeloApp();

    const faltando = [...usadas].filter((coluna) => !esquema.has(coluna)).sort();
    expect(faltando).toEqual([]);
  });

  it('as quatro operações passaram pelo servidor', async () => {
    await colunasUsadasPeloApp();
    expect(falso.chamadasFeitas().map((c) => c.operacao)).toEqual(['insert', 'select', 'update', 'delete']);
  });

  // O caso real que motivou a suíte: um banco que recebeu só a primeira
  // migração. O teste prova que a conferência acima pegaria a coluna faltando.
  it('um banco com só a migração 0001 não tem a coluna `foto` que o app pede', async () => {
    const usadas = await colunasUsadasPeloApp();
    const soPrimeira = colunasDoEsquema(['0001_execucoes.sql']);

    expect([...usadas].filter((coluna) => !soPrimeira.has(coluna))).toEqual(['foto']);
  });

  it('o app nunca envia o dono: quem o preenche é o banco, pelo token', async () => {
    const usadas = await colunasUsadasPeloApp();
    expect(usadas.has('usuario_id')).toBe(false);
  });
});

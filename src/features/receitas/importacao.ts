import { dominioDe } from '@/features/receitas/endereco';
import { extrairReceita } from '@/features/receitas/jsonLd';
import { lerPagina } from '@/services/leitorDePagina';
import type { ReceitaImportada } from '@/types/dominio';

/**
 * Os três fins possíveis de uma importação, e são três de propósito: "a página
 * não respondeu" e "a página respondeu sem receita dentro" pedem telas
 * diferentes, e tratar as duas como erro esconderia do usuário qual das duas
 * aconteceu.
 */
export type ResultadoImportacao =
  | { estado: 'pronto'; receita: ReceitaImportada }
  | { estado: 'sem-receita' }
  | { estado: 'erro' };

/**
 * Lê a página do endereço e devolve a receita que ela declara. O endereço já
 * chega validado por `validarEndereco` — esta função não é porta de entrada de
 * texto digitado.
 */
export async function importarDoLink(
  endereco: string,
  sinal?: AbortSignal,
): Promise<ResultadoImportacao> {
  let html: string;

  try {
    html = await lerPagina(endereco, sinal);
  } catch {
    return { estado: 'erro' };
  }

  const receita = extrairReceita(html, dominioDe(endereco), endereco);
  return receita ? { estado: 'pronto', receita } : { estado: 'sem-receita' };
}

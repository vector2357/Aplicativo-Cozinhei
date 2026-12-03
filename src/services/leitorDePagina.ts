import { Platform } from 'react-native';

import { ehHttps } from '@/utils/https';

/** Teto de espera de cada tentativa. Acima disso a página não vem mais. */
const TEMPO_LIMITE_MS = 20000;

/** Teto do que se aceita baixar. Receita não chega perto; página hostil, sim. */
const TAMANHO_MAXIMO = 3 * 1024 * 1024;

/** O leitor da Jina: devolve qualquer página pelo prefixo do endereço. */
const LEITOR = 'https://r.jina.ai/';

/**
 * A chave é lida de dentro da função, e não numa constante no topo, pela mesma
 * razão de `services/supabase.ts`: importar este arquivo não decide nada. Ela
 * é opcional — sem ela o leitor responde igual, com limite de uso menor.
 */
const chave = (): string | undefined => process.env.EXPO_PUBLIC_JINA_API_KEY;

/**
 * O HTML de uma página pública. Tenta o site direto e cai para o leitor da
 * Jina quando ele não responde — que é o caso na web, onde o navegador barra
 * a busca de outro domínio por CORS, e nos sites que recusam um cliente que
 * não é navegador.
 */
export async function lerPagina(endereco: string, sinal?: AbortSignal): Promise<string> {
  // Última barreira antes da rede. O portão do endereço já devolve https, mas
  // este módulo não confia em quem o chama — e o endereço segue também para o
  // leitor da Jina, que o buscaria em texto puro do mesmo jeito.
  if (!ehHttps(endereco)) throw new Error('só são feitas requisições https');

  // Na web a tentativa direta falha sempre, e falha com erro de CORS no
  // console. Pular evita o susto e a ida de graça à rede.
  if (Platform.OS !== 'web') {
    try {
      return await baixar(endereco, {}, sinal);
    } catch (erro) {
      // Cancelar é decisão do usuário: tentar o leitor em seguida desfaria o
      // cancelamento e ainda gastaria cota.
      if (sinal?.aborted) throw erro;
    }
  }

  return baixar(LEITOR + endereco, cabecalhosDoLeitor(), sinal);
}

/**
 * `html` em vez do markdown que o leitor devolve por padrão: é o bloco
 * `<script type="application/ld+json">` da própria página que traz
 * ingredientes e passos já separados, e o markdown o descartaria.
 */
function cabecalhosDoLeitor(): Record<string, string> {
  const cabecalhos: Record<string, string> = { 'x-respond-with': 'html' };

  // A chave vai no cabeçalho e nunca na URL: endereço entra em log de proxy,
  // em histórico e em mensagem de erro — cabeçalho, não.
  const autorizacao = chave();
  if (autorizacao) cabecalhos.Authorization = `Bearer ${autorizacao}`;

  return cabecalhos;
}

async function baixar(
  url: string,
  cabecalhos: Record<string, string>,
  sinal?: AbortSignal,
): Promise<string> {
  const controle = new AbortController();
  const repassar = () => controle.abort();
  const relogio = setTimeout(repassar, TEMPO_LIMITE_MS);
  sinal?.addEventListener('abort', repassar);

  try {
    const resposta = await fetch(url, {
      headers: { Accept: 'text/html,application/xhtml+xml', ...cabecalhos },
      signal: controle.signal,
    });

    if (!resposta.ok) throw new Error(`a página respondeu ${resposta.status}`);

    // O tamanho anunciado evita começar um download que já se sabe grande
    // demais; o corte depois cobre quem não anuncia.
    const anunciado = Number(resposta.headers.get('content-length') ?? 0);
    if (anunciado > TAMANHO_MAXIMO) throw new Error('página grande demais');

    return (await resposta.text()).slice(0, TAMANHO_MAXIMO);
  } finally {
    clearTimeout(relogio);
    sinal?.removeEventListener('abort', repassar);
  }
}

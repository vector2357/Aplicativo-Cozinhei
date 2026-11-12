/** Teto do que se aceita colar. Endereço de receita não chega perto disso. */
const MAXIMO_CARACTERES = 2000;

/**
 * A forma inteira de um endereço aceitável, numa expressão só. Ela é o portão:
 * o que não casa aqui não vira requisição.
 *
 * Escrita à mão em vez de `new URL` de propósito — a implementação de `URL` do
 * React Native é parcial, e é a única coisa que pediria polyfill neste caminho
 * (ver a nota sobre `detectSessionInUrl` em `services/supabase.ts`).
 *
 * O que ela recusa de graça: `@` (usuário e senha embutidos), `:` depois do
 * domínio (porta), espaço e quebra de linha (duas requisições costuradas numa
 * só), e qualquer protocolo que não seja http ou https — o que elimina de uma
 * vez `javascript:`, `data:`, `file:` e `content:`.
 */
const ENDERECO = /^https?:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)(\/[^\s]*)?$/i;

/** Nomes que não saem da rede local ou de teste. Receita não mora atrás deles. */
const INTERNO = /\.(local|localhost|internal|lan|home|intranet|test|invalid|example)$/;

/** Caractere de controle: quebraria a linha da requisição se chegasse à rede. */
const CONTROLE = /[\u0000-\u001F\u007F]/;

export type EnderecoValidado = { endereco: string } | { erro: string };

/**
 * O endereço remontado, ou a mensagem que o campo mostra. Remontar — em vez de
 * aproveitar o texto digitado — é o que garante que só as partes conferidas
 * cheguem à rede.
 */
export function validarEndereco(texto: string): EnderecoValidado {
  const bruto = texto.trim();

  if (!bruto) return { erro: 'cole o endereço da receita' };
  if (bruto.length > MAXIMO_CARACTERES) return { erro: 'esse endereço é longo demais' };
  if (CONTROLE.test(bruto)) return { erro: 'não parece um endereço de site' };

  // Quem copia do navegador às vezes traz só o domínio. O protocolo é assumido
  // quando falta — nunca trocado quando existe, ou `javascript:` viraria outra
  // coisa a caminho do portão.
  const comProtocolo = /^[a-z][a-z0-9+.-]*:/i.test(bruto) ? bruto : `https://${bruto}`;
  const partes = ENDERECO.exec(comProtocolo.split('#')[0]);
  if (!partes) return { erro: 'use o endereço de um site, começando com https://' };

  const host = partes[1].toLowerCase();
  // Endereço numérico é máquina da rede de quem está com o aparelho na mão,
  // não site de receita.
  if (/^[\d.]+$/.test(host)) return { erro: 'endereços numéricos não são aceitos' };
  if (INTERNO.test(host)) return { erro: 'esse endereço aponta para a rede local' };
  if (!/\.[a-z]{2,}$/.test(host)) return { erro: 'não parece um endereço de site' };

  // Sempre https na saída: o endereço vai para uma rede que não é a de casa.
  return { endereco: `https://${host}${partes[2] ?? ''}` };
}

/** "https://www.tudogostoso.com.br/receita/x" -> "tudogostoso.com.br". */
export function dominioDe(endereco: string): string {
  return endereco
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .split('/')[0];
}

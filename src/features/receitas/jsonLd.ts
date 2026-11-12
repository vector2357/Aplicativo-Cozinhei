import type { ReceitaImportada } from '@/types/dominio';
import { formatarTempo } from '@/utils/formato';

/**
 * Tetos de sanidade. O conteúdo vem de uma página que ninguém daqui escreveu:
 * é dado de estranho, e dado de estranho entra limitado. Uma página hostil que
 * declarasse 4 mil ingredientes sujaria a tela e a memória de uma vez.
 */
const MAXIMO_INGREDIENTES = 60;
const MAXIMO_PASSOS = 60;
const MAXIMO_CARACTERES = 400;
/** A mesma régua da ficha: acima de um dia é erro da página, não receita longa. */
const MAXIMO_MINUTOS = 24 * 60;
/** Até onde descer atrás do nó da receita. Aninhamento além disso é armadilha. */
const PROFUNDIDADE_MAXIMA = 6;

const BLOCOS = /<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi;

/**
 * A receita que a página declara em `schema.org/Recipe`, ou `null` quando ela
 * não declara nenhuma.
 *
 * Esse `null` é o portão de "isto é uma receita?": ou a página publica o tipo
 * `Recipe` com ingredientes dentro, ou o app diz que não achou. Não há
 * adivinhação sobre texto solto — o que mantém a resposta verificável e o
 * estado de ausência de dados honesto.
 */
export function extrairReceita(
  html: string,
  fonte: string,
  endereco: string,
): ReceitaImportada | null {
  for (const bloco of html.matchAll(BLOCOS)) {
    let dados: unknown;
    try {
      dados = JSON.parse(bloco[1]);
    } catch {
      // Um bloco quebrado não invalida os outros: páginas grandes trazem
      // vários, e só um deles costuma ser a receita.
      continue;
    }

    const no = acharReceita(dados, 0);
    const receita = no && montar(no, fonte, endereco);
    if (receita) return receita;
  }

  return null;
}

function acharReceita(no: unknown, profundidade: number): Record<string, unknown> | null {
  if (profundidade > PROFUNDIDADE_MAXIMA) return null;

  if (Array.isArray(no)) {
    for (const item of no) {
      const achado = acharReceita(item, profundidade + 1);
      if (achado) return achado;
    }
    return null;
  }

  const objeto = comoObjeto(no);
  if (!objeto) return null;
  if (ehReceita(objeto['@type'])) return objeto;

  // O gerador mais comum de JSON-LD embrulha a página inteira num `@graph`.
  return acharReceita(objeto['@graph'], profundidade + 1);
}

// O tipo vem como string ou como lista, e às vezes com a URL do vocabulário na
// frente ("http://schema.org/Recipe").
function ehReceita(tipo: unknown): boolean {
  const lista = Array.isArray(tipo) ? tipo : [tipo];
  return lista.some((item) => typeof item === 'string' && item.split('/').pop() === 'Recipe');
}

function montar(
  no: Record<string, unknown>,
  fonte: string,
  endereco: string,
): ReceitaImportada | null {
  const nome = texto(no.name);
  const ingredientes = lista(no.recipeIngredient ?? no.ingredients);

  // Sem nome ou sem ingredientes não dá receita utilizável. Acontece: há
  // página que declara o tipo e deixa o conteúdo só no HTML. Para o usuário
  // isso é ausência de dados, não falha de comunicação.
  if (!nome || ingredientes.length === 0) return null;

  return {
    nome,
    tempo: tempoDe(no),
    porcoes: texto(Array.isArray(no.recipeYield) ? no.recipeYield[0] : no.recipeYield) || undefined,
    ingredientes,
    passos: passosDe(no.recipeInstructions),
    fonte,
    endereco,
  };
}

function lista(valor: unknown): string[] {
  const itens = Array.isArray(valor) ? valor : [valor];
  return itens
    .map((item) => texto(item))
    .filter(Boolean)
    .slice(0, MAXIMO_INGREDIENTES);
}

function passosDe(valor: unknown): string[] {
  const itens = Array.isArray(valor) ? valor : [valor];
  const passos: string[] = [];

  for (const item of itens) {
    if (passos.length >= MAXIMO_PASSOS) break;

    // Três formas convivem no mesmo campo: a seção que agrupa passos, o passo
    // com o texto dentro, e a página que publica o preparo inteiro numa string.
    const secao = comoObjeto(item)?.itemListElement;
    if (secao) {
      passos.push(...passosDe(secao));
      continue;
    }

    if (typeof item === 'string') {
      for (const linha of item.split(/\r?\n/)) {
        const limpo = texto(linha);
        if (limpo) passos.push(limpo);
      }
      continue;
    }

    const limpo = texto(comoObjeto(item)?.text);
    if (limpo) passos.push(limpo);
  }

  return passos.slice(0, MAXIMO_PASSOS);
}

function tempoDe(no: Record<string, unknown>): string | undefined {
  const total = minutos(no.totalTime) ?? somar(minutos(no.prepTime), minutos(no.cookTime));
  if (!total || total > MAXIMO_MINUTOS) return undefined;

  // Pelo mesmo helper das execuções: "1h10" na receita e "1h10" na ficha.
  return formatarTempo(total);
}

/** Duração ISO-8601, como o vocabulário manda: "PT1H30M" -> 90. */
function minutos(valor: unknown): number | null {
  if (typeof valor !== 'string') return null;

  const partes = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/i.exec(valor);
  if (!partes) return null;

  const total = Number(partes[1] ?? 0) * 1440 + Number(partes[2] ?? 0) * 60 + Number(partes[3] ?? 0);
  return total > 0 ? total : null;
}

const somar = (a: number | null, b: number | null): number | null => (a ?? 0) + (b ?? 0) || null;

const comoObjeto = (valor: unknown): Record<string, unknown> | null =>
  valor && typeof valor === 'object' ? (valor as Record<string, unknown>) : null;

function texto(valor: unknown): string {
  if (typeof valor === 'number') return String(valor);
  if (typeof valor !== 'string') return '';
  return limpar(valor);
}

/**
 * O saneamento, num lugar só: todo texto que vem da página passa por aqui
 * antes de virar nome de prato, ingrediente ou passo na tela.
 */
function limpar(bruto: string): string {
  // Tag sai primeiro, entidade depois. Na ordem inversa, um `&lt;b&gt;`
  // escapado viraria tag de verdade e seria removido como se fosse marcação —
  // perdendo texto que o autor escreveu de propósito.
  const semTags = bruto.replace(/<[^>]*>/g, ' ');

  return (
    decodificar(decodificar(semTags))
      // Controle, espaço de largura zero e marcas de direção. A `U+202E`
      // inverte visualmente o que vem depois dela: num nome de prato, é um
      // texto que aparenta uma coisa e é outra.
      .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .normalize('NFC')
      .slice(0, MAXIMO_CARACTERES)
  );
}

const ENTIDADES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  deg: '°',
  frac12: '½',
  frac14: '¼',
  frac34: '¾',
};

/** A marca combinante de cada família de entidade acentuada: `&ccedil;` -> ç. */
const ACENTOS: Record<string, string> = {
  acute: '\u0301',
  grave: '\u0300',
  circ: '\u0302',
  tilde: '\u0303',
  uml: '\u0308',
  cedil: '\u0327',
  ring: '\u030A',
};

/**
 * Chamada duas vezes de propósito: há site que serve a entidade já escapada
 * uma vez (`&amp;oacute;`), e uma volta só deixaria `&oacute;` visível na tela.
 * A segunda volta não cria risco — o que sai daqui é texto para `<Text>`, que
 * não interpreta marcação.
 */
function decodificar(bruto: string): string {
  return (
    bruto
      .replace(/&#(\d+);/g, (inteiro, codigo: string) => porCodigo(Number(codigo), inteiro))
      .replace(/&#x([0-9a-f]+);/gi, (inteiro, codigo: string) =>
        porCodigo(parseInt(codigo, 16), inteiro),
      )
      // Resolver o acento por família evita uma tabela de cem entradas só para
      // cobrir o português.
      .replace(/&([a-z])(acute|grave|circ|tilde|uml|cedil|ring);/gi, (inteiro, letra, familia) => {
        const marca = ACENTOS[String(familia).toLowerCase()];
        return marca ? (letra + marca).normalize('NFC') : inteiro;
      })
      .replace(
        /&([a-z0-9]+);/gi,
        (inteiro, nome: string) => ENTIDADES[nome.toLowerCase()] ?? inteiro,
      )
  );
}

// Código fora da faixa do Unicode faria `fromCodePoint` lançar no meio da
// limpeza, e a página inteira cairia por causa de uma entidade malformada.
const porCodigo = (codigo: number, original: string): string =>
  Number.isInteger(codigo) && codigo > 0 && codigo <= 0x10ffff
    ? String.fromCodePoint(codigo)
    : original;

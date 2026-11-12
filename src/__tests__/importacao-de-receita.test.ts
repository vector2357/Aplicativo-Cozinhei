import { dominioDe, validarEndereco } from '@/features/receitas/endereco';
import { importarDoLink } from '@/features/receitas/importacao';
import { extrairReceita } from '@/features/receitas/jsonLd';

/** Uma página com os blocos de JSON-LD que ela declara, na ordem. */
const paginaCom = (...blocos: unknown[]): string =>
  `<html><head>${blocos
    .map(
      (bloco) =>
        `<script type="application/ld+json">${
          typeof bloco === 'string' ? bloco : JSON.stringify(bloco)
        }</script>`,
    )
    .join('')}</head><body>corpo</body></html>`;

/**
 * A forma que a página real devolve, incluindo a entidade escapada duas vezes
 * — é assim que o TudoGostoso publica, e foi o que motivou a volta dupla do
 * decodificador.
 */
const BRIGADEIRO = {
  '@context': 'http://schema.org/',
  '@type': 'Recipe',
  name: 'Brigadeiro',
  prepTime: 'PT15M',
  totalTime: 'PT25M',
  recipeYield: '30 por&amp;ccedil;&amp;otilde;es',
  recipeIngredient: ['1 caixa de leite condensado', '7 colheres de chocolate em p&amp;oacute;'],
  recipeInstructions: [
    { '@type': 'HowToStep', text: 'Em uma panela funda, acrescente o leite condensado.' },
    { '@type': 'HowToStep', text: 'Cozinhe em fogo m&amp;eacute;dio at&amp;eacute; desgrudar.' },
  ],
};

const extrair = (html: string) => extrairReceita(html, 'tudogostoso.com.br', ENDERECO);
const ENDERECO = 'https://tudogostoso.com.br/receita/114-brigadeiro.html';

describe('portão do endereço', () => {
  it('aceita um endereço de receita e o devolve remontado', () => {
    expect(validarEndereco(` ${ENDERECO} `)).toEqual({ endereco: ENDERECO });
  });

  it('completa o protocolo de quem colou só o domínio', () => {
    expect(validarEndereco('tudogostoso.com.br/receita/1')).toEqual({
      endereco: 'https://tudogostoso.com.br/receita/1',
    });
  });

  it('sobe para https o que veio em http', () => {
    expect(validarEndereco('http://site.com.br/x')).toEqual({ endereco: 'https://site.com.br/x' });
  });

  it('descarta a âncora, que é do navegador e não do servidor', () => {
    expect(validarEndereco('https://site.com.br/x#ingredientes')).toEqual({
      endereco: 'https://site.com.br/x',
    });
  });

  // O ponto da etapa: endereço que não é página da web não vira requisição.
  it.each([
    ['javascript:fetch("/roubar")', 'script embutido'],
    ['data:text/html,<h1>oi</h1>', 'documento embutido'],
    ['file:///etc/passwd', 'arquivo do aparelho'],
    ['content://com.android.provider/x', 'provedor do Android'],
    ['ftp://site.com.br/x', 'outro protocolo'],
  ])('rejeita %s (%s)', (endereco) => {
    expect(validarEndereco(endereco)).toHaveProperty('erro');
  });

  it.each([
    ['https://192.168.0.1/admin', 'máquina da rede local'],
    ['https://127.0.0.1/x', 'o próprio aparelho'],
    ['https://localhost/x', 'sem domínio'],
    ['https://roteador.local/x', 'nome interno'],
    ['https://usuario:senha@site.com.br/x', 'credencial embutida'],
    ['https://site.com.br:8080/x', 'porta explícita'],
    ['https://site.com.br/x receita', 'duas coisas num campo só'],
    ['https://site.com.br/x\ny', 'quebra de linha'],
  ])('rejeita %s (%s)', (endereco) => {
    expect(validarEndereco(endereco)).toHaveProperty('erro');
  });

  it('campo vazio pede o link em vez de acusar formato', () => {
    expect(validarEndereco('   ')).toEqual({ erro: 'cole o endereço da receita' });
  });

  it('o domínio da fonte sai sem o www', () => {
    expect(dominioDe('https://www.tudogostoso.com.br/receita/1')).toBe('tudogostoso.com.br');
  });
});

describe('leitura do json-ld', () => {
  it('traz nome, ingredientes, passos, tempo e rendimento', () => {
    const receita = extrair(paginaCom(BRIGADEIRO));

    expect(receita).toMatchObject({
      nome: 'Brigadeiro',
      tempo: '25 min',
      porcoes: '30 porções',
      fonte: 'tudogostoso.com.br',
      endereco: ENDERECO,
    });
    expect(receita?.ingredientes).toHaveLength(2);
    expect(receita?.passos).toHaveLength(2);
  });

  it('desfaz a entidade escapada duas vezes, que uma volta só deixaria na tela', () => {
    const receita = extrair(paginaCom(BRIGADEIRO));

    expect(receita?.ingredientes[1]).toBe('7 colheres de chocolate em pó');
    expect(receita?.passos[1]).toBe('Cozinhe em fogo médio até desgrudar.');
  });

  it('tira a marcação que a página deixou dentro do texto', () => {
    const receita = extrair(
      paginaCom({ ...BRIGADEIRO, recipeIngredient: ['<b>2 ovos</b> <img src=x> grandes'] }),
    );

    expect(receita?.ingredientes).toEqual(['2 ovos grandes']);
  });

  it('remove a marca que inverteria a leitura do nome', () => {
    const receita = extrair(paginaCom({ ...BRIGADEIRO, name: 'Bolo\u202E de cenoura' }));

    expect(receita?.nome).toBe('Bolo de cenoura');
  });

  it('acha a receita dentro do @graph, como os geradores publicam', () => {
    const html = paginaCom({ '@graph': [{ '@type': 'WebPage' }, BRIGADEIRO] });

    expect(extrair(html)?.nome).toBe('Brigadeiro');
  });

  it('aceita o tipo declarado em lista', () => {
    const html = paginaCom({ ...BRIGADEIRO, '@type': ['NewsArticle', 'Recipe'] });

    expect(extrair(html)?.nome).toBe('Brigadeiro');
  });

  it('desce nas seções de passos em vez de perdê-las', () => {
    const html = paginaCom({
      ...BRIGADEIRO,
      recipeInstructions: [
        {
          '@type': 'HowToSection',
          itemListElement: [
            { '@type': 'HowToStep', text: 'Bata a massa.' },
            { '@type': 'HowToStep', text: 'Asse por 40 minutos.' },
          ],
        },
      ],
    });

    expect(extrair(html)?.passos).toEqual(['Bata a massa.', 'Asse por 40 minutos.']);
  });

  it('separa por linha o preparo publicado numa string só', () => {
    const html = paginaCom({ ...BRIGADEIRO, recipeInstructions: 'Misture tudo.\nLeve ao forno.' });

    expect(extrair(html)?.passos).toEqual(['Misture tudo.', 'Leve ao forno.']);
  });

  it('um bloco quebrado não derruba os outros da mesma página', () => {
    expect(extrair(paginaCom('{isto não é json', BRIGADEIRO))?.nome).toBe('Brigadeiro');
  });

  it('soma preparo e cozimento quando o total não vem', () => {
    const html = paginaCom({
      ...BRIGADEIRO,
      totalTime: undefined,
      prepTime: 'PT20M',
      cookTime: 'PT1H',
    });

    expect(extrair(html)?.tempo).toBe('1h20');
  });

  it('descarta tempo implausível em vez de mostrá-lo', () => {
    expect(extrair(paginaCom({ ...BRIGADEIRO, totalTime: 'PT30H' }))?.tempo).toBeUndefined();
  });

  it('corta lista grande demais para não entupir a tela', () => {
    const muitos = Array.from({ length: 200 }, (_, n) => `ingrediente ${n}`);
    const receita = extrair(paginaCom({ ...BRIGADEIRO, recipeIngredient: muitos }));

    expect(receita?.ingredientes.length).toBeLessThanOrEqual(60);
  });

  // O portão de "isto é uma receita?": ou a página declara, ou o app diz que
  // não achou. Não há adivinhação sobre texto solto.
  it('página sem receita declarada devolve nada', () => {
    expect(extrair(paginaCom({ '@type': 'NewsArticle', name: 'Dez dicas de cozinha' }))).toBeNull();
    expect(extrair('<html><body>sem json-ld</body></html>')).toBeNull();
  });

  it('receita sem ingredientes também devolve nada', () => {
    expect(extrair(paginaCom({ ...BRIGADEIRO, recipeIngredient: [] }))).toBeNull();
  });
});

describe('comunicação com o leitor de páginas', () => {
  const respostaCom = (corpo: string) => ({
    ok: true,
    status: 200,
    headers: { get: () => null },
    text: async () => corpo,
  });

  const buscar = jest.fn();
  const chaveOriginal = process.env.EXPO_PUBLIC_JINA_API_KEY;

  beforeEach(() => {
    buscar.mockReset();
    global.fetch = buscar as unknown as typeof fetch;
    delete process.env.EXPO_PUBLIC_JINA_API_KEY;
  });

  afterAll(() => {
    process.env.EXPO_PUBLIC_JINA_API_KEY = chaveOriginal;
  });

  it('lê a página direto do site, sem gastar o leitor, quando o site responde', async () => {
    buscar.mockResolvedValue(respostaCom(paginaCom(BRIGADEIRO)));

    const resultado = await importarDoLink(ENDERECO);

    expect(buscar).toHaveBeenCalledTimes(1);
    expect(buscar.mock.calls[0][0]).toBe(ENDERECO);
    expect(resultado).toMatchObject({ estado: 'pronto', receita: { nome: 'Brigadeiro' } });
  });

  it('cai para o leitor da Jina quando o site recusa a leitura direta', async () => {
    buscar
      .mockRejectedValueOnce(new Error('403'))
      .mockResolvedValueOnce(respostaCom(paginaCom(BRIGADEIRO)));

    const resultado = await importarDoLink(ENDERECO);

    expect(buscar).toHaveBeenCalledTimes(2);
    expect(buscar.mock.calls[1][0]).toBe(`https://r.jina.ai/${ENDERECO}`);
    expect(resultado.estado).toBe('pronto');
  });

  it('pede html ao leitor, porque é no html que mora o json-ld', async () => {
    buscar.mockRejectedValueOnce(new Error('403')).mockResolvedValueOnce(respostaCom('<html/>'));

    await importarDoLink(ENDERECO);

    expect(buscar.mock.calls[1][1].headers['x-respond-with']).toBe('html');
  });

  it('sem chave configurada, o leitor é chamado do mesmo jeito', async () => {
    buscar.mockRejectedValueOnce(new Error('403')).mockResolvedValueOnce(respostaCom('<html/>'));

    await importarDoLink(ENDERECO);

    expect(buscar.mock.calls[1][1].headers.Authorization).toBeUndefined();
  });

  /** A chave entra em cabeçalho; endereço vai para log de proxy e histórico. */
  it('com chave, ela viaja no cabeçalho e nunca no endereço', async () => {
    process.env.EXPO_PUBLIC_JINA_API_KEY = 'jina_chave_secreta';
    buscar.mockRejectedValueOnce(new Error('403')).mockResolvedValueOnce(respostaCom('<html/>'));

    await importarDoLink(ENDERECO);

    const [url, opcoes] = buscar.mock.calls[1];
    expect(opcoes.headers.Authorization).toBe('Bearer jina_chave_secreta');
    expect(String(url)).not.toContain('jina_chave_secreta');
  });

  it('página que responde sem receita é ausência de dados, não erro', async () => {
    buscar.mockResolvedValue(respostaCom('<html><body>uma lista de receitas</body></html>'));

    expect(await importarDoLink(ENDERECO)).toEqual({ estado: 'sem-receita' });
  });

  it('falha nas duas tentativas vira erro de comunicação', async () => {
    buscar.mockRejectedValue(new Error('sem rede'));

    expect(await importarDoLink(ENDERECO)).toEqual({ estado: 'erro' });
    expect(buscar).toHaveBeenCalledTimes(2);
  });

  it('resposta fora do ar (500) também é erro', async () => {
    buscar.mockResolvedValue({ ok: false, status: 500, headers: { get: () => null } });

    expect(await importarDoLink(ENDERECO)).toEqual({ estado: 'erro' });
  });

  /** Tentar o leitor depois do cancelamento desfaria a decisão do usuário. */
  it('cancelado, não tenta o leitor em seguida', async () => {
    const controle = new AbortController();
    buscar.mockImplementation(async () => {
      controle.abort();
      throw new Error('cancelado');
    });

    expect(await importarDoLink(ENDERECO, controle.signal)).toEqual({ estado: 'erro' });
    expect(buscar).toHaveBeenCalledTimes(1);
  });
});

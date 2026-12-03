import AsyncStorage from '@react-native-async-storage/async-storage';
import fs from 'fs';
import path from 'path';
import { Platform } from 'react-native';

import { armazenamentoSeguro, TAMANHO_DO_PEDACO } from '@/services/armazenamentoSeguro';
import { lerPagina } from '@/services/leitorDePagina';
import { ehHttps } from '@/utils/https';

// O Keychain e o Keystore não existem em Node. O dublê guarda num mapa e
// recusa valor acima de 2048 bytes, que é o limite que o fatiamento respeita.
const mockCofre = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (chave: string) => mockCofre.get(chave) ?? null),
  setItemAsync: jest.fn(async (chave: string, valor: string) => {
    if (valor.length > 2048) throw new Error('valor grande demais para o cofre');
    mockCofre.set(chave, valor);
  }),
  deleteItemAsync: jest.fn(async (chave: string) => {
    mockCofre.delete(chave);
  }),
}));

const CHAVE = 'sb-projeto-auth-token';
const SESSAO_LONGA = JSON.stringify({ access_token: 'a'.repeat(2500), refresh_token: 'r'.repeat(900) });

beforeEach(() => mockCofre.clear());

describe('ehHttps', () => {
  it.each([
    'https://projeto.supabase.co',
    'https://r.jina.ai/https://www.tudogostoso.com.br/receita/1',
    'HTTPS://site.com.br/x?y=1',
  ])('aceita %s', (endereco) => {
    expect(ehHttps(endereco)).toBe(true);
  });

  it.each([
    ['http://projeto.supabase.co', 'texto puro'],
    ['ftp://site.com', 'outro protocolo'],
    ['https://usuario:senha@site.com', 'credencial embutida'],
    ['https://', 'sem host'],
    ['https://site.com/a b', 'espaço'],
    ['javascript:alert(1)', 'script'],
    ['', 'vazio'],
  ])('recusa %s (%s)', (endereco) => {
    expect(ehHttps(endereco)).toBe(false);
  });
});

describe('o leitor de páginas só fala https', () => {
  const buscar = jest.fn();

  beforeEach(() => {
    buscar.mockReset();
    global.fetch = buscar as unknown as typeof fetch;
  });

  it('não chega a abrir conexão para um endereço http', async () => {
    await expect(lerPagina('http://site.com.br/receita')).rejects.toThrow('https');
    expect(buscar).not.toHaveBeenCalled();
  });
});

describe('cliente do supabase', () => {
  const ambienteOriginal = { ...process.env };

  afterEach(() => {
    process.env = { ...ambienteOriginal };
    jest.dontMock('@supabase/supabase-js');
  });

  /** Carrega o módulo do zero: ele guarda o cliente criado numa variável própria. */
  function carregar(url: string) {
    process.env.EXPO_PUBLIC_SUPABASE_URL = url;
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = 'chave-anon-de-teste';
    const criar = jest.fn(() => ({}));
    let modulo!: typeof import('@/services/supabase');
    jest.isolateModules(() => {
      jest.doMock('@supabase/supabase-js', () => ({ createClient: criar }));
      modulo = require('@/services/supabase');
    });
    return { criar, supabase: modulo.supabase };
  }

  it('recusa um endereço http antes de criar o cliente', () => {
    const { criar, supabase } = carregar('http://projeto.supabase.co');

    expect(() => supabase()).toThrow('https://');
    expect(criar).not.toHaveBeenCalled();
  });

  it('guarda a sessão no armazenamento cifrado, não no AsyncStorage', () => {
    const { criar, supabase } = carregar('https://projeto.supabase.co');

    supabase();

    const opcoes = (criar.mock.calls[0] as unknown[])[2] as { auth: { storage: unknown } };
    expect(opcoes.auth.storage).not.toBe(AsyncStorage);
    expect(Object.keys(opcoes.auth.storage as object)).toEqual(['getItem', 'setItem', 'removeItem']);
  });
});

describe('armazenamento seguro da sessão', () => {
  it('guarda e devolve uma sessão maior que o limite do cofre, em pedaços', async () => {
    await armazenamentoSeguro.setItem(CHAVE, SESSAO_LONGA);

    expect(Number(mockCofre.get(`${CHAVE}.n`))).toBe(Math.ceil(SESSAO_LONGA.length / TAMANHO_DO_PEDACO));
    expect(await armazenamentoSeguro.getItem(CHAVE)).toBe(SESSAO_LONGA);
  });

  it('não deixa nada no AsyncStorage, que é texto puro', async () => {
    await armazenamentoSeguro.setItem(CHAVE, SESSAO_LONGA);

    expect(await AsyncStorage.getItem(CHAVE)).toBeNull();
  });

  it('trocar por um valor menor não deixa pedaço velho para trás', async () => {
    await armazenamentoSeguro.setItem(CHAVE, SESSAO_LONGA);
    await armazenamentoSeguro.setItem(CHAVE, 'curto');

    expect(await armazenamentoSeguro.getItem(CHAVE)).toBe('curto');
    expect([...mockCofre.keys()].sort()).toEqual([`${CHAVE}.0`, `${CHAVE}.n`]);
  });

  it('sair apaga todos os pedaços', async () => {
    await armazenamentoSeguro.setItem(CHAVE, SESSAO_LONGA);
    await armazenamentoSeguro.removeItem(CHAVE);

    expect(mockCofre.size).toBe(0);
    expect(await armazenamentoSeguro.getItem(CHAVE)).toBeNull();
  });

  it('um pedaço faltando vale como sessão nenhuma, nunca como token pela metade', async () => {
    await armazenamentoSeguro.setItem(CHAVE, SESSAO_LONGA);
    mockCofre.delete(`${CHAVE}.1`);

    expect(await armazenamentoSeguro.getItem(CHAVE)).toBeNull();
  });

  it('migra a sessão antiga do AsyncStorage e apaga a cópia em texto puro', async () => {
    await AsyncStorage.setItem(CHAVE, SESSAO_LONGA);

    expect(await armazenamentoSeguro.getItem(CHAVE)).toBe(SESSAO_LONGA);
    expect(await AsyncStorage.getItem(CHAVE)).toBeNull();
    expect(mockCofre.has(`${CHAVE}.n`)).toBe(true);
  });

  it('na web, onde não há cofre, usa o armazenamento do navegador', async () => {
    const restaurar = jest.replaceProperty(Platform, 'OS', 'web');
    try {
      await armazenamentoSeguro.setItem(CHAVE, 'na-web');
      expect(await AsyncStorage.getItem(CHAVE)).toBe('na-web');
      expect(await armazenamentoSeguro.getItem(CHAVE)).toBe('na-web');
      await armazenamentoSeguro.removeItem(CHAVE);
      expect(await AsyncStorage.getItem(CHAVE)).toBeNull();
      expect(mockCofre.size).toBe(0);
    } finally {
      restaurar.restore();
    }
  });
});

// Convenção verificada lendo a fonte, como em `tema.test.tsx`: o que vai para o
// repositório não pode carregar segredo, e só `services/` lê o ambiente.
describe('o repositório não carrega segredo', () => {
  const raiz = path.join(__dirname, '..', '..');

  function arquivos(diretorio: string): string[] {
    return fs.readdirSync(diretorio, { withFileTypes: true }).flatMap((entrada) => {
      const caminho = path.join(diretorio, entrada.name);
      if (entrada.isDirectory()) return arquivos(caminho);
      return /\.(ts|tsx|js|json|sql|md)$/.test(entrada.name) ? [caminho] : [];
    });
  }

  const versionados = [
    ...arquivos(path.join(raiz, 'src')),
    ...arquivos(path.join(raiz, 'supabase')),
    ...arquivos(path.join(raiz, 'docs')),
    ...['app.json', 'package.json', '.env.example', 'README.md'].map((f) => path.join(raiz, f)),
  ];
  const fontes = arquivos(path.join(raiz, 'src')).filter((f) => !f.includes('__tests__'));
  const relativo = (f: string) => path.relative(raiz, f).replace(/\\/g, '/');

  const SEGREDOS: [string, RegExp][] = [
    ['token JWT', /eyJ[\w-]{10,}\.eyJ[\w-]{10,}/],
    ['chave secreta do Supabase', /sb_secret_[\w-]{10,}/],
    ['chave da Jina', /jina_[a-f0-9]{20,}/i],
    ['chave privada', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ];

  it.each(SEGREDOS)('nenhum arquivo versionado contém %s', (_nome, padrao) => {
    const achados = versionados.filter((f) => padrao.test(fs.readFileSync(f, 'utf8')));
    expect(achados.map(relativo)).toEqual([]);
  });

  it('o .env fica fora do git, e o modelo vem sem valores', () => {
    const ignorados = fs.readFileSync(path.join(raiz, '.gitignore'), 'utf8').split(/\r?\n/);
    expect(ignorados).toContain('.env');

    const modelo = fs.readFileSync(path.join(raiz, '.env.example'), 'utf8');
    const preenchidas = modelo.split(/\r?\n/).filter((linha) => /^[A-Z_]+=\S/.test(linha));
    expect(preenchidas).toEqual([]);
  });

  it('só os serviços leem variável de ambiente', () => {
    const leitores = fontes.filter((f) => fs.readFileSync(f, 'utf8').includes('process.env'));
    expect(leitores.map(relativo).sort()).toEqual([
      'src/services/leitorDePagina.ts',
      'src/services/supabase.ts',
    ]);
  });

  it('nenhum código monta um endereço http', () => {
    // Comentário pode citar `http://` para explicar por que ele é recusado.
    const semComentario = (f: string) =>
      fs
        .readFileSync(f, 'utf8')
        .split(/\r?\n/)
        .filter((linha) => !/^\s*(\/\/|\*|\/\*)/.test(linha))
        .join('\n');
    const achados = fontes.filter((f) => /['"`]http:\/\//.test(semComentario(f)));
    expect(achados.map(relativo)).toEqual([]);
  });
});

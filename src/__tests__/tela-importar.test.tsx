import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { ResultadoImportacao } from '@/features/receitas/importacao';
import type { ReceitaImportada } from '@/types/dominio';

const METRICAS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

const mockImportar = jest.fn();
const mockVoltar = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: mockVoltar }),
  Stack: () => null,
}));

jest.mock('@/features/receitas/importacao', () => ({
  importarDoLink: (...argumentos: unknown[]) => mockImportar(...argumentos),
}));

import TelaImportar from '@/app/importar';

const RECEITA: ReceitaImportada = {
  nome: 'Brigadeiro',
  tempo: '25 min',
  porcoes: '30 porções',
  ingredientes: ['1 caixa de leite condensado', '1 colher de margarina'],
  passos: ['Misture tudo na panela.', 'Mexa até desgrudar.'],
  fonte: 'tudogostoso.com.br',
  endereco: 'https://tudogostoso.com.br/receita/114-brigadeiro.html',
};

const moldura = ({ children }: { children: React.ReactNode }) => (
  <SafeAreaProvider initialMetrics={METRICAS}>{children}</SafeAreaProvider>
);

/** Abre a tela, cola um link e toca em importar. */
async function importar(link = RECEITA.endereco) {
  await render(<TelaImportar />, { wrapper: moldura });
  await fireEvent.changeText(screen.getByLabelText('link'), link);
  await fireEvent.press(screen.getByRole('button', { name: 'importar do link' }));
}

const responder = (resultado: ResultadoImportacao) => mockImportar.mockResolvedValue(resultado);

beforeEach(() => {
  mockImportar.mockReset();
  mockVoltar.mockClear();
});

describe('tela de importar · repouso', () => {
  it('abre com o campo do link e a ação principal', async () => {
    await render(<TelaImportar />, { wrapper: moldura });

    expect(screen.getByLabelText('link')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'importar do link' })).toBeTruthy();
  });

  /** O portão roda antes da rede: endereço inválido não vira requisição. */
  it('endereço inválido mostra o erro no campo e não vai à rede', async () => {
    await importar('javascript:alert(1)');

    expect(screen.getByText('use o endereço de um site, começando com https://')).toBeTruthy();
    expect(mockImportar).not.toHaveBeenCalled();
  });

  it('o campo vazio também para antes da rede', async () => {
    await render(<TelaImportar />, { wrapper: moldura });

    await fireEvent.press(screen.getByRole('button', { name: 'importar do link' }));

    expect(screen.getByText('cole o endereço da receita')).toBeTruthy();
    expect(mockImportar).not.toHaveBeenCalled();
  });
});

describe('tela de importar · os quatro estados', () => {
  it('carregando: diz o que está acontecendo e deixa cancelar', async () => {
    mockImportar.mockReturnValue(new Promise(() => {}));

    await importar();

    expect(await screen.findByText(/lendo a página/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'cancelar' })).toBeTruthy();
  });

  it('sucesso: mostra a prévia com nome, ingredientes e passos', async () => {
    responder({ estado: 'pronto', receita: RECEITA });

    await importar();

    expect(await screen.findByText('Brigadeiro')).toBeTruthy();
    expect(screen.getByText('1 caixa de leite condensado')).toBeTruthy();
    expect(screen.getByText('Mexa até desgrudar.')).toBeTruthy();
    expect(screen.getByText(/25 min · 30 porções · tudogostoso.com.br/)).toBeTruthy();
  });

  it('sucesso: o endereço conferido é o que foi para a importação', async () => {
    responder({ estado: 'pronto', receita: RECEITA });

    await importar('tudogostoso.com.br/receita/114');

    expect(mockImportar.mock.calls[0][0]).toBe('https://tudogostoso.com.br/receita/114');
  });

  it('ausência de dados: a página abriu, mas não tinha receita', async () => {
    responder({ estado: 'sem-receita' });

    await importar();

    expect(await screen.findByText('não encontrei uma receita nesta página')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'tentar outro link' })).toBeTruthy();
  });

  it('erro: diz o que houve e oferece a saída', async () => {
    responder({ estado: 'erro' });

    await importar();

    expect(await screen.findByText('não consegui ler essa página')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'tentar de novo' })).toBeTruthy();
  });

  it('tentar de novo repete a leitura do mesmo link', async () => {
    responder({ estado: 'erro' });
    await importar();

    await fireEvent.press(await screen.findByRole('button', { name: 'tentar de novo' }));

    expect(mockImportar).toHaveBeenCalledTimes(2);
  });

  it('sem receita, "tentar outro link" devolve o campo preenchido', async () => {
    responder({ estado: 'sem-receita' });
    await importar();

    await fireEvent.press(await screen.findByRole('button', { name: 'tentar outro link' }));

    expect(screen.getByLabelText('link').props.value).toBe(RECEITA.endereco);
  });
});

describe('tela de importar · cancelar', () => {
  it('volta ao campo do link e ignora a resposta que chegar depois', async () => {
    let responderDepois: (resultado: ResultadoImportacao) => void = () => {};
    mockImportar.mockReturnValue(
      new Promise<ResultadoImportacao>((resolver) => {
        responderDepois = resolver;
      }),
    );

    await importar();
    await fireEvent.press(await screen.findByRole('button', { name: 'cancelar' }));

    expect(screen.getByRole('button', { name: 'importar do link' })).toBeTruthy();

    // A prévia de uma leitura cancelada não pode acender sozinha depois.
    await responderDepois({ estado: 'pronto', receita: RECEITA });
    expect(screen.queryByText('Brigadeiro')).toBeNull();
  });
});

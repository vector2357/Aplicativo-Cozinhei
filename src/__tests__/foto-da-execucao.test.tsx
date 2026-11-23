import { fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Pressable } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { FotoDaExecucao } from '@/components/execucao';
import { AuthProvider } from '@/features/auth/AuthContext';
import { AvisoProvider } from '@/features/aviso/AvisoContext';
import { ExecucoesProvider } from '@/features/execucoes/ExecucoesContext';
import { USUARIO_EXEMPLO } from '@/features/execucoes/fixtures';
import {
  buscarExecucao,
  criarExecucao,
  garantirDadosDoDono,
  listarExecucoes,
} from '@/features/execucoes/repositorio';

const METRICAS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

/** O dono que as telas usam sob o `AuthProvider` sem sessão aplicada. */
const DONO = USUARIO_EXEMPLO.email;

const FOTO = 'file:///documentos/fotos/foto-abc.jpg';

// ---------------------------------------------------------------------------
// O serviço de câmera é dublê: o que se testa aqui é a tela, não o módulo
// nativo. As seis situações do serviço estão em `camera.test.ts`.
// ---------------------------------------------------------------------------

jest.mock('@/services/camera', () => ({
  cameraDisponivel: jest.fn(() => true),
  tirarFoto: jest.fn(),
  apagarFoto: jest.fn(() => Promise.resolve()),
  abrirAjustesDoAparelho: jest.fn(() => Promise.resolve()),
}));

const camera = jest.requireMock('@/services/camera') as {
  cameraDisponivel: jest.Mock;
  tirarFoto: jest.Mock;
  apagarFoto: jest.Mock;
  abrirAjustesDoAparelho: jest.Mock;
};

const mockVoltar = jest.fn();
let mockParametrosDaRota: { id?: string } = {};

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    navigate: jest.fn(),
    back: mockVoltar,
  }),
  useLocalSearchParams: () => mockParametrosDaRota,
  Redirect: () => null,
  Stack: () => null,
}));

import TelaFicha from '@/app/execucao/ficha';

const comSessao = ({ children }: { children: React.ReactNode }) => (
  <SafeAreaProvider initialMetrics={METRICAS}>
    <AuthProvider>
      <ExecucoesProvider>
        <AvisoProvider>{children}</AvisoProvider>
      </ExecucoesProvider>
    </AuthProvider>
  </SafeAreaProvider>
);

beforeEach(() => {
  camera.cameraDisponivel.mockReturnValue(true);
  camera.tirarFoto.mockReset();
  camera.apagarFoto.mockClear();
  mockParametrosDaRota = {};
  mockVoltar.mockClear();
});

// ---------------------------------------------------------------------------
// O componente.
// ---------------------------------------------------------------------------

describe('FotoDaExecucao', () => {
  it('sem foto mostra o marcador listrado, e nenhuma imagem', async () => {
    await render(<FotoDaExecucao altura={180} />);

    expect(screen.getByTestId('midia-placeholder', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('foto-da-execucao', { includeHiddenElements: true })).toBeNull();
  });

  it('com foto mostra a imagem no lugar do marcador', async () => {
    await render(<FotoDaExecucao foto={FOTO} altura={180} />);

    expect(screen.queryByTestId('midia-placeholder', { includeHiddenElements: true })).toBeNull();
    const imagem = screen.getByTestId('foto-da-execucao', { includeHiddenElements: true });
    expect(imagem.props.source).toEqual({ uri: FOTO });
  });

  it('anuncia a foto pelo prato, que é o que a identifica', async () => {
    await render(<FotoDaExecucao foto={FOTO} altura={180} prato="bolo de cenoura" />);

    expect(screen.getByLabelText('foto de bolo de cenoura')).toBeTruthy();
  });

  it('sem o nome do prato ainda se anuncia, em vez de ficar muda', async () => {
    await render(<FotoDaExecucao foto={FOTO} altura={180} />);

    expect(screen.getByLabelText('foto do prato')).toBeTruthy();
  });

  /**
   * O arquivo pode ter sido apagado por fora do aplicativo. Um quadro vazio
   * pareceria defeito da tela; o marcador é a mesma coisa que "ainda sem foto",
   * que é o que de fato passou a valer.
   */
  it('arquivo que não carrega volta ao marcador, e não deixa quadro vazio', async () => {
    await render(<FotoDaExecucao foto={FOTO} altura={180} />);

    await fireEvent(screen.getByTestId('foto-da-execucao', { includeHiddenElements: true }), 'error');

    expect(screen.getByTestId('midia-placeholder', { includeHiddenElements: true })).toBeTruthy();
  });

  /**
   * A troca vem de um hospedeiro com estado, e não de um `rerender`: o objeto
   * que o `await render(...)` devolve perde os métodos, porque função `async`
   * desembrulha thenables — a mesma armadilha que o `CLAUDE.md` §3 registra
   * para o `renderRouter`. E assim o que se exercita é a troca de prop de
   * verdade, do jeito que a ficha a faz.
   */
  it('trocar a foto dá nova chance ao carregamento', async () => {
    function Hospede() {
      const [qual, setQual] = useState(FOTO);
      return (
        <>
          <FotoDaExecucao foto={qual} altura={180} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="trocar"
            onPress={() => setQual('file:///documentos/fotos/outra.jpg')}
          />
        </>
      );
    }

    await render(<Hospede />);

    await fireEvent(screen.getByTestId('foto-da-execucao', { includeHiddenElements: true }), 'error');
    expect(screen.getByTestId('midia-placeholder', { includeHiddenElements: true })).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('trocar'));

    expect(screen.queryByTestId('midia-placeholder', { includeHiddenElements: true })).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// A ficha: o controle, os resultados do serviço e o que chega ao banco.
// ---------------------------------------------------------------------------

/** Preenche o mínimo que a validação exige. */
async function preencherOMinimo(prato: string) {
  await fireEvent.changeText(screen.getByLabelText('prato'), prato);
  await fireEvent.changeText(screen.getByLabelText('tempo'), '70');
  await fireEvent.changeText(screen.getByLabelText('custo'), '13,50');
}

describe('a foto na ficha', () => {
  beforeAll(async () => {
    await garantirDadosDoDono(DONO, true);
  });

  it('oferece tirar uma foto, com rótulo que o `+` não daria', async () => {
    await render(<TelaFicha />, { wrapper: comSessao });

    expect(await screen.findByRole('header', { name: 'foto' })).toBeTruthy();
    expect(screen.getByLabelText('tirar uma foto')).toBeTruthy();
    expect(screen.getByText('opcional. a foto fica só neste aparelho.')).toBeTruthy();
  });

  it('num aparelho sem câmera o controle não aparece, em vez de não fazer nada', async () => {
    camera.cameraDisponivel.mockReturnValue(false);

    await render(<TelaFicha />, { wrapper: comSessao });
    await screen.findByLabelText('prato');

    expect(screen.queryByRole('header', { name: 'foto' })).toBeNull();
    expect(screen.queryByLabelText('tirar uma foto')).toBeNull();
  });

  it('a foto tirada aparece na ficha, e o controle passa a oferecer trocar', async () => {
    camera.tirarFoto.mockResolvedValue({ tipo: 'ok', uri: FOTO });

    await render(<TelaFicha />, { wrapper: comSessao });
    await fireEvent.press(await screen.findByLabelText('tirar uma foto'));

    expect(await screen.findByLabelText('trocar a foto')).toBeTruthy();
    expect(screen.getByLabelText('remover a foto')).toBeTruthy();
    expect(screen.getByTestId('foto-da-execucao', { includeHiddenElements: true }).props.source).toEqual({ uri: FOTO });
  });

  it('remover a foto volta ao controle de tirar, sem apagar nada ainda', async () => {
    camera.tirarFoto.mockResolvedValue({ tipo: 'ok', uri: FOTO });

    await render(<TelaFicha />, { wrapper: comSessao });
    await fireEvent.press(await screen.findByLabelText('tirar uma foto'));
    await fireEvent.press(await screen.findByLabelText('remover a foto'));

    expect(await screen.findByLabelText('tirar uma foto')).toBeTruthy();
    // Desistir da edição ainda é possível: o arquivo só sai no salvar.
    expect(camera.apagarFoto).not.toHaveBeenCalled();
  });

  it('a foto chega ao banco junto com o resto da ficha', async () => {
    camera.tirarFoto.mockResolvedValue({ tipo: 'ok', uri: FOTO });

    await render(<TelaFicha />, { wrapper: comSessao });
    await screen.findByLabelText('prato');
    await preencherOMinimo('Torta de maçã');
    await fireEvent.press(screen.getByLabelText('tirar uma foto'));
    await screen.findByLabelText('trocar a foto');
    await fireEvent.press(screen.getByRole('button', { name: 'salvar execução' }));

    const guardadas = await listarExecucoes(DONO);
    expect(guardadas.find((uma) => uma.prato === 'Torta de maçã')?.foto).toBe(FOTO);
  });

  it('desistir da câmera não anuncia nada: não é erro', async () => {
    camera.tirarFoto.mockResolvedValue({ tipo: 'cancelada' });

    await render(<TelaFicha />, { wrapper: comSessao });
    await fireEvent.press(await screen.findByLabelText('tirar uma foto'));

    expect(screen.queryByText(/não consegui/)).toBeNull();
    expect(screen.getByLabelText('tirar uma foto')).toBeTruthy();
  });

  it('permissão negada diz o que falta, e a ficha continua salvável', async () => {
    camera.tirarFoto.mockResolvedValue({ tipo: 'negada', podeTentarDeNovo: true });

    await render(<TelaFicha />, { wrapper: comSessao });
    await screen.findByLabelText('prato');
    await preencherOMinimo('Cuscuz paulista');
    await fireEvent.press(screen.getByLabelText('tirar uma foto'));

    expect(await screen.findByText('preciso da câmera para tirar a foto')).toBeTruthy();

    // A foto nunca bloqueia salvar: é o que manteve as etapas 04 e 05 de pé.
    await fireEvent.press(screen.getByRole('button', { name: 'salvar execução' }));
    expect(mockVoltar).toHaveBeenCalled();
  });

  it('permissão negada de vez oferece os ajustes, que é a única saída', async () => {
    camera.tirarFoto.mockResolvedValue({ tipo: 'negada', podeTentarDeNovo: false });

    await render(<TelaFicha />, { wrapper: comSessao });
    await fireEvent.press(await screen.findByLabelText('tirar uma foto'));

    expect(await screen.findByText('a câmera está bloqueada para o cozinhei')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'abrir ajustes' }));
    expect(camera.abrirAjustesDoAparelho).toHaveBeenCalled();
  });

  // Um `render` por teste: montar duas vezes no mesmo caso deixa a primeira
  // árvore no caminho e o `screen` apontando para algo desmontado — o teste
  // seguinte nasce sem árvore nenhuma.
  it('câmera que não abre diz que o aparelho não tem como', async () => {
    camera.tirarFoto.mockResolvedValue({ tipo: 'indisponivel' });

    await render(<TelaFicha />, { wrapper: comSessao });
    await fireEvent.press(await screen.findByLabelText('tirar uma foto'));

    expect(await screen.findByText('não consegui abrir a câmera deste aparelho')).toBeTruthy();
  });

  it('falha ao guardar o arquivo tem frase própria: a foto foi tirada', async () => {
    camera.tirarFoto.mockResolvedValue({ tipo: 'falhou' });

    await render(<TelaFicha />, { wrapper: comSessao });
    await fireEvent.press(await screen.findByLabelText('tirar uma foto'));

    expect(
      await screen.findByText('tirei a foto e não consegui guardá-la. tente de novo.'),
    ).toBeTruthy();
  });

  it('a ficha em edição abre com a foto que a execução já tem', async () => {
    const criada = await criarExecucao(DONO, {
      prato: 'Arroz de braga',
      tempoMinutos: 50,
      custo: 20,
      nota: 4,
      foto: FOTO,
    });
    mockParametrosDaRota = { id: criada.id };

    await render(<TelaFicha />, { wrapper: comSessao });
    // eslint-disable-next-line no-console
    await screen.findByRole('header', { name: 'editar execução' });

    expect(await screen.findByLabelText('trocar a foto')).toBeTruthy();
    expect(screen.getByTestId('foto-da-execucao', { includeHiddenElements: true }).props.source).toEqual({ uri: FOTO });
  });

  /**
   * O repositório apaga do disco a foto que deixou de ser a da execução. Uma
   * edição que não mexeu na foto não pode cair nessa regra — e cairia se a
   * ficha não semeasse o estado com o que já estava guardado.
   */
  it('editar sem mexer na foto não apaga o arquivo dela', async () => {
    const criada = await criarExecucao(DONO, {
      prato: 'Bobó de camarão',
      tempoMinutos: 60,
      custo: 40,
      nota: 3,
      foto: FOTO,
    });
    mockParametrosDaRota = { id: criada.id };

    await render(<TelaFicha />, { wrapper: comSessao });
    await screen.findByLabelText('trocar a foto');

    await fireEvent.changeText(screen.getByLabelText('custo'), '45,00');
    await fireEvent.press(screen.getByRole('button', { name: 'salvar alterações' }));

    expect(camera.apagarFoto).not.toHaveBeenCalled();
    expect((await buscarExecucao(criada.id, DONO))?.foto).toBe(FOTO);
  });

  it('remover a foto e salvar apaga o arquivo e esvazia o campo', async () => {
    const criada = await criarExecucao(DONO, {
      prato: 'Vatapá',
      tempoMinutos: 70,
      custo: 50,
      nota: 4,
      foto: FOTO,
    });
    mockParametrosDaRota = { id: criada.id };

    await render(<TelaFicha />, { wrapper: comSessao });
    await fireEvent.press(await screen.findByLabelText('remover a foto'));
    await fireEvent.press(screen.getByRole('button', { name: 'salvar alterações' }));

    expect(camera.apagarFoto).toHaveBeenCalledWith(FOTO);
    expect((await buscarExecucao(criada.id, DONO))?.foto).toBeUndefined();
  });
});

import { Linking } from 'react-native';

import { abrirAjustesDoAparelho, apagarFoto, cameraDisponivel, tirarFoto } from '@/services/camera';

// ---------------------------------------------------------------------------
// Os dois módulos nativos. O dublê do sistema de arquivos guarda o que foi
// copiado, porque é a cópia — e não a captura — que faz a foto sobreviver.
// ---------------------------------------------------------------------------

jest.mock('expo-image-picker', () => ({
  getCameraPermissionsAsync: jest.fn(),
  requestCameraPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
}));

jest.mock('expo-file-system', () => {
  const estado = {
    copias: [] as { de: string; para: string }[],
    pastasCriadas: [] as string[],
    pastasExistentes: [] as string[],
    apagados: [] as string[],
    falharAoCopiar: false,
  };

  const enderecoDe = (parte: unknown): string =>
    typeof parte === 'string' ? parte : ((parte as { uri: string }).uri ?? '');

  /** Junta como o módulo real, sem engolir a barra tripla do `file:///`. */
  const juntar = (partes: unknown[]): string => {
    const bruto = partes.map(enderecoDe).filter(Boolean).join('/');
    const [esquema, ...resto] = bruto.split('://');
    if (resto.length === 0) return bruto.replace(/\/{2,}/g, '/');
    return `${esquema}://${resto.join('://').replace(/\/{2,}/g, '/')}`;
  };

  class Directory {
    uri: string;
    constructor(...partes: unknown[]) {
      this.uri = juntar(partes);
    }
    get exists(): boolean {
      return estado.pastasExistentes.includes(this.uri);
    }
    create(): void {
      estado.pastasCriadas.push(this.uri);
      estado.pastasExistentes.push(this.uri);
    }
  }

  class File {
    uri: string;
    constructor(...partes: unknown[]) {
      this.uri = juntar(partes);
    }
    get exists(): boolean {
      return !estado.apagados.includes(this.uri);
    }
    async copy(destino: { uri: string }): Promise<void> {
      if (estado.falharAoCopiar) throw new Error('dublê: disco cheio');
      estado.copias.push({ de: this.uri, para: destino.uri });
    }
    delete(): void {
      estado.apagados.push(this.uri);
    }
  }

  return { Paths: { document: new Directory('file:///documentos') }, Directory, File, estado };
});

const seletor = jest.requireMock('expo-image-picker') as {
  getCameraPermissionsAsync: jest.Mock;
  requestCameraPermissionsAsync: jest.Mock;
  launchCameraAsync: jest.Mock;
};

const arquivos = (jest.requireMock('expo-file-system') as {
  estado: {
    copias: { de: string; para: string }[];
    pastasCriadas: string[];
    pastasExistentes: string[];
    apagados: string[];
    falharAoCopiar: boolean;
  };
}).estado;

/** Uma captura bem-sucedida do seletor de imagem. */
const CAPTUROU = { canceled: false, assets: [{ uri: 'file:///cache/ImagePicker/abc.jpg' }] };

const permitida = { granted: true, canAskAgain: true, status: 'granted' };
const negadaUmaVez = { granted: false, canAskAgain: true, status: 'denied' };
const negadaDeVez = { granted: false, canAskAgain: false, status: 'denied' };

beforeEach(() => {
  jest.clearAllMocks();
  arquivos.copias.length = 0;
  arquivos.pastasCriadas.length = 0;
  arquivos.pastasExistentes.length = 0;
  arquivos.apagados.length = 0;
  arquivos.falharAoCopiar = false;
});

describe('cameraDisponivel', () => {
  it('vale fora da web, que é onde existe módulo nativo', () => {
    expect(cameraDisponivel()).toBe(true);
  });
});

describe('tirarFoto', () => {
  it('devolve o endereço no diretório de documentos, e não o do cache', async () => {
    seletor.getCameraPermissionsAsync.mockResolvedValue(permitida);
    seletor.launchCameraAsync.mockResolvedValue(CAPTUROU);

    const resultado = await tirarFoto();

    expect(resultado.tipo).toBe('ok');
    // O endereço do cache não sobreviveria: é o que o sistema apaga.
    expect(resultado).not.toMatchObject({ uri: CAPTUROU.assets[0].uri });
    if (resultado.tipo !== 'ok') throw new Error('era para ter dado certo');
    expect(resultado.uri).toContain('/documentos/fotos/');
    expect(arquivos.copias).toEqual([{ de: CAPTUROU.assets[0].uri, para: resultado.uri }]);
  });

  it('cria a pasta das fotos na primeira vez, e não na segunda', async () => {
    seletor.getCameraPermissionsAsync.mockResolvedValue(permitida);
    seletor.launchCameraAsync.mockResolvedValue(CAPTUROU);

    await tirarFoto();
    await tirarFoto();

    expect(arquivos.pastasCriadas).toHaveLength(1);
  });

  it('preserva a extensão de origem: o `Image` decide por ela o que decodificar', async () => {
    seletor.getCameraPermissionsAsync.mockResolvedValue(permitida);
    seletor.launchCameraAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/foto.HEIC' }],
    });

    const resultado = await tirarFoto();
    if (resultado.tipo !== 'ok') throw new Error('era para ter dado certo');
    expect(resultado.uri.endsWith('.heic')).toBe(true);
  });

  it('dois nomes seguidos não colidem', async () => {
    seletor.getCameraPermissionsAsync.mockResolvedValue(permitida);
    seletor.launchCameraAsync.mockResolvedValue(CAPTUROU);

    const primeira = await tirarFoto();
    const segunda = await tirarFoto();

    expect(primeira).not.toEqual(segunda);
  });

  it('pede a permissão quando ainda não a tem, e segue se for concedida', async () => {
    seletor.getCameraPermissionsAsync.mockResolvedValue(negadaUmaVez);
    seletor.requestCameraPermissionsAsync.mockResolvedValue(permitida);
    seletor.launchCameraAsync.mockResolvedValue(CAPTUROU);

    expect((await tirarFoto()).tipo).toBe('ok');
    expect(seletor.requestCameraPermissionsAsync).toHaveBeenCalledTimes(1);
  });

  it('permissão negada não abre a câmera, e diz que ainda cabe tentar', async () => {
    seletor.getCameraPermissionsAsync.mockResolvedValue(negadaUmaVez);
    seletor.requestCameraPermissionsAsync.mockResolvedValue(negadaUmaVez);

    expect(await tirarFoto()).toEqual({ tipo: 'negada', podeTentarDeNovo: true });
    expect(seletor.launchCameraAsync).not.toHaveBeenCalled();
  });

  it('negada de vez não volta a perguntar: insistir não abriria nada', async () => {
    seletor.getCameraPermissionsAsync.mockResolvedValue(negadaDeVez);

    expect(await tirarFoto()).toEqual({ tipo: 'negada', podeTentarDeNovo: false });
    expect(seletor.requestCameraPermissionsAsync).not.toHaveBeenCalled();
  });

  it('desistir da câmera é `cancelada`, e não erro', async () => {
    seletor.getCameraPermissionsAsync.mockResolvedValue(permitida);
    seletor.launchCameraAsync.mockResolvedValue({ canceled: true, assets: null });

    expect(await tirarFoto()).toEqual({ tipo: 'cancelada' });
    expect(arquivos.copias).toHaveLength(0);
  });

  it('câmera que não abre é `indisponivel`', async () => {
    seletor.getCameraPermissionsAsync.mockResolvedValue(permitida);
    seletor.launchCameraAsync.mockRejectedValue(new Error('ERR_UNAVAILABLE'));

    expect(await tirarFoto()).toEqual({ tipo: 'indisponivel' });
  });

  it('captura sem endereço nenhum é `falhou`, em vez de foto vazia', async () => {
    seletor.getCameraPermissionsAsync.mockResolvedValue(permitida);
    seletor.launchCameraAsync.mockResolvedValue({ canceled: false, assets: [] });

    expect(await tirarFoto()).toEqual({ tipo: 'falhou' });
  });

  it('falha ao guardar o arquivo é `falhou`: capturou e não sobreviveria', async () => {
    seletor.getCameraPermissionsAsync.mockResolvedValue(permitida);
    seletor.launchCameraAsync.mockResolvedValue(CAPTUROU);
    arquivos.falharAoCopiar = true;

    expect(await tirarFoto()).toEqual({ tipo: 'falhou' });
  });
});

describe('apagarFoto', () => {
  it('apaga o arquivo que existe', async () => {
    await apagarFoto('file:///documentos/fotos/foto-1.jpg');
    expect(arquivos.apagados).toEqual(['file:///documentos/fotos/foto-1.jpg']);
  });

  it('arquivo que já não existe não é erro: o resultado pedido já valia', async () => {
    arquivos.apagados.push('file:///documentos/fotos/sumiu.jpg');
    await expect(apagarFoto('file:///documentos/fotos/sumiu.jpg')).resolves.toBeUndefined();
  });
});

describe('abrirAjustesDoAparelho', () => {
  it('não propaga a falha: sem ajustes a abrir, insistir não ajudaria', async () => {
    const ajustes = jest
      .spyOn(Linking, 'openSettings')
      .mockRejectedValue(new Error('dublê: sem ajustes'));

    await expect(abrirAjustesDoAparelho()).resolves.toBeUndefined();
    expect(ajustes).toHaveBeenCalled();

    ajustes.mockRestore();
  });
});

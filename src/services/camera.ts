import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { Linking, Platform } from 'react-native';

/** A pasta das fotos, dentro do diretório de documentos do aplicativo. */
const PASTA_DAS_FOTOS = 'fotos';

/** Comprime o bastante para a foto de uma ficha, sem virar borrão. */
const QUALIDADE = 0.7;

/**
 * O que a tentativa de tirar uma foto produziu.
 *
 * União discriminada e não exceção: cada caso tem uma resposta de interface
 * diferente, e três deles não são erro nenhum — desistir, não ter permissão e
 * não ter câmera são respostas legítimas do aparelho. Com exceção, a tela
 * precisaria ler mensagem de erro para decidir o que dizer.
 */
export type ResultadoDaFoto =
  | { tipo: 'ok'; uri: string }
  /** O usuário fechou a câmera sem tirar nada. Não é erro, e não se anuncia. */
  | { tipo: 'cancelada' }
  /** Sem permissão. `podeTentarDeNovo` falso significa que só os ajustes resolvem. */
  | { tipo: 'negada'; podeTentarDeNovo: boolean }
  /** Não há câmera, ou o módulo nativo não existe nesta plataforma. */
  | { tipo: 'indisponivel' }
  /** Deu certo até a captura, e falhou ao guardar o arquivo. */
  | { tipo: 'falhou' };

/**
 * Se vale oferecer o controle de foto.
 *
 * A web não tem o módulo nativo, e um botão que só sabe dizer "não deu" é pior
 * do que botão nenhum — a regra do projeto é que controle sem destino não
 * existe. Num aparelho sem câmera a descoberta só acontece na chamada, e aí
 * quem responde é o caso `indisponivel`.
 */
export const cameraDisponivel = (): boolean => Platform.OS !== 'web';

/**
 * Abre a câmera do sistema e devolve o endereço de um arquivo que sobrevive.
 *
 * A interface de captura é a do próprio sistema operacional: não há tela de
 * câmera neste aplicativo, e por isso não há preview, foco nem orientação para
 * tratar aqui.
 */
export async function tirarFoto(): Promise<ResultadoDaFoto> {
  if (!cameraDisponivel()) return { tipo: 'indisponivel' };

  const permissao = await permitir();
  if (permissao.tipo === 'negada') return permissao;

  let capturada: ImagePicker.ImagePickerResult;
  try {
    capturada = await ImagePicker.launchCameraAsync({
      quality: QUALIDADE,
      // Sem edição: recortar antes de salvar é decisão que a ficha não pede, e
      // em Android o editor do sistema devolve a foto em qualidade original.
      allowsEditing: false,
      exif: false,
    });
  } catch {
    // `launchCameraAsync` lança `ERR_UNAVAILABLE` quando o módulo nativo não
    // existe. Qualquer outra falha ao abrir é, do ponto de vista de quem usa, a
    // mesma coisa: uma câmera que não abriu. A frase da tela é uma só.
    return { tipo: 'indisponivel' };
  }

  if (capturada.canceled) return { tipo: 'cancelada' };

  const primeira = capturada.assets?.[0];
  if (!primeira?.uri) return { tipo: 'falhou' };

  try {
    return { tipo: 'ok', uri: await guardar(primeira.uri) };
  } catch {
    return { tipo: 'falhou' };
  }
}

/**
 * Leva a foto do cache para o diretório de documentos, e devolve o novo
 * endereço.
 *
 * **Sem isto a foto desaparece.** O que o seletor de imagem devolve aponta para
 * o cache do aplicativo, que o sistema apaga quando o aparelho fica sem espaço
 * — e o endereço gravado no banco passaria a apontar para nada. O diretório de
 * documentos é o que o próprio `expo-file-system` descreve como a salvo de ser
 * apagado pelo sistema.
 */
async function guardar(origem: string): Promise<string> {
  const pasta = new Directory(Paths.document, PASTA_DAS_FOTOS);
  if (!pasta.exists) pasta.create({ intermediates: true, idempotent: true });

  const destino = new File(pasta, nomeDeArquivo(origem));
  await new File(origem).copy(destino);

  return destino.uri;
}

/**
 * Um nome que não colide com o da foto anterior.
 *
 * Preserva a extensão de origem porque é ela que diz ao `Image` o que decodificar
 * — e porque o seletor devolve `heic` em iOS e `jpg` em Android.
 */
function nomeDeArquivo(origem: string): string {
  const extensao = /\.([a-z0-9]{2,5})(?:\?|$)/i.exec(origem)?.[1] ?? 'jpg';
  const unico = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return `foto-${unico}.${extensao.toLowerCase()}`;
}

type Permissao = { tipo: 'ok' } | Extract<ResultadoDaFoto, { tipo: 'negada' }>;

/**
 * Pede a permissão de câmera, no momento do uso.
 *
 * Nunca na abertura do aplicativo: pedir antes de o usuário entender para quê é
 * a forma mais eficiente de ser negado, e a negação em muitos aparelhos é
 * definitiva.
 */
async function permitir(): Promise<Permissao> {
  const atual = await ImagePicker.getCameraPermissionsAsync();
  if (atual.granted) return { tipo: 'ok' };

  // Já negada e sem poder perguntar de novo: insistir abriria nada, e a tela
  // precisa saber disso para mandar o usuário aos ajustes em vez de repetir.
  if (!atual.canAskAgain) return { tipo: 'negada', podeTentarDeNovo: false };

  const pedida = await ImagePicker.requestCameraPermissionsAsync();
  if (pedida.granted) return { tipo: 'ok' };

  return { tipo: 'negada', podeTentarDeNovo: pedida.canAskAgain };
}

/**
 * Abre os ajustes do aparelho, onde a permissão negada pode ser revista. É a
 * única saída quando o sistema deixa de aceitar a pergunta.
 */
export async function abrirAjustesDoAparelho(): Promise<void> {
  await Linking.openSettings().catch(() => {
    // Sem ajustes a abrir não há o que fazer, e insistir não ajudaria.
  });
}

/**
 * Apaga uma foto guardada. Arquivo que já não existe não é erro: o resultado
 * pedido — não ter aquele arquivo — já valia antes da chamada.
 */
export async function apagarFoto(uri: string): Promise<void> {
  try {
    const arquivo = new File(uri);
    if (arquivo.exists) arquivo.delete();
  } catch {
    // Uma foto órfã ocupa espaço e não quebra nada. Propagar daqui faria a
    // remoção de uma execução falhar por causa de um arquivo.
  }
}

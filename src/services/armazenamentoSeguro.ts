import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

// O Keystore do Android avisa acima de 2048 bytes por valor, e a sessão do
// Supabase — dois tokens mais os dados do usuário — passa disso com folga.
// Fatiar mantém cada pedaço abaixo do limite nos dois sistemas.
export const TAMANHO_DO_PEDACO = 1800;

const chaveDaContagem = (chave: string) => `${chave}.n`;
const chaveDoPedaco = (chave: string, indice: number) => `${chave}.${indice}`;

async function contarPedacos(chave: string): Promise<number> {
  const contagem = Number(await SecureStore.getItemAsync(chaveDaContagem(chave)));
  return Number.isInteger(contagem) && contagem > 0 ? contagem : 0;
}

async function lerSeguro(chave: string): Promise<string | null> {
  const contagem = await contarPedacos(chave);
  if (!contagem) return null;

  const pedacos = await Promise.all(
    Array.from({ length: contagem }, (_, i) => SecureStore.getItemAsync(chaveDoPedaco(chave, i))),
  );
  // Um pedaço faltando é um token corrompido. Devolvê-lo pela metade faria o
  // cliente tentar usar lixo; sem sessão, o usuário só entra de novo.
  return pedacos.every((pedaco) => pedaco !== null) ? pedacos.join('') : null;
}

async function removerSeguro(chave: string): Promise<void> {
  const contagem = await contarPedacos(chave);
  // A contagem sai primeiro: se o processo morrer no meio, o que sobra é lido
  // como "sem sessão", nunca como um token remendado.
  await SecureStore.deleteItemAsync(chaveDaContagem(chave));
  await Promise.all(
    Array.from({ length: contagem }, (_, i) => SecureStore.deleteItemAsync(chaveDoPedaco(chave, i))),
  );
}

async function gravarSeguro(chave: string, valor: string): Promise<void> {
  // Sem isto, trocar um valor longo por um curto deixaria pedaços velhos para trás.
  await removerSeguro(chave);

  const pedacos = valor.match(new RegExp(`[\\s\\S]{1,${TAMANHO_DO_PEDACO}}`, 'g')) ?? [''];
  await Promise.all(
    pedacos.map((pedaco, i) => SecureStore.setItemAsync(chaveDoPedaco(chave, i), pedaco)),
  );
  // Por último: a contagem é o que torna o valor legível.
  await SecureStore.setItemAsync(chaveDaContagem(chave), String(pedacos.length));
}

// Na web não há Keychain nem Keystore, e o `expo-secure-store` não funciona lá.
// O navegador fica com o armazenamento dele, que é o mesmo que a biblioteca do
// Supabase usaria sozinha.
const naWeb = () => Platform.OS === 'web';

/**
 * Onde o cliente do Supabase guarda a sessão — o token de acesso e o de
 * renovação. No aparelho, vai para o armazenamento cifrado do sistema
 * (Keychain no iOS, Keystore no Android), e não para o AsyncStorage, que é um
 * arquivo em texto puro.
 */
export const armazenamentoSeguro = {
  async getItem(chave: string): Promise<string | null> {
    if (naWeb()) return AsyncStorage.getItem(chave);

    const seguro = await lerSeguro(chave);
    if (seguro !== null) return seguro;

    // Até a etapa 07 a sessão vivia no AsyncStorage. Quem atualiza o aplicativo
    // continua dentro da conta, e a cópia em texto puro deixa de existir.
    const antigo = await AsyncStorage.getItem(chave);
    if (antigo === null) return null;
    await gravarSeguro(chave, antigo);
    await AsyncStorage.removeItem(chave);
    return antigo;
  },

  async setItem(chave: string, valor: string): Promise<void> {
    if (naWeb()) return AsyncStorage.setItem(chave, valor);
    await gravarSeguro(chave, valor);
  },

  async removeItem(chave: string): Promise<void> {
    if (naWeb()) return AsyncStorage.removeItem(chave);
    await removerSeguro(chave);
    await AsyncStorage.removeItem(chave);
  },
};

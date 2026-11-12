import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { PreviaDaReceita } from '@/components/execucao';
import {
  Botao,
  CabecalhoTela,
  Campo,
  EstadoErro,
  EstadoVazio,
  SkeletonFicha,
  Tela,
} from '@/components/ui';
import { validarEndereco } from '@/features/receitas/endereco';
import { importarDoLink } from '@/features/receitas/importacao';
import { useErrosFormulario } from '@/hooks/useErrosFormulario';
import { spacing, text } from '@/theme';
import type { ReceitaImportada } from '@/types/dominio';

/** Os quatro estados da comunicação, mais o repouso de onde ela parte. */
type Estado = 'inicio' | 'carregando' | 'pronto' | 'sem-receita' | 'erro';

export default function TelaImportar() {
  const [link, setLink] = useState('');
  const [estado, setEstado] = useState<Estado>('inicio');
  const [receita, setReceita] = useState<ReceitaImportada | null>(null);
  const { erros, definirErros, limparErro } = useErrosFormulario<{ link?: string }>();
  const busca = useRef<AbortController | null>(null);

  // Sair da tela no meio da leitura deixaria a requisição correndo sozinha,
  // segurando rede e cota para uma tela que já não existe.
  useEffect(() => () => busca.current?.abort(), []);

  // `void` nas chamadas: devolver a promessa ao `onPress` faria o toque
  // esperar a leitura inteira, e o React Native não tem o que fazer com ela.
  async function importar() {
    const validado = validarEndereco(link);
    if ('erro' in validado) {
      definirErros({ link: validado.erro });
      return;
    }

    definirErros({});
    const controle = new AbortController();
    busca.current = controle;
    setEstado('carregando');

    const resultado = await importarDoLink(validado.endereco, controle.signal);

    // Cancelado, ou a tela saiu de cena: aplicar aqui acenderia uma prévia que
    // ninguém mais está esperando.
    if (controle.signal.aborted) return;

    if (resultado.estado === 'pronto') setReceita(resultado.receita);
    setEstado(resultado.estado);
  }

  function cancelar() {
    busca.current?.abort();
    setEstado('inicio');
  }

  return (
    <Tela edges={['top']}>
      <CabecalhoTela titulo="importar receita" origem="o início" />

      {estado === 'inicio' ? (
        <ScrollView
          contentContainerStyle={estilos.rolagem}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={text.bodyMuted}>
            o app lê a página do endereço e separa ingredientes, passos e tempo. você confere
            antes de usar.
          </Text>

          <Campo
            rotulo="link"
            placeholder="cole o endereço da receita"
            dica="uma página de receita única funciona melhor que uma lista"
            value={link}
            erro={erros.link}
            onChangeText={(valor) => {
              setLink(valor);
              limparErro('link');
            }}
            onSubmitEditing={() => void importar()}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            returnKeyType="go"
            containerStyle={estilos.campo}
          />

          {/* Única ação âmbar da tela: aqui não existe a barra de abas. */}
          <Botao
            titulo="importar do link"
            onPress={() => void importar()}
            style={estilos.acao}
            accessibilityHint="lê a página e mostra a receita para você conferir"
          />
        </ScrollView>
      ) : null}

      {estado === 'carregando' ? (
        <View style={estilos.margem}>
          {/* Silêncio parece travamento: a espera diz o que está acontecendo,
              e o cancelar devolve o controle a quem desistiu. */}
          <Text style={[text.bodyMuted, estilos.espera]} accessibilityLiveRegion="polite">
            lendo a página…
          </Text>
          <SkeletonFicha quantidade={2} />
          <Botao
            titulo="cancelar"
            variante="secundaria"
            onPress={cancelar}
            style={estilos.acao}
            accessibilityHint="para a leitura e volta para o campo do link"
          />
        </View>
      ) : null}

      {estado === 'erro' ? (
        <EstadoErro
          titulo="não consegui ler essa página"
          descricao="o site pode estar fora do ar ou recusando leitura automática. confira sua conexão, tente de novo, ou cole o link de outra página da mesma receita."
          acao={{ rotulo: 'tentar de novo', onPress: () => void importar() }}
        />
      ) : null}

      {estado === 'sem-receita' ? (
        <EstadoVazio
          titulo="não encontrei uma receita nesta página"
          descricao="a página abriu, mas não publica a receita num formato que o app consiga ler. páginas de receita única costumam publicar; listas e vídeos, nem sempre."
          acao={{ rotulo: 'tentar outro link', onPress: () => setEstado('inicio') }}
        />
      ) : null}

      {estado === 'pronto' && receita ? (
        <ScrollView contentContainerStyle={estilos.rolagem} showsVerticalScrollIndicator={false}>
          <PreviaDaReceita receita={receita} />
          <Botao
            titulo="importar outra"
            variante="secundaria"
            onPress={() => setEstado('inicio')}
            style={estilos.acao}
            accessibilityHint="volta para o campo do link"
          />
        </ScrollView>
      ) : null}
    </Tela>
  );
}

const estilos = StyleSheet.create({
  rolagem: {
    paddingHorizontal: spacing.screenH,
    paddingTop: spacing.md,
    paddingBottom: spacing.huge,
  },
  margem: { paddingHorizontal: spacing.screenH, paddingTop: spacing.md },
  campo: { marginTop: spacing.xl },
  espera: { marginBottom: spacing.md },
  acao: { marginTop: spacing.xxl },
});

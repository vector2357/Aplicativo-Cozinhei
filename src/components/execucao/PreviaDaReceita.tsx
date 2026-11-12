import { StyleSheet, Text, View } from 'react-native';

import { spacing, text } from '@/theme';
import type { ReceitaImportada } from '@/types/dominio';

type Props = {
  receita: ReceitaImportada;
};

export function PreviaDaReceita({ receita }: Props) {
  // A fonte entra na mesma linha do tempo e do rendimento: de onde a receita
  // veio é metadado dela, e separar em outra linha daria peso de seção.
  const meta = [receita.tempo, receita.porcoes, receita.fonte].filter(Boolean).join(' · ');

  return (
    <View>
      <Text style={text.stateTitle} accessibilityRole="header">
        {receita.nome}
      </Text>
      <Text style={[text.dataMeta, estilos.meta]}>{meta}</Text>

      <Text style={[text.sectionTitle, estilos.secao]} accessibilityRole="header">
        ingredientes
      </Text>
      {receita.ingredientes.map((ingrediente, indice) => (
        <View key={`${indice}-${ingrediente}`} style={estilos.item}>
          <Text style={[text.dataMeta, estilos.calha]}>·</Text>
          <Text style={[text.body, estilos.conteudo]}>{ingrediente}</Text>
        </View>
      ))}

      {receita.passos.length > 0 ? (
        <>
          <Text style={[text.sectionTitle, estilos.secao]} accessibilityRole="header">
            modo de preparo
          </Text>
          {receita.passos.map((passo, indice) => (
            <View key={`${indice}-${passo}`} style={estilos.item}>
              <Text style={[text.data, estilos.calha]}>{indice + 1}</Text>
              <Text style={[text.body, estilos.conteudo]}>{passo}</Text>
            </View>
          ))}
        </>
      ) : null}

      <Text style={[text.dataMeta, estilos.nota]}>
        esta prévia não fica guardada. ela serve para ler a receita aqui, do jeito que a página
        publicou.
      </Text>
    </View>
  );
}

const estilos = StyleSheet.create({
  meta: { marginTop: spacing.xs },
  secao: { marginTop: spacing.xl, marginBottom: spacing.sm },
  item: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  // Largura fixa porque a Poppins é proporcional: sem a calha reservada, o
  // texto dos passos dançaria de "1" para "10".
  calha: { width: spacing.lg, textAlign: 'right' },
  conteudo: { flex: 1, minWidth: 0 },
  nota: { marginTop: spacing.xl },
});

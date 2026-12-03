import { useState } from 'react';
import { Image, StyleSheet, View, type ViewStyle } from 'react-native';

import { MidiaPlaceholder } from '@/components/ui';
import { radius } from '@/theme';

type Props = {
  /** O endereço da foto. Ausente mostra o marcador listrado. */
  foto?: string;
  largura?: number | `${number}%`;
  altura: number;
  raio?: number;
  /** Como o leitor de tela anuncia a foto: "foto de bolo de cenoura". */
  prato?: string;
  style?: ViewStyle;
};

/**
 * A foto de uma execução, ou o marcador listrado no lugar dela.
 *
 * O mesmo componente serve ao detalhe e à miniatura da lista, porque a decisão
 * que ele toma é a mesma nos dois: existe arquivo para mostrar, ou não. Quem
 * escolhe o tamanho é quem o usa — e os tamanhos vêm do desenho, não daqui.
 */
export function FotoDaExecucao({
  foto,
  largura = '100%',
  altura,
  raio = radius.card,
  prato,
  style,
}: Props) {
  // O arquivo pode ter sido apagado por fora do aplicativo, e aí o `Image`
  // falha em silêncio e deixa um quadro vazio. Voltar ao marcador é o que
  // mantém a tela legível em vez de parecer defeito.
  //
  // Guarda QUAL foto falhou, e não um booleano: trocar a foto dá nova chance ao
  // carregamento sem precisar de efeito para zerar a falha antiga.
  const [fotoQueFalhou, setFotoQueFalhou] = useState<string | null>(null);
  const falhou = fotoQueFalhou !== null && fotoQueFalhou === foto;

  if (!foto || falhou) {
    return <MidiaPlaceholder largura={largura} altura={altura} raio={raio} style={style} />;
  }

  return (
    <View
      style={[estilos.moldura, { width: largura, height: altura, borderRadius: raio }, style]}
      accessible
      accessibilityRole="image"
      accessibilityLabel={prato ? `foto de ${prato}` : 'foto do prato'}
    >
      <Image
        testID="foto-da-execucao"
        source={{ uri: foto }}
        style={estilos.imagem}
        resizeMode="cover"
        onError={() => setFotoQueFalhou(foto)}
      />
    </View>
  );
}

const estilos = StyleSheet.create({
  // O raio precisa de `overflow` para recortar a imagem: em Android o
  // `borderRadius` no próprio `Image` não corta.
  moldura: { overflow: 'hidden' },
  imagem: { width: '100%', height: '100%' },
});

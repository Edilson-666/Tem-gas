import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { cores } from './ui';

/** Fundo laranja-claro com o padrão sona e a silhueta de Luanda. Pôr como primeiro filho de um ecrã. */
export function Fundo() {
  return (
    <Image
      source={require('../../assets/fundo.jpg')}
      style={StyleSheet.absoluteFill}
      contentFit="cover"
      contentPosition="bottom"
      accessible={false}
    />
  );
}

/** Cabeçalho laranja com Luanda ao pôr do sol (palmeiras da Marginal e embondeiro). Já trata da barra de estado. */
export function Cabecalho({ children, estilo }: { children: ReactNode; estilo?: ViewStyle }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[s.cabecalho, { paddingTop: insets.top + 12 }, estilo]}>
      <Image
        source={require('../../assets/cabecalho.jpg')}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        contentPosition="bottom"
        accessible={false}
      />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(60,18,4,0.18)' }]} />
      {children}
    </View>
  );
}

/** Título e subtítulo brancos para o cabeçalho. */
export function TituloCabecalho({ titulo, subtitulo }: { titulo: string; subtitulo?: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={s.titulo} accessibilityRole="header">
        {titulo}
      </Text>
      {subtitulo && <Text style={s.subtitulo}>{subtitulo}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  cabecalho: {
    paddingHorizontal: 20,
    paddingBottom: 18,
    overflow: 'hidden',
    backgroundColor: cores.laranja,
    borderBottomLeftRadius: 22,
    borderBottomRightRadius: 22,
  },
  titulo: { fontSize: 24, fontWeight: '800', color: '#FFFFFF' },
  subtitulo: { fontSize: 14, color: '#FFE7D6', marginTop: 2 },
});

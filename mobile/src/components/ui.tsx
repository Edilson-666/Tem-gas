import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from 'react-native';

export const cores = {
  fundo: '#FFF1E6',
  cartao: '#FFFFFF',
  tinta: '#16202A',
  cinza: '#4A5560',
  linha: '#F0DDCD',
  laranja: '#C2410C',
  laranjaEscuro: '#9A3412',
  laranjaClaro: '#FFE7D6',
  verde: '#1F8A4C',
  verdeClaro: '#E3F4EA',
  verdeTexto: '#14663A',
  vermelho: '#B42318',
  vermelhoClaro: '#FDECEA',
  azul: '#1C64F2',
  azulClaro: '#E8F0FE',
  azulTexto: '#1446A0',
  ambarClaro: '#FFF4E5',
  ambarTexto: '#7A3A06',
};

type Variante = 'principal' | 'escuro' | 'verde' | 'contorno' | 'perigo';

const estilosVariante: Record<Variante, { fundo: string; texto: string; borda: string }> = {
  principal: { fundo: cores.laranja, texto: '#FFFFFF', borda: cores.laranja },
  escuro: { fundo: cores.tinta, texto: '#FFFFFF', borda: cores.tinta },
  verde: { fundo: cores.verde, texto: '#FFFFFF', borda: cores.verde },
  contorno: { fundo: '#FFFFFF', texto: cores.laranjaEscuro, borda: '#EDC3A6' },
  perigo: { fundo: '#FFFFFF', texto: cores.vermelho, borda: cores.vermelho },
};

export function Botao(props: {
  titulo: string;
  onPress: () => void;
  variante?: Variante;
  carregando?: boolean;
  desactivado?: boolean;
  estilo?: ViewStyle;
}) {
  const v = estilosVariante[props.variante ?? 'principal'];
  const inactivo = props.desactivado || props.carregando;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactivo }}
      onPress={props.onPress}
      disabled={inactivo}
      style={({ pressed }) => [
        s.botao,
        { backgroundColor: v.fundo, borderColor: v.borda, opacity: inactivo ? 0.5 : pressed ? 0.85 : 1 },
        props.estilo,
      ]}
    >
      {props.carregando ? (
        <ActivityIndicator color={v.texto} />
      ) : (
        <Text style={[s.botaoTexto, { color: v.texto }]}>{props.titulo}</Text>
      )}
    </Pressable>
  );
}

export function Etiqueta({ temGas }: { temGas: boolean }) {
  return (
    <View style={[s.etiqueta, { backgroundColor: temGas ? cores.verdeClaro : cores.vermelhoClaro }]}>
      <Text style={[s.etiquetaTexto, { color: temGas ? cores.verdeTexto : cores.vermelho }]}>
        {temGas ? 'Tem gás' : 'Acabou'}
      </Text>
    </View>
  );
}

export function Aviso({ tipo, children }: { tipo: 'info' | 'sucesso' | 'espera' | 'erro'; children: ReactNode }) {
  const mapa = {
    info: [cores.azulClaro, cores.azulTexto],
    sucesso: [cores.verdeClaro, cores.verdeTexto],
    espera: [cores.ambarClaro, cores.ambarTexto],
    erro: [cores.vermelhoClaro, '#8A1C12'],
  } as const;
  const [fundo, texto] = mapa[tipo];
  return (
    <View style={[s.aviso, { backgroundColor: fundo }]}>
      <Text style={{ color: texto, fontSize: 14, lineHeight: 20 }}>{children}</Text>
    </View>
  );
}

export function Campo(props: TextInputProps & { rotulo: string }) {
  const { rotulo, style, ...resto } = props;
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.rotulo}>{rotulo}</Text>
      <TextInput placeholderTextColor="#8A8478" style={[s.campo, style]} {...resto} />
    </View>
  );
}

export function Contador(props: { rotulo: string; valor: number; onChange: (n: number) => void }) {
  return (
    <View style={s.contador}>
      <Text style={{ flex: 1, fontSize: 16, fontWeight: '700', color: cores.tinta }}>{props.rotulo}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Menos uma ${props.rotulo}`}
        onPress={() => props.onChange(Math.max(0, props.valor - 1))}
        style={[s.contadorBotao, { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#EDC3A6' }]}
      >
        <Text style={{ fontSize: 22, color: cores.tinta }}>−</Text>
      </Pressable>
      <Text style={s.contadorValor}>{props.valor}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Mais uma ${props.rotulo}`}
        onPress={() => props.onChange(props.valor + 1)}
        style={[s.contadorBotao, { backgroundColor: cores.laranja }]}
      >
        <Text style={{ fontSize: 22, color: '#FFFFFF' }}>+</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  botao: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  botaoTexto: { fontSize: 16, fontWeight: '700' },
  etiqueta: { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 },
  etiquetaTexto: { fontSize: 12, fontWeight: '600' },
  aviso: { borderRadius: 10, padding: 12 },
  rotulo: { fontSize: 14, fontWeight: '600', color: cores.tinta },
  campo: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: '#D5D0C6',
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 16,
    color: cores.tinta,
    backgroundColor: '#FFFFFF',
  },
  contador: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: cores.linha,
    borderRadius: 14,
    padding: 12,
  },
  contadorBotao: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  contadorValor: { minWidth: 36, textAlign: 'center', fontSize: 24, fontWeight: '700', color: cores.tinta },
});

import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * Tema escuro "Neblina": fundo com névoa de cor por cima de um padrão kente,
 * cartões translúcidos e acentos laranja/azul. Usado no painel da loja.
 */
export const neblina = {
  fundo: '#0F1218',
  cartao: 'rgba(30,35,46,0.88)',
  borda: 'rgba(255,255,255,0.12)',
  texto: '#FFFFFF',
  suave: '#B4ADA6', // texto secundário (contraste > 7:1 sobre o fundo)
  linha: 'rgba(255,255,255,0.09)',
  laranja: '#EA580C',
  laranjaClaro: '#FDBA74',
  azul: '#2563EB',
  azulClaro: '#93C5FD',
  verde: '#15803D',
  verdeClaro: '#86EFAC',
  vermelho: '#B91C1C',
  vermelhoClaro: '#FCA5A5',
};

export function FundoNeblina() {
  return (
    <Image
      source={require('../../assets/fundo-neblina.jpg')}
      style={StyleSheet.absoluteFill}
      contentFit="cover"
      contentPosition="top"
      accessible={false}
    />
  );
}

/** Faixa escura atrás da barra de estado: o conteúdo que rola não se mistura com a hora. Pôr no fim do ecrã. */
export function FaixaEstado() {
  const insets = useSafeAreaInsets();
  return (
    <View
      pointerEvents="none"
      style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top, backgroundColor: 'rgba(15,18,24,0.92)' }}
    />
  );
}

/** Topo dos ecrãs no tema: logo, título e subtítulo (o espaço da barra de estado fica por conta de quem usa). */
export function TopoNeblina({ titulo, subtitulo, direita }: { titulo: string; subtitulo?: string; direita?: ReactNode }) {
  return (
    <View style={s.topo}>
      <Image source={require('../../assets/icon.png')} style={s.topoIcone} accessible={false} />
      <View style={{ flex: 1 }}>
        <Text style={s.topoTitulo} accessibilityRole="header" numberOfLines={2}>
          {titulo}
        </Text>
        {subtitulo ? <Text style={estilosNeblinaBase.suave}>{subtitulo}</Text> : null}
      </View>
      {direita}
    </View>
  );
}

/** Faixa de losangos inspirada no tecido samakaka. */
export function FaixaSamakaka({ altura = 10, estilo }: { altura?: number; estilo?: ViewStyle }) {
  return (
    <View style={[{ height: altura, overflow: 'hidden', flexDirection: 'row' }, estilo]} accessible={false}>
      {Array.from({ length: 16 }).map((_, i) => (
        <Image key={i} source={require('../../assets/faixa-samakaka.png')} style={{ width: altura * 6, height: altura }} />
      ))}
    </View>
  );
}

export function CartaoNeblina({ children, estilo }: { children: ReactNode; estilo?: StyleProp<ViewStyle> }) {
  return <View style={[s.cartao, estilo]}>{children}</View>;
}

export function RotuloNeblina({ children }: { children: ReactNode }) {
  return (
    <Text style={s.rotulo} accessibilityRole="header">
      {children}
    </Text>
  );
}

/** Botão do tema: cheio (laranja/verde) ou com contorno (perigo / neutro). */
export function BotaoNeblina(props: {
  titulo: string;
  onPress: () => void;
  variante?: 'laranja' | 'verde' | 'perigo' | 'contorno';
  carregando?: boolean;
  desactivado?: boolean;
  estilo?: ViewStyle;
}) {
  const v = props.variante ?? 'laranja';
  const cor = {
    laranja: { fundo: neblina.laranja, borda: neblina.laranja, texto: '#FFFFFF' },
    verde: { fundo: neblina.verde, borda: neblina.verde, texto: '#FFFFFF' },
    perigo: { fundo: 'rgba(239,68,68,0.14)', borda: 'rgba(239,68,68,0.55)', texto: neblina.vermelhoClaro },
    contorno: { fundo: 'rgba(255,255,255,0.06)', borda: neblina.borda, texto: neblina.texto },
  }[v];
  const inactivo = props.desactivado || props.carregando;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactivo, busy: !!props.carregando }}
      onPress={props.onPress}
      disabled={inactivo}
      style={({ pressed }) => [
        s.botao,
        { backgroundColor: cor.fundo, borderColor: cor.borda, opacity: props.desactivado ? 0.5 : pressed ? 0.85 : 1 },
        props.estilo,
      ]}
    >
      {props.carregando ? (
        <ActivityIndicator color={cor.texto} />
      ) : (
        <Text style={[s.botaoTexto, { color: cor.texto }]}>{props.titulo}</Text>
      )}
    </Pressable>
  );
}

/** Linha de um tipo de gás: botija colorida, nome, preço editável e contador − / +. */
export function LinhaGas(props: {
  nome: string;
  cor: string;
  stock: number;
  preco: number | null;
  onStock: (n: number) => void;
  onPreco: (v: number | null) => void;
  primeira?: boolean;
}) {
  return (
    <View style={[s.linhaGas, !props.primeira && { borderTopWidth: 1, borderColor: neblina.linha }]}>
      <View style={[s.botija, { backgroundColor: props.cor + '2E' }]}>
        <MaterialCommunityIcons name="gas-cylinder" size={26} color={props.cor} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={s.nomeGas}>{props.nome}</Text>
        <PrecoEditavel nome={props.nome} valor={props.preco} onGuardar={props.onPreco} />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Menos uma botija de ${props.nome}`}
        onPress={() => props.onStock(Math.max(0, props.stock - 1))}
        hitSlop={4}
        style={[s.ctl, { backgroundColor: 'rgba(255,255,255,0.1)' }]}
      >
        <Text style={s.ctlTexto}>−</Text>
      </Pressable>
      <Text style={s.stock} accessibilityLabel={`${props.stock} botijas de ${props.nome}`}>
        {props.stock}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Mais uma botija de ${props.nome}`}
        onPress={() => props.onStock(props.stock + 1)}
        hitSlop={4}
        style={[s.ctl, { backgroundColor: props.cor }]}
      >
        <Text style={s.ctlTexto}>+</Text>
      </Pressable>
    </View>
  );
}

/** "7 500 Kz ✎": toca para escrever o preço; grava ao sair do campo. */
export function PrecoEditavel(props: {
  nome: string;
  valor: number | null;
  onGuardar: (v: number | null) => void;
  vazio?: string;
  prefixo?: string;
  estiloTexto?: object;
}) {
  const [aEditar, setAEditar] = useState(false);
  const [texto, setTexto] = useState(props.valor?.toString() ?? '');
  useEffect(() => setTexto(props.valor?.toString() ?? ''), [props.valor]);

  if (aEditar) {
    return (
      <TextInput
        autoFocus
        value={texto}
        onChangeText={(t) => setTexto(t.replace(/\D/g, ''))}
        keyboardType="number-pad"
        placeholder="Ex.: 7500"
        placeholderTextColor="#7D8590"
        accessibilityLabel={`Preço de ${props.nome} em kwanzas`}
        onEndEditing={() => {
          setAEditar(false);
          props.onGuardar(texto ? parseInt(texto, 10) : null);
        }}
        style={s.campo}
      />
    );
  }
  const mostrar = props.valor ? `${props.prefixo ?? ''}${props.valor.toLocaleString('pt-PT')} Kz` : props.vazio ?? 'Pôr preço';
  return (
    <Pressable
      onPress={() => setAEditar(true)}
      accessibilityRole="button"
      accessibilityLabel={`${props.nome}: ${mostrar}. Toca para mudar`}
      hitSlop={8}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}
    >
      <Text style={[s.preco, props.estiloTexto]}>{mostrar}</Text>
      <MaterialCommunityIcons name="pencil" size={13} color={neblina.suave} />
    </Pressable>
  );
}

/** Pequeno bloco de número (estrelas, clientes, reservas). */
export function NumeroNeblina({ valor, texto }: { valor: string; texto: string }) {
  return (
    <View style={s.numero} accessible accessibilityLabel={`${valor} ${texto}`}>
      <Text style={s.numeroValor}>{valor}</Text>
      <Text style={s.numeroTexto}>{texto}</Text>
    </View>
  );
}

export const estilosNeblina = StyleSheet.create({
  texto: { fontSize: 15, lineHeight: 21, color: neblina.texto },
  suave: { fontSize: 13, lineHeight: 19, color: neblina.suave },
});

const estilosNeblinaBase = StyleSheet.create({
  suave: { fontSize: 13, lineHeight: 19, color: '#B4ADA6' },
});

const s = StyleSheet.create({
  topo: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 4 },
  topoIcone: { width: 48, height: 48, borderRadius: 14 },
  topoTitulo: { fontSize: 22, fontWeight: '800', color: '#FFFFFF' },
  cartao: { backgroundColor: neblina.cartao, borderWidth: 1, borderColor: neblina.borda, borderRadius: 20, padding: 16 },
  rotulo: { fontSize: 12, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: neblina.suave, marginTop: 6, marginLeft: 4 },
  botao: { minHeight: 50, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  botaoTexto: { fontSize: 16, fontWeight: '700' },
  linhaGas: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  botija: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  nomeGas: { fontSize: 16, fontWeight: '700', color: neblina.texto },
  preco: { fontSize: 13, color: neblina.suave },
  ctl: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  ctlTexto: { fontSize: 22, fontWeight: '700', color: '#FFFFFF', marginTop: -2 },
  stock: { fontSize: 26, fontWeight: '800', color: neblina.texto, minWidth: 36, textAlign: 'center' },
  campo: {
    minHeight: 40,
    minWidth: 110,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: neblina.laranjaClaro,
    paddingHorizontal: 10,
    color: neblina.texto,
    fontSize: 15,
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  numero: { flex: 1, backgroundColor: neblina.cartao, borderWidth: 1, borderColor: neblina.borda, borderRadius: 16, padding: 12 },
  numeroValor: { fontSize: 20, fontWeight: '800', color: neblina.texto },
  numeroTexto: { fontSize: 12, color: neblina.suave },
});

import { createContext, useContext } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { Papel } from '../lib/tipos';
import { cores } from './ui';

export type Separador = 'inicio' | 'reservas' | 'perfil' | 'admin';

/** Permite a um ecrã mudar de separador (ex.: "Abrir Reservas"). */
export const ContextoSeparador = createContext<(s: Separador) => void>(() => {});
export const useMudarSeparador = () => useContext(ContextoSeparador);

type Icone = keyof typeof MaterialCommunityIcons.glyphMap;

const ITENS: Record<Papel, { id: Separador; titulo: string; icone: Icone; iconeActivo: Icone }[]> = {
  comprador: [
    { id: 'inicio', titulo: 'Mapa', icone: 'map-outline', iconeActivo: 'map' },
    { id: 'reservas', titulo: 'Reservas', icone: 'receipt-text-outline', iconeActivo: 'receipt-text' },
    { id: 'perfil', titulo: 'Perfil', icone: 'account-outline', iconeActivo: 'account' },
  ],
  vendedor: [
    { id: 'inicio', titulo: 'A loja', icone: 'storefront-outline', iconeActivo: 'storefront' },
    { id: 'reservas', titulo: 'Reservas', icone: 'receipt-text-outline', iconeActivo: 'receipt-text' },
    { id: 'perfil', titulo: 'Perfil', icone: 'account-outline', iconeActivo: 'account' },
  ],
  motoqueiro: [
    { id: 'inicio', titulo: 'A mota', icone: 'rickshaw', iconeActivo: 'rickshaw' },
    { id: 'reservas', titulo: 'Pedidos', icone: 'receipt-text-outline', iconeActivo: 'receipt-text' },
    { id: 'perfil', titulo: 'Perfil', icone: 'account-outline', iconeActivo: 'account' },
  ],
};

const ADMIN = { id: 'admin' as Separador, titulo: 'Admin', icone: 'shield-crown-outline' as Icone, iconeActivo: 'shield-crown' as Icone };

/**
 * Barra de baixo: Mapa (ou A loja / A mota) · Reservas (ou Pedidos) · Perfil, e Admin para o administrador.
 * `aviso`: número no separador Reservas; `avisoAdmin`: verificações por analisar.
 */
export function BarraInferior(props: {
  papel: Papel;
  actual: Separador;
  onMudar: (s: Separador) => void;
  aviso?: number;
  admin?: boolean;
  avisoAdmin?: number;
}) {
  const insets = useSafeAreaInsets();
  const itens = props.admin ? [...ITENS[props.papel], ADMIN] : ITENS[props.papel];
  return (
    <View style={[s.barra, { paddingBottom: Math.max(insets.bottom, 6) }]} accessibilityRole="tablist">
      {itens.map((i) => {
        const activo = i.id === props.actual;
        const aviso = i.id === 'reservas' ? (props.aviso ?? 0) : i.id === 'admin' ? (props.avisoAdmin ?? 0) : 0;
        return (
          <Pressable
            key={i.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: activo }}
            accessibilityLabel={aviso > 0 ? `${i.titulo}, ${aviso} por tratar` : i.titulo}
            onPress={() => props.onMudar(i.id)}
            style={s.item}
          >
            <View>
              <MaterialCommunityIcons name={activo ? i.iconeActivo : i.icone} size={25} color={activo ? cores.laranja : '#8A939C'} />
              {aviso > 0 && (
                <View style={s.aviso}>
                  <Text style={s.avisoTexto}>{aviso > 9 ? '9+' : aviso}</Text>
                </View>
              )}
            </View>
            <Text style={[s.titulo, activo && { color: cores.laranja, fontWeight: '700' }]}>{i.titulo}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  barra: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderColor: '#EEE6DE',
    paddingTop: 6,
  },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 50, gap: 2 },
  titulo: { fontSize: 12, color: '#8A939C', fontWeight: '500' },
  aviso: {
    position: 'absolute',
    top: -4,
    right: -10,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: cores.vermelho,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  avisoTexto: { fontSize: 10, fontWeight: '800', color: '#FFFFFF' },
});

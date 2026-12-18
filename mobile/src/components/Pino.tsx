import { View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { cores } from './ui';

/**
 * Pino do mapa.
 * Lojas são redondas, motas quadradas. Verde = tem gás; branco com contorno vermelho = acabou.
 */
export function Pino({ tipo, temGas, seleccionado }: { tipo: 'loja' | 'mota'; temGas: boolean; seleccionado?: boolean }) {
  return (
    <View
      style={{
        width: 40,
        height: 40,
        borderRadius: tipo === 'loja' ? 20 : 10,
        backgroundColor: temGas ? cores.verde : '#FFFFFF',
        borderWidth: seleccionado ? 4 : 2,
        borderColor: seleccionado ? cores.tinta : temGas ? '#FFFFFF' : cores.vermelho,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <MaterialCommunityIcons
        name={tipo === 'loja' ? 'storefront' : 'rickshaw'}
        size={20}
        color={temGas ? '#FFFFFF' : cores.vermelho}
      />
    </View>
  );
}

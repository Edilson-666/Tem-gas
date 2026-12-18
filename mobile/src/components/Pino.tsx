import { View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { cores } from './ui';

interface Props {
  tipo: 'loja' | 'mota';
  temGas: boolean;
  seleccionado?: boolean;
  verificada?: boolean;
  /** "mapa": pino com bico (a ponta marca o local). "lista": só o círculo. */
  forma?: 'mapa' | 'lista';
}

/**
 * Pino do Tem Gás: botija para as lojas, mota de 3 rodas para os motoqueiros.
 * Verde = tem gás; branco com contorno vermelho = acabou. Selo azul ✓ = verificada pela equipa.
 */
export function Pino({ tipo, temGas, seleccionado, verificada, forma = 'lista' }: Props) {
  const tamanho = seleccionado ? 52 : 44;
  const fundo = temGas ? cores.verde : '#FFFFFF';
  const borda = seleccionado ? cores.tinta : temGas ? '#FFFFFF' : cores.vermelho;
  const corIcone = temGas ? '#FFFFFF' : cores.vermelho;

  return (
    <View style={{ alignItems: 'center' }}>
      <View
        style={{
          width: tamanho,
          height: tamanho,
          borderRadius: tamanho / 2,
          backgroundColor: fundo,
          borderWidth: seleccionado ? 4 : 3,
          borderColor: borda,
          alignItems: 'center',
          justifyContent: 'center',
          elevation: forma === 'mapa' ? 4 : 0,
          shadowColor: '#000',
          shadowOpacity: 0.25,
          shadowRadius: 3,
          shadowOffset: { width: 0, height: 2 },
        }}
      >
        <MaterialCommunityIcons
          name={tipo === 'loja' ? 'gas-cylinder' : 'rickshaw'}
          size={seleccionado ? 28 : 24}
          color={corIcone}
        />
        {verificada && (
          <View
            style={{ position: 'absolute', top: -6, right: -6, backgroundColor: '#FFFFFF', borderRadius: 10 }}
            accessibilityLabel="Verificada"
          >
            <MaterialCommunityIcons name="check-decagram" size={18} color={cores.azul} />
          </View>
        )}
      </View>
      {forma === 'mapa' && (
        // Bico do pino: um quadrado rodado meio escondido por baixo do círculo
        <View
          style={{
            width: 14,
            height: 14,
            marginTop: -9,
            backgroundColor: seleccionado ? cores.tinta : temGas ? cores.verde : cores.vermelho,
            transform: [{ rotate: '45deg' }],
            zIndex: -1,
          }}
        />
      )}
    </View>
  );
}

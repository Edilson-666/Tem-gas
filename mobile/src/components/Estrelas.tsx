import { Pressable, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { Nota } from '../lib/tipos';
import { useNotas } from '../lib/dados';
import { cores } from './ui';

const AMARELO = '#E8A317';

const decimal = (n: number) => n.toFixed(1).replace('.', ',');

/** "★ 4,5 (12)" — ou "Sem avaliações". */
export function NotaResumo({ nota, tamanho = 13 }: { nota?: Nota; tamanho?: number }) {
  if (!nota || nota.total === 0) return <Text style={{ fontSize: tamanho, color: cores.cinza }}>Sem avaliações</Text>;
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}
      accessibilityLabel={`${decimal(nota.media)} estrelas, ${nota.total} avaliações`}
    >
      <MaterialCommunityIcons name="star" size={tamanho + 3} color={AMARELO} />
      <Text style={{ fontSize: tamanho, fontWeight: '700', color: cores.tinta }}>{decimal(nota.media)}</Text>
      <Text style={{ fontSize: tamanho, color: cores.cinza }}> ({nota.total})</Text>
    </View>
  );
}

/** Cinco estrelas para tocar (1 a 5). */
export function EscolherEstrelas({
  valor,
  onEscolher,
  desactivado,
}: {
  valor: number;
  onEscolher: (n: number) => void;
  desactivado?: boolean;
}) {
  return (
    <View style={{ flexDirection: 'row', gap: 4 }} accessibilityRole="radiogroup">
      {[1, 2, 3, 4, 5].map((n) => (
        <Pressable
          key={n}
          accessibilityRole="radio"
          accessibilityLabel={`${n} ${n === 1 ? 'estrela' : 'estrelas'}`}
          accessibilityState={{ selected: valor === n, disabled: desactivado }}
          disabled={desactivado}
          onPress={() => onEscolher(n)}
          hitSlop={4}
          style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
        >
          <MaterialCommunityIcons name={n <= valor ? 'star' : 'star-outline'} size={34} color={AMARELO} />
        </Pressable>
      ))}
    </View>
  );
}

/** Selo azul "Verificada". */
export function SeloVerificada({ texto = 'Verificada' }: { texto?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <MaterialCommunityIcons name="check-decagram" size={16} color={cores.azul} />
      <Text style={{ fontSize: 13, fontWeight: '700', color: cores.azulTexto }}>{texto}</Text>
    </View>
  );
}

/** Cartão "A tua reputação" para o vendedor e o motoqueiro. */
export function AMinhaReputacao({ alvoId, verificada, quem }: { alvoId: string; verificada?: boolean; quem: 'loja' | 'mota' }) {
  const notas = useNotas();
  return (
    <View style={{ borderWidth: 1, borderColor: cores.linha, borderRadius: 14, padding: 14, gap: 6, backgroundColor: '#FFFFFF' }}>
      <Text style={{ fontSize: 15, fontWeight: '700', color: cores.tinta }}>A tua reputação</Text>
      <NotaResumo nota={notas.get(alvoId)} tamanho={15} />
      {verificada ? (
        <SeloVerificada texto={quem === 'loja' ? 'Loja verificada pela equipa Tem Gás' : 'Motoqueiro verificado pela equipa Tem Gás'} />
      ) : (
        <Text style={{ fontSize: 13, color: cores.cinza }}>
          Ainda sem o selo ✓ de verificado. A equipa do Tem Gás confirma pessoalmente os vendedores para lhes dar o selo.
        </Text>
      )}
    </View>
  );
}

import { useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSessao } from '../lib/sessao';
import { OPCOES_PAPEL } from '../lib/papeis';
import type { Papel } from '../lib/tipos';
import { neblina } from './TemaNeblina';

type Icone = keyof typeof MaterialCommunityIcons.glyphMap;
const ICONES: Record<Papel, Icone> = { comprador: 'cart', vendedor: 'storefront', motoqueiro: 'rickshaw' };
const CURTO: Record<Papel, string> = { comprador: 'Comprador', vendedor: 'Loja', motoqueiro: 'Mota' };

/**
 * Botão pequeno no topo ("Comprador ▾") que abre a escolha de perfil.
 * Pede confirmação antes de mudar. `compacto`: só o ícone e a seta.
 */
export function BotaoPapel({ compacto }: { compacto?: boolean }) {
  const { perfil, mudarPapel } = useSessao();
  const insets = useSafeAreaInsets();
  const [aberto, setAberto] = useState(false);
  const [aMudar, setAMudar] = useState<Papel | null>(null);
  const papel = perfil?.papel ?? 'comprador';

  function escolher(p: Papel, titulo: string) {
    if (p === papel) return setAberto(false);
    Alert.alert('Mudar de perfil?', `Vais passar a usar o Tem Gás como: ${titulo}.`, [
      { text: 'Não', style: 'cancel' },
      {
        text: 'Mudar',
        onPress: async () => {
          setAMudar(p);
          const erro = await mudarPapel(p);
          setAMudar(null);
          if (erro) Alert.alert('Não foi possível mudar', erro);
          else setAberto(false);
        },
      },
    ]);
  }

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Perfil: ${CURTO[papel]}. Tocar para mudar de perfil`}
        onPress={() => setAberto(true)}
        hitSlop={4}
        style={({ pressed }) => [s.pill, compacto && s.pillCompacto, pressed && { opacity: 0.8 }]}
      >
        <MaterialCommunityIcons name={ICONES[papel]} size={16} color={neblina.laranjaClaro} />
        {!compacto && <Text style={s.pillTexto}>{CURTO[papel]}</Text>}
        <MaterialCommunityIcons name="chevron-down" size={16} color={neblina.laranjaClaro} />
      </Pressable>

      <Modal
        visible={aberto}
        transparent
        animationType="slide"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => setAberto(false)}
      >
        <Pressable style={s.veu} onPress={() => setAberto(false)} accessibilityLabel="Fechar" />
        <View style={[s.folha, { paddingBottom: insets.bottom + 20 }]}>
          <View style={s.puxador} />
          <Text style={s.titulo} accessibilityRole="header">
            Mudar de perfil
          </Text>
          <Text style={s.suave}>Escolhe como queres usar o Tem Gás</Text>
          {OPCOES_PAPEL.map((o) => {
            const actual = o.papel === papel;
            return (
              <Pressable
                key={o.papel}
                accessibilityRole="radio"
                accessibilityState={{ selected: actual, busy: aMudar === o.papel }}
                disabled={!!aMudar}
                onPress={() => escolher(o.papel, o.titulo)}
                style={({ pressed }) => [s.opcao, actual && s.opcaoActual, pressed && { opacity: 0.85 }]}
              >
                <View style={[s.icone, actual && { backgroundColor: neblina.laranja }]}>
                  <MaterialCommunityIcons name={ICONES[o.papel]} size={22} color={actual ? '#FFFFFF' : neblina.laranjaClaro} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.opcaoTitulo}>{o.titulo}</Text>
                  <Text style={s.suave}>{aMudar === o.papel ? 'A mudar…' : o.texto}</Text>
                </View>
                {aMudar === o.papel ? (
                  <ActivityIndicator color={neblina.laranjaClaro} />
                ) : (
                  actual && <MaterialCommunityIcons name="check-circle" size={24} color={neblina.laranja} />
                )}
              </Pressable>
            );
          })}
        </View>
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  pill: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 22,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: 'rgba(253,186,116,0.5)',
    backgroundColor: 'rgba(30,35,46,0.8)',
  },
  pillCompacto: { paddingHorizontal: 10 },
  pillTexto: { fontSize: 13, fontWeight: '700', color: neblina.laranjaClaro },
  veu: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  folha: {
    backgroundColor: '#1A1F29',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 3,
    borderColor: neblina.laranja,
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 10,
  },
  puxador: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)', marginBottom: 4 },
  titulo: { fontSize: 20, fontWeight: '800', color: neblina.texto },
  suave: { fontSize: 13, color: neblina.suave },
  opcao: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: neblina.borda,
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  opcaoActual: { borderWidth: 2, borderColor: neblina.laranja, backgroundColor: 'rgba(234,88,12,0.15)' },
  icone: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(234,88,12,0.25)', alignItems: 'center', justifyContent: 'center' },
  opcaoTitulo: { fontSize: 15, fontWeight: '700', color: neblina.texto },
});

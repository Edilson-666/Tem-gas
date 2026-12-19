import { useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSessao } from '../lib/sessao';
import { OPCOES_PAPEL } from '../lib/papeis';
import type { Papel } from '../lib/tipos';
import { Aviso, Botao, cores } from './ui';

const ICONES: Record<Papel, 'cart' | 'storefront' | 'rickshaw'> = {
  comprador: 'cart',
  vendedor: 'storefront',
  motoqueiro: 'rickshaw',
};
import { estadoAtualizacao, versaoActual } from '../lib/atualizacoes';
import { estadoNotificacoes } from '../lib/notificacoes';

/**
 * Menu "Mudar de perfil": trocar entre comprador, vendedor e motoqueiro, ou sair da conta.
 * `aparencia`: "icone" para o canto do cabeçalho, "botao" para um botão largo.
 */
export function MenuPerfil({ aparencia = 'icone', corIcone = cores.cinza }: { aparencia?: 'icone' | 'botao'; corIcone?: string }) {
  const { perfil, mudarPapel, sair, apagarConta } = useSessao();
  const [aberto, setAberto] = useState(false);
  const [aMudar, setAMudar] = useState<Papel | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aApagar, setAApagar] = useState(false);
  const insets = useSafeAreaInsets();

  function confirmarApagar() {
    Alert.alert(
      'Apagar a tua conta?',
      'Isto apaga para sempre o teu perfil, a tua loja e a foto, a tua mota, os teus pedidos e as avaliações que fizeste. Não dá para desfazer.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Apagar para sempre',
          style: 'destructive',
          onPress: async () => {
            setErro(null);
            setAApagar(true);
            const e = await apagarConta();
            setAApagar(false);
            if (e) setErro(`Não foi possível apagar a conta: ${e}`);
            else setAberto(false);
          },
        },
      ],
    );
  }

  async function escolher(papel: Papel) {
    if (papel === perfil?.papel) {
      setAberto(false);
      return;
    }
    setErro(null);
    setAMudar(papel);
    const e = await mudarPapel(papel);
    setAMudar(null);
    if (e) setErro(`Não foi possível mudar: ${e}`);
    else setAberto(false);
  }

  return (
    <>
      {aparencia === 'icone' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Mudar de perfil ou sair"
          onPress={() => setAberto(true)}
          hitSlop={10}
          style={s.icone}
        >
          <MaterialCommunityIcons name="account-switch" size={24} color={corIcone} />
        </Pressable>
      ) : (
        <Botao titulo="Mudar de perfil" variante="contorno" onPress={() => setAberto(true)} />
      )}

      <Modal
        visible={aberto}
        transparent
        animationType="slide"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => setAberto(false)}
      >
        <Pressable style={s.fundo} onPress={() => setAberto(false)} accessibilityLabel="Fechar" />
        <View style={[s.folha, { paddingBottom: insets.bottom + 16 }]}>
          {/* Cabeçalho laranja com Luanda */}
          <View style={s.topo}>
            <Image source={require('../../assets/cabecalho.jpg')} style={StyleSheet.absoluteFill} contentFit="cover" accessible={false} />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(60,18,4,0.22)' }]} />
            <View style={s.pega} />
            <View style={s.topoLinha}>
              <View style={s.avatar}>
                <Text style={s.avatarLetra}>{(perfil?.nome ?? '?').trim().charAt(0).toUpperCase()}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.titulo} accessibilityRole="header">
                  Mudar de perfil
                </Text>
                {perfil && <Text style={s.ola}>Olá, {perfil.nome}. Como queres usar a app agora?</Text>}
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Fechar"
                onPress={() => setAberto(false)}
                hitSlop={8}
                style={s.fechar}
              >
                <MaterialCommunityIcons name="close" size={22} color="#FFFFFF" />
              </Pressable>
            </View>
          </View>

          <View style={s.corpo}>
            {OPCOES_PAPEL.map((o) => {
              const actual = perfil?.papel === o.papel;
              return (
                <Pressable
                  key={o.papel}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: actual }}
                  disabled={aMudar !== null}
                  onPress={() => escolher(o.papel)}
                  style={({ pressed }) => [s.opcao, actual && s.opcaoActual, pressed && { opacity: 0.85 }]}
                >
                  <View style={[s.opcaoIcone, actual && { backgroundColor: cores.laranja }]}>
                    <MaterialCommunityIcons name={ICONES[o.papel]} size={24} color={actual ? '#FFFFFF' : cores.laranja} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.opcaoTitulo}>{o.titulo}</Text>
                    <Text style={s.cinza}>{aMudar === o.papel ? 'A mudar…' : o.texto}</Text>
                  </View>
                  {actual ? (
                    <MaterialCommunityIcons name="check-circle" size={24} color={cores.laranja} />
                  ) : (
                    <MaterialCommunityIcons name="chevron-right" size={24} color="#D9A889" />
                  )}
                </Pressable>
              );
            })}

            {erro && <Aviso tipo="erro">{erro}</Aviso>}

            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setAberto(false);
                sair();
              }}
              style={({ pressed }) => [s.sair, pressed && { opacity: 0.85 }]}
            >
              <MaterialCommunityIcons name="logout" size={20} color={cores.vermelho} />
              <Text style={s.sairTexto}>Sair da conta</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={confirmarApagar}
              disabled={aApagar}
              style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
            >
              <Text style={s.apagar}>{aApagar ? 'A apagar a conta…' : 'Apagar a minha conta'}</Text>
            </Pressable>

            <Text style={s.versao}>
              {versaoActual()} · {estadoAtualizacao} · {estadoNotificacoes}
            </Text>
          </View>
        </View>
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  icone: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  fundo: { flex: 1, backgroundColor: 'rgba(22,32,42,0.5)' },
  folha: { backgroundColor: cores.fundo, borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden' },
  topo: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 20, overflow: 'hidden', backgroundColor: cores.laranja },
  pega: { alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.6)', marginBottom: 14 },
  topoLinha: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  avatarLetra: { fontSize: 22, fontWeight: '800', color: cores.laranja },
  titulo: { fontSize: 22, fontWeight: '800', color: '#FFFFFF' },
  ola: { fontSize: 14, lineHeight: 19, color: '#FFE7D6' },
  fechar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  corpo: { padding: 16, gap: 10 },
  cinza: { fontSize: 14, lineHeight: 19, color: cores.cinza },
  opcao: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: cores.linha,
    borderRadius: 16,
    padding: 12,
  },
  opcaoActual: { borderColor: cores.laranja, borderWidth: 2, backgroundColor: '#FFF7F2' },
  opcaoIcone: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: cores.laranjaClaro,
    alignItems: 'center',
    justifyContent: 'center',
  },
  opcaoTitulo: { fontSize: 16, fontWeight: '700', color: cores.tinta },
  sair: {
    minHeight: 50,
    marginTop: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#F3C1BB',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  sairTexto: { fontSize: 16, fontWeight: '700', color: cores.vermelho },
  apagar: { fontSize: 14, fontWeight: '600', color: cores.vermelho, textDecorationLine: 'underline' },
  versao: { fontSize: 11, lineHeight: 15, color: '#9A8F86', textAlign: 'center' },
});

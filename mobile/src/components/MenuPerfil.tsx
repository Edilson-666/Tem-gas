import { useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSessao } from '../lib/sessao';
import { OPCOES_PAPEL } from '../lib/papeis';
import type { Papel } from '../lib/tipos';
import { Aviso, Botao, cores } from './ui';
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

      <Modal visible={aberto} transparent animationType="slide" onRequestClose={() => setAberto(false)}>
        <Pressable style={s.fundo} onPress={() => setAberto(false)} accessibilityLabel="Fechar" />
        <View style={s.folha}>
          <Text style={s.titulo}>Mudar de perfil</Text>
          {perfil && <Text style={s.cinza}>Olá, {perfil.nome}. Como queres usar a app agora?</Text>}

          {OPCOES_PAPEL.map((o) => {
            const actual = perfil?.papel === o.papel;
            return (
              <Pressable
                key={o.papel}
                accessibilityRole="radio"
                accessibilityState={{ selected: actual }}
                disabled={aMudar !== null}
                onPress={() => escolher(o.papel)}
                style={[s.opcao, actual && s.opcaoActual]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={s.opcaoTitulo}>{o.titulo}</Text>
                  <Text style={s.cinza}>{aMudar === o.papel ? 'A mudar…' : o.texto}</Text>
                </View>
                {actual && <MaterialCommunityIcons name="check-circle" size={24} color={cores.laranja} />}
              </Pressable>
            );
          })}

          {erro && <Aviso tipo="erro">{erro}</Aviso>}

          <Botao
            titulo="Sair da conta"
            variante="perigo"
            onPress={() => {
              setAberto(false);
              sair();
            }}
          />
          <Botao titulo="Fechar" variante="contorno" onPress={() => setAberto(false)} />
          <Pressable
            accessibilityRole="button"
            onPress={confirmarApagar}
            disabled={aApagar}
            style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={s.apagar}>{aApagar ? 'A apagar a conta…' : 'Apagar a minha conta'}</Text>
          </Pressable>
          <Text style={s.versao}>
            {versaoActual()}
            {'\n'}
            {estadoAtualizacao}
            {'\n'}
            {estadoNotificacoes}
          </Text>
        </View>
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  icone: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  fundo: { flex: 1, backgroundColor: 'rgba(22,32,42,0.45)' },
  folha: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    paddingBottom: 32,
    gap: 12,
  },
  titulo: { fontSize: 22, fontWeight: '800', color: cores.tinta },
  cinza: { fontSize: 14, lineHeight: 20, color: cores.cinza },
  opcao: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: cores.linha,
    borderRadius: 14,
    padding: 14,
  },
  opcaoActual: { borderColor: cores.laranja, borderWidth: 2, backgroundColor: '#FFF7F2' },
  apagar: { fontSize: 14, fontWeight: '600', color: cores.vermelho, textDecorationLine: 'underline' },
  versao: { fontSize: 11, color: cores.cinza, textAlign: 'center' },
  opcaoTitulo: { fontSize: 16, fontWeight: '700', color: cores.tinta },
});

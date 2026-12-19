import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../lib/supabase';
import { useSessao } from '../lib/sessao';
import { useLocalizacao } from '../lib/localizacao';
import { haQuantoTempo } from '../lib/formatar';
import { temGas, type Loja } from '../lib/tipos';
import { Aviso, Botao, Campo, Contador, Etiqueta, cores } from '../components/ui';
import { CampoPreco } from '../components/CampoPreco';
import { AMinhaReputacao } from '../components/Estrelas';
import { Cabecalho, Fundo, TituloCabecalho } from '../components/Tema';
import { MenuPerfil } from '../components/MenuPerfil';

/** Tira ou escolhe uma foto e envia-a para o Storage. Devolve o endereço público. */
async function escolherEEnviarFoto(dono: string, origem: 'camera' | 'galeria'): Promise<string | null> {
  const perm =
    origem === 'camera'
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    Alert.alert('Sem permissão', 'Activa a permissão nas definições do telemóvel.');
    return null;
  }
  const opcoes: ImagePicker.ImagePickerOptions = { mediaTypes: 'images', allowsEditing: true, aspect: [4, 3], quality: 0.6 };
  const r = origem === 'camera' ? await ImagePicker.launchCameraAsync(opcoes) : await ImagePicker.launchImageLibraryAsync(opcoes);
  if (r.canceled || !r.assets[0]) return null;

  const ficheiro = r.assets[0];
  const bytes = await (await fetch(ficheiro.uri)).arrayBuffer();
  const tipo = ficheiro.mimeType ?? 'image/jpeg';
  const caminho = `${dono}/${Date.now()}.${tipo.split('/')[1] ?? 'jpg'}`;
  const { error } = await supabase.storage.from('fotos-lojas').upload(caminho, bytes, { contentType: tipo });
  if (error) {
    Alert.alert('Erro', `Não foi possível enviar a foto: ${error.message}`);
    return null;
  }
  return supabase.storage.from('fotos-lojas').getPublicUrl(caminho).data.publicUrl;
}

export default function Vendedor() {
  const { sessao } = useSessao();
  const meuId = sessao?.user.id;
  const [loja, setLoja] = useState<Loja | null>(null);
  const [carregado, setCarregado] = useState(false);

  useEffect(() => {
    if (!meuId) return;
    supabase
      .from('lojas')
      .select('*')
      .eq('dono_id', meuId)
      .maybeSingle()
      .then(({ data }) => {
        setLoja((data as Loja | null) ?? null);
        setCarregado(true);
      });
  }, [meuId]);

  if (!carregado || !meuId) return <SafeAreaView style={{ flex: 1, backgroundColor: cores.fundo }} />;
  if (!loja) return <RegistarLoja dono={meuId} onCriada={setLoja} />;
  return <PainelLoja loja={loja} onMudou={setLoja} />;
}

/* ------------------------------------------------------------------ */

function RegistarLoja(props: { dono: string; onCriada: (l: Loja) => void }) {
  const { posicao, erro: erroLocalizacao } = useLocalizacao(30000);
  const [nome, setNome] = useState('');
  const [referencia, setReferencia] = useState('');
  const [foto, setFoto] = useState<string | null>(null);
  const [aGuardar, setAGuardar] = useState(false);

  async function guardar() {
    if (!posicao) return;
    setAGuardar(true);
    const { data, error } = await supabase
      .from('lojas')
      .insert({
        dono_id: props.dono,
        nome: nome.trim(),
        referencia: referencia.trim() || null,
        lat: posicao.latitude,
        lng: posicao.longitude,
        foto_url: foto,
      })
      .select()
      .single();
    setAGuardar(false);
    if (error || !data) Alert.alert('Erro', `Não foi possível registar a loja: ${error?.message ?? 'sem resposta'}`);
    else props.onCriada(data as Loja);
  }

  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: cores.fundo }}>
      <Fundo />
      <Cabecalho>
        <TituloCabecalho titulo="Regista a tua loja" subtitulo="Faz isto dentro da loja: a localização do telemóvel fica como o local da loja no mapa." />
      </Cabecalho>
      <ScrollView contentContainerStyle={[s.conteudo, { paddingBottom: insets.bottom + 24 }]}>
        <View style={[s.cartao, { padding: 16, gap: 14 }]}>
        <Campo rotulo="Nome da loja" placeholder="Ex.: Depósito Kifica" value={nome} onChangeText={setNome} />
        <Campo
          rotulo="Ponto de referência"
          placeholder="Ex.: ao lado da escola, portão azul"
          value={referencia}
          onChangeText={setReferencia}
        />
        <Text style={s.rotulo}>Foto da frente da loja</Text>
        <SeleccionarFoto dono={props.dono} foto={foto} onFoto={setFoto} />
        {erroLocalizacao ? (
          <Aviso tipo="erro">{erroLocalizacao}</Aviso>
        ) : (
          <Aviso tipo={posicao ? 'sucesso' : 'espera'}>{posicao ? 'Localização encontrada.' : 'A procurar a localização…'}</Aviso>
        )}
        </View>
        <Botao titulo="Registar loja" onPress={guardar} carregando={aGuardar} desactivado={!posicao || nome.trim().length < 2} />
        <MenuPerfil aparencia="botao" />
      </ScrollView>
    </View>
  );
}

/* ------------------------------------------------------------------ */

function PainelLoja(props: { loja: Loja; onMudou: (l: Loja) => void }) {
  const { loja } = props;
  const { posicao } = useLocalizacao(60000);
  const tem = temGas(loja);

  async function actualizar(campos: Partial<Loja>) {
    props.onMudou({ ...loja, ...campos });
    const { data } = await supabase.from('lojas').update(campos).eq('id', loja.id).select().single();
    if (data) props.onMudou(data as Loja);
  }

  function mudarLocal() {
    if (!posicao) return;
    Alert.alert('Mudar o local da loja?', 'A loja passa a aparecer no mapa onde estás agora.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Mudar', onPress: () => actualizar({ lat: posicao.latitude, lng: posicao.longitude }) },
    ]);
  }

  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: cores.fundo }}>
      <Fundo />
      <Cabecalho>
        <View style={s.linha}>
          <TituloCabecalho titulo={loja.nome} subtitulo="Painel do vendedor" />
          <MenuPerfil corIcone="#FFFFFF" />
        </View>
      </Cabecalho>
      <ScrollView contentContainerStyle={[s.conteudo, { paddingBottom: insets.bottom + 24 }]}>

        <AMinhaReputacao alvoId={loja.id} verificada={loja.verificada} quem="loja" />

        <View style={[s.faixa, { backgroundColor: tem ? cores.verde : cores.vermelho }]}>
          <Text style={{ color: '#FFFFFF', fontWeight: '600' }}>Os clientes vêem no mapa:</Text>
          <Text style={{ color: '#FFFFFF', fontSize: 32, fontWeight: '800' }}>{tem ? 'TEM GÁS' : 'ACABOU'}</Text>
          <Text style={{ color: '#FFFFFF' }}>Actualizado {haQuantoTempo(loja.actualizado_em)}</Text>
        </View>

        <Text style={s.rotulo}>Botijas em stock</Text>
        <Contador rotulo="Botija 6 kg" valor={loja.stock_6kg} onChange={(n) => actualizar({ stock_6kg: n })} />
        <Contador rotulo="Botija 12 kg" valor={loja.stock_12kg} onChange={(n) => actualizar({ stock_12kg: n })} />
        <Botao titulo="Acabou tudo" variante="perigo" onPress={() => actualizar({ stock_6kg: 0, stock_12kg: 0 })} />

        <View style={[s.linha, { gap: 10, alignItems: 'flex-start' }]}>
          <View style={{ flex: 1 }}>
            <CampoPreco rotulo="Preço 6 kg (Kz)" valor={loja.preco_6kg} onGuardar={(v) => actualizar({ preco_6kg: v })} />
          </View>
          <View style={{ flex: 1 }}>
            <CampoPreco rotulo="Preço 12 kg (Kz)" valor={loja.preco_12kg} onGuardar={(v) => actualizar({ preco_12kg: v })} />
          </View>
        </View>

        <Text style={s.rotulo}>Como os clientes te vêem</Text>
        <View style={s.cartao}>
          <SeleccionarFoto dono={loja.dono_id} foto={loja.foto_url} onFoto={(url) => actualizar({ foto_url: url })} />
          <View style={[s.linha, { padding: 4 }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 15, fontWeight: '600', color: cores.tinta }}>{loja.nome}</Text>
              {loja.referencia && <Text style={s.cinza}>{loja.referencia}</Text>}
            </View>
            <Etiqueta temGas={tem} />
          </View>
        </View>

        <Botao titulo="A loja está aqui (actualizar local)" variante="contorno" onPress={mudarLocal} desactivado={!posicao} />
      </ScrollView>
    </View>
  );
}

/* ------------------------------------------------------------------ */

function SeleccionarFoto(props: { dono: string; foto: string | null; onFoto: (url: string) => void }) {
  const [aEnviar, setAEnviar] = useState(false);
  async function escolher(origem: 'camera' | 'galeria') {
    setAEnviar(true);
    const url = await escolherEEnviarFoto(props.dono, origem);
    setAEnviar(false);
    if (url) props.onFoto(url);
  }
  return (
    <View style={{ gap: 10 }}>
      {props.foto ? (
        <Image source={{ uri: props.foto }} style={s.foto} contentFit="cover" accessibilityLabel="Foto da frente da loja" />
      ) : (
        <View style={[s.foto, { alignItems: 'center', justifyContent: 'center' }]}>
          <MaterialCommunityIcons name="camera" size={32} color={cores.cinza} />
          <Text style={s.cinza}>Ainda sem foto</Text>
        </View>
      )}
      <Text style={s.cinza}>A foto é tirada na hora, com a câmara, para os clientes saberem que a loja é verdadeira.</Text>
      <View style={[s.linha, { gap: 10 }]}>
        <Botao
          titulo={props.foto ? 'Tirar outra foto' : 'Tirar foto da loja'}
          variante="escuro"
          estilo={{ flex: 1 }}
          carregando={aEnviar}
          onPress={() => escolher('camera')}
        />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  conteudo: { padding: 20, gap: 14, paddingBottom: 40 },
  linha: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tituloGrande: { fontSize: 24, fontWeight: '800', color: cores.tinta },
  rotulo: { fontSize: 16, fontWeight: '700', color: cores.tinta, marginTop: 4 },
  cinza: { fontSize: 14, lineHeight: 20, color: cores.cinza },
  faixa: { borderRadius: 16, padding: 16, gap: 4 },
  cartao: { backgroundColor: '#FFFFFF', borderRadius: 14, borderWidth: 1, borderColor: cores.linha, padding: 10, gap: 10 },
  foto: { width: '100%', height: 170, borderRadius: 12, backgroundColor: cores.linha },
});

import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../lib/supabase';
import { useSessao } from '../lib/sessao';
import { guardarCache, lerCache } from '../lib/cache';
import { useAoVoltarRede } from '../lib/rede';
import { useLocalizacao } from '../lib/localizacao';
import { formatarPreco, haQuantoTempo } from '../lib/formatar';
import { useAdvertencias, useFotoLoja, useLocalLoja, useNotas, usePerfilBasico, useReservas } from '../lib/dados';
import { COR_GAS, gas, reservaActiva, reservaAguarda, temGas, type LocalLoja, type Loja, type Reserva } from '../lib/tipos';
import { Aviso, Botao, Campo, cores } from '../components/ui';
import { AvisoVerificar } from '../components/Verificacao';
import {
  BotaoNeblina,
  CartaoNeblina,
  estilosNeblina,
  FaixaSamakaka,
  FundoNeblina,
  LinhaGas,
  neblina,
  NumeroNeblina,
  PrecoEditavel,
  RotuloNeblina,
  FaixaEstado,
} from '../components/TemaNeblina';
import { Cabecalho, Fundo, TituloCabecalho } from '../components/Tema';
import { MenuPerfil } from '../components/MenuPerfil';
import { BotaoPapel } from '../components/BotaoPapel';
import { useMudarSeparador } from '../components/BarraInferior';

/** Tira ou escolhe uma foto e envia-a para o Storage. Devolve o caminho do ficheiro (a foto não é pública). */
async function escolherEEnviarFoto(dono: string, origem: 'camera' | 'galeria'): Promise<string | null> {
  // A galeria usa o selector de fotos do Android: não precisa de permissão (regra da Play Store)
  const perm = origem === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : { granted: true };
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
  return caminho;
}

export default function Vendedor() {
  const { sessao } = useSessao();
  const meuId = sessao?.user.id;
  const [loja, setLoja] = useState<Loja | null>(null);
  const [carregado, setCarregado] = useState(false);
  const [recarga, setRecarga] = useState(0);
  useAoVoltarRede(() => setRecarga((n) => n + 1));

  useEffect(() => {
    if (!meuId) return;
    const chave = `minha-loja:${meuId}`;
    supabase
      .from('lojas')
      .select('*')
      .eq('dono_id', meuId)
      .maybeSingle()
      .then(async ({ data, error }) => {
        if (error) {
          // Sem Internet: mostra a última cópia da loja (não pede para registar outra)
          const copia = await lerCache<Loja>(chave);
          if (copia) {
            setLoja((l) => l ?? copia);
            setCarregado(true);
          }
          return;
        }
        setLoja((data as Loja | null) ?? null);
        setCarregado(true);
      });
  }, [meuId, recarga]);

  useEffect(() => {
    if (loja && meuId) guardarCache(`minha-loja:${meuId}`, loja);
  }, [loja, meuId]);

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
    const { data, error } = await supabase.from('lojas').insert({ dono_id: props.dono, nome: nome.trim() }).select().single();
    if (error || !data) {
      setAGuardar(false);
      return Alert.alert('Erro', `Não foi possível registar a loja: ${error?.message ?? 'sem resposta'}`);
    }
    // O local exacto e a foto ficam à parte: os clientes só os vêem quando reservam
    const { error: erroLocal } = await supabase.from('lojas_local').insert({
      loja_id: data.id,
      lat: posicao.latitude,
      lng: posicao.longitude,
      referencia: referencia.trim() || null,
      foto_url: foto,
    });
    setAGuardar(false);
    if (erroLocal) Alert.alert('Atenção', `A loja foi criada, mas o local não foi guardado: ${erroLocal.message}`);
    props.onCriada(data as Loja);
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
  const [local, setLocal] = useLocalLoja(loja.id);

  async function actualizarLocal(campos: Partial<LocalLoja>) {
    const base = local ?? (posicao ? { loja_id: loja.id, lat: posicao.latitude, lng: posicao.longitude, referencia: null, foto_url: null } : null);
    if (!base) return Alert.alert('Sem localização', 'Espera que o telemóvel encontre a localização e tenta outra vez.');
    const novo = { ...base, ...campos, loja_id: loja.id };
    setLocal(novo);
    const { data, error } = await supabase.from('lojas_local').upsert(novo).select().single();
    if (error) Alert.alert('Erro', `Não foi possível guardar: ${error.message}`);
    else if (data) setLocal(data as LocalLoja);
  }

  async function actualizar(campos: Partial<Loja>) {
    props.onMudou({ ...loja, ...campos });
    const { data } = await supabase.from('lojas').update(campos).eq('id', loja.id).select().single();
    if (data) props.onMudou(data as Loja);
  }

  function mudarLocal() {
    if (!posicao) return;
    Alert.alert('Mudar o local da loja?', 'A loja passa a aparecer no mapa onde estás agora.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Mudar', onPress: () => actualizarLocal({ lat: posicao.latitude, lng: posicao.longitude }) },
    ]);
  }

  const insets = useSafeAreaInsets();
  const notas = useNotas();
  const nota = notas.get(loja.id);
  const reservas = useReservas('loja_id', loja.id);
  const inicioHoje = new Date();
  inicioHoje.setHours(0, 0, 0, 0);
  const reservasHoje = reservas.filter((r) => new Date(r.criado_em) >= inicioHoje).length;
  const clientesMes = useClientesMes(loja.id, reservas.filter((r) => r.estado === 'levantada').length);

  return (
    <View style={{ flex: 1, backgroundColor: neblina.fundo }}>
      <StatusBar style="light" />
      <FundoNeblina />
      <ScrollView contentContainerStyle={[s.conteudoNeblina, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 }]}>
        <View style={s.topo}>
          <Image source={require('../../assets/icon.png')} style={s.topoIcone} accessible={false} />
          <View style={{ flex: 1 }}>
            <Text style={s.topoNome} accessibilityRole="header" numberOfLines={2}>
              {loja.nome}
            </Text>
            <Text style={estilosNeblina.suave}>Painel do vendedor · {loja.verificada ? '✓ Verificada' : 'Por verificar'}</Text>
          </View>
          <BotaoPapel />
        </View>

        {!loja.verificada && <AvisoVerificar para="loja" />}

        <AvisoReservas lojaId={loja.id} />

        {/* O que os clientes vêem no mapa */}
        <View style={[s.estado, { backgroundColor: tem ? 'rgba(21,128,61,0.92)' : 'rgba(185,28,28,0.92)' }]}>
          <View style={s.estadoCirculo} />
          <Text style={s.estadoPequeno}>Os clientes vêem no mapa</Text>
          <Text style={s.estadoGrande}>{tem ? 'TEM GÁS' : 'ACABOU'}</Text>
          <View style={s.estadoLinha}>
            <Text style={s.estadoPequeno}>Actualizado {haQuantoTempo(loja.actualizado_em)}</Text>
            {tem ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => actualizar({ stock_6kg: 0, stock_12kg: 0 })}
                style={({ pressed }) => [s.pilula, pressed && { opacity: 0.8 }]}
              >
                <Text style={s.pilulaTexto}>Mudar para Acabou</Text>
              </Pressable>
            ) : (
              <Text style={[s.estadoPequeno, { fontWeight: '700' }]}>Junta botijas em baixo</Text>
            )}
          </View>
        </View>

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <NumeroNeblina
            valor={nota && nota.total > 0 ? `${nota.media.toFixed(1).replace('.', ',')} ★` : '–'}
            texto={nota && nota.total > 0 ? `${nota.total} avaliações` : 'sem avaliações'}
          />
          <NumeroNeblina valor={clientesMes == null ? '–' : String(clientesMes)} texto="clientes/mês" />
          <NumeroNeblina valor={String(reservasHoje)} texto="reservas hoje" />
        </View>

        <RotuloNeblina>Stock e preços</RotuloNeblina>
        <CartaoNeblina estilo={{ paddingVertical: 6 }}>
          <LinhaGas
            primeira
            nome="Gás laranja"
            cor={COR_GAS['12kg']}
            stock={loja.stock_12kg}
            preco={loja.preco_12kg}
            onStock={(n) => actualizar({ stock_12kg: n })}
            onPreco={(v) => actualizar({ preco_12kg: v })}
          />
          <LinhaGas
            nome="Gás azul"
            cor={COR_GAS['6kg']}
            stock={loja.stock_6kg}
            preco={loja.preco_6kg}
            onStock={(n) => actualizar({ stock_6kg: n })}
            onPreco={(v) => actualizar({ preco_6kg: v })}
          />
        </CartaoNeblina>
        <BotaoNeblina titulo="Acabou tudo" variante="perigo" onPress={() => actualizar({ stock_6kg: 0, stock_12kg: 0 })} />

        {/* Bónus Tem Gás */}
        <View style={s.bonus}>
          <View style={s.bonusLinha}>
            <MaterialCommunityIcons name="gift" size={30} color="#FFFFFF" />
            <View style={{ flex: 1 }}>
              <Text style={s.bonusTitulo}>Bónus Tem Gás</Text>
              <Text style={s.bonusTexto}>Desconto por botija para quem reserva com "Vou buscar". Atrai mais clientes.</Text>
            </View>
            <PrecoEditavel
              nome="Desconto por botija"
              valor={loja.desconto_kz ? loja.desconto_kz : null}
              prefixo="−"
              vazio="Sem bónus"
              estiloTexto={s.bonusValor}
              onGuardar={(v) => actualizar({ desconto_kz: Math.min(Math.max(v ?? 0, 0), 5000) })}
            />
          </View>
          <FaixaSamakaka estilo={{ position: 'absolute', left: 0, right: 0, bottom: 0 }} />
        </View>

        <RotuloNeblina>Como os clientes te vêem</RotuloNeblina>
        <Text style={estilosNeblina.suave}>
          No mapa vêem só a zona aproximada, o preço e o bónus. O local exacto, a referência e a foto aparecem quando tocam em
          "Vou buscar". Assim sabes que vêm pelo Tem Gás.
        </Text>
        {!local && <Aviso tipo="erro">A loja ainda não tem local. Toca em "A loja está aqui" dentro da loja.</Aviso>}
        <CartaoNeblina estilo={{ padding: 0, overflow: 'hidden' }}>
          <FotoLojaNeblina dono={loja.dono_id} foto={local?.foto_url ?? null} onFoto={(url) => actualizarLocal({ foto_url: url })} />
          <View style={[s.linha, { padding: 14, gap: 10 }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: '700', color: neblina.texto }}>{loja.nome}</Text>
              {local?.referencia && <Text style={estilosNeblina.suave}>{local.referencia}</Text>}
            </View>
            <View style={[s.chip, { backgroundColor: tem ? 'rgba(34,197,94,0.2)' : 'rgba(239,68,68,0.2)' }]}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: tem ? neblina.verdeClaro : neblina.vermelhoClaro }}>
                {tem ? 'Tem gás' : 'Acabou'}
              </Text>
            </View>
          </View>
        </CartaoNeblina>

        <BotaoNeblina titulo="A loja está aqui (actualizar local)" variante="contorno" onPress={mudarLocal} desactivado={!posicao} />
      </ScrollView>
      <FaixaEstado />
    </View>
  );
}

/** Clientes que levantaram botija pelo Tem Gás este mês. `chave` força nova contagem. */
function useClientesMes(lojaId: string, chave: number) {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    const inicioMes = new Date();
    inicioMes.setDate(1);
    inicioMes.setHours(0, 0, 0, 0);
    let cancelado = false;
    supabase
      .from('reservas')
      .select('id', { count: 'exact', head: true })
      .eq('loja_id', lojaId)
      .eq('estado', 'levantada')
      .gte('levantada_em', inicioMes.toISOString())
      .then(({ count, error }) => !cancelado && !error && setN(count ?? 0));
    return () => {
      cancelado = true;
    };
  }, [lojaId, chave]);
  return n;
}

/** Foto da frente da loja no tema escuro, com o botão para tirar outra. */
function FotoLojaNeblina(props: { dono: string; foto: string | null; onFoto: (url: string) => void }) {
  const [aEnviar, setAEnviar] = useState(false);
  const fotoUrl = useFotoLoja(props.foto);
  async function tirar() {
    setAEnviar(true);
    const url = await escolherEEnviarFoto(props.dono, 'camera');
    setAEnviar(false);
    if (url) props.onFoto(url);
  }
  return (
    <View>
      {props.foto ? (
        <Image source={fotoUrl ? { uri: fotoUrl } : undefined} style={s.fotoNeblina} contentFit="cover" accessibilityLabel="Foto da frente da loja" />
      ) : (
        <View style={[s.fotoNeblina, { alignItems: 'center', justifyContent: 'center', gap: 6 }]}>
          <MaterialCommunityIcons name="camera" size={32} color={neblina.suave} />
          <Text style={estilosNeblina.suave}>Ainda sem foto</Text>
        </View>
      )}
      <View style={{ paddingHorizontal: 14, paddingTop: 12, gap: 10 }}>
        <Text style={estilosNeblina.suave}>A foto é tirada na hora, com a câmara, para os clientes saberem que a loja é verdadeira.</Text>
        <BotaoNeblina titulo={props.foto ? 'Tirar outra foto' : 'Tirar foto da loja'} variante="contorno" carregando={aEnviar} onPress={tirar} />
      </View>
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
  const fotoUrl = useFotoLoja(props.foto);
  return (
    <View style={{ gap: 10 }}>
      {props.foto ? (
        <Image source={fotoUrl ? { uri: fotoUrl } : undefined} style={s.foto} contentFit="cover" accessibilityLabel="Foto da frente da loja" />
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

/* ------------------------------------------------------------------ */

/** Clientes que vêm pelo Tem Gás: confirmar o código no balcão, quem vem a caminho e o contador. */
export function ClientesTemGas({ loja }: { loja: Loja }) {
  const reservas = useReservas('loja_id', loja.id);
  const activas = reservas.filter(reservaActiva);
  const paraConfirmar = reservas.filter(reservaAguarda);
  const advertencias = useAdvertencias(reservas.map((r) => r.estado).join());
  const [codigo, setCodigo] = useState('');
  const [aConfirmar, setAConfirmar] = useState(false);
  const [resultado, setResultado] = useState<{ tipo: 'sucesso' | 'erro'; texto: string } | null>(null);
  const [contagem, setContagem] = useState<{ mes: number; total: number } | null>(null);
  const levantadas = reservas.filter((r) => r.estado === 'levantada').length;

  // Contador: clientes que levantaram botija pelo Tem Gás (este mês e desde sempre)
  useEffect(() => {
    const inicioMes = new Date();
    inicioMes.setDate(1);
    inicioMes.setHours(0, 0, 0, 0);
    const base = () =>
      supabase.from('reservas').select('id', { count: 'exact', head: true }).eq('loja_id', loja.id).eq('estado', 'levantada');
    Promise.all([base().gte('levantada_em', inicioMes.toISOString()), base()]).then(([m, t]) =>
      setContagem({ mes: m.count ?? 0, total: t.count ?? 0 }),
    );
  }, [loja.id, levantadas]);

  async function confirmar() {
    setResultado(null);
    setAConfirmar(true);
    const { data, error } = await supabase.rpc('confirmar_levantamento', { p_codigo: codigo.trim() });
    setAConfirmar(false);
    if (error) return setResultado({ tipo: 'erro', texto: `Não foi possível confirmar: ${error.message}` });
    const r = data as { resultado: string; nome?: string; tamanho?: string; quantidade?: number; desconto_kz?: number };
    if (r.resultado === 'errado')
      return setResultado({ tipo: 'erro', texto: 'Código errado ou reserva já expirada. Confirma o código no telemóvel do cliente.' });
    if (r.resultado === 'bloqueado')
      return setResultado({ tipo: 'erro', texto: 'Demasiados códigos errados. Espera um pouco e tenta outra vez.' });
    setCodigo('');
    const desconto = r.desconto_kz ? ` Dá ${formatarPreco(r.desconto_kz * (r.quantidade ?? 1))} de desconto (Bónus Tem Gás).` : '';
    setResultado({
      tipo: 'sucesso',
      texto: `✅ ${r.nome ?? 'Cliente'} levou ${r.quantidade}× botija de ${gas(r.tamanho ?? '')}. O stock já foi actualizado.${desconto}`,
    });
  }

  return (
    <CartaoNeblina estilo={{ gap: 10 }}>
      <Text style={{ fontSize: 16, fontWeight: '700', color: neblina.texto }}>Clientes do Tem Gás</Text>

      {advertencias?.loja_bloqueada_ate ? (
        <Aviso tipo="erro">
          A tua loja tem {advertencias.loja} advertências e está fora do mapa até{' '}
          {new Date(advertencias.loja_bloqueada_ate).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}.
        </Aviso>
      ) : (
        (advertencias?.loja ?? 0) > 0 && (
          <Aviso tipo="espera">
            A tua loja tem {advertencias?.loja} advertência(s). Com 3, sai do mapa durante 7 dias. Confirma sempre o código de quem
            vem buscar e não aceites pedidos sem ter as botijas.
          </Aviso>
        )
      )}

      {/* Pedidos à espera de resposta (5 minutos) */}
      {paraConfirmar.length > 0 && (
        <View style={{ gap: 10 }}>
          <Text style={{ fontSize: 15, fontWeight: '700', color: neblina.laranjaClaro }}>Para confirmar ({paraConfirmar.length})</Text>
          {paraConfirmar.map((r) => (
            <PedidoParaConfirmar key={r.id} reserva={r} />
          ))}
        </View>
      )}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={s.contador}>
          <Text style={s.contadorNumero}>{contagem?.mes ?? '–'}</Text>
          <Text style={estilosNeblina.suave}>este mês</Text>
        </View>
        <View style={s.contador}>
          <Text style={s.contadorNumero}>{contagem?.total ?? '–'}</Text>
          <Text style={estilosNeblina.suave}>no total</Text>
        </View>
      </View>

      <Text style={{ fontSize: 14, fontWeight: '700', color: neblina.texto }}>Código que o cliente mostra</Text>
      <TextInput
        value={codigo}
        onChangeText={setCodigo}
        placeholder="4 números"
        placeholderTextColor="#7D8590"
        keyboardType="number-pad"
        maxLength={4}
        accessibilityLabel="Código que o cliente mostra"
        style={s.campoCodigo}
      />
      <BotaoNeblina
        titulo="Confirmar levantamento"
        variante="verde"
        onPress={confirmar}
        carregando={aConfirmar}
        desactivado={codigo.trim().length !== 4}
      />
      {resultado && <Aviso tipo={resultado.tipo}>{resultado.texto}</Aviso>}
      <Text style={estilosNeblina.suave}>
        Escreve sempre o código de quem vem pelo Tem Gás. Se a internet falhar, podes escrevê-lo até 2 horas depois. Quem não dá o
        código fica 30 dias sem usar a app.
      </Text>

      <Text style={{ fontSize: 15, fontWeight: '700', color: neblina.texto, marginTop: 4 }}>
        A caminho ({activas.length})
      </Text>
      {activas.length === 0 ? (
        <Text style={estilosNeblina.suave}>
          Quando alguém tocar em "Vou buscar" na tua loja, recebes uma notificação e o pedido aparece em "Para confirmar". Depois
          de aceitares, o cliente aparece aqui.
        </Text>
      ) : (
        activas.map((r) => <ClienteACaminho key={r.id} reserva={r} />)
      )}
    </CartaoNeblina>
  );
}

/** Na loja: quantos pedidos esperam resposta e quantos clientes vêm a caminho, com atalho para Reservas. */
function AvisoReservas({ lojaId }: { lojaId: string }) {
  const reservas = useReservas('loja_id', lojaId);
  const mudarSeparador = useMudarSeparador();
  const porConfirmar = reservas.filter(reservaAguarda).length;
  const aCaminho = reservas.filter(reservaActiva).length;
  const texto =
    porConfirmar > 0
      ? `🔔 ${porConfirmar} pedido(s) "Vou buscar" à espera da tua resposta (5 minutos).`
      : aCaminho > 0
        ? `🚶 ${aCaminho} cliente(s) a caminho. Confirma o código quando chegarem.`
        : 'Pedidos "Vou buscar", códigos e histórico estão em Reservas.';
  return (
    <CartaoNeblina estilo={[{ gap: 10 }, porConfirmar > 0 && { borderColor: neblina.laranjaClaro, borderWidth: 2 }]}>
      <Text style={[estilosNeblina.texto, { fontWeight: porConfirmar > 0 ? '700' : '500' }]}>{texto}</Text>
      <BotaoNeblina
        titulo={porConfirmar > 0 ? 'Responder agora' : 'Abrir Reservas'}
        variante={porConfirmar > 0 ? 'laranja' : 'contorno'}
        onPress={() => mudarSeparador('reservas')}
      />
    </CartaoNeblina>
  );
}

/** Pedido "Vou buscar" novo: a loja confirma que tem as botijas (e guarda-as) ou nega. */
function PedidoParaConfirmar({ reserva }: { reserva: Reserva }) {
  const cliente = usePerfilBasico(reserva.comprador_id);
  const [aResponder, setAResponder] = useState<'sim' | 'nao' | null>(null);
  const ate = new Date(reserva.expira_em).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });

  async function responder(aceitar: boolean) {
    setAResponder(aceitar ? 'sim' : 'nao');
    const { error } = await supabase.rpc('responder_reserva', { p_reserva: reserva.id, p_aceitar: aceitar });
    setAResponder(null);
    if (error) Alert.alert('Não foi possível responder', error.message);
  }

  return (
    <View style={s.pedido}>
      <Text style={{ fontSize: 15, fontWeight: '700', color: neblina.texto }}>
        {cliente?.nome ?? 'Um cliente'} quer {reserva.quantidade}× botija de {gas(reserva.tamanho)}
      </Text>
      <Text style={estilosNeblina.suave}>
        Tens mesmo estas botijas? Ao aceitar, ficam guardadas para este cliente durante 1 hora. Responde até às {ate}.
      </Text>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <BotaoNeblina
          titulo="Negar"
          variante="contorno"
          estilo={{ flex: 1 }}
          carregando={aResponder === 'nao'}
          desactivado={aResponder !== null}
          onPress={() => responder(false)}
        />
        <BotaoNeblina
          titulo="Aceitar"
          variante="verde"
          estilo={{ flex: 1 }}
          carregando={aResponder === 'sim'}
          desactivado={aResponder !== null}
          onPress={() => responder(true)}
        />
      </View>
    </View>
  );
}

function ClienteACaminho({ reserva }: { reserva: Reserva }) {
  const cliente = usePerfilBasico(reserva.comprador_id);

  function jaNaoTenho() {
    Alert.alert(
      'Cancelar esta reserva?',
      'O cliente é avisado e a tua loja leva uma advertência (com 3, sai do mapa durante 7 dias). Só aceites pedidos quando tens as botijas.',
      [
        { text: 'Voltar', style: 'cancel' },
        {
          text: 'Cancelar reserva',
          style: 'destructive',
          onPress: async () => {
            const { error } = await supabase.rpc('cancelar_reserva_loja', { p_reserva: reserva.id });
            if (error) Alert.alert('Não foi possível cancelar', error.message);
          },
        },
      ],
    );
  }
  const ate = new Date(reserva.expira_em).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
  return (
    <View style={s.aCaminho}>
      <MaterialCommunityIcons name="walk" size={22} color={neblina.laranjaClaro} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 15, fontWeight: '600', color: neblina.texto }}>{cliente?.nome ?? 'Cliente'}</Text>
        <Text style={estilosNeblina.suave}>
          {reserva.quantidade}× {gas(reserva.tamanho)} · guardada até {ate}
          {reserva.desconto_kz > 0 ? ` · bónus −${formatarPreco(reserva.desconto_kz)}` : ''}
        </Text>
      </View>
      <BotaoNeblina titulo="Já não tenho" variante="perigo" onPress={jaNaoTenho} estilo={{ minHeight: 40, paddingHorizontal: 10 }} />
    </View>
  );
}

const s = StyleSheet.create({
  contador: { flex: 1, backgroundColor: 'rgba(249,115,22,0.14)', borderRadius: 14, padding: 12, alignItems: 'center' },
  contadorNumero: { fontSize: 28, fontWeight: '800', color: neblina.laranjaClaro },
  pedido: { gap: 8, backgroundColor: 'rgba(249,115,22,0.12)', borderRadius: 14, padding: 12, borderWidth: 1, borderColor: 'rgba(253,186,116,0.5)' },
  aCaminho: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderColor: neblina.linha },
  campoCodigo: {
    minHeight: 52,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: neblina.borda,
    backgroundColor: 'rgba(0,0,0,0.25)',
    color: neblina.texto,
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: 6,
    paddingHorizontal: 14,
  },
  conteudo: { padding: 20, gap: 14, paddingBottom: 40 },
  linha: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tituloGrande: { fontSize: 24, fontWeight: '800', color: cores.tinta },
  rotulo: { fontSize: 16, fontWeight: '700', color: cores.tinta, marginTop: 4 },
  cinza: { fontSize: 14, lineHeight: 20, color: cores.cinza },
  faixa: { borderRadius: 16, padding: 16, gap: 4 },
  cartao: { backgroundColor: '#FFFFFF', borderRadius: 14, borderWidth: 1, borderColor: cores.linha, padding: 10, gap: 10 },
  foto: { width: '100%', height: 170, borderRadius: 12, backgroundColor: cores.linha },
  conteudoNeblina: { paddingHorizontal: 16, gap: 12 },
  topo: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 4 },
  topoIcone: { width: 48, height: 48, borderRadius: 14 },
  topoNome: { fontSize: 22, fontWeight: '800', color: '#FFFFFF' },
  estado: { borderRadius: 24, padding: 18, gap: 2, overflow: 'hidden' },
  estadoCirculo: { position: 'absolute', right: -50, top: -50, width: 180, height: 180, borderRadius: 90, backgroundColor: 'rgba(255,255,255,0.13)' },
  estadoPequeno: { fontSize: 14, color: 'rgba(255,255,255,0.92)' },
  estadoGrande: { fontSize: 34, fontWeight: '800', color: '#FFFFFF', letterSpacing: 1 },
  estadoLinha: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 8, flexWrap: 'wrap' },
  pilula: { backgroundColor: 'rgba(255,255,255,0.2)', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9, minHeight: 40, justifyContent: 'center' },
  pilulaTexto: { fontSize: 13, fontWeight: '700', color: '#FFFFFF' },
  bonus: { backgroundColor: 'rgba(234,88,12,0.94)', borderRadius: 20, padding: 16, paddingBottom: 22, overflow: 'hidden' },
  bonusLinha: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  bonusTitulo: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  bonusTexto: { fontSize: 13, lineHeight: 18, color: '#FFE7D6' },
  bonusValor: { fontSize: 20, fontWeight: '800', color: '#FFFFFF' },
  chip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  fotoNeblina: { width: '100%', height: 170, backgroundColor: 'rgba(255,255,255,0.06)' },
});

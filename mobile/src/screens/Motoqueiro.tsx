import { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import MapView, { Marker, Polyline } from 'react-native-maps';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { useSessao } from '../lib/sessao';
import { usePedidos, usePerfilBasico } from '../lib/dados';
import { LUANDA, useLocalizacao } from '../lib/localizacao';
import { calcularRota, type Rota } from '../lib/rota';
import { distanciaMetros, formatarDistancia, formatarDuracao } from '../lib/formatar';
import type { Mota, Pedido } from '../lib/tipos';
import { Aviso, Botao, Contador, cores } from '../components/ui';
import { CampoPreco } from '../components/CampoPreco';

export default function Motoqueiro() {
  const { sessao, perfil, sair } = useSessao();
  const meuId = sessao?.user.id;
  const [mota, setMota] = useState<Mota | null>(null);
  const disponivel = !!mota?.disponivel;
  // Só pedimos a localização com frequência quando está disponível (poupa bateria)
  const { posicao, erro: erroLocalizacao } = useLocalizacao(disponivel ? 10000 : 60000);
  const pedidos = usePedidos('mota_id', meuId);
  const mapa = useRef<MapView>(null);
  const [rota, setRota] = useState<Rota | null>(null);

  const pendente = pedidos.find((p) => p.estado === 'pendente');
  const aceite = pedidos.find((p) => p.estado === 'aceite');
  const actual: Pedido | undefined = aceite ?? pendente;
  const cliente = usePerfilBasico(actual?.comprador_id);
  const posCliente = actual ? { latitude: actual.lat, longitude: actual.lng } : null;

  // Carregar a minha mota
  useEffect(() => {
    if (!meuId) return;
    supabase
      .from('motas')
      .select('*')
      .eq('id', meuId)
      .maybeSingle()
      .then(async ({ data }) => {
        if (data) setMota(data as Mota);
        else {
          const { data: nova } = await supabase.from('motas').insert({ id: meuId }).select().single();
          setMota(nova as Mota);
        }
      });
  }, [meuId]);

  async function actualizar(campos: Partial<Mota>) {
    if (!meuId) return;
    setMota((m) => (m ? { ...m, ...campos } : m));
    const { data } = await supabase.from('motas').update(campos).eq('id', meuId).select().single();
    if (data) setMota(data as Mota);
  }

  // Enviar a posição enquanto disponível (e de 2 em 2 minutos, mesmo parado, para não sumir do mapa)
  const ultimaPosicao = useRef(posicao);
  ultimaPosicao.current = posicao;
  useEffect(() => {
    if (!disponivel || !posicao || !meuId) return;
    supabase.from('motas').update({ lat: posicao.latitude, lng: posicao.longitude }).eq('id', meuId).then();
  }, [disponivel, posicao, meuId]);
  useEffect(() => {
    if (!disponivel || !meuId) return;
    const t = setInterval(() => {
      const p = ultimaPosicao.current;
      if (p) supabase.from('motas').update({ lat: p.latitude, lng: p.longitude }).eq('id', meuId).then();
    }, 120000);
    return () => clearInterval(t);
  }, [disponivel, meuId]);

  // Rota até ao cliente quando o pedido está aceite
  const chaveRota = aceite && posicao ? `${aceite.id}:${posicao.latitude.toFixed(3)},${posicao.longitude.toFixed(3)}` : null;
  useEffect(() => {
    if (!aceite || !posicao) {
      setRota(null);
      return;
    }
    let cancelado = false;
    calcularRota(posicao, { latitude: aceite.lat, longitude: aceite.lng }, 'mota').then((r) => {
      if (cancelado) return;
      setRota(r);
      mapa.current?.fitToCoordinates(r.pontos, { edgePadding: { top: 60, right: 60, bottom: 60, left: 60 }, animated: true });
    });
    return () => {
      cancelado = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveRota]);

  async function mudarEstado(p: Pedido, estado: 'aceite' | 'recusado' | 'entregue') {
    await supabase.from('pedidos').update({ estado }).eq('id', p.id);
    if (estado === 'entregue') {
      // o stock desce na base de dados; recarregamos para ver o novo valor
      const { data } = await supabase.from('motas').select('*').eq('id', p.mota_id).single();
      if (data) setMota(data as Mota);
    }
  }

  const distancia = posicao && posCliente ? distanciaMetros(posicao, posCliente) : null;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: cores.tinta }} edges={['top']}>
      {/* Cabeçalho */}
      <View style={s.cabecalho}>
        <View style={s.linha}>
          <View>
            <Text style={s.ola}>Olá, {perfil?.nome}</Text>
            <Text style={{ color: '#C9D1D9', fontSize: 13 }}>Mota de gás</Text>
          </View>
          <View style={[s.linha, { gap: 14 }]}>
            <Pressable
              accessibilityRole="switch"
              accessibilityState={{ checked: disponivel }}
              onPress={() => actualizar({ disponivel: !disponivel })}
              style={[s.interruptor, { backgroundColor: disponivel ? cores.verdeClaro : '#3A4756' }]}
            >
              <View style={[s.ponto, { backgroundColor: disponivel ? cores.verde : '#C9D1D9' }]} />
              <Text style={{ fontWeight: '700', color: disponivel ? cores.verdeTexto : '#FFFFFF' }}>
                {disponivel ? 'Disponível' : 'Offline'}
              </Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Sair" onPress={sair} hitSlop={10}>
              <MaterialCommunityIcons name="logout" size={22} color="#C9D1D9" />
            </Pressable>
          </View>
        </View>
      </View>

      {/* Mapa */}
      <View style={{ height: 280 }}>
        <MapView
          ref={mapa}
          style={StyleSheet.absoluteFill}
          initialRegion={{ ...(posicao ?? LUANDA), latitudeDelta: 0.02, longitudeDelta: 0.02 }}
          showsUserLocation
        >
          {rota && <Polyline coordinates={rota.pontos} strokeColor={cores.azul} strokeWidth={5} />}
          {posCliente && <Marker coordinate={posCliente} title={cliente?.nome ?? 'Cliente'} pinColor={cores.azul} />}
        </MapView>
      </View>

      {/* Painel */}
      <ScrollView style={{ flex: 1, backgroundColor: cores.fundo }} contentContainerStyle={{ padding: 20, gap: 14 }}>
        {erroLocalizacao && <Aviso tipo="erro">{erroLocalizacao}</Aviso>}

        {!disponivel && (
          <>
            <Text style={s.titulo}>Estás offline</Text>
            <Text style={s.cinza}>Os clientes não te vêem no mapa. Fica disponível para apareceres e receberes pedidos.</Text>
            <Botao titulo="Ficar disponível" variante="verde" onPress={() => actualizar({ disponivel: true })} />
          </>
        )}

        {disponivel && !actual && (
          <Aviso tipo="info">Estás no mapa. Quando alguém pedir gás, o pedido aparece aqui.</Aviso>
        )}

        {actual?.estado === 'pendente' && (
          <View style={s.cartao}>
            <Text style={s.etiquetaNovo}>NOVO PEDIDO</Text>
            <Text style={s.titulo}>
              {cliente?.nome ?? 'Cliente'} quer {actual.quantidade} botija de {actual.tamanho.replace('kg', ' kg')}
            </Text>
            {distancia != null && <Text style={s.cinza}>A {formatarDistancia(distancia)} de ti</Text>}
            {actual.referencia && <Text style={s.cinza}>Referência: {actual.referencia}</Text>}
            <View style={[s.linha, { gap: 10 }]}>
              <Botao titulo="Recusar" variante="perigo" estilo={{ flex: 1 }} onPress={() => mudarEstado(actual, 'recusado')} />
              <Botao titulo="Aceitar" variante="verde" estilo={{ flex: 1 }} onPress={() => mudarEstado(actual, 'aceite')} />
            </View>
          </View>
        )}

        {actual?.estado === 'aceite' && (
          <View style={s.cartao}>
            <Text style={[s.etiquetaNovo, { color: cores.azulTexto }]}>PEDIDO ACEITE</Text>
            <Text style={s.titulo}>A caminho de {cliente?.nome ?? 'cliente'}</Text>
            <Text style={s.cinza}>
              {rota
                ? `Segue a linha azul · ${formatarDistancia(rota.metros)} · ~${formatarDuracao(rota.segundos)}`
                : 'A calcular o caminho…'}
            </Text>
            <View style={[s.linha, { gap: 10 }]}>
              {cliente?.telefone && (
                <Botao
                  titulo="Ligar"
                  variante="contorno"
                  estilo={{ flex: 1 }}
                  onPress={() => Linking.openURL(`tel:${cliente.telefone}`)}
                />
              )}
              <Botao titulo="Entregue" variante="verde" estilo={{ flex: 1 }} onPress={() => mudarEstado(actual, 'entregue')} />
            </View>
          </View>
        )}

        {/* Stock e preços */}
        {mota && (
          <>
            <Text style={[s.titulo, { fontSize: 16 }]}>Botijas na mota</Text>
            <Contador rotulo="Botija 6 kg" valor={mota.stock_6kg} onChange={(n) => actualizar({ stock_6kg: n })} />
            <Contador rotulo="Botija 12 kg" valor={mota.stock_12kg} onChange={(n) => actualizar({ stock_12kg: n })} />
            <View style={[s.linha, { gap: 10, alignItems: 'flex-start' }]}>
              <View style={{ flex: 1 }}>
                <CampoPreco rotulo="Preço 6 kg (Kz)" valor={mota.preco_6kg} onGuardar={(v) => actualizar({ preco_6kg: v })} />
              </View>
              <View style={{ flex: 1 }}>
                <CampoPreco rotulo="Preço 12 kg (Kz)" valor={mota.preco_12kg} onGuardar={(v) => actualizar({ preco_12kg: v })} />
              </View>
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  cabecalho: { paddingHorizontal: 20, paddingVertical: 14 },
  linha: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  ola: { color: '#FFFFFF', fontSize: 22, fontWeight: '800' },
  interruptor: { minHeight: 44, borderRadius: 22, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  ponto: { width: 10, height: 10, borderRadius: 5 },
  titulo: { fontSize: 20, fontWeight: '700', color: cores.tinta },
  cinza: { fontSize: 14, lineHeight: 20, color: cores.cinza },
  cartao: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 16, gap: 10, borderWidth: 1, borderColor: cores.linha },
  etiquetaNovo: { fontSize: 12, fontWeight: '700', letterSpacing: 1, color: cores.laranja },
});

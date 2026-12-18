import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import MapView, { Marker, Polyline } from 'react-native-maps';
import { Image } from 'expo-image';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { useSessao } from '../lib/sessao';
import { useLojas, useMotasDisponiveis, usePedidos, usePerfilBasico } from '../lib/dados';
import { LUANDA, useLocalizacao } from '../lib/localizacao';
import { calcularRota, type Rota } from '../lib/rota';
import { distanciaMetros, formatarDistancia, formatarDuracao, formatarPreco, haQuantoTempo } from '../lib/formatar';
import { temGas, type Coordenada, type Loja, type Mota, type Tamanho } from '../lib/tipos';
import { Pino } from '../components/Pino';
import { Aviso, Botao, Etiqueta, cores } from '../components/ui';

type Filtro = 'todos' | 'gas' | 'motas';
type Item =
  | { tipo: 'loja'; id: string; nome: string; pos: Coordenada; dados: Loja; distancia: number | null }
  | { tipo: 'mota'; id: string; nome: string; pos: Coordenada; dados: Mota; distancia: number | null };

export default function Comprador() {
  const { sessao, sair } = useSessao();
  const meuId = sessao?.user.id;
  const { posicao, erro: erroLocalizacao } = useLocalizacao(15000);
  const lojas = useLojas();
  const motas = useMotasDisponiveis();
  const pedidos = usePedidos('comprador_id', meuId);
  const mapa = useRef<MapView>(null);

  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [seleccionado, setSeleccionado] = useState<string | null>(null);
  const [rota, setRota] = useState<Rota | null>(null);
  const [tamanho, setTamanho] = useState<Tamanho>('12kg');
  const [aPedir, setAPedir] = useState(false);
  const [avisos, setAvisos] = useState<Set<string>>(new Set());

  // Pedido em curso (o mais recente pendente/aceite) ou que acabou de terminar
  const pedido = pedidos[0];
  const pedidoActivo = pedido && (pedido.estado === 'pendente' || pedido.estado === 'aceite') ? pedido : null;

  // Os meus "avisar-me quando tiver gás"
  useEffect(() => {
    if (!meuId) return;
    supabase
      .from('avisos')
      .select('loja_id')
      .eq('comprador_id', meuId)
      .then(({ data }) => data && setAvisos(new Set(data.map((a) => a.loja_id as string))));
  }, [meuId]);

  // Lista única de lojas e motas, ordenada pela distância
  const itens: Item[] = useMemo(() => {
    const dist = (p: Coordenada) => (posicao ? distanciaMetros(posicao, p) : null);
    const ls: Item[] = lojas.map((l) => {
      const pos = { latitude: l.lat, longitude: l.lng };
      return { tipo: 'loja', id: l.id, nome: l.nome, pos, dados: l, distancia: dist(pos) };
    });
    const ms: Item[] = motas.map((m) => {
      const pos = { latitude: m.lat as number, longitude: m.lng as number };
      return { tipo: 'mota', id: m.id, nome: 'Mota de gás', pos, dados: m, distancia: dist(pos) };
    });
    return [...ls, ...ms].sort((a, b) => (a.distancia ?? 0) - (b.distancia ?? 0));
  }, [lojas, motas, posicao]);

  const visiveis = itens.filter(
    (i) => filtro === 'todos' || (filtro === 'gas' && temGas(i.dados)) || (filtro === 'motas' && i.tipo === 'mota'),
  );
  const item = itens.find((i) => i.id === seleccionado) ?? null;
  const motaDoPedido = pedidoActivo ? motas.find((m) => m.id === pedidoActivo.mota_id) : undefined;
  const motoqueiro = usePerfilBasico(pedidoActivo?.mota_id);

  // Rota: até à loja seleccionada (a pé) ou da mota até mim (pedido aceite)
  const posMota = motaDoPedido?.lat != null ? { latitude: motaDoPedido.lat, longitude: motaDoPedido.lng as number } : null;
  const chaveRota =
    pedidoActivo?.estado === 'aceite' && posMota
      ? `mota:${posMota.latitude.toFixed(3)},${posMota.longitude.toFixed(3)}`
      : item?.tipo === 'loja' && temGas(item.dados)
        ? `loja:${item.id}`
        : null;

  useEffect(() => {
    if (!chaveRota || !posicao) {
      setRota(null);
      return;
    }
    let cancelado = false;
    const [de, para, modo] =
      chaveRota.startsWith('mota:') && posMota
        ? [posMota, posicao, 'mota' as const]
        : [posicao, (item as Item).pos, 'a-pe' as const];
    calcularRota(de, para, modo).then((r) => {
      if (cancelado) return;
      setRota(r);
      mapa.current?.fitToCoordinates(r.pontos, {
        edgePadding: { top: 60, right: 60, bottom: 60, left: 60 },
        animated: true,
      });
    });
    return () => {
      cancelado = true;
    };
    // posicao fica de fora de propósito: não recalcular a cada passo do comprador
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveRota, !!posicao]);

  async function pedirMota(mota: Mota) {
    if (!meuId || !posicao) return;
    setAPedir(true);
    await supabase.from('pedidos').insert({
      comprador_id: meuId,
      mota_id: mota.id,
      tamanho,
      quantidade: 1,
      lat: posicao.latitude,
      lng: posicao.longitude,
    });
    setAPedir(false);
  }

  async function mudarEstado(estado: 'cancelado') {
    if (!pedidoActivo) return;
    await supabase.from('pedidos').update({ estado }).eq('id', pedidoActivo.id);
  }

  async function avisarMe(lojaId: string) {
    if (!meuId) return;
    await supabase.from('avisos').upsert({ comprador_id: meuId, loja_id: lojaId });
    setAvisos((a) => new Set(a).add(lojaId));
  }

  const regiaoInicial = { ...(posicao ?? LUANDA), latitudeDelta: 0.02, longitudeDelta: 0.02 };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: '#FFFFFF' }} edges={['top']}>
      {/* Cabeçalho */}
      <View style={s.cabecalho}>
        <View style={s.linha}>
          <View style={[s.linha, { gap: 10 }]}>
            <View style={s.logo}>
              <MaterialCommunityIcons name="gas-cylinder" size={20} color="#FFFFFF" />
            </View>
            <Text style={s.marca}>Tem Gás</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Sair" onPress={sair} hitSlop={10}>
            <MaterialCommunityIcons name="logout" size={22} color={cores.cinza} />
          </Pressable>
        </View>
        <View style={[s.linha, { gap: 8, justifyContent: 'flex-start' }]}>
          {(
            [
              ['todos', 'Todos'],
              ['gas', 'Com gás'],
              ['motas', 'Motas'],
            ] as const
          ).map(([id, rotulo]) => {
            const activo = filtro === id;
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityState={{ selected: activo }}
                onPress={() => setFiltro(id)}
                style={[s.chip, activo && { backgroundColor: cores.tinta, borderColor: cores.tinta }]}
              >
                <Text style={[s.chipTexto, activo && { color: '#FFFFFF' }]}>{rotulo}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Mapa */}
      <View style={{ flex: 1 }}>
        <MapView ref={mapa} style={StyleSheet.absoluteFill} initialRegion={regiaoInicial} showsUserLocation>
          {rota && <Polyline coordinates={rota.pontos} strokeColor={cores.azul} strokeWidth={5} />}
          {visiveis.map((i) => (
            <Marker
              key={i.id}
              coordinate={i.pos}
              onPress={() => setSeleccionado(i.id)}
              tracksViewChanges={false}
              accessibilityLabel={`${i.nome}, ${temGas(i.dados) ? 'tem gás' : 'acabou'}`}
            >
              <Pino tipo={i.tipo} temGas={temGas(i.dados)} seleccionado={i.id === seleccionado} />
            </Marker>
          ))}
        </MapView>
      </View>

      {/* Painel de baixo */}
      <View style={s.painel}>
        <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }}>
          {erroLocalizacao && <Aviso tipo="erro">{erroLocalizacao}</Aviso>}

          {/* Pedido à mota em curso */}
          {pedidoActivo && (
            <View style={{ gap: 10 }}>
              {pedidoActivo.estado === 'pendente' ? (
                <Aviso tipo="espera">
                  Pedido enviado ({pedidoActivo.tamanho}). À espera que {motoqueiro?.nome ?? 'o motoqueiro'} aceite…
                </Aviso>
              ) : (
                <Aviso tipo="info">
                  {motoqueiro?.nome ?? 'O motoqueiro'} aceitou! Está a caminho
                  {rota ? `, chega em ~${formatarDuracao(rota.segundos)}` : ''}. Segue a linha azul no mapa.
                </Aviso>
              )}
              <View style={[s.linha, { gap: 10 }]}>
                {pedidoActivo.estado === 'aceite' && motoqueiro?.telefone && (
                  <Botao
                    titulo="Ligar"
                    variante="contorno"
                    estilo={{ flex: 1 }}
                    onPress={() => Linking.openURL(`tel:${motoqueiro.telefone}`)}
                  />
                )}
                <Botao titulo="Cancelar pedido" variante="perigo" estilo={{ flex: 1 }} onPress={() => mudarEstado('cancelado')} />
              </View>
            </View>
          )}
          {!pedidoActivo && pedido?.estado === 'entregue' && <Aviso tipo="sucesso">Gás entregue. Obrigado!</Aviso>}
          {!pedidoActivo && pedido?.estado === 'recusado' && (
            <Aviso tipo="erro">O motoqueiro não pôde aceitar. Escolhe outra mota ou loja.</Aviso>
          )}

          {/* Lista */}
          {!item && (
            <>
              <View style={s.linha}>
                <Text style={s.titulo}>Perto de ti</Text>
                <Text style={s.cinza}>{visiveis.filter((i) => temGas(i.dados)).length} com gás</Text>
              </View>
              {visiveis.length === 0 && <Text style={s.cinza}>Ainda não há vendedores nesta zona.</Text>}
              {visiveis.map((i) => (
                <Pressable key={i.id} accessibilityRole="button" onPress={() => setSeleccionado(i.id)} style={s.itemLista}>
                  <Pino tipo={i.tipo} temGas={temGas(i.dados)} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.itemNome}>{i.nome}</Text>
                    <Text style={s.cinza}>
                      {i.tipo === 'loja' ? 'Loja' : 'Mota'}
                      {i.distancia != null ? ` · ${formatarDistancia(i.distancia)}` : ''}
                    </Text>
                  </View>
                  <Etiqueta temGas={temGas(i.dados)} />
                </Pressable>
              ))}
            </>
          )}

          {/* Detalhe */}
          {item && (
            <>
              <View style={[s.linha, { gap: 12 }]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Voltar à lista"
                  onPress={() => setSeleccionado(null)}
                  style={s.voltar}
                >
                  <MaterialCommunityIcons name="chevron-left" size={24} color={cores.tinta} />
                </Pressable>
                <View style={{ flex: 1 }}>
                  <Text style={s.titulo}>{item.nome}</Text>
                  <Text style={s.cinza}>
                    {item.tipo === 'loja' ? 'Loja' : 'Mota'}
                    {item.distancia != null ? ` · ${formatarDistancia(item.distancia)}` : ''} · actualizado{' '}
                    {haQuantoTempo(item.dados.actualizado_em)}
                  </Text>
                </View>
                <Etiqueta temGas={temGas(item.dados)} />
              </View>

              {item.tipo === 'loja' && item.dados.foto_url && (
                <Image
                  source={{ uri: item.dados.foto_url }}
                  style={s.foto}
                  contentFit="cover"
                  accessibilityLabel={`Foto da frente de ${item.nome}`}
                />
              )}
              {item.tipo === 'loja' && item.dados.referencia && <Text style={s.cinza}>Referência: {item.dados.referencia}</Text>}

              <View style={[s.linha, { gap: 10 }]}>
                {(['6kg', '12kg'] as const).map((t) => {
                  const stock = t === '6kg' ? item.dados.stock_6kg : item.dados.stock_12kg;
                  const preco = t === '6kg' ? item.dados.preco_6kg : item.dados.preco_12kg;
                  const escolhido = item.tipo === 'mota' && tamanho === t;
                  return (
                    <Pressable
                      key={t}
                      disabled={item.tipo !== 'mota' || stock === 0}
                      accessibilityRole={item.tipo === 'mota' ? 'radio' : undefined}
                      accessibilityState={{ selected: escolhido }}
                      onPress={() => setTamanho(t)}
                      style={[s.tamanho, escolhido && { borderColor: cores.laranja, borderWidth: 2 }]}
                    >
                      <View style={s.linha}>
                        <Text style={s.itemNome}>Botija {t.replace('kg', ' kg')}</Text>
                        <Text style={{ fontSize: 12, fontWeight: '600', color: stock > 0 ? cores.verdeTexto : cores.vermelho }}>
                          {stock > 0 ? 'Tem' : 'Acabou'}
                        </Text>
                      </View>
                      <Text style={s.cinza}>{formatarPreco(preco)}</Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Acções */}
              {item.tipo === 'loja' && temGas(item.dados) && (
                <Aviso tipo="info">
                  {rota
                    ? `Caminho no mapa · ${formatarDistancia(rota.metros)} · ${formatarDuracao(rota.segundos)} a pé${rota.aproximada ? ' (aproximado)' : ''}`
                    : 'A calcular o caminho…'}
                </Aviso>
              )}
              {item.tipo === 'mota' && temGas(item.dados) && !pedidoActivo && (
                <Botao
                  titulo={`Pedir botija de ${tamanho.replace('kg', ' kg')}`}
                  onPress={() => pedirMota(item.dados)}
                  carregando={aPedir}
                  desactivado={!posicao}
                />
              )}
              {!temGas(item.dados) && item.tipo === 'loja' && (
                <>
                  <Aviso tipo="erro">Sem gás neste momento.</Aviso>
                  {avisos.has(item.id) ? (
                    <Aviso tipo="sucesso">Vais receber um aviso quando houver gás.</Aviso>
                  ) : (
                    <Botao titulo="Avisar-me quando tiver gás" variante="contorno" onPress={() => avisarMe(item.id)} />
                  )}
                </>
              )}
            </>
          )}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  cabecalho: { paddingHorizontal: 20, paddingVertical: 12, gap: 12, borderBottomWidth: 1, borderColor: cores.linha },
  linha: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  logo: { width: 36, height: 36, borderRadius: 10, backgroundColor: cores.laranja, alignItems: 'center', justifyContent: 'center' },
  marca: { fontSize: 22, fontWeight: '800', color: cores.tinta },
  chip: { minHeight: 44, paddingHorizontal: 16, borderRadius: 22, borderWidth: 1, borderColor: '#D5D0C6', justifyContent: 'center' },
  chipTexto: { fontSize: 14, fontWeight: '600', color: cores.tinta },
  painel: {
    height: '45%',
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    marginTop: -16,
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 12,
  },
  titulo: { fontSize: 20, fontWeight: '700', color: cores.tinta },
  cinza: { fontSize: 13, color: cores.cinza },
  itemLista: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderBottomWidth: 1, borderColor: '#EFECE6' },
  itemNome: { fontSize: 15, fontWeight: '600', color: cores.tinta },
  voltar: { width: 44, height: 44, borderRadius: 12, borderWidth: 1, borderColor: '#D5D0C6', alignItems: 'center', justifyContent: 'center' },
  foto: { width: '100%', height: 160, borderRadius: 12, backgroundColor: cores.linha },
  tamanho: { flex: 1, borderWidth: 1, borderColor: cores.linha, borderRadius: 12, padding: 12, gap: 4 },
});

import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { useSessao } from '../lib/sessao';
import { useLojas, useMotasDisponiveis, useNotas, usePedidos, usePerfilBasico, useReservas } from '../lib/dados';
import { LUANDA, useLocalizacao } from '../lib/localizacao';
import { calcularRota, type Rota } from '../lib/rota';
import { distanciaMetros, formatarDistancia, formatarDuracao, formatarPreco, haQuantoTempo } from '../lib/formatar';
import { reservaActiva, temGas, type Coordenada, type Loja, type Mota, type Tamanho } from '../lib/tipos';
import { Pino } from '../components/Pino';
import { Mapa, type MapaRef } from '../components/Mapa';
import { MenuPerfil } from '../components/MenuPerfil';
import { Cabecalho } from '../components/Tema';
import { EscolherEstrelas, NotaResumo, SeloVerificada } from '../components/Estrelas';
import { Denunciar } from '../components/Denunciar';
import { Aviso, Botao, Etiqueta, cores } from '../components/ui';

type Filtro = 'todos' | 'gas' | 'motas';
type Item =
  | { tipo: 'loja'; id: string; nome: string; pos: Coordenada; dados: Loja; distancia: number | null }
  | { tipo: 'mota'; id: string; nome: string; pos: Coordenada; dados: Mota; distancia: number | null };

export default function Comprador() {
  const { sessao } = useSessao();
  const meuId = sessao?.user.id;
  const { posicao, erro: erroLocalizacao } = useLocalizacao(15000);
  const lojas = useLojas();
  const motas = useMotasDisponiveis();
  const pedidos = usePedidos('comprador_id', meuId);
  const notas = useNotas();
  const reservas = useReservas('comprador_id', meuId);
  const mapa = useRef<MapaRef>(null);
  const insets = useSafeAreaInsets();

  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [seleccionado, setSeleccionado] = useState<string | null>(null);
  const [rota, setRota] = useState<Rota | null>(null);
  const [tamanho, setTamanho] = useState<Tamanho>('12kg');
  const [aPedir, setAPedir] = useState(false);
  const [avisos, setAvisos] = useState<Set<string>>(new Set());
  const [minhaNotaLoja, setMinhaNotaLoja] = useState(0);
  const [notaMota, setNotaMota] = useState<number | null>(null);
  const [erroPedido, setErroPedido] = useState<string | null>(null);
  const [codigoEntrega, setCodigoEntrega] = useState<string | null>(null);
  const [codigoReserva, setCodigoReserva] = useState<string | null>(null);
  const [aReservar, setAReservar] = useState(false);
  const [erroReserva, setErroReserva] = useState<string | null>(null);
  const [podeAvaliar, setPodeAvaliar] = useState(false);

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

  // A minha avaliação da loja aberta
  const lojaAberta = seleccionado && lojas.some((l) => l.id === seleccionado) ? seleccionado : null;
  useEffect(() => {
    setMinhaNotaLoja(0);
    setPodeAvaliar(false);
    if (!meuId || !lojaAberta) return;
    // Só avalia quem levantou lá uma botija pelo Tem Gás
    supabase
      .from('reservas')
      .select('id', { count: 'exact', head: true })
      .eq('comprador_id', meuId)
      .eq('loja_id', lojaAberta)
      .eq('estado', 'levantada')
      .then(({ count }) => setPodeAvaliar((count ?? 0) > 0));
    supabase
      .from('avaliacoes')
      .select('estrelas')
      .eq('autor_id', meuId)
      .eq('loja_id', lojaAberta)
      .maybeSingle()
      .then(({ data }) => data && setMinhaNotaLoja(data.estrelas));
  }, [meuId, lojaAberta, reservas.filter((r) => r.estado === 'levantada').length]);

  // Já avaliei o motoqueiro do último pedido entregue?
  const pedidoEntregue = pedido?.estado === 'entregue' ? pedido : null;
  useEffect(() => {
    setNotaMota(null);
    if (!pedidoEntregue) return;
    supabase
      .from('avaliacoes')
      .select('estrelas')
      .eq('pedido_id', pedidoEntregue.id)
      .maybeSingle()
      .then(({ data }) => setNotaMota(data?.estrelas ?? 0));
  }, [pedidoEntregue?.id]);

  // Código de entrega do pedido aceite (só o comprador o vê)
  const pedidoAceite = pedidoActivo?.estado === 'aceite' ? pedidoActivo : null;
  useEffect(() => {
    setCodigoEntrega(null);
    if (!pedidoAceite) return;
    supabase
      .from('codigos_entrega')
      .select('codigo')
      .eq('pedido_id', pedidoAceite.id)
      .maybeSingle()
      .then(({ data }) => setCodigoEntrega(data?.codigo ?? null));
  }, [pedidoAceite?.id]);

  // Reserva "Vou buscar" activa e o seu código
  const reserva = reservas.find(reservaActiva) ?? null;
  const reservaTerminada = !reserva && reservas[0]?.estado === 'levantada' ? reservas[0] : null;
  useEffect(() => {
    setCodigoReserva(null);
    if (!reserva) return;
    supabase
      .from('codigos_reserva')
      .select('codigo')
      .eq('reserva_id', reserva.id)
      .maybeSingle()
      .then(({ data }) => setCodigoReserva(data?.codigo ?? null));
  }, [reserva?.id]);

  // Lista única de lojas e motas, ordenada pela distância
  const itens: Item[] = useMemo(() => {
    const dist = (p: Coordenada) => (posicao ? distanciaMetros(posicao, p) : null);
    const ls: Item[] = lojas.filter((l) => !l.oculta || l.dono_id === meuId).map((l) => {
      const pos = { latitude: l.lat, longitude: l.lng };
      return { tipo: 'loja', id: l.id, nome: l.nome, pos, dados: l, distancia: dist(pos) };
    });
    const ms: Item[] = motas.filter((m) => !m.oculta).map((m) => {
      const pos = { latitude: m.lat as number, longitude: m.lng as number };
      return { tipo: 'mota', id: m.id, nome: m.id === meuId ? 'A tua mota' : 'Mota de gás', pos, dados: m, distancia: dist(pos) };
    });
    return [...ls, ...ms].sort((a, b) => (a.distancia ?? 0) - (b.distancia ?? 0));
  }, [lojas, motas, posicao, meuId]);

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
      mapa.current?.enquadrar(r.pontos);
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
    setErroPedido(null);
    const { error } = await supabase.from('pedidos').insert({
      comprador_id: meuId,
      mota_id: mota.id,
      tamanho,
      quantidade: 1,
      lat: posicao.latitude,
      lng: posicao.longitude,
    });
    setAPedir(false);
    if (error) setErroPedido(error.message);
  }

  async function mudarEstado(estado: 'cancelado' | 'entregue') {
    if (!pedidoActivo) return;
    await supabase.from('pedidos').update({ estado }).eq('id', pedidoActivo.id);
  }

  async function avaliarLoja(lojaId: string, estrelas: number) {
    if (!meuId) return;
    const antes = minhaNotaLoja;
    setMinhaNotaLoja(estrelas);
    const { error } = await supabase
      .from('avaliacoes')
      .upsert({ autor_id: meuId, loja_id: lojaId, estrelas }, { onConflict: 'autor_id,loja_id' });
    if (error) setMinhaNotaLoja(antes);
  }

  async function avaliarMota(estrelas: number) {
    if (!meuId || !pedidoEntregue) return;
    setNotaMota(estrelas);
    const { error } = await supabase
      .from('avaliacoes')
      .insert({ autor_id: meuId, mota_id: pedidoEntregue.mota_id, pedido_id: pedidoEntregue.id, estrelas });
    if (error) setNotaMota(0);
  }

  async function vouBuscar(loja: Loja) {
    if (!meuId) return;
    setAReservar(true);
    setErroReserva(null);
    const { error } = await supabase.from('reservas').insert({ comprador_id: meuId, loja_id: loja.id, tamanho, quantidade: 1 });
    setAReservar(false);
    if (error) setErroReserva(error.message);
  }

  async function cancelarReserva() {
    if (!reserva) return;
    await supabase.from('reservas').update({ estado: 'cancelada' }).eq('id', reserva.id);
  }

  async function avisarMe(lojaId: string) {
    if (!meuId) return;
    await supabase.from('avisos').upsert({ comprador_id: meuId, loja_id: lojaId });
    setAvisos((a) => new Set(a).add(lojaId));
  }


  return (
    <View style={{ flex: 1, backgroundColor: cores.fundo }}>
      {/* Cabeçalho */}
      <Cabecalho estilo={{ gap: 12, paddingBottom: 14, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }}>
        <View style={s.linha}>
          <View style={[s.linha, { gap: 10 }]}>
            <View style={s.logo}>
              <MaterialCommunityIcons name="gas-cylinder" size={20} color={cores.laranja} />
            </View>
            <Text style={s.marca}>Tem Gás</Text>
          </View>
          <MenuPerfil corIcone="#FFFFFF" />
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
                style={[s.chip, activo && { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' }]}
              >
                <Text style={[s.chipTexto, activo && { color: cores.laranja }]}>{rotulo}</Text>
              </Pressable>
            );
          })}
        </View>
      </Cabecalho>

      {/* Mapa */}
      <View style={{ flex: 1 }}>
        <Mapa
          ref={mapa}
          centro={posicao ?? LUANDA}
          rota={rota?.pontos}
          marcadores={visiveis.map((i) => ({
            id: i.id,
            pos: i.pos,
            onPress: () => setSeleccionado(i.id),
            ancora: 'bottom' as const,
            conteudo: (
              <Pino
                tipo={i.tipo}
                temGas={temGas(i.dados)}
                seleccionado={i.id === seleccionado}
                verificada={i.dados.verificada}
                forma="mapa"
              />
            ),
          }))}
        />
      </View>

      {/* Painel de baixo */}
      <View style={s.painel}>
        <ScrollView contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: insets.bottom + 24 }}>
          {erroLocalizacao && <Aviso tipo="erro">{erroLocalizacao}</Aviso>}

          {/* Reserva "Vou buscar" activa */}
          {reserva && (
            <View style={s.codigo}>
              <Text style={s.codigoRotulo}>Reserva na {lojas.find((l) => l.id === reserva.loja_id)?.nome ?? 'loja'}</Text>
              <Text style={s.codigoTexto}>
                {reserva.quantidade}× botija de {reserva.tamanho.replace('kg', ' kg')} · guardada até{' '}
                {new Date(reserva.expira_em).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}
              </Text>
              <Text style={s.codigoNumero} accessibilityLabel={`Código ${codigoReserva?.split('').join(' ') ?? ''}`}>
                {codigoReserva ? codigoReserva.split('').join(' ') : '· · · ·'}
              </Text>
              <Text style={s.codigoTexto}>Mostra este código no balcão da loja. Paga só quando levares a botija.</Text>
              {reserva.desconto_kz > 0 && (
                <Text style={s.bonusTexto}>🎁 Bónus Tem Gás: −{formatarPreco(reserva.desconto_kz)} por botija</Text>
              )}
              <View style={[s.linha, { gap: 10, alignSelf: 'stretch', marginTop: 6 }]}>
                <Botao titulo="Ver caminho" variante="contorno" estilo={{ flex: 1 }} onPress={() => setSeleccionado(reserva.loja_id)} />
                <Botao titulo="Cancelar" variante="perigo" estilo={{ flex: 1 }} onPress={cancelarReserva} />
              </View>
            </View>
          )}
          {reservaTerminada &&
            reservaTerminada.levantada_em &&
            Date.now() - new Date(reservaTerminada.levantada_em).getTime() < 3 * 3600 * 1000 && (
              <Aviso tipo="sucesso">Botija levantada. Obrigado por comprares pelo Tem Gás! Abre a loja para a avaliares.</Aviso>
            )}

          {/* Pedido à mota em curso */}
          {pedidoActivo && (
            <View style={{ gap: 10 }}>
              {pedidoActivo.estado === 'pendente' ? (
                <Aviso tipo="espera">
                  Pedido enviado ({pedidoActivo.tamanho}). À espera que {motoqueiro?.nome ?? 'o motoqueiro'} aceite…
                </Aviso>
              ) : (
                <>
                  <Aviso tipo="info">
                    {motoqueiro?.nome ?? 'O motoqueiro'} aceitou! Está a caminho
                    {rota ? `, chega em ~${formatarDuracao(rota.segundos)}` : ''}. Segue a linha azul no mapa.
                  </Aviso>
                  {codigoEntrega && (
                    <View style={s.codigo}>
                      <Text style={s.codigoRotulo}>O teu código de entrega</Text>
                      <Text style={s.codigoNumero} accessibilityLabel={`Código ${codigoEntrega.split('').join(' ')}`}>
                        {codigoEntrega.split('').join(' ')}
                      </Text>
                      <Text style={s.codigoTexto}>
                        Diz este código ao motoqueiro só quando tiveres a botija na mão. Paga só nessa altura.
                      </Text>
                    </View>
                  )}
                </>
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
              {pedidoActivo.estado === 'aceite' && (
                <Botao titulo="Recebi o gás" variante="verde" onPress={() => mudarEstado('entregue')} />
              )}
            </View>
          )}
          {!pedidoActivo && pedidoEntregue && (
            <View style={s.cartao}>
              <Aviso tipo="sucesso">Gás entregue. Obrigado!</Aviso>
              {notaMota === 0 && (
                <>
                  <Text style={s.itemNome}>Como foi o motoqueiro?</Text>
                  <EscolherEstrelas valor={0} onEscolher={avaliarMota} />
                </>
              )}
              {notaMota != null && notaMota > 0 && (
                <View style={[s.linha, { justifyContent: 'flex-start', gap: 8 }]}>
                  <Text style={s.cinza}>A tua avaliação:</Text>
                  <EscolherEstrelas valor={notaMota} onEscolher={() => {}} desactivado />
                </View>
              )}
            </View>
          )}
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
                  <Pino tipo={i.tipo} temGas={temGas(i.dados)} verificada={i.dados.verificada} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={[s.linha, { justifyContent: 'flex-start', gap: 6 }]}>
                      <Text style={s.itemNome}>{i.nome}</Text>
                      {i.dados.verificada && (
                        <MaterialCommunityIcons name="check-decagram" size={16} color={cores.azul} accessibilityLabel="Verificada" />
                      )}
                    </View>
                    <View style={[s.linha, { justifyContent: 'flex-start', gap: 6 }]}>
                      <Text style={s.cinza}>
                        {i.tipo === 'loja' ? 'Loja' : 'Mota'}
                        {i.distancia != null ? ` · ${formatarDistancia(i.distancia)}` : ''} ·
                      </Text>
                      <NotaResumo nota={notas.get(i.id)} />
                    </View>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <Etiqueta temGas={temGas(i.dados)} />
                    {i.tipo === 'loja' && (i.dados.desconto_kz ?? 0) > 0 && temGas(i.dados) && (
                      <Text style={s.bonusChip}>🎁 −{formatarPreco(i.dados.desconto_kz ?? 0)}</Text>
                    )}
                  </View>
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
                  <View style={[s.linha, { justifyContent: 'flex-start', gap: 12, marginTop: 4 }]}>
                    <NotaResumo nota={notas.get(item.id)} tamanho={14} />
                    {item.dados.verificada && <SeloVerificada />}
                  </View>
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
                  const escolhido = tamanho === t && stock > 0;
                  return (
                    <Pressable
                      key={t}
                      disabled={stock === 0}
                      accessibilityRole="radio"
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
              {item.tipo === 'loja' && temGas(item.dados) && item.dados.dono_id !== meuId && (
                <>
                  {(item.dados.desconto_kz ?? 0) > 0 && (
                    <View style={s.bonus}>
                      <Text style={s.bonusTitulo}>🎁 Bónus Tem Gás: −{formatarPreco(item.dados.desconto_kz ?? 0)}</Text>
                      <Text style={s.codigoTexto}>Desconto por botija se reservares aqui com "Vou buscar".</Text>
                    </View>
                  )}
                  {erroReserva && <Aviso tipo="erro">{erroReserva}</Aviso>}
                  {reserva?.loja_id === item.id ? (
                    <Aviso tipo="sucesso">Tens uma botija guardada aqui. Mostra o código no balcão.</Aviso>
                  ) : (
                    !reserva && (
                      <Botao
                        titulo={`Vou buscar · botija de ${tamanho.replace('kg', ' kg')}`}
                        onPress={() => vouBuscar(item.dados)}
                        carregando={aReservar}
                        desactivado={(tamanho === '6kg' ? item.dados.stock_6kg : item.dados.stock_12kg) === 0}
                      />
                    )
                  )}
                </>
              )}
              {(item.tipo === 'mota' || temGas(item.dados)) && (
                <Aviso tipo="espera">Paga só quando receberes a botija. Nunca pagues adiantado nem envies dinheiro antes.</Aviso>
              )}
              {erroPedido && item.tipo === 'mota' && <Aviso tipo="erro">{erroPedido}</Aviso>}
              {item.tipo === 'mota' && item.id === meuId && (
                <Aviso tipo="info">É a tua mota: é assim que os clientes te vêem no mapa. Não podes fazer pedidos a ti próprio.</Aviso>
              )}
              {item.tipo === 'mota' && item.id !== meuId && temGas(item.dados) && !pedidoActivo && (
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
              {item.tipo === 'loja' && item.dados.dono_id !== meuId && !podeAvaliar && (
                <Text style={[s.cinza, { textAlign: 'center' }]}>Reserva e levanta aqui uma botija pelo Tem Gás para poderes avaliar a loja.</Text>
              )}
              {item.tipo === 'loja' && item.dados.dono_id !== meuId && podeAvaliar && (
                <View style={s.cartao}>
                  <Text style={s.itemNome}>{minhaNotaLoja ? 'A tua avaliação' : 'Como foi a compra? Avalia a loja'}</Text>
                  <EscolherEstrelas valor={minhaNotaLoja} onEscolher={(n) => avaliarLoja(item.id, n)} />
                </View>
              )}
              {meuId && (item.tipo === 'loja' ? item.dados.dono_id !== meuId : item.id !== meuId) && (
                <Denunciar
                  alvo={item.tipo === 'loja' ? { loja_id: item.id } : { mota_id: item.id }}
                  nome={item.nome}
                  autorId={meuId}
                />
              )}
            </>
          )}
        </ScrollView>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  linha: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  logo: { width: 36, height: 36, borderRadius: 10, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  marca: { fontSize: 22, fontWeight: '800', color: '#FFFFFF' },
  chip: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.7)',
    backgroundColor: 'rgba(255,255,255,0.15)',
    justifyContent: 'center',
  },
  chipTexto: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  painel: {
    height: '45%',
    backgroundColor: '#FFF8F2',
    borderTopWidth: 4,
    borderColor: cores.laranja,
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
  codigo: { backgroundColor: '#FFFFFF', borderWidth: 2, borderColor: cores.laranja, borderRadius: 16, padding: 14, alignItems: 'center', gap: 4 },
  codigoRotulo: { fontSize: 13, fontWeight: '700', color: cores.laranjaEscuro, textTransform: 'uppercase', letterSpacing: 0.5 },
  codigoNumero: { fontSize: 40, fontWeight: '800', color: cores.tinta, letterSpacing: 6 },
  codigoTexto: { fontSize: 13, lineHeight: 18, color: cores.cinza, textAlign: 'center' },
  bonus: { backgroundColor: '#FFF4E5', borderRadius: 14, padding: 12, borderWidth: 1, borderColor: '#F5C98B', gap: 2 },
  bonusTitulo: { fontSize: 16, fontWeight: '800', color: '#7A3A06' },
  bonusTexto: { fontSize: 14, fontWeight: '700', color: '#7A3A06' },
  bonusChip: { fontSize: 12, fontWeight: '800', color: '#7A3A06', backgroundColor: '#FFF4E5', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden' },
  cartao: { borderWidth: 1, borderColor: cores.linha, borderRadius: 14, padding: 14, gap: 8 },
  tamanho: { flex: 1, borderWidth: 1, borderColor: cores.linha, borderRadius: 12, padding: 12, gap: 4 },
});

import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { useSessao } from '../lib/sessao';
import { useMudarSeparador } from '../components/BarraInferior';
import { pedirParaVerificar } from '../components/Verificacao';
import { useAdvertencias, useFotoLoja, useLocalLoja, useLojas, useMotasDisponiveis, useNotas, usePedidos, usePerfilBasico, useReservas, useCodigo } from '../lib/dados';
import { LUANDA, useLocalizacao } from '../lib/localizacao';
import { calcularRota, type Rota } from '../lib/rota';
import { distanciaMetros, formatarDistancia, formatarDuracao, formatarPreco, haQuantoTempo } from '../lib/formatar';
import { COR_GAS, TAMANHOS, gas, nomeGas, reservaActiva, reservaAguarda, temGas, type Coordenada, type Loja, type Mota, type Tamanho } from '../lib/tipos';
import { Pino } from '../components/Pino';
import { Mapa, type MapaRef } from '../components/Mapa';
import { StatusBar } from 'expo-status-bar';
import { BotaoPapel } from '../components/BotaoPapel';
import { BotaoNeblina, FundoNeblina, neblina } from '../components/TemaNeblina';
import { EscolherEstrelas, NotaResumo, SeloVerificada } from '../components/Estrelas';
import { Denunciar } from '../components/Denunciar';
import { Aviso, Etiqueta, cores } from '../components/ui';

type Filtro = 'todos' | 'lojas' | 'motas';
/** aprox: só se conhece a zona da loja (o local exacto aparece depois de "Vou buscar"). */
type Item =
  | { tipo: 'loja'; id: string; nome: string; pos: Coordenada; dados: Loja; distancia: number | null; aprox: boolean }
  | { tipo: 'mota'; id: string; nome: string; pos: Coordenada; dados: Mota; distancia: number | null; aprox: false };

function abrirNoGoogleMaps(destino: Coordenada) {
  Linking.openURL(
    `https://www.google.com/maps/dir/?api=1&destination=${destino.latitude},${destino.longitude}&travelmode=walking`,
  );
}

export default function Comprador() {
  const { sessao, perfil } = useSessao();
  const meuId = sessao?.user.id;
  const mudarSeparador = useMudarSeparador();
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
  const [minhaNotaLoja, setMinhaNotaLoja] = useState(0);
  const [notaMota, setNotaMota] = useState<number | null>(null);
  const [erroPedido, setErroPedido] = useState<string | null>(null);
  const [aReservar, setAReservar] = useState(false);
  const [quantidade, setQuantidade] = useState(1);
  const [erroReserva, setErroReserva] = useState<string | null>(null);
  const [podeAvaliar, setPodeAvaliar] = useState(false);
  const [painelGrande, setPainelGrande] = useState(false);

  // Pedido em curso (o mais recente pendente/aceite) ou que acabou de terminar
  const pedido = pedidos[0];
  const pedidoActivo = pedido && (pedido.estado === 'pendente' || pedido.estado === 'aceite') ? pedido : null;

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
  const codigoEntrega = useCodigo('codigos_entrega', 'pedido_id', pedidoAceite?.id);

  // Reserva "Vou buscar": à espera da loja, ou aceite (activa) com o seu código
  const reserva = reservas.find(reservaActiva) ?? null;
  const aguarda = reservas.find(reservaAguarda) ?? null;
  const advertencias = useAdvertencias(reservas.map((r) => r.estado).join());
  // A última reserva acabou há pouco sem botija: a loja negou, não respondeu ou cancelou
  const ultima = reservas[0];
  const fimRecente = (() => {
    if (!ultima || reserva || aguarda) return null;
    const quando = new Date(ultima.cancelada_em ?? ultima.expira_em).getTime();
    if (Date.now() - quando > 15 * 60 * 1000) return null;
    const nome = lojas.find((l) => l.id === ultima.loja_id)?.nome ?? 'A loja';
    if (ultima.estado === 'recusada') return `${nome} não tem essas botijas agora. Tenta outra loja no mapa.`;
    if (ultima.estado === 'aguarda') return `${nome} não respondeu a tempo. Tenta outra loja no mapa.`;
    if (ultima.estado === 'cancelada_loja') return `${nome} cancelou a reserva. Desculpa! Tenta outra loja no mapa.`;
    return null;
  })();
  const reservaTerminada = !reserva && reservas[0]?.estado === 'levantada' ? reservas[0] : null;
  const codigoReserva = useCodigo('codigos_reserva', 'reserva_id', reserva?.id);

  // Local exacto da loja reservada (o servidor só o dá a quem reservou)
  const [localReserva] = useLocalLoja(reserva?.loja_id, reserva?.id);
  const fotoReserva = useFotoLoja(localReserva?.foto_url);
  const posReserva = localReserva ? { latitude: localReserva.lat, longitude: localReserva.lng } : null;

  // Lista única de lojas e motas com gás, ordenada pela distância.
  // Lojas: só a zona aproximada, excepto a que reservei.
  const itens: Item[] = useMemo(() => {
    const dist = (p: Coordenada) => (posicao ? distanciaMetros(posicao, p) : null);
    const ls: Item[] = lojas
      .filter((l) => l.lat_aprox != null && l.lng_aprox != null)
      .filter((l) => l.id === reserva?.loja_id || l.dono_id === meuId || (!l.oculta && temGas(l)))
      .map((l) => {
        const exacto = l.id === reserva?.loja_id && posReserva;
        const pos = exacto ? posReserva : { latitude: l.lat_aprox as number, longitude: l.lng_aprox as number };
        return { tipo: 'loja', id: l.id, nome: l.nome, pos, dados: l, distancia: dist(pos), aprox: !exacto };
      });
    const ms: Item[] = motas
      .filter((m) => m.id === meuId || (!m.oculta && temGas(m)))
      .map((m) => {
        const pos = { latitude: m.lat as number, longitude: m.lng as number };
        return { tipo: 'mota', id: m.id, nome: m.id === meuId ? 'A tua mota' : 'Mota de gás', pos, dados: m, distancia: dist(pos), aprox: false };
      });
    return [...ls, ...ms].sort((a, b) => (a.distancia ?? 0) - (b.distancia ?? 0));
  }, [lojas, motas, posicao, meuId, reserva?.loja_id, posReserva?.latitude, posReserva?.longitude]);

  const visiveis = itens.filter(
    (i) => filtro === 'todos' || (filtro === 'lojas' && i.tipo === 'loja') || (filtro === 'motas' && i.tipo === 'mota'),
  );
  const item = itens.find((i) => i.id === seleccionado) ?? null;
  // Lista pequena para o mapa ter espaço; maior quando há uma loja aberta, reserva ou pedido
  const haCartao = !!(item || reserva || aguarda || pedidoActivo || fimRecente);
  const alturaPainel = painelGrande ? '68%' : haCartao ? '50%' : '34%';
  const motaDoPedido = pedidoActivo ? motas.find((m) => m.id === pedidoActivo.mota_id) : undefined;
  const motoqueiro = usePerfilBasico(pedidoActivo?.mota_id);

  // Rota: até à loja seleccionada (a pé) ou da mota até mim (pedido aceite)
  const posMota = motaDoPedido?.lat != null ? { latitude: motaDoPedido.lat, longitude: motaDoPedido.lng as number } : null;
  const chaveRota =
    pedidoActivo?.estado === 'aceite' && posMota
      ? `mota:${posMota.latitude.toFixed(3)},${posMota.longitude.toFixed(3)}`
      : posReserva
        ? `loja:${reserva?.id}`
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
        : [posicao, posReserva as Coordenada, 'a-pe' as const];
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
    if (!perfil?.verificado) return pedirParaVerificar(() => mudarSeparador('perfil'));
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
    if (!perfil?.verificado) return pedirParaVerificar(() => mudarSeparador('perfil'));
    setAReservar(true);
    setErroReserva(null);
    // O servidor decide o estado ("aguarda"): a loja tem 5 minutos para confirmar
    const { error } = await supabase.from('reservas').insert({ comprador_id: meuId, loja_id: loja.id, tamanho, quantidade });
    setAReservar(false);
    if (error) setErroReserva(error.message);
  }

  /** Pergunta antes de cancelar e diz quanto tempo fica sem poder reservar. */
  function cancelarReserva(id: string) {
    const hoje = new Date().toDateString();
    const jaHoje = reservas.filter((r) => r.estado === 'cancelada' && r.cancelada_em && new Date(r.cancelada_em).toDateString() === hoje).length;
    const espera = jaHoje === 0 ? '10 minutos' : jaHoje === 1 ? '1 hora' : 'até amanhã';
    Alert.alert(
      'Cancelar a reserva?',
      `Se cancelares, só podes reservar outra vez ${jaHoje >= 2 ? 'amanhã' : `daqui a ${espera}`}.\n\nCancelamentos no mesmo dia: 1.º → 10 min · 2.º → 1 hora · 3.º → só amanhã.`,
      [
        { text: 'Não', style: 'cancel' },
        {
          text: 'Cancelar reserva',
          style: 'destructive',
          onPress: async () => {
            const { error } = await supabase.from('reservas').update({ estado: 'cancelada' }).eq('id', id);
            if (error) Alert.alert('Não foi possível cancelar', error.message);
          },
        },
      ],
    );
  }


  return (
    <View style={{ flex: 1, backgroundColor: neblina.fundo }}>
      <StatusBar style="light" />
      {/* Cabeçalho */}
      <View style={[s.cabecalho, { paddingTop: insets.top + 8 }]}>
        <FundoNeblina />
        <View style={[s.linha, { gap: 10, justifyContent: 'flex-start' }]}>
          <Image source={require('../../assets/icon.png')} style={s.logo} accessible={false} />
          <View style={{ flex: 1 }}>
            <Text style={s.marca} accessibilityRole="header">
              Tem Gás
            </Text>
            <Text style={s.cinza}>Gás perto de ti, agora</Text>
          </View>
          <BotaoPapel />
        </View>
        <View style={[s.linha, { gap: 8, justifyContent: 'flex-start' }]}>
          {(
            [
              ['todos', 'Todos'],
              ['lojas', 'Lojas'],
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
                style={[s.chip, activo && { backgroundColor: neblina.laranja, borderColor: neblina.laranja }]}
              >
                <Text style={s.chipTexto}>{rotulo}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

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
            ancora: i.aprox ? ('center' as const) : ('bottom' as const),
            conteudo: i.aprox ? (
              <View style={[s.zona, i.id === seleccionado && s.zonaSeleccionada]}>
                <Pino tipo="loja" temGas verificada={i.dados.verificada} seleccionado={i.id === seleccionado} />
              </View>
            ) : (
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
      <View style={[s.painel, { height: alturaPainel }]}>
        <FundoNeblina />
        {/* Puxador: aumenta ou diminui a lista (o mapa fica com o resto) */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={painelGrande ? 'Diminuir a lista e ver mais mapa' : 'Aumentar a lista'}
          onPress={() => setPainelGrande((g) => !g)}
          style={s.puxador}
          hitSlop={6}
        >
          <View style={s.puxadorBarra} />
          <MaterialCommunityIcons name={painelGrande ? 'chevron-down' : 'chevron-up'} size={20} color={neblina.suave} />
        </Pressable>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 0, gap: 12, paddingBottom: 20 }}>
          {erroLocalizacao && <Aviso tipo="erro">{erroLocalizacao}</Aviso>}

          {advertencias?.comprador_bloqueado_ate && (
            <Aviso tipo="erro">
              Não deste o código de uma reserva na loja. Só podes voltar a reservar e a pedir gás a{' '}
              {new Date(advertencias.comprador_bloqueado_ate).toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' })}.
            </Aviso>
          )}

          {/* Pedido "Vou buscar" à espera que a loja confirme */}
          {aguarda && (
            <View style={{ gap: 10 }}>
              <Aviso tipo="espera">
                Pedido enviado à {lojas.find((l) => l.id === aguarda.loja_id)?.nome ?? 'loja'}: {aguarda.quantidade}× botija de{' '}
                {gas(aguarda.tamanho)}. À espera que a loja confirme que tem (até às{' '}
                {new Date(aguarda.expira_em).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}). O local e o código
                aparecem quando a loja aceitar.
              </Aviso>
              <BotaoNeblina titulo="Cancelar pedido" variante="perigo" onPress={() => cancelarReserva(aguarda.id)} />
            </View>
          )}
          {fimRecente && <Aviso tipo="erro">{fimRecente}</Aviso>}

          {/* Reserva "Vou buscar" aceite pela loja */}
          {reserva && (
            <View style={s.codigo}>
              <Text style={s.codigoRotulo}>Reserva na {lojas.find((l) => l.id === reserva.loja_id)?.nome ?? 'loja'}</Text>
              <Text style={s.codigoTexto}>
                {reserva.quantidade}× botija de {gas(reserva.tamanho)} · guardada até{' '}
                {new Date(reserva.expira_em).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}
              </Text>
              <Text style={s.codigoNumero} accessibilityLabel={`Código ${codigoReserva?.split('').join(' ') ?? ''}`}>
                {codigoReserva ? codigoReserva.split('').join(' ') : '· · · ·'}
              </Text>
              <Text style={s.codigoTexto}>Mostra este código no balcão da loja. Paga só quando levares a botija.</Text>
              <Aviso tipo="erro">
                ⚠️ Dá este código na loja até às{' '}
                {new Date(reserva.expira_em).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}. Se não deres, ficas 30
                dias sem poder usar o Tem Gás. Compra sempre com o código, nunca por fora.
              </Aviso>
              {reserva.desconto_kz > 0 && (
                <Text style={s.bonusTexto}>🎁 Bónus Tem Gás: −{formatarPreco(reserva.desconto_kz)} por botija</Text>
              )}
              {fotoReserva && (
                <Image
                  source={{ uri: fotoReserva }}
                  style={[s.foto, { marginTop: 8 }]}
                  contentFit="cover"
                  accessibilityLabel="Foto da frente da loja"
                />
              )}
              {localReserva?.referencia && (
                <Text style={[s.itemNome, { textAlign: 'center' }]}>📍 {localReserva.referencia}</Text>
              )}
              <Text style={s.codigoTexto}>
                {!localReserva
                  ? 'A carregar o local da loja…'
                  : rota
                    ? `Caminho no mapa (linha azul) · ${formatarDistancia(rota.metros)} · ${formatarDuracao(rota.segundos)} a pé${rota.aproximada ? ' (aproximado)' : ''}`
                    : 'A calcular o caminho…'}
              </Text>
              {posReserva && (
                <BotaoNeblina
                  titulo="Abrir caminho no Google Maps"
                  variante="contorno"
                  estilo={{ alignSelf: 'stretch', marginTop: 6 }}
                  onPress={() => abrirNoGoogleMaps(posReserva)}
                />
              )}
              <View style={[s.linha, { gap: 10, alignSelf: 'stretch', marginTop: 6 }]}>
                <BotaoNeblina titulo="Ver loja" variante="contorno" estilo={{ flex: 1 }} onPress={() => setSeleccionado(reserva.loja_id)} />
                <BotaoNeblina titulo="Cancelar" variante="perigo" estilo={{ flex: 1 }} onPress={() => cancelarReserva(reserva.id)} />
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
                  Pedido enviado ({gas(pedidoActivo.tamanho)}). À espera que {motoqueiro?.nome ?? 'o motoqueiro'} aceite…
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
                  <BotaoNeblina
                    titulo="Ligar"
                    variante="contorno"
                    estilo={{ flex: 1 }}
                    onPress={() => Linking.openURL(`tel:${motoqueiro.telefone}`)}
                  />
                )}
                <BotaoNeblina titulo="Cancelar pedido" variante="perigo" estilo={{ flex: 1 }} onPress={() => mudarEstado('cancelado')} />
              </View>
              {pedidoActivo.estado === 'aceite' && (
                <BotaoNeblina titulo="Recebi o gás" variante="verde" onPress={() => mudarEstado('entregue')} />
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
                <Text style={s.cinza}>{visiveis.filter((i) => temGas(i.dados)).length} com gás agora</Text>
              </View>
              {visiveis.length === 0 && <Text style={s.cinza}>Ninguém com gás nesta zona neste momento.</Text>}
              {visiveis.map((i) => (
                <Pressable key={i.id} accessibilityRole="button" onPress={() => setSeleccionado(i.id)} style={s.itemLista}>
                  <Pino tipo={i.tipo} temGas={temGas(i.dados)} verificada={i.dados.verificada} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={[s.linha, { justifyContent: 'flex-start', gap: 6 }]}>
                      <Text style={s.itemNome}>{i.nome}</Text>
                      {i.dados.verificada && (
                        <MaterialCommunityIcons name="check-decagram" size={16} color={neblina.azulClaro} accessibilityLabel="Verificada" />
                      )}
                    </View>
                    <View style={[s.linha, { justifyContent: 'flex-start', gap: 6 }]}>
                      <Text style={s.cinza}>
                        {i.tipo === 'loja' ? 'Loja' : 'Mota'}
                        {i.distancia != null ? ` · ${i.aprox ? '~' : ''}${formatarDistancia(i.distancia)}` : ''} ·
                      </Text>
                      <NotaResumo nota={notas.get(i.id)} escuro />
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
                  <MaterialCommunityIcons name="chevron-left" size={24} color={neblina.texto} />
                </Pressable>
                <View style={{ flex: 1 }}>
                  <Text style={s.titulo}>{item.nome}</Text>
                  <Text style={s.cinza}>
                    {item.tipo === 'loja' ? 'Loja' : 'Mota'}
                    {item.distancia != null ? ` · ${item.aprox ? '~' : ''}${formatarDistancia(item.distancia)}` : ''} · actualizado{' '}
                    {haQuantoTempo(item.dados.actualizado_em)}
                  </Text>
                  <View style={[s.linha, { justifyContent: 'flex-start', gap: 12, marginTop: 4 }]}>
                    <NotaResumo nota={notas.get(item.id)} tamanho={14} escuro />
                    {item.dados.verificada && <SeloVerificada escuro />}
                  </View>
                </View>
                <Etiqueta temGas={temGas(item.dados)} />
              </View>

              {item.tipo === 'loja' && item.aprox && item.dados.dono_id !== meuId && (
                <View style={s.zonaAviso}>
                  <MaterialCommunityIcons name="map-marker-question-outline" size={22} color={neblina.laranjaClaro} />
                  <Text style={[s.codigoTexto, { flex: 1, textAlign: 'left', color: neblina.laranjaClaro }]}>
                    No mapa vês só a zona da loja. O local exacto, a foto e o caminho aparecem quando tocares em "Vou buscar".
                  </Text>
                </View>
              )}
              {item.tipo === 'loja' && item.dados.dono_id === meuId && (
                <Aviso tipo="info">É a tua loja: os clientes vêem só a zona aproximada até reservarem.</Aviso>
              )}

              <View style={[s.linha, { gap: 10 }]}>
                {TAMANHOS.map((t) => {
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
                      style={[s.tamanho, escolhido && { borderColor: neblina.laranja, borderWidth: 2, backgroundColor: 'rgba(234,88,12,0.16)' }]}
                    >
                      <View style={s.linha}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
                          <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: COR_GAS[t] }} />
                          <Text style={s.itemNome}>{nomeGas(t)}</Text>
                        </View>
                        <Text style={{ fontSize: 12, fontWeight: '600', color: stock > 0 ? neblina.verdeClaro : neblina.vermelhoClaro }}>
                          {stock > 0 ? 'Tem' : 'Acabou'}
                        </Text>
                      </View>
                      <Text style={s.cinza}>{formatarPreco(preco)}</Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Acções */}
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
                    <Aviso tipo="sucesso">A loja guardou as tuas botijas. O código, a foto e o caminho estão no cartão lá em cima.</Aviso>
                  ) : aguarda?.loja_id === item.id ? (
                    <Aviso tipo="espera">À espera que a loja confirme o teu pedido (cartão lá em cima).</Aviso>
                  ) : (
                    !reserva &&
                    !aguarda && (
                      <>
                        <ContadorEscuro
                          valor={quantidade}
                          onChange={(n) =>
                            setQuantidade(
                              Math.max(1, Math.min(3, n, tamanho === '6kg' ? item.dados.stock_6kg : item.dados.stock_12kg)),
                            )
                          }
                        />
                        <BotaoNeblina
                          titulo={`Vou buscar · ${quantidade}× ${gas(tamanho)}`}
                          onPress={() => vouBuscar(item.dados)}
                          carregando={aReservar}
                          desactivado={(tamanho === '6kg' ? item.dados.stock_6kg : item.dados.stock_12kg) < quantidade}
                        />
                        <Text style={[s.cinza, { textAlign: 'center' }]}>
                          A loja confirma em até 5 minutos. Depois tens 1 hora para ir buscar e dar o código na loja (até 3 botijas).
                          Se não deres o código, ficas 30 dias sem usar o Tem Gás.
                        </Text>
                      </>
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
                <BotaoNeblina
                  titulo={`Pedir botija de ${gas(tamanho)}`}
                  onPress={() => pedirMota(item.dados)}
                  carregando={aPedir}
                  desactivado={!posicao}
                />
              )}
              {!temGas(item.dados) && item.tipo === 'loja' && <Aviso tipo="erro">Sem gás neste momento.</Aviso>}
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
                  escuro
                />
              )}
            </>
          )}
        </ScrollView>
      </View>
    </View>
  );
}

/** − / + escuro para escolher quantas botijas (1 a 3). */
function ContadorEscuro({ valor, onChange }: { valor: number; onChange: (n: number) => void }) {
  return (
    <View style={s.contador}>
      <Text style={{ flex: 1, fontSize: 16, fontWeight: '700', color: neblina.texto }}>Botijas</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Menos uma botija"
        onPress={() => onChange(valor - 1)}
        style={[s.contadorBotao, { backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: neblina.borda }]}
      >
        <Text style={{ fontSize: 22, color: neblina.texto }}>−</Text>
      </Pressable>
      <Text style={s.contadorValor}>{valor}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Mais uma botija"
        onPress={() => onChange(valor + 1)}
        style={[s.contadorBotao, { backgroundColor: neblina.laranja }]}
      >
        <Text style={{ fontSize: 22, color: '#FFFFFF' }}>+</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  linha: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cabecalho: { gap: 10, paddingHorizontal: 20, paddingBottom: 12, overflow: 'hidden', backgroundColor: neblina.fundo },
  logo: { width: 44, height: 44, borderRadius: 12 },
  marca: { fontSize: 22, fontWeight: '800', color: neblina.texto },
  chip: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(253,186,116,0.45)',
    backgroundColor: 'rgba(30,35,46,0.7)',
    justifyContent: 'center',
  },
  chipTexto: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  puxador: { alignItems: 'center', paddingTop: 6, paddingBottom: 2, minHeight: 36 },
  puxadorBarra: { width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)' },
  painel: {
    backgroundColor: neblina.fundo,
    borderTopWidth: 3,
    borderColor: neblina.laranja,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    marginTop: -16,
    overflow: 'hidden',
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 12,
  },
  titulo: { fontSize: 20, fontWeight: '700', color: neblina.texto },
  cinza: { fontSize: 13, color: neblina.suave },
  itemLista: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: neblina.borda,
    backgroundColor: neblina.cartao,
  },
  itemNome: { fontSize: 15, fontWeight: '600', color: neblina.texto },
  voltar: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: neblina.borda,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  foto: { width: '100%', height: 160, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.08)' },
  codigo: { backgroundColor: neblina.cartao, borderWidth: 2, borderColor: neblina.laranja, borderRadius: 16, padding: 14, alignItems: 'center', gap: 4 },
  codigoRotulo: { fontSize: 13, fontWeight: '700', color: neblina.laranjaClaro, textTransform: 'uppercase', letterSpacing: 0.5 },
  codigoNumero: { fontSize: 40, fontWeight: '800', color: neblina.texto, letterSpacing: 6 },
  codigoTexto: { fontSize: 13, lineHeight: 18, color: neblina.suave, textAlign: 'center' },
  bonus: { backgroundColor: 'rgba(234,88,12,0.18)', borderRadius: 14, padding: 12, borderWidth: 1, borderColor: 'rgba(253,186,116,0.5)', gap: 2 },
  bonusTitulo: { fontSize: 16, fontWeight: '800', color: neblina.laranjaClaro },
  bonusTexto: { fontSize: 14, fontWeight: '700', color: neblina.laranjaClaro },
  bonusChip: {
    fontSize: 12,
    fontWeight: '800',
    color: neblina.laranjaClaro,
    backgroundColor: 'rgba(234,88,12,0.22)',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
    overflow: 'hidden',
  },
  zona: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: 'rgba(234,88,12,0.16)',
    borderWidth: 2,
    borderColor: 'rgba(234,88,12,0.45)',
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  zonaSeleccionada: { backgroundColor: 'rgba(234,88,12,0.3)', borderColor: cores.laranja },
  zonaAviso: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    backgroundColor: 'rgba(234,88,12,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(253,186,116,0.35)',
    borderRadius: 12,
    padding: 12,
  },
  cartao: { borderWidth: 1, borderColor: neblina.borda, backgroundColor: neblina.cartao, borderRadius: 14, padding: 14, gap: 8 },
  tamanho: { flex: 1, borderWidth: 1, borderColor: neblina.borda, backgroundColor: neblina.cartao, borderRadius: 12, padding: 12, gap: 4 },
  contador: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: neblina.borda,
    backgroundColor: neblina.cartao,
  },
  contadorBotao: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  contadorValor: { minWidth: 28, textAlign: 'center', fontSize: 20, fontWeight: '800', color: neblina.texto },
});

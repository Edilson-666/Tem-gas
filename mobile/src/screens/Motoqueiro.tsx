import { useEffect, useRef, useState } from 'react';
import { BotaoPapel } from '../components/BotaoPapel';
import { Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../lib/supabase';
import { useSessao } from '../lib/sessao';
import { guardarCache, lerCache } from '../lib/cache';
import { useAoVoltarRede } from '../lib/rede';
import { useNotas, usePedidos, usePerfilBasico } from '../lib/dados';
import { LUANDA, useLocalizacao } from '../lib/localizacao';
import { calcularRota, type Rota } from '../lib/rota';
import { distanciaMetros, formatarDistancia, formatarDuracao } from '../lib/formatar';
import { COR_GAS, gas, type Mota, type Pedido } from '../lib/tipos';
import { Aviso, cores } from '../components/ui';
import { Mapa, type MapaRef } from '../components/Mapa';
import { AvisoVerificar } from '../components/Verificacao';
import {
  BotaoNeblina,
  CartaoNeblina,
  estilosNeblina,
  FundoNeblina,
  LinhaGas,
  neblina,
  NumeroNeblina,
  RotuloNeblina,
  FaixaEstado,
} from '../components/TemaNeblina';

export default function Motoqueiro() {
  const { sessao, perfil } = useSessao();
  const meuId = sessao?.user.id;
  const [mota, setMota] = useState<Mota | null>(null);
  const [recarga, setRecarga] = useState(0);
  useAoVoltarRede(() => setRecarga((n) => n + 1));
  const disponivel = !!mota?.disponivel;
  // Só pedimos a localização com frequência quando está disponível (poupa bateria)
  const { posicao, erro: erroLocalizacao } = useLocalizacao(disponivel ? 10000 : 60000);
  const pedidos = usePedidos('mota_id', meuId);
  const mapa = useRef<MapaRef>(null);
  const insets = useSafeAreaInsets();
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
      .then(async ({ data, error }) => {
        if (error) {
          // Sem Internet: usa a última cópia; relê quando a rede voltar
          const copia = await lerCache<Mota>(`minha-mota:${meuId}`);
          if (copia) setMota((m) => m ?? copia);
          return;
        }
        if (data) setMota(data as Mota);
        else {
          const { data: nova } = await supabase.from('motas').insert({ id: meuId }).select().single();
          if (nova) setMota(nova as Mota);
        }
      });
  }, [meuId, recarga]);

  useEffect(() => {
    if (mota && meuId) guardarCache(`minha-mota:${meuId}`, mota);
  }, [mota, meuId]);

  async function actualizar(campos: Partial<Mota>) {
    if (!meuId) return;
    setMota((m) => (m ? { ...m, ...campos } : m));
    const { data } = await supabase.from('motas').update(campos).eq('id', meuId).select().single();
    if (data) setMota(data as Mota);
  }

  // Enviar a posição enquanto disponível (e de 2 em 2 minutos, mesmo parado, para não sumir do mapa)
  const ultimaPosicao = useRef(posicao);
  ultimaPosicao.current = posicao;
  const [ultimoEnvio, setUltimoEnvio] = useState<{ em: number; erro: string | null } | null>(null);
  useEffect(() => {
    if (!disponivel || !posicao || !meuId) return;
    supabase
      .from('motas')
      .update({ lat: posicao.latitude, lng: posicao.longitude })
      .eq('id', meuId)
      .then(({ error }) => setUltimoEnvio({ em: Date.now(), erro: error?.message ?? null }));
  }, [disponivel, posicao, meuId]);
  // Relógio para o texto "posição enviada há X s"
  const [, setTique] = useState(0);
  useEffect(() => {
    if (!disponivel) return;
    const t = setInterval(() => setTique((n) => n + 1), 5000);
    return () => clearInterval(t);
  }, [disponivel]);
  useEffect(() => {
    if (!disponivel || !meuId) return;
    const t = setInterval(() => {
      const p = ultimaPosicao.current;
      if (p)
        supabase
          .from('motas')
          .update({ lat: p.latitude, lng: p.longitude })
          .eq('id', meuId)
          .then(({ error }) => setUltimoEnvio({ em: Date.now(), erro: error?.message ?? null }));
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
      mapa.current?.enquadrar(r.pontos);
    });
    return () => {
      cancelado = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveRota]);

  async function mudarEstado(p: Pedido, estado: 'aceite' | 'recusado') {
    await supabase.from('pedidos').update({ estado }).eq('id', p.id);
  }

  // Entrega: só com o código que o cliente diz (ou o cliente confirma "Recebi o gás" na app)
  const [codigo, setCodigo] = useState('');
  const [aConfirmar, setAConfirmar] = useState(false);
  const [erroCodigo, setErroCodigo] = useState<string | null>(null);
  async function confirmarEntrega(p: Pedido) {
    setErroCodigo(null);
    setAConfirmar(true);
    const { data, error } = await supabase.rpc('confirmar_entrega', { p_pedido: p.id, p_codigo: codigo.trim() });
    setAConfirmar(false);
    if (error) setErroCodigo(`Não foi possível confirmar: ${error.message}`);
    else if (data === 'errado') setErroCodigo('Código errado. Pede ao cliente para ver o código na app dele.');
    else if (data === 'bloqueado')
      setErroCodigo('Demasiadas tentativas erradas. O cliente tem de tocar em "Recebi o gás" na app dele.');
    else setCodigo('');
  }

  // Quando um pedido termina (por mim ou pelo cliente), o stock desce: recarregar a mota
  const idAceite = aceite?.id;
  useEffect(() => {
    if (idAceite || !meuId) return;
    supabase
      .from('motas')
      .select('*')
      .eq('id', meuId)
      .single()
      .then(({ data }) => data && setMota(data as Mota));
  }, [idAceite, meuId]);

  const distancia = posicao && posCliente ? distanciaMetros(posicao, posCliente) : null;

  const [rolar, setRolar] = useState(true);
  const notas = useNotas();
  const nota = mota ? notas.get(mota.id) : undefined;
  const entregasHoje = useEntregasHoje(meuId, pedidos.filter((p) => p.estado === 'entregue').length);
  const visivel = estadoNoMapa({ posicao: !!posicao, erroLocalizacao, envio: ultimoEnvio, oculta: !!mota?.oculta });

  return (
    <View style={{ flex: 1, backgroundColor: neblina.fundo }}>
      <StatusBar style="light" />
      <FundoNeblina />
      <ScrollView
        scrollEnabled={rolar}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[s.conteudo, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 }]}
      >
        {/* Topo */}
        <View style={s.topo}>
          <Image source={require('../../assets/icon.png')} style={s.topoIcone} accessible={false} />
          <View style={{ flex: 1 }}>
            <Text style={s.ola} accessibilityRole="header" numberOfLines={1}>
              Olá, {perfil?.nome}
            </Text>
            <Text style={estilosNeblina.suave}>Mota de gás · {mota?.verificada ? '✓ Verificado' : 'Por verificar'}</Text>
          </View>
          <BotaoPapel compacto />
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel="Disponível"
            accessibilityState={{ checked: disponivel }}
            onPress={() => actualizar({ disponivel: !disponivel })}
            style={[s.interruptor, disponivel ? s.interruptorOn : s.interruptorOff]}
          >
            <View style={[s.ponto, { backgroundColor: disponivel ? neblina.verdeClaro : neblina.suave }]} />
            <Text style={{ fontWeight: '700', color: disponivel ? neblina.verdeClaro : neblina.texto }}>
              {disponivel ? 'Disponível' : 'Offline'}
            </Text>
          </Pressable>
        </View>

        {!perfil?.verificado && <AvisoVerificar para="mota" />}

        {/* Estado: disponível / offline */}
        <View style={[s.estado, { backgroundColor: disponivel ? (visivel.ok ? 'rgba(21,128,61,0.92)' : 'rgba(180,83,9,0.92)') : 'rgba(30,35,46,0.92)' }]}>
          <View style={s.estadoCirculo} />
          <Text style={s.estadoPequeno}>{disponivel ? 'Os clientes vêem-te no mapa?' : 'Os clientes não te vêem'}</Text>
          <Text style={s.estadoGrande}>{disponivel ? (visivel.ok ? 'DISPONÍVEL' : 'QUASE') : 'OFFLINE'}</Text>
          {disponivel ? (
            <Text style={s.estadoPequeno}>{visivel.texto}</Text>
          ) : (
            <>
              <Text style={s.estadoPequeno}>Fica disponível para apareceres no mapa e receberes pedidos.</Text>
              <BotaoNeblina titulo="Ficar disponível" variante="verde" onPress={() => actualizar({ disponivel: true })} estilo={{ marginTop: 10 }} />
            </>
          )}
        </View>
        {erroLocalizacao && !disponivel && <Aviso tipo="erro">{erroLocalizacao}</Aviso>}

        {/* Mapa */}
        {/* Enquanto o dedo está no mapa, a página não rola (para poder mexer no mapa) */}
        <View
          style={s.mapa}
          onTouchStart={() => setRolar(false)}
          onTouchEnd={() => setRolar(true)}
          onTouchCancel={() => setRolar(true)}
        >
          <Mapa
            ref={mapa}
            centro={posicao ?? LUANDA}
            rota={rota?.pontos}
            marcadores={
              posCliente
                ? [{ id: 'cliente', pos: posCliente, conteudo: <View style={s.cliente} accessibilityLabel={cliente?.nome ?? 'Cliente'} /> }]
                : []
            }
          />
        </View>

        {disponivel && !actual && (
          <Text style={estilosNeblina.suave}>Quando alguém pedir gás, o pedido aparece aqui. Deixa a app aberta enquanto estás disponível.</Text>
        )}

        {actual?.estado === 'pendente' && (
          <CartaoNeblina estilo={{ gap: 10, borderColor: neblina.laranjaClaro, borderWidth: 2 }}>
            <Text style={[s.etiqueta, { color: neblina.laranjaClaro }]}>NOVO PEDIDO</Text>
            <Text style={s.titulo}>
              {cliente?.nome ?? 'Cliente'} quer {actual.quantidade} botija de {gas(actual.tamanho)}
            </Text>
            {distancia != null && <Text style={estilosNeblina.suave}>A {formatarDistancia(distancia)} de ti</Text>}
            {actual.referencia && <Text style={estilosNeblina.suave}>Referência: {actual.referencia}</Text>}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <BotaoNeblina titulo="Recusar" variante="perigo" estilo={{ flex: 1 }} onPress={() => mudarEstado(actual, 'recusado')} />
              <BotaoNeblina titulo="Aceitar" variante="verde" estilo={{ flex: 1 }} onPress={() => mudarEstado(actual, 'aceite')} />
            </View>
          </CartaoNeblina>
        )}

        {actual?.estado === 'aceite' && (
          <CartaoNeblina estilo={{ gap: 10, borderColor: neblina.azulClaro, borderWidth: 2 }}>
            <Text style={[s.etiqueta, { color: neblina.azulClaro }]}>PEDIDO ACEITE</Text>
            <Text style={s.titulo}>A caminho de {cliente?.nome ?? 'cliente'}</Text>
            <Text style={estilosNeblina.suave}>
              {rota
                ? `Segue a linha azul · ${formatarDistancia(rota.metros)} · ~${formatarDuracao(rota.segundos)}`
                : 'A calcular o caminho…'}
            </Text>
            {cliente?.telefone && (
              <BotaoNeblina titulo="Ligar ao cliente" variante="contorno" onPress={() => Linking.openURL(`tel:${cliente.telefone}`)} />
            )}
            <Text style={[estilosNeblina.texto, { fontWeight: '700' }]}>Código de entrega do cliente</Text>
            <TextInput
              value={codigo}
              onChangeText={setCodigo}
              placeholder="4 números"
              placeholderTextColor="#7D8590"
              keyboardType="number-pad"
              maxLength={4}
              accessibilityLabel="Código de entrega do cliente"
              style={s.campoCodigo}
            />
            <Text style={estilosNeblina.suave}>Entrega a botija, recebe o pagamento e pede ao cliente o código que aparece na app dele.</Text>
            {erroCodigo && <Aviso tipo="erro">{erroCodigo}</Aviso>}
            <BotaoNeblina
              titulo="Confirmar entrega"
              variante="verde"
              onPress={() => confirmarEntrega(actual)}
              carregando={aConfirmar}
              desactivado={codigo.trim().length !== 4}
            />
          </CartaoNeblina>
        )}

        {mota && (
          <>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <NumeroNeblina
                valor={nota && nota.total > 0 ? `${nota.media.toFixed(1).replace('.', ',')} ★` : '–'}
                texto={nota && nota.total > 0 ? `${nota.total} avaliações` : 'sem avaliações'}
              />
              <NumeroNeblina valor={entregasHoje == null ? '–' : String(entregasHoje)} texto="entregas hoje" />
              <NumeroNeblina valor={String(mota.stock_12kg + mota.stock_6kg)} texto="botijas na mota" />
            </View>

            <RotuloNeblina>Botijas na mota e preços</RotuloNeblina>
            <CartaoNeblina estilo={{ paddingVertical: 6 }}>
              <LinhaGas
                primeira
                nome="Gás laranja"
                cor={COR_GAS['12kg']}
                stock={mota.stock_12kg}
                preco={mota.preco_12kg}
                onStock={(n) => actualizar({ stock_12kg: n })}
                onPreco={(v) => actualizar({ preco_12kg: v })}
              />
              <LinhaGas
                nome="Gás azul"
                cor={COR_GAS['6kg']}
                stock={mota.stock_6kg}
                preco={mota.preco_6kg}
                onStock={(n) => actualizar({ stock_6kg: n })}
                onPreco={(v) => actualizar({ preco_6kg: v })}
              />
            </CartaoNeblina>
            {disponivel && (
              <BotaoNeblina titulo="Ficar offline" variante="contorno" onPress={() => actualizar({ disponivel: false })} />
            )}
          </>
        )}
      </ScrollView>
      <FaixaEstado />
    </View>
  );
}

/** Entregas que fiz hoje. `chave` força nova contagem. */
function useEntregasHoje(meuId: string | undefined, chave: number) {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    if (!meuId) return;
    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    let cancelado = false;
    supabase
      .from('pedidos')
      .select('id', { count: 'exact', head: true })
      .eq('mota_id', meuId)
      .eq('estado', 'entregue')
      .gte('actualizado_em', hoje.toISOString())
      .then(({ count, error }) => !cancelado && !error && setN(count ?? 0));
    return () => {
      cancelado = true;
    };
  }, [meuId, chave]);
  return n;
}

/** Diz ao motoqueiro se está mesmo visível no mapa, e porquê se não estiver. */
function estadoNoMapa(props: {
  posicao: boolean;
  erroLocalizacao: string | null;
  envio: { em: number; erro: string | null } | null;
  oculta: boolean;
}): { ok: boolean; texto: string } {
  if (props.oculta) return { ok: false, texto: 'A tua mota foi escondida do mapa depois de várias denúncias. Fala com a equipa Tem Gás.' };
  if (props.erroLocalizacao || !props.posicao)
    return {
      ok: false,
      texto: `Ainda não estás no mapa: falta a tua localização. ${props.erroLocalizacao ?? 'Liga a localização (GPS) e dá licença à app.'}`,
    };
  if (!props.envio) return { ok: false, texto: 'A enviar a tua posição…' };
  if (props.envio.erro) return { ok: false, texto: `Não foi possível enviar a posição: ${props.envio.erro}` };
  const seg = Math.round((Date.now() - props.envio.em) / 1000);
  return { ok: true, texto: `Estás visível no mapa · posição enviada há ${seg < 60 ? `${seg} s` : `${Math.round(seg / 60)} min`}` };
}

const s = StyleSheet.create({
  conteudo: { paddingHorizontal: 16, gap: 12 },
  topo: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  topoIcone: { width: 48, height: 48, borderRadius: 14 },
  ola: { color: '#FFFFFF', fontSize: 21, fontWeight: '800' },
  interruptor: { minHeight: 44, borderRadius: 22, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1 },
  interruptorOn: { backgroundColor: 'rgba(34,197,94,0.18)', borderColor: 'rgba(134,239,172,0.6)' },
  interruptorOff: { backgroundColor: 'rgba(255,255,255,0.08)', borderColor: neblina.borda },
  ponto: { width: 10, height: 10, borderRadius: 5 },
  estado: { borderRadius: 24, padding: 18, gap: 2, overflow: 'hidden' },
  estadoCirculo: { position: 'absolute', right: -50, top: -50, width: 180, height: 180, borderRadius: 90, backgroundColor: 'rgba(255,255,255,0.12)' },
  estadoPequeno: { fontSize: 14, lineHeight: 20, color: 'rgba(255,255,255,0.92)' },
  estadoGrande: { fontSize: 32, fontWeight: '800', color: '#FFFFFF', letterSpacing: 1 },
  mapa: { height: 260, borderRadius: 20, overflow: 'hidden', borderWidth: 1, borderColor: neblina.borda },
  titulo: { fontSize: 19, fontWeight: '700', color: neblina.texto },
  etiqueta: { fontSize: 12, fontWeight: '700', letterSpacing: 1 },
  cliente: { width: 22, height: 22, borderRadius: 11, backgroundColor: cores.azul, borderWidth: 4, borderColor: '#FFFFFF' },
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
});

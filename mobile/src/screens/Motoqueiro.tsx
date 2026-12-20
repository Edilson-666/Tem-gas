import { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../lib/supabase';
import { useSessao } from '../lib/sessao';
import { guardarCache, lerCache } from '../lib/cache';
import { useAoVoltarRede } from '../lib/rede';
import { usePedidos, usePerfilBasico } from '../lib/dados';
import { LUANDA, useLocalizacao } from '../lib/localizacao';
import { calcularRota, type Rota } from '../lib/rota';
import { distanciaMetros, formatarDistancia, formatarDuracao } from '../lib/formatar';
import { gas, type Mota, type Pedido } from '../lib/tipos';
import { Aviso, Botao, Campo, Contador, cores } from '../components/ui';
import { CampoPreco } from '../components/CampoPreco';
import { Mapa, type MapaRef } from '../components/Mapa';
import { AMinhaReputacao } from '../components/Estrelas';
import { AvisoVerificar } from '../components/Verificacao';
import { Cabecalho, Fundo } from '../components/Tema';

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

  return (
    <View style={{ flex: 1, backgroundColor: cores.fundo }}>
      <Fundo />
      {/* Cabeçalho */}
      <Cabecalho estilo={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, paddingBottom: 14 }}>
        <View style={s.linha}>
          <View>
            <Text style={s.ola}>Olá, {perfil?.nome}</Text>
            <Text style={{ color: '#FFE7D6', fontSize: 13 }}>Mota de gás</Text>
          </View>
          <View style={[s.linha, { gap: 14 }]}>
            <Pressable
              accessibilityRole="switch"
              accessibilityState={{ checked: disponivel }}
              onPress={() => actualizar({ disponivel: !disponivel })}
              style={[s.interruptor, { backgroundColor: disponivel ? cores.verdeClaro : 'rgba(255,255,255,0.22)' }]}
            >
              <View style={[s.ponto, { backgroundColor: disponivel ? cores.verde : '#FFFFFF' }]} />
              <Text style={{ fontWeight: '700', color: disponivel ? cores.verdeTexto : '#FFFFFF' }}>
                {disponivel ? 'Disponível' : 'Offline'}
              </Text>
            </Pressable>
          </View>
        </View>
      </Cabecalho>

      {!perfil?.verificado && (
        <View style={{ paddingHorizontal: 12, paddingTop: 12 }}>
          <AvisoVerificar para="mota" />
        </View>
      )}

      {/* Mapa */}
      <View style={{ height: 280 }}>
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

      {/* Painel */}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: insets.bottom + 24 }}>
        {erroLocalizacao && <Aviso tipo="erro">{erroLocalizacao}</Aviso>}

        {!disponivel && (
          <>
            <Text style={s.titulo}>Estás offline</Text>
            <Text style={s.cinza}>Os clientes não te vêem no mapa. Fica disponível para apareceres e receberes pedidos.</Text>
            <Botao titulo="Ficar disponível" variante="verde" onPress={() => actualizar({ disponivel: true })} />
          </>
        )}

        {disponivel && (
          <EstadoNoMapa posicao={!!posicao} erroLocalizacao={erroLocalizacao} envio={ultimoEnvio} oculta={!!mota?.oculta} />
        )}
        {disponivel && !actual && (
          <Text style={s.cinza}>Quando alguém pedir gás, o pedido aparece aqui. Deixa a app aberta enquanto estás disponível.</Text>
        )}

        {actual?.estado === 'pendente' && (
          <View style={s.cartao}>
            <Text style={s.etiquetaNovo}>NOVO PEDIDO</Text>
            <Text style={s.titulo}>
              {cliente?.nome ?? 'Cliente'} quer {actual.quantidade} botija de {gas(actual.tamanho)}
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
            </View>
            <Campo
              rotulo="Código de entrega do cliente"
              placeholder="4 números"
              keyboardType="number-pad"
              maxLength={4}
              value={codigo}
              onChangeText={setCodigo}
            />
            <Text style={s.cinza}>Entrega a botija, recebe o pagamento e pede ao cliente o código que aparece na app dele.</Text>
            {erroCodigo && <Aviso tipo="erro">{erroCodigo}</Aviso>}
            <Botao
              titulo="Confirmar entrega"
              variante="verde"
              onPress={() => confirmarEntrega(actual)}
              carregando={aConfirmar}
              desactivado={codigo.trim().length !== 4}
            />
          </View>
        )}

        {/* Stock e preços */}
        {mota && <AMinhaReputacao alvoId={mota.id} verificada={mota.verificada} quem="mota" />}

        {mota && (
          <>
            <Text style={[s.titulo, { fontSize: 16 }]}>Botijas na mota</Text>
            <Contador rotulo="Gás laranja" valor={mota.stock_12kg} onChange={(n) => actualizar({ stock_12kg: n })} />
            <Contador rotulo="Gás azul" valor={mota.stock_6kg} onChange={(n) => actualizar({ stock_6kg: n })} />
            <View style={[s.linha, { gap: 10, alignItems: 'flex-start' }]}>
              <View style={{ flex: 1 }}>
                <CampoPreco rotulo="Preço gás laranja (Kz)" valor={mota.preco_12kg} onGuardar={(v) => actualizar({ preco_12kg: v })} />
              </View>
              <View style={{ flex: 1 }}>
                <CampoPreco rotulo="Preço gás azul (Kz)" valor={mota.preco_6kg} onGuardar={(v) => actualizar({ preco_6kg: v })} />
              </View>
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

/** Diz ao motoqueiro se está mesmo visível no mapa, e porquê se não estiver. */
function EstadoNoMapa(props: {
  posicao: boolean;
  erroLocalizacao: string | null;
  envio: { em: number; erro: string | null } | null;
  oculta: boolean;
}) {
  if (props.oculta)
    return <Aviso tipo="erro">A tua mota foi escondida do mapa depois de várias denúncias. Fala com a equipa Tem Gás.</Aviso>;
  if (props.erroLocalizacao || !props.posicao)
    return (
      <Aviso tipo="erro">
        Não estás no mapa: o telemóvel ainda não deu a tua localização.{' '}
        {props.erroLocalizacao ?? 'Liga a localização (GPS) e dá licença à app.'}
      </Aviso>
    );
  if (!props.envio) return <Aviso tipo="espera">A enviar a tua posição…</Aviso>;
  if (props.envio.erro) return <Aviso tipo="erro">Não foi possível enviar a posição: {props.envio.erro}</Aviso>;
  const seg = Math.round((Date.now() - props.envio.em) / 1000);
  return (
    <Aviso tipo="sucesso">
      Estás visível no mapa · posição enviada há {seg < 60 ? `${seg} s` : `${Math.round(seg / 60)} min`}
    </Aviso>
  );
}

const s = StyleSheet.create({
  linha: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  ola: { color: '#FFFFFF', fontSize: 22, fontWeight: '800' },
  interruptor: { minHeight: 44, borderRadius: 22, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 },
  ponto: { width: 10, height: 10, borderRadius: 5 },
  titulo: { fontSize: 20, fontWeight: '700', color: cores.tinta },
  cinza: { fontSize: 14, lineHeight: 20, color: cores.cinza },
  cartao: { backgroundColor: '#FFFFFF', borderRadius: 16, padding: 16, gap: 10, borderWidth: 1, borderColor: cores.linha },
  cliente: { width: 22, height: 22, borderRadius: 11, backgroundColor: cores.azul, borderWidth: 4, borderColor: '#FFFFFF' },
  etiquetaNovo: { fontSize: 12, fontWeight: '700', letterSpacing: 1, color: cores.laranja },
});

import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { useSessao } from '../lib/sessao';
import { formatarPreco } from '../lib/formatar';
import { gas, type Loja, type Papel, type Pedido, type Reserva } from '../lib/tipos';
import { cores } from '../components/ui';
import { FundoNeblina, neblina, RotuloNeblina, TopoNeblina, FaixaEstado } from '../components/TemaNeblina';
import { ClientesTemGas } from './Vendedor';

type Icone = keyof typeof MaterialCommunityIcons.glyphMap;
type Tom = 'verde' | 'laranja' | 'vermelho' | 'cinza';

const hora = (iso: string) => new Date(iso).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
const dia = (iso: string) => {
  const d = new Date(iso);
  const hoje = new Date();
  const ontem = new Date(Date.now() - 86400000);
  if (d.toDateString() === hoje.toDateString()) return `Hoje, ${hora(iso)}`;
  if (d.toDateString() === ontem.toDateString()) return `Ontem, ${hora(iso)}`;
  return d.toLocaleDateString('pt-PT', { day: '2-digit', month: 'short' }) + `, ${hora(iso)}`;
};

/** Texto e cor do estado de uma reserva. */
function estadoReserva(r: Reserva): { texto: string; tom: Tom } {
  const agora = Date.now();
  const expira = new Date(r.expira_em).getTime();
  switch (r.estado) {
    case 'aguarda':
      return expira > agora ? { texto: 'À espera da loja', tom: 'laranja' } : { texto: 'Sem resposta', tom: 'cinza' };
    case 'pendente':
      if (expira > agora) return { texto: `Guardada até ${hora(r.expira_em)}`, tom: 'laranja' };
      return expira + 2 * 3600000 > agora ? { texto: 'À espera do código', tom: 'laranja' } : { texto: 'Não levantada', tom: 'vermelho' };
    case 'levantada':
      return { texto: 'Levantada', tom: 'verde' };
    case 'recusada':
      return { texto: 'Negada pela loja', tom: 'cinza' };
    case 'cancelada':
      return { texto: 'Cancelada pelo cliente', tom: 'cinza' };
    case 'cancelada_loja':
      return { texto: 'Cancelada pela loja', tom: 'vermelho' };
  }
}

function estadoPedido(p: Pedido): { texto: string; tom: Tom } {
  switch (p.estado) {
    case 'pendente':
      return { texto: 'À espera do motoqueiro', tom: 'laranja' };
    case 'aceite':
      return { texto: 'A caminho', tom: 'laranja' };
    case 'entregue':
      return { texto: 'Entregue', tom: 'verde' };
    case 'recusado':
      return { texto: 'Recusado', tom: 'cinza' };
    case 'cancelado':
      return { texto: 'Cancelado', tom: 'cinza' };
  }
}

/** Nomes (de lojas ou pessoas) por id, numa só consulta. */
async function nomes(tabela: 'lojas' | 'perfis', ids: string[]): Promise<Map<string, string>> {
  const unicos = [...new Set(ids)];
  if (unicos.length === 0) return new Map();
  const { data } = await supabase.from(tabela).select('id, nome').in('id', unicos);
  return new Map((data ?? []).map((x) => [x.id as string, x.nome as string]));
}

interface Linha {
  id: string;
  icone: Icone;
  titulo: string;
  detalhe: string;
  quando: string;
  estado: { texto: string; tom: Tom };
}

/**
 * Separador "Reservas" (ou "Pedidos" para o motoqueiro): histórico dos últimos 90 dias.
 * A loja vê aqui também os pedidos para confirmar e o campo do código.
 * `visivel`: recarrega sempre que o separador é aberto.
 */
export default function Reservas({ visivel }: { visivel: boolean }) {
  const { sessao, perfil } = useSessao();
  const id = sessao?.user.id;
  const papel: Papel = perfil?.papel ?? 'comprador';
  const [loja, setLoja] = useState<Loja | null>(null);
  const [reservas, setReservas] = useState<Linha[] | null>(null);
  const [pedidos, setPedidos] = useState<Linha[] | null>(null);
  const [aCarregar, setACarregar] = useState(false);
  const insets = useSafeAreaInsets();

  const carregar = useCallback(async () => {
    if (!id) return;
    setACarregar(true);
    const desde = new Date(Date.now() - 90 * 86400000).toISOString();

    if (papel === 'comprador') {
      const [{ data: rs }, { data: ps }] = await Promise.all([
        supabase.from('reservas').select('*').eq('comprador_id', id).gte('criado_em', desde).order('criado_em', { ascending: false }).limit(50),
        supabase.from('pedidos').select('*').eq('comprador_id', id).gte('criado_em', desde).order('criado_em', { ascending: false }).limit(30),
      ]);
      const r = (rs ?? []) as Reserva[];
      const p = (ps ?? []) as Pedido[];
      const [nomesLojas, nomesMotas] = await Promise.all([nomes('lojas', r.map((x) => x.loja_id)), nomes('perfis', p.map((x) => x.mota_id))]);
      setReservas(
        r.map((x) => ({
          id: x.id,
          icone: 'storefront-outline',
          titulo: nomesLojas.get(x.loja_id) ?? 'Loja',
          detalhe: `${x.quantidade}× botija de ${gas(x.tamanho)}${x.estado === 'levantada' && x.desconto_kz > 0 ? ` · poupaste ${formatarPreco(x.desconto_kz * x.quantidade)}` : ''}`,
          quando: dia(x.criado_em),
          estado: estadoReserva(x),
        })),
      );
      setPedidos(
        p.map((x) => ({
          id: x.id,
          icone: 'rickshaw',
          titulo: nomesMotas.get(x.mota_id) ?? 'Motoqueiro',
          detalhe: `${x.quantidade}× botija de ${gas(x.tamanho)}`,
          quando: dia(x.criado_em),
          estado: estadoPedido(x),
        })),
      );
    } else if (papel === 'vendedor') {
      const { data: l } = await supabase.from('lojas').select('*').eq('dono_id', id).maybeSingle();
      setLoja((l as Loja | null) ?? null);
      if (l) {
        const { data: rs } = await supabase
          .from('reservas')
          .select('*')
          .eq('loja_id', l.id)
          .gte('criado_em', desde)
          .order('criado_em', { ascending: false })
          .limit(50);
        const r = (rs ?? []) as Reserva[];
        const clientes = await nomes('perfis', r.map((x) => x.comprador_id));
        setReservas(
          r.map((x) => ({
            id: x.id,
            icone: 'account-outline',
            titulo: clientes.get(x.comprador_id) ?? 'Cliente',
            detalhe: `${x.quantidade}× botija de ${gas(x.tamanho)}`,
            quando: dia(x.criado_em),
            estado: estadoReserva(x),
          })),
        );
      } else setReservas([]);
    } else {
      const { data: ps } = await supabase
        .from('pedidos')
        .select('*')
        .eq('mota_id', id)
        .gte('criado_em', desde)
        .order('criado_em', { ascending: false })
        .limit(50);
      const p = (ps ?? []) as Pedido[];
      const clientes = await nomes('perfis', p.map((x) => x.comprador_id));
      setPedidos(
        p.map((x) => ({
          id: x.id,
          icone: 'account-outline',
          titulo: clientes.get(x.comprador_id) ?? 'Cliente',
          detalhe: `${x.quantidade}× botija de ${gas(x.tamanho)}${x.referencia ? ` · ${x.referencia}` : ''}`,
          quando: dia(x.criado_em),
          estado: estadoPedido(x),
        })),
      );
    }
    setACarregar(false);
  }, [id, papel]);

  useEffect(() => {
    if (visivel) carregar();
  }, [visivel, carregar]);

  const titulo = papel === 'comprador' ? 'As minhas reservas' : papel === 'vendedor' ? 'Reservas da loja' : 'Os meus pedidos';
  const subtitulo =
    papel === 'comprador'
      ? 'Lojas e motas, últimos 90 dias'
      : papel === 'vendedor'
        ? 'Confirma pedidos e códigos aqui'
        : 'Entregas dos últimos 90 dias';

  return (
    <View style={{ flex: 1, backgroundColor: neblina.fundo }}>
      <StatusBar style="light" />
      <FundoNeblina />
      <ScrollView
        contentContainerStyle={[s.conteudo, { paddingTop: insets.top + 16 }]}
        refreshControl={<RefreshControl refreshing={aCarregar} onRefresh={carregar} colors={[cores.laranja]} progressBackgroundColor="#1E232E" />}
      >
        <TopoNeblina titulo={titulo} subtitulo={subtitulo} />
        {papel === 'vendedor' && loja && <ClientesTemGas loja={loja} />}

        {papel !== 'motoqueiro' && (
          <Lista
            titulo={papel === 'vendedor' ? 'Histórico' : 'Reservas "Vou buscar"'}
            linhas={reservas}
            vazio={papel === 'vendedor' ? 'Ainda ninguém reservou na tua loja.' : 'Ainda não fizeste reservas. Toca numa loja no mapa e em "Vou buscar".'}
          />
        )}
        {papel !== 'vendedor' && (
          <Lista
            titulo={papel === 'comprador' ? 'Pedidos às motas' : 'Pedidos recebidos'}
            linhas={pedidos}
            vazio={papel === 'comprador' ? 'Ainda não pediste gás a uma mota.' : 'Ainda não recebeste pedidos. Fica "Disponível" para apareceres no mapa.'}
          />
        )}
      </ScrollView>
      <FaixaEstado />
    </View>
  );
}

const TONS: Record<Tom, { fundo: string; texto: string }> = {
  verde: { fundo: 'rgba(34,197,94,0.18)', texto: neblina.verdeClaro },
  laranja: { fundo: 'rgba(249,115,22,0.18)', texto: neblina.laranjaClaro },
  vermelho: { fundo: 'rgba(239,68,68,0.18)', texto: neblina.vermelhoClaro },
  cinza: { fundo: 'rgba(255,255,255,0.08)', texto: neblina.suave },
};

function Lista({ titulo, linhas, vazio }: { titulo: string; linhas: Linha[] | null; vazio: string }) {
  return (
    <View style={{ gap: 8 }}>
      <RotuloNeblina>{titulo}</RotuloNeblina>
      <View style={s.cartao}>
        {linhas === null ? (
          <Text style={[s.cinza, { padding: 14 }]}>A carregar…</Text>
        ) : linhas.length === 0 ? (
          <Text style={[s.cinza, { padding: 14 }]}>{vazio}</Text>
        ) : (
          linhas.map((l, i) => (
            <View key={l.id} style={[s.linha, i > 0 && s.separador]}>
              <View style={s.icone}>
                <MaterialCommunityIcons name={l.icone} size={20} color={neblina.laranjaClaro} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={s.titulo} numberOfLines={1}>
                  {l.titulo}
                </Text>
                <Text style={s.cinza} numberOfLines={2}>
                  {l.detalhe}
                </Text>
                <Text style={s.quando}>{l.quando}</Text>
              </View>
              <View style={[s.estado, { backgroundColor: TONS[l.estado.tom].fundo }]}>
                <Text style={[s.estadoTexto, { color: TONS[l.estado.tom].texto }]}>{l.estado.texto}</Text>
              </View>
            </View>
          ))
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  conteudo: { paddingHorizontal: 16, gap: 14, paddingBottom: 32 },
  cartao: { backgroundColor: neblina.cartao, borderRadius: 20, overflow: 'hidden', borderWidth: 1, borderColor: neblina.borda },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  separador: { borderTopWidth: 1, borderColor: neblina.linha },
  icone: { width: 38, height: 38, borderRadius: 12, backgroundColor: 'rgba(249,115,22,0.16)', alignItems: 'center', justifyContent: 'center' },
  titulo: { fontSize: 15, fontWeight: '700', color: neblina.texto },
  cinza: { fontSize: 13, lineHeight: 18, color: neblina.suave },
  quando: { fontSize: 12, color: '#9AA3AD' },
  estado: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4, maxWidth: 120 },
  estadoTexto: { fontSize: 11, fontWeight: '700', textAlign: 'center' },
});

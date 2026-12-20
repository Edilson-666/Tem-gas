import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { supabase } from '../lib/supabase';
import { Aviso, cores } from './ui';
import { neblina } from './TemaNeblina';

/** Um dia do gráfico (vem de admin_graficos no servidor, dias em hora de Luanda). */
export interface DiaGrafico {
  dia: string; // AAAA-MM-DD
  contas: number;
  reservas: number;
  levantadas: number;
  pedidos: number;
  entregues: number;
}

type Medida = 'contas' | 'reservas' | 'pedidos';

const MEDIDAS: { id: Medida; titulo: string; uma: string; varias: string }[] = [
  { id: 'contas', titulo: 'Contas novas', uma: 'conta nova', varias: 'contas novas' },
  { id: 'reservas', titulo: 'Reservas', uma: 'reserva', varias: 'reservas' },
  { id: 'pedidos', titulo: 'Pedidos à mota', uma: 'pedido', varias: 'pedidos' },
];
const PERIODOS = [7, 14, 30];
const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const MESES_LONGOS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const ALTURA = 140;

const diaCurto = (d: string) => `${Number(d.slice(8, 10))} ${MESES[Number(d.slice(5, 7)) - 1]}`;
const diaLongo = (d: string) => `${Number(d.slice(8, 10))} de ${MESES_LONGOS[Number(d.slice(5, 7)) - 1]}`;

/** O "extra" de cada dia: quantas reservas foram levantadas / pedidos entregues. */
function extra(m: Medida, d: DiaGrafico): string | null {
  if (m === 'reservas') return `${d.levantadas} levantada${d.levantadas === 1 ? '' : 's'}`;
  if (m === 'pedidos') return `${d.entregues} entregue${d.entregues === 1 ? '' : 's'}`;
  return null;
}

/**
 * Gráfico de barras do painel Admin: uma medida de cada vez, por dia.
 * Tocar numa barra mostra o número desse dia; "Ver em tabela" mostra todos os números.
 */
export function GraficoAdmin({ chave }: { chave: number }) {
  const [medida, setMedida] = useState<Medida>('reservas');
  const [dias, setDias] = useState(14);
  const [dados, setDados] = useState<DiaGrafico[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [escolhido, setEscolhido] = useState<number | null>(null);
  const [tabela, setTabela] = useState(false);

  useEffect(() => {
    let cancelado = false;
    supabase.rpc('admin_graficos', { p_dias: dias }).then(({ data, error }) => {
      if (cancelado) return;
      if (error) return setErro(error.message);
      setErro(null);
      setDados((data as DiaGrafico[]) ?? []);
      setEscolhido(null);
    });
    return () => {
      cancelado = true;
    };
  }, [dias, chave]);

  const m = MEDIDAS.find((x) => x.id === medida)!;
  const nome = (n: number) => `${n} ${n === 1 ? m.uma : m.varias}`;

  let conteudo;
  if (erro) conteudo = <Aviso tipo="erro">{erro}</Aviso>;
  else if (!dados) conteudo = <ActivityIndicator style={{ height: ALTURA }} color={cores.laranja} />;
  else {
    const valores = dados.map((d) => d[medida]);
    const total = valores.reduce((a, b) => a + b, 0);
    const maximo = Math.max(...valores, 0);
    const escala = Math.max(maximo, 1);
    const i = escolhido ?? dados.length - 1;
    const sel = dados[i];
    const extraTotal =
      medida === 'reservas'
        ? ` · ${dados.reduce((a, d) => a + d.levantadas, 0)} levantadas`
        : medida === 'pedidos'
          ? ` · ${dados.reduce((a, d) => a + d.entregues, 0)} entregues`
          : '';
    const meio = Math.floor((dados.length - 1) / 2);

    conteudo = (
      <>
        <View>
          <Text style={s.total}>{total}</Text>
          <Text style={s.cinza}>
            {m.varias} nos últimos {dias} dias{extraTotal}
          </Text>
        </View>

        {/* Número do dia tocado (por defeito, hoje) */}
        <View style={s.dica} accessibilityLiveRegion="polite">
          <Text style={s.dicaDia}>{i === dados.length - 1 ? 'Hoje' : diaCurto(sel.dia)}</Text>
          <Text style={s.dicaValor}>
            {nome(sel[medida])}
            {extra(medida, sel) ? ` · ${extra(medida, sel)}` : ''}
          </Text>
        </View>

        <View>
          {/* Linha do máximo (discreta) */}
          <View style={s.grade}>
            <Text style={[s.eixo, s.eixoY]}>{maximo}</Text>
            <View style={s.gradeLinha} />
          </View>
          <View style={s.barras}>
            {dados.map((d, k) => {
              const v = d[medida];
              const activa = k === i;
              return (
                <Pressable
                  key={d.dia}
                  onPress={() => setEscolhido(k)}
                  style={s.coluna}
                  hitSlop={{ top: 8, bottom: 8 }}
                  accessibilityRole="button"
                  accessibilityLabel={`${diaLongo(d.dia)}: ${nome(v)}${extra(medida, d) ? `, ${extra(medida, d)}` : ''}`}
                  accessibilityState={{ selected: activa }}
                >
                  {v > 0 ? (
                    <View
                      style={[
                        s.barra,
                        { height: Math.max(4, (v / escala) * ALTURA) },
                        activa && { backgroundColor: neblina.laranjaClaro },
                      ]}
                    />
                  ) : (
                    <View style={[s.zero, activa && { backgroundColor: neblina.laranjaClaro }]} />
                  )}
                </Pressable>
              );
            })}
          </View>
          <View style={s.base} />
          <View style={s.datas}>
            <Text style={s.eixo}>{diaCurto(dados[0].dia)}</Text>
            <Text style={s.eixo}>{diaCurto(dados[meio].dia)}</Text>
            <Text style={s.eixo}>Hoje</Text>
          </View>
        </View>

        <Pressable onPress={() => setTabela((t) => !t)} accessibilityRole="button" style={s.botaoTabela}>
          <Text style={s.botaoTabelaTexto}>{tabela ? 'Esconder tabela' : 'Ver em tabela'}</Text>
        </Pressable>
        {tabela && (
          <View style={s.tabela}>
            {dados
              .slice()
              .reverse()
              .map((d) => (
                <View key={d.dia} style={s.tabelaLinha}>
                  <Text style={[s.tabelaTexto, { flex: 1 }]}>{diaCurto(d.dia)}</Text>
                  <Text style={[s.tabelaTexto, s.tabelaNumero]}>{d[medida]}</Text>
                  {extra(medida, d) && <Text style={[s.cinza, { minWidth: 96, textAlign: 'right' }]}>{extra(medida, d)}</Text>}
                </View>
              ))}
          </View>
        )}
      </>
    );
  }

  return (
    <View style={s.cartao}>
      <Text style={s.rotulo}>Por dia</Text>
      <View style={s.chips}>
        {MEDIDAS.map((x) => (
          <Chip key={x.id} texto={x.titulo} activo={medida === x.id} onPress={() => setMedida(x.id)} />
        ))}
      </View>
      <View style={s.chips}>
        {PERIODOS.map((p) => (
          <Chip key={p} texto={`${p} dias`} activo={dias === p} onPress={() => setDias(p)} pequeno />
        ))}
      </View>
      {conteudo}
    </View>
  );
}

function Chip(props: { texto: string; activo: boolean; onPress: () => void; pequeno?: boolean }) {
  return (
    <Pressable
      onPress={props.onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: props.activo }}
      style={[s.chip, props.pequeno && s.chipPequeno, props.activo && s.chipActivo]}
    >
      <Text style={[s.chipTexto, props.activo && { color: '#FFFFFF', fontWeight: '700' }]}>{props.texto}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  cartao: { backgroundColor: neblina.cartao, borderWidth: 1, borderColor: neblina.borda, borderRadius: 18, padding: 14, gap: 12 },
  rotulo: { fontSize: 14, fontWeight: '700', color: neblina.texto },
  cinza: { fontSize: 13, lineHeight: 18, color: neblina.suave },
  total: { fontSize: 30, fontWeight: '800', color: neblina.texto },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderWidth: 1, borderColor: 'rgba(253,186,116,0.45)', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7, minHeight: 34 },
  chipPequeno: { paddingHorizontal: 10, paddingVertical: 5, minHeight: 30 },
  chipActivo: { backgroundColor: cores.laranja, borderColor: cores.laranja },
  chipTexto: { fontSize: 13, color: neblina.texto },
  dica: { flexDirection: 'row', alignItems: 'baseline', gap: 8, backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 },
  dicaDia: { fontSize: 13, fontWeight: '700', color: neblina.suave },
  dicaValor: { fontSize: 14, fontWeight: '700', color: neblina.texto, flexShrink: 1 },
  grade: { position: 'absolute', left: 0, right: 0, top: -3, flexDirection: 'row', alignItems: 'center', gap: 6 },
  eixoY: { width: 16, textAlign: 'right' },
  gradeLinha: { flex: 1, height: 1, backgroundColor: neblina.linha },
  barras: { height: ALTURA, flexDirection: 'row', alignItems: 'flex-end', gap: 2, marginTop: 4, marginLeft: 22 },
  coluna: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  barra: { backgroundColor: '#F97316', borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  zero: { height: 2, backgroundColor: 'rgba(255,255,255,0.16)' },
  base: { height: 1, backgroundColor: 'rgba(255,255,255,0.25)', marginLeft: 22 },
  datas: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4, marginLeft: 22 },
  eixo: { fontSize: 11, color: neblina.suave },
  botaoTabela: { alignSelf: 'flex-start', paddingVertical: 6 },
  botaoTabelaTexto: { fontSize: 13, fontWeight: '700', color: neblina.laranjaClaro, textDecorationLine: 'underline' },
  tabela: { backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 },
  tabelaLinha: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 32, borderBottomWidth: 1, borderColor: neblina.linha },
  tabelaTexto: { fontSize: 13, color: neblina.texto },
  tabelaNumero: { fontWeight: '700', minWidth: 28, textAlign: 'right' },
});

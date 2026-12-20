import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { gas, type Papel } from '../lib/tipos';
import { useDocumento } from '../components/Verificacao';
import { PROVINCIAS } from '../lib/provincias';
import { Aviso, Botao, cores } from '../components/ui';
import { GraficoAdmin } from '../components/GraficoAdmin';
import { FundoNeblina, neblina } from '../components/TemaNeblina';

type Icone = keyof typeof MaterialCommunityIcons.glyphMap;
type Aba = 'resumo' | 'verificar' | 'pessoas' | 'denuncias' | 'reservas';

const ESCURO = '#16202A';
const ABAS: { id: Aba; titulo: string; icone: Icone }[] = [
  { id: 'resumo', titulo: 'Resumo', icone: 'view-dashboard-outline' },
  { id: 'verificar', titulo: 'Verificar', icone: 'shield-account-outline' },
  { id: 'pessoas', titulo: 'Pessoas', icone: 'account-group-outline' },
  { id: 'denuncias', titulo: 'Denúncias', icone: 'flag-outline' },
  { id: 'reservas', titulo: 'Reservas', icone: 'receipt-text-outline' },
];
const NOME_PAPEL: Record<Papel, string> = { comprador: 'Cliente', vendedor: 'Loja', motoqueiro: 'Motoqueiro' };
const ICONE_PAPEL: Record<Papel, Icone> = { comprador: 'account', vendedor: 'storefront', motoqueiro: 'rickshaw' };
const MOTIVOS_DENUNCIA: Record<string, string> = {
  golpe: 'Golpe',
  pagamento_adiantado: 'Pediu pagamento adiantado',
  sem_gas: 'Diz que tem gás mas não tem',
  preco_errado: 'Preço errado',
  local_falso: 'Local falso',
  mau_atendimento: 'Mau atendimento',
  outro: 'Outro',
};
const MOTIVOS_RECUSA = ['Foto pouco nítida', 'O BI não corresponde ao rosto', 'Falta o verso do BI', 'Documento inválido'];
const ESTADOS_RESERVA: Record<string, string> = {
  aguarda: 'À espera da loja',
  pendente: 'Aceite',
  levantada: 'Levantada',
  recusada: 'Recusada',
  cancelada: 'Cancelada (cliente)',
  cancelada_loja: 'Cancelada (loja)',
};

interface Resumo {
  pessoas: number;
  verificados: number;
  provincias: { provincia: string; total: number; compradores: number; vendedores: number }[];
  compradores: number;
  vendedores: number;
  motoqueiros: number;
  novos_hoje: number;
  lojas: number;
  lojas_verificadas: number;
  motas: number;
  motas_verificadas: number;
  motas_online: number;
  escondidas: number;
  verificacoes: number;
  reservas_hoje: number;
  levantadas_hoje: number;
  pedidos_hoje: number;
  entregues_hoje: number;
  denuncias_7d: number;
  clientes_bloqueados: number;
}

interface PedidoVerificacao {
  id: string;
  perfil_id: string;
  papel: Papel;
  nome_completo: string;
  numero_bi: string;
  provincia: string | null;
  cidade: string | null;
  foto_bi_frente: string;
  foto_bi_verso: string;
  foto_rosto: string;
  criado_em: string;
  nome: string;
  telefone: string | null;
  email: string | null;
  loja_nome: string | null;
}

interface Pessoa {
  id: string;
  nome: string;
  papel: Papel;
  admin: boolean;
  verificado: boolean;
  provincia: string | null;
  cidade: string | null;
  criado_em: string;
  telefone: string | null;
  email: string | null;
  loja_id: string | null;
  loja_nome: string | null;
  loja_verificada: boolean | null;
  loja_oculta: boolean | null;
  loja_denuncias: number;
  tem_mota: boolean;
  mota_verificada: boolean | null;
  mota_oculta: boolean | null;
  mota_denuncias: number;
  bloqueado_ate: string | null;
  verificacao: 'pendente' | 'aprovada' | 'reprovada' | null;
}

interface Denuncia {
  id: string;
  motivo: string;
  detalhe: string | null;
  criado_em: string;
  autor: string;
  alvo: 'loja' | 'mota';
  alvo_perfil: string;
  alvo_nome: string;
  alvo_oculta: boolean;
}

interface ReservaAdmin {
  id: string;
  estado: string;
  tamanho: string;
  quantidade: number;
  criado_em: string;
  perdoada: boolean;
  cliente: string;
  loja: string;
  castigo_cliente: boolean;
  castigo_loja: boolean;
}

const dataHora = (iso: string) =>
  new Date(iso).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const data = (iso: string) => new Date(iso).toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit', year: 'numeric' });

/** Painel do administrador: números, verificações, pessoas, denúncias e reservas. */
export default function Admin() {
  const insets = useSafeAreaInsets();
  const [aba, setAba] = useState<Aba>('resumo');
  const [pendentes, setPendentes] = useState(0);
  const [provincia, setProvincia] = useState<string | null>(null);
  const abrirProvincia = useCallback((p: string) => {
    setProvincia(p);
    setAba('pessoas');
  }, []);

  return (
    <View style={s.ecra}>
      <StatusBar style="light" />
      <FundoNeblina />
      <View style={[s.topo, { paddingTop: insets.top + 10 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <MaterialCommunityIcons name="shield-crown" size={26} color={neblina.laranjaClaro} />
          <Text style={s.tituloEcra} accessibilityRole="header">
            Administração
          </Text>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.abas}>
          {ABAS.map((a) => {
            const activa = a.id === aba;
            return (
              <Pressable
                key={a.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: activa }}
                onPress={() => setAba(a.id)}
                style={[s.aba, activa && s.abaActiva]}
              >
                <MaterialCommunityIcons name={a.icone} size={17} color={activa ? '#FFFFFF' : '#C9D1D9'} />
                <Text style={[s.abaTexto, activa && { color: '#FFFFFF' }]}>{a.titulo}</Text>
                {a.id === 'verificar' && pendentes > 0 && (
                  <View style={s.contagem}>
                    <Text style={s.contagemTexto}>{pendentes}</Text>
                  </View>
                )}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
      <View style={s.folha}>
        {aba === 'resumo' && <AbaResumo onPendentes={setPendentes} onAbrir={setAba} onProvincia={abrirProvincia} />}
        {aba === 'verificar' && <AbaVerificar onPendentes={setPendentes} />}
        {aba === 'pessoas' && <AbaPessoas provincia={provincia} onProvincia={setProvincia} />}
        {aba === 'denuncias' && <AbaDenuncias />}
        {aba === 'reservas' && <AbaReservas />}
      </View>
    </View>
  );
}

/** Carrega uma função do servidor e volta a carregar ao puxar para baixo. */
function useDados<T>(fn: string, args?: Record<string, unknown>) {
  const [dados, setDados] = useState<T | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aCarregar, setACarregar] = useState(false);
  const chave = JSON.stringify(args ?? {});
  const carregar = useCallback(async () => {
    setACarregar(true);
    const { data: d, error } = await supabase.rpc(fn, JSON.parse(chave));
    setACarregar(false);
    if (error) setErro(error.message);
    else {
      setErro(null);
      setDados(d as T);
    }
  }, [fn, chave]);
  useEffect(() => {
    carregar();
  }, [carregar]);
  return { dados, erro, aCarregar, carregar };
}

function Lista(props: { aCarregar: boolean; onRecarregar: () => void; children: React.ReactNode }) {
  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={props.aCarregar} onRefresh={props.onRecarregar} colors={[cores.laranja]} progressBackgroundColor="#1E232E" />}
    >
      {props.children}
    </ScrollView>
  );
}

function Vazio({ texto }: { texto: string }) {
  return (
    <View style={{ alignItems: 'center', padding: 32, gap: 8 }}>
      <MaterialCommunityIcons name="check-all" size={36} color="#B8AEA5" />
      <Text style={s.cinza}>{texto}</Text>
    </View>
  );
}

// ---------------------------------------------------------------- Resumo
function AbaResumo({
  onPendentes,
  onAbrir,
  onProvincia,
}: {
  onPendentes: (n: number) => void;
  onAbrir: (a: Aba) => void;
  onProvincia: (p: string) => void;
}) {
  const { dados: r, erro, aCarregar, carregar: carregarResumo } = useDados<Resumo>('admin_resumo');
  const [recarga, setRecarga] = useState(0);
  const carregar = () => {
    carregarResumo();
    setRecarga((n) => n + 1);
  };
  useEffect(() => {
    if (r) onPendentes(r.verificacoes);
  }, [r, onPendentes]);

  if (erro) return <Lista aCarregar={aCarregar} onRecarregar={carregar}><Aviso tipo="erro">{erro}</Aviso></Lista>;
  if (!r) return <ActivityIndicator style={{ marginTop: 40 }} color={neblina.laranjaClaro} />;

  const blocos: { icone: Icone; valor: number | string; texto: string; aba?: Aba; alerta?: boolean }[] = [
    { icone: 'shield-account', valor: r.verificacoes, texto: 'verificações por analisar', aba: 'verificar', alerta: r.verificacoes > 0 },
    { icone: 'account-group', valor: r.pessoas, texto: `pessoas · ${r.novos_hoje} novas hoje`, aba: 'pessoas' },
    { icone: 'check-decagram', valor: `${r.verificados}/${r.pessoas}`, texto: 'contas verificadas', aba: 'pessoas' },
    { icone: 'cart', valor: r.compradores, texto: 'clientes' },
    { icone: 'storefront', valor: `${r.lojas_verificadas}/${r.lojas}`, texto: 'lojas verificadas' },
    { icone: 'rickshaw', valor: `${r.motas_verificadas}/${r.motas}`, texto: `motas verificadas · ${r.motas_online} online` },
    { icone: 'receipt-text', valor: `${r.levantadas_hoje}/${r.reservas_hoje}`, texto: 'reservas levantadas hoje', aba: 'reservas' },
    { icone: 'truck-delivery', valor: `${r.entregues_hoje}/${r.pedidos_hoje}`, texto: 'pedidos entregues hoje' },
    { icone: 'flag', valor: r.denuncias_7d, texto: 'denúncias (7 dias)', aba: 'denuncias', alerta: r.denuncias_7d > 0 },
    { icone: 'eye-off', valor: r.escondidas, texto: 'lojas/motas escondidas', aba: 'pessoas' },
    { icone: 'account-cancel', valor: r.clientes_bloqueados, texto: 'clientes bloqueados (30 dias)', aba: 'reservas' },
  ];

  return (
    <Lista aCarregar={aCarregar} onRecarregar={carregar}>
      <View style={s.grelha}>
        {blocos.map((b) => (
          <Pressable
            key={b.texto}
            accessibilityRole={b.aba ? 'button' : 'text'}
            disabled={!b.aba}
            onPress={() => b.aba && onAbrir(b.aba)}
            style={({ pressed }) => [s.bloco, b.alerta && s.blocoAlerta, pressed && { opacity: 0.85 }]}
          >
            <MaterialCommunityIcons name={b.icone} size={22} color={b.alerta ? neblina.vermelhoClaro : neblina.laranjaClaro} />
            <Text style={s.blocoValor}>{b.valor}</Text>
            <Text style={s.blocoTexto}>{b.texto}</Text>
          </Pressable>
        ))}
      </View>
      <GraficoAdmin chave={recarga} />
      <View style={s.cartao}>
        <Text style={s.rotulo}>Por província</Text>
        {r.provincias.length === 0 && <Text style={s.cinza}>Ainda sem dados.</Text>}
        {r.provincias.map((p) => (
          <Pressable
            key={p.provincia}
            accessibilityRole="button"
            onPress={() => onProvincia(p.provincia)}
            style={({ pressed }) => [s.linhaProvincia, pressed && { opacity: 0.7 }]}
          >
            <View style={{ flex: 1 }}>
              <Text style={s.nome}>{p.provincia}</Text>
              <Text style={s.cinza}>
                {p.compradores} cliente(s) · {p.vendedores} loja(s)/mota(s)
              </Text>
            </View>
            <View style={[s.barraProvincia, { width: 8 + 80 * (p.total / Math.max(1, r.pessoas)) }]} />
            <Text style={[s.nome, { minWidth: 32, textAlign: 'right' }]}>{p.total}</Text>
            <MaterialCommunityIcons name="chevron-right" size={20} color="#B8AEA5" />
          </Pressable>
        ))}
      </View>
      <Text style={[s.cinza, { textAlign: 'center' }]}>
        {r.vendedores} vendedores · {r.motoqueiros} motoqueiros · puxa para baixo para actualizar
      </Text>
    </Lista>
  );
}

// ---------------------------------------------------------------- Verificar
function AbaVerificar({ onPendentes }: { onPendentes: (n: number) => void }) {
  const { dados, erro, aCarregar, carregar } = useDados<PedidoVerificacao[]>('admin_verificacoes', { p_estado: 'pendente' });
  useEffect(() => {
    if (dados) onPendentes(dados.length);
  }, [dados, onPendentes]);

  return (
    <Lista aCarregar={aCarregar} onRecarregar={carregar}>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {dados && dados.length === 0 && <Vazio texto="Não há verificações à espera." />}
      {dados?.map((v) => <CartaoVerificacao key={v.id} v={v} onFeito={carregar} />)}
    </Lista>
  );
}

function CartaoVerificacao({ v, onFeito }: { v: PedidoVerificacao; onFeito: () => void }) {
  const [aRecusar, setARecusar] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [aGuardar, setAGuardar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function analisar(aprovar: boolean) {
    setErro(null);
    setAGuardar(true);
    const { error } = await supabase.rpc('admin_analisar_verificacao', {
      p_id: v.id,
      p_aprovar: aprovar,
      p_motivo: aprovar ? null : motivo,
    });
    setAGuardar(false);
    if (error) return setErro(error.message);
    onFeito();
  }

  return (
    <View style={s.cartao}>
      <View style={s.linha}>
        <View style={s.avatar}>
          <MaterialCommunityIcons name={ICONE_PAPEL[v.papel]} size={22} color={neblina.laranjaClaro} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.nome}>{v.nome}</Text>
          <Text style={s.cinza}>
            {v.papel === 'vendedor' ? `Loja${v.loja_nome ? ` · ${v.loja_nome}` : ''}` : NOME_PAPEL[v.papel]} · {dataHora(v.criado_em)}
          </Text>
        </View>
      </View>
      <View style={s.dados}>
        <Dado rotulo="Nome no BI" valor={v.nome_completo} />
        <Dado rotulo="Nº do BI" valor={v.numero_bi} />
        <Dado rotulo="Onde vive" valor={[v.cidade, v.provincia].filter(Boolean).join(', ') || '—'} />
        <Dado rotulo="Telefone" valor={v.telefone ?? '—'} onPress={v.telefone ? () => Linking.openURL(`tel:${v.telefone}`) : undefined} />
        <Dado rotulo="E-mail" valor={v.email ?? '—'} />
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <FotoDoc caminho={v.foto_bi_frente} rotulo="Frente" />
        <FotoDoc caminho={v.foto_bi_verso} rotulo="Verso" />
        <FotoDoc caminho={v.foto_rosto} rotulo="Rosto" />
      </View>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {aRecusar ? (
        <View style={{ gap: 8 }}>
          <Text style={s.rotulo}>Motivo da recusa (a pessoa vai ler)</Text>
          <View style={s.chips}>
            {MOTIVOS_RECUSA.map((m) => (
              <Pressable key={m} onPress={() => setMotivo(m)} style={[s.chip, motivo === m && s.chipActivo]}>
                <Text style={[s.chipTexto, motivo === m && { color: '#FFFFFF' }]}>{m}</Text>
              </Pressable>
            ))}
          </View>
          <TextInput
            value={motivo}
            onChangeText={setMotivo}
            placeholder="Ou escreve o motivo"
            placeholderTextColor="#7D8590"
            maxLength={300}
            style={s.campo}
          />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Botao titulo="Voltar" variante="contorno" onPress={() => setARecusar(false)} estilo={{ flex: 1 }} />
            <Botao
              titulo="Recusar"
              variante="perigo"
              onPress={() => analisar(false)}
              carregando={aGuardar}
              desactivado={motivo.trim().length === 0}
              estilo={{ flex: 1 }}
            />
          </View>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Botao titulo="Recusar" variante="perigo" onPress={() => setARecusar(true)} estilo={{ flex: 1 }} />
          <Botao titulo="Aprovar" variante="verde" onPress={() => analisar(true)} carregando={aGuardar} estilo={{ flex: 1 }} />
        </View>
      )}
    </View>
  );
}

function FotoDoc({ caminho, rotulo }: { caminho: string; rotulo: string }) {
  const url = useDocumento(caminho);
  const [grande, setGrande] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="imagebutton"
        accessibilityLabel={`Ver ${rotulo} em grande`}
        onPress={() => url && setGrande(true)}
        style={{ flex: 1, gap: 4 }}
      >
        {url ? (
          <Image source={{ uri: url }} style={s.foto} contentFit="cover" accessibilityIgnoresInvertColors />
        ) : (
          <View style={[s.foto, { alignItems: 'center', justifyContent: 'center' }]}>
            <ActivityIndicator color={neblina.laranjaClaro} />
          </View>
        )}
        <Text style={[s.cinza, { textAlign: 'center' }]}>{rotulo}</Text>
      </Pressable>
      <Modal visible={grande} transparent animationType="fade" onRequestClose={() => setGrande(false)}>
        <Pressable style={s.fundoFoto} onPress={() => setGrande(false)} accessibilityLabel="Fechar a foto">
          {url && <Image source={{ uri: url }} style={{ width: '100%', height: '80%' }} contentFit="contain" />}
          <Text style={{ color: '#FFFFFF', marginTop: 12 }}>Toca para fechar</Text>
        </Pressable>
      </Modal>
    </>
  );
}

function Dado({ rotulo, valor, onPress }: { rotulo: string; valor: string; onPress?: () => void }) {
  return (
    <Pressable disabled={!onPress} onPress={onPress} style={s.dado}>
      <Text style={s.dadoRotulo}>{rotulo}</Text>
      <Text style={[s.dadoValor, onPress && { color: neblina.azulClaro, textDecorationLine: 'underline' }]} selectable>
        {valor}
      </Text>
    </Pressable>
  );
}

// ---------------------------------------------------------------- Pessoas
function AbaPessoas({ provincia, onProvincia }: { provincia: string | null; onProvincia: (p: string | null) => void }) {
  const [texto, setTexto] = useState('');
  const [pesquisa, setPesquisa] = useState('');
  const { dados, erro, aCarregar, carregar } = useDados<Pessoa[]>('admin_pessoas', { p_pesquisa: pesquisa, p_provincia: provincia });

  useEffect(() => {
    const t = setTimeout(() => setPesquisa(texto), 400);
    return () => clearTimeout(t);
  }, [texto]);

  return (
    <Lista aCarregar={aCarregar} onRecarregar={carregar}>
      <View style={s.pesquisa}>
        <MaterialCommunityIcons name="magnify" size={22} color={neblina.suave} />
        <TextInput
          value={texto}
          onChangeText={setTexto}
          placeholder="Nome, telefone, e-mail ou loja"
          placeholderTextColor="#7D8590"
          style={{ flex: 1, fontSize: 15, color: neblina.texto, minHeight: 44 }}
          autoCorrect={false}
        />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {['Todas', ...PROVINCIAS, 'Sem província'].map((p) => {
          const activa = p === 'Todas' ? provincia === null : provincia === p;
          return (
            <Pressable
              key={p}
              accessibilityRole="radio"
              accessibilityState={{ selected: activa }}
              onPress={() => onProvincia(p === 'Todas' ? null : p)}
              style={[s.chip, activa && s.chipProvincia]}
            >
              <Text style={[s.chipTexto, activa && { color: '#FFFFFF', fontWeight: '700' }]}>{p}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {dados && (
        <Text style={s.cinza}>
          {dados.length} pessoa(s){provincia ? ` em ${provincia}` : ''}
        </Text>
      )}
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {dados && dados.length === 0 && <Vazio texto="Ninguém encontrado." />}
      {dados?.map((p) => <CartaoPessoa key={p.id} p={p} onMudou={carregar} />)}
    </Lista>
  );
}

function CartaoPessoa({ p, onMudou }: { p: Pessoa; onMudou: () => void }) {
  const [aberto, setAberto] = useState(false);
  const [aGuardar, setAGuardar] = useState<string | null>(null);
  const verificado = p.verificado;

  function verificar(valor: boolean) {
    const fazer = async () => {
      setAGuardar('pessoa');
      const { error } = await supabase.rpc('admin_verificar_pessoa', { p_perfil: p.id, p_valor: valor });
      setAGuardar(null);
      if (error) Alert.alert('Erro', error.message);
      else onMudou();
    };
    Alert.alert(
      valor ? 'Verificar esta conta?' : 'Tirar a verificação?',
      valor
        ? `${p.nome} passa a poder comprar e vender, e a loja/mota aparece no mapa.`
        : `${p.nome} deixa de poder comprar e a loja/mota sai do mapa.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: valor ? 'Verificar' : 'Tirar', style: valor ? 'default' : 'destructive', onPress: fazer },
      ],
    );
  }

  async function marcar(alvo: 'loja' | 'mota', campo: 'verificada' | 'oculta', valor: boolean) {
    setAGuardar(`${alvo}-${campo}`);
    const { error } = await supabase.rpc('admin_marcar', { p_perfil: p.id, p_alvo: alvo, p_campo: campo, p_valor: valor });
    setAGuardar(null);
    if (error) Alert.alert('Erro', error.message);
    else onMudou();
  }

  function controlos(alvo: 'loja' | 'mota', oculta: boolean, denuncias: number) {
    return (
      <View style={{ gap: 8 }}>
        <Text style={s.rotulo}>
          {alvo === 'loja' ? `Loja: ${p.loja_nome}` : 'Mota'} · {denuncias} denúncia(s)
          {oculta ? ' · ESCONDIDA' : ''}
        </Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Botao
            titulo={oculta ? 'Mostrar no mapa' : 'Esconder'}
            variante={oculta ? 'verde' : 'perigo'}
            onPress={() =>
              oculta
                ? marcar(alvo, 'oculta', false)
                : Alert.alert('Esconder do mapa?', 'Os clientes deixam de ver e de pedir.', [
                    { text: 'Cancelar', style: 'cancel' },
                    { text: 'Esconder', style: 'destructive', onPress: () => marcar(alvo, 'oculta', true) },
                  ])
            }
            carregando={aGuardar === `${alvo}-oculta`}
            estilo={{ flex: 1 }}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={s.cartao}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: aberto }} onPress={() => setAberto(!aberto)} style={s.linha}>
        <View style={s.avatar}>
          <MaterialCommunityIcons
            name={ICONE_PAPEL[p.papel]}
            size={22}
            color={neblina.laranjaClaro}
          />
        </View>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Text style={s.nome} numberOfLines={1}>
              {p.nome}
            </Text>
            {verificado && <MaterialCommunityIcons name="check-decagram" size={16} color="#60A5FA" />}
            {p.admin && <MaterialCommunityIcons name="shield-crown" size={16} color={neblina.laranjaClaro} />}
          </View>
          <Text style={s.cinza} numberOfLines={1}>
            {NOME_PAPEL[p.papel]}
            {p.loja_nome ? ` · ${p.loja_nome}` : ''}
            {p.provincia ? ` · ${p.cidade ? `${p.cidade}, ` : ''}${p.provincia}` : ''} · desde {data(p.criado_em)}
          </Text>
          <View style={s.chips}>
            {!p.verificado && p.verificacao !== 'pendente' && <Selo texto="Não verificada" cor={cores.cinza} fundo="#F0EAE4" />}
            {p.verificacao === 'pendente' && <Selo texto="Verificação pendente" cor={cores.ambarTexto} fundo={cores.ambarClaro} />}
            {p.bloqueado_ate && <Selo texto={`Bloqueado até ${data(p.bloqueado_ate)}`} cor={cores.vermelho} fundo={cores.vermelhoClaro} />}
            {(p.loja_oculta || p.mota_oculta) && <Selo texto="Escondida" cor={cores.vermelho} fundo={cores.vermelhoClaro} />}
            {p.loja_denuncias + p.mota_denuncias > 0 && (
              <Selo texto={`${p.loja_denuncias + p.mota_denuncias} denúncia(s)`} cor={cores.vermelho} fundo={cores.vermelhoClaro} />
            )}
          </View>
        </View>
        <MaterialCommunityIcons name={aberto ? 'chevron-up' : 'chevron-down'} size={22} color="#B8AEA5" />
      </Pressable>
      {aberto && (
        <View style={{ gap: 10 }}>
          <View style={s.dados}>
            <Dado rotulo="Telefone" valor={p.telefone ?? '—'} onPress={p.telefone ? () => Linking.openURL(`tel:${p.telefone}`) : undefined} />
            <Dado rotulo="E-mail" valor={p.email ?? '—'} />
            <Dado rotulo="Onde vive" valor={[p.cidade, p.provincia].filter(Boolean).join(', ') || '—'} />
          </View>
          <Botao
            titulo={verificado ? 'Tirar a verificação' : 'Verificar esta conta'}
            variante={verificado ? 'contorno' : 'verde'}
            onPress={() => verificar(!verificado)}
            carregando={aGuardar === 'pessoa'}
          />
          {p.loja_id && controlos('loja', !!p.loja_oculta, p.loja_denuncias)}
          {p.tem_mota && controlos('mota', !!p.mota_oculta, p.mota_denuncias)}
        </View>
      )}
    </View>
  );
}

function Selo({ texto, cor, fundo }: { texto: string; cor: string; fundo: string }) {
  return (
    <View style={[s.selo, { backgroundColor: fundo }]}>
      <Text style={[s.seloTexto, { color: cor }]}>{texto}</Text>
    </View>
  );
}

// ---------------------------------------------------------------- Denúncias
function AbaDenuncias() {
  const { dados, erro, aCarregar, carregar } = useDados<Denuncia[]>('admin_denuncias');

  async function mostrar(d: Denuncia, oculta: boolean) {
    const { error } = await supabase.rpc('admin_marcar', { p_perfil: d.alvo_perfil, p_alvo: d.alvo, p_campo: 'oculta', p_valor: oculta });
    if (error) Alert.alert('Erro', error.message);
    else carregar();
  }

  return (
    <Lista aCarregar={aCarregar} onRecarregar={carregar}>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {dados && dados.length === 0 && <Vazio texto="Nenhuma denúncia." />}
      {dados?.map((d) => (
        <View key={d.id} style={s.cartao}>
          <View style={s.linha}>
            <View style={[s.avatar, { backgroundColor: cores.vermelhoClaro }]}>
              <MaterialCommunityIcons name="flag" size={20} color={cores.vermelho} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.nome}>
                {d.alvo === 'loja' ? 'Loja' : 'Mota'}: {d.alvo_nome}
              </Text>
              <Text style={s.cinza}>
                {MOTIVOS_DENUNCIA[d.motivo] ?? d.motivo} · por {d.autor} · {dataHora(d.criado_em)}
              </Text>
            </View>
          </View>
          {d.detalhe ? <Text style={s.texto}>“{d.detalhe}”</Text> : null}
          <Botao
            titulo={d.alvo_oculta ? 'Está escondida · Mostrar no mapa' : 'Esconder do mapa'}
            variante={d.alvo_oculta ? 'verde' : 'perigo'}
            onPress={() => mostrar(d, !d.alvo_oculta)}
          />
        </View>
      ))}
    </Lista>
  );
}

// ---------------------------------------------------------------- Reservas
function AbaReservas() {
  const { dados, erro, aCarregar, carregar } = useDados<ReservaAdmin[]>('admin_reservas');

  function perdoar(r: ReservaAdmin) {
    Alert.alert(
      'Perdoar?',
      r.castigo_cliente
        ? `${r.cliente} deixa de estar bloqueado(a) por esta reserva.`
        : `A loja ${r.loja} perde esta advertência.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Perdoar',
          onPress: async () => {
            const { error } = await supabase.rpc('admin_perdoar', { p_reserva: r.id });
            if (error) Alert.alert('Erro', error.message);
            else carregar();
          },
        },
      ],
    );
  }

  return (
    <Lista aCarregar={aCarregar} onRecarregar={carregar}>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {dados && dados.length === 0 && <Vazio texto="Ainda não há reservas." />}
      {dados?.map((r) => {
        const castigo = (r.castigo_cliente || r.castigo_loja) && !r.perdoada;
        return (
          <View key={r.id} style={[s.cartao, castigo && { borderColor: '#F3B8B2', borderWidth: 1 }]}>
            <View style={s.linha}>
              <View style={{ flex: 1 }}>
                <Text style={s.nome}>
                  {r.cliente} → {r.loja}
                </Text>
                <Text style={s.cinza}>
                  {r.quantidade} × {gas(r.tamanho)} · {dataHora(r.criado_em)}
                </Text>
              </View>
              <Selo
                texto={r.castigo_cliente ? 'Não deu o código' : (ESTADOS_RESERVA[r.estado] ?? r.estado)}
                cor={r.estado === 'levantada' ? cores.verdeTexto : castigo ? cores.vermelho : cores.cinza}
                fundo={r.estado === 'levantada' ? cores.verdeClaro : castigo ? cores.vermelhoClaro : '#F0EAE4'}
              />
            </View>
            {castigo && (
              <Botao
                titulo={r.castigo_cliente ? 'Perdoar o cliente (tira os 30 dias)' : 'Perdoar a loja (tira a advertência)'}
                variante="contorno"
                onPress={() => perdoar(r)}
              />
            )}
            {r.perdoada && <Text style={s.cinza}>Perdoada ✓</Text>}
          </View>
        );
      })}
    </Lista>
  );
}

const s = StyleSheet.create({
  ecra: { flex: 1, backgroundColor: ESCURO },
  topo: { paddingHorizontal: 16, gap: 12, paddingBottom: 12 },
  tituloEcra: { fontSize: 24, fontWeight: '800', color: '#FFFFFF' },
  abas: { gap: 8, paddingRight: 16 },
  aba: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    minHeight: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  abaActiva: { backgroundColor: cores.laranja },
  abaTexto: { fontSize: 14, fontWeight: '600', color: '#C9D1D9' },
  contagem: { minWidth: 20, height: 20, borderRadius: 10, backgroundColor: cores.vermelho, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  contagemTexto: { fontSize: 11, fontWeight: '800', color: '#FFFFFF' },
  folha: { flex: 1 },
  grelha: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  bloco: { width: '48%', flexGrow: 1, backgroundColor: neblina.cartao, borderWidth: 1, borderColor: neblina.borda, borderRadius: 16, padding: 12, gap: 4 },
  blocoAlerta: { borderWidth: 1, borderColor: 'rgba(252,165,165,0.7)', backgroundColor: 'rgba(127,29,29,0.45)' },
  blocoValor: { fontSize: 22, fontWeight: '800', color: neblina.texto },
  blocoTexto: { fontSize: 12, color: neblina.suave },
  cartao: { backgroundColor: neblina.cartao, borderWidth: 1, borderColor: neblina.borda, borderRadius: 18, padding: 14, gap: 12 },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: cores.laranjaClaro, alignItems: 'center', justifyContent: 'center' },
  nome: { fontSize: 16, fontWeight: '700', color: neblina.texto, flexShrink: 1 },
  cinza: { fontSize: 13, lineHeight: 18, color: neblina.suave },
  texto: { fontSize: 14, lineHeight: 20, color: neblina.texto },
  rotulo: { fontSize: 14, fontWeight: '700', color: neblina.texto },
  dados: { backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 12, padding: 10, gap: 8 },
  dado: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  dadoRotulo: { fontSize: 13, color: neblina.suave },
  dadoValor: { fontSize: 13, fontWeight: '700', color: neblina.texto, flexShrink: 1, textAlign: 'right' },
  foto: { width: '100%', aspectRatio: 1, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.06)' },
  fundoFoto: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center', padding: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  chip: { borderWidth: 1, borderColor: 'rgba(253,186,116,0.45)', borderRadius: 16, paddingHorizontal: 10, paddingVertical: 6 },
  chipActivo: { backgroundColor: cores.vermelho, borderColor: cores.vermelho },
  chipProvincia: { backgroundColor: cores.laranja, borderColor: cores.laranja },
  linhaProvincia: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, borderTopWidth: 1, borderColor: neblina.linha },
  barraProvincia: { height: 8, borderRadius: 4, backgroundColor: cores.laranja },
  chipTexto: { fontSize: 13, color: neblina.texto },
  campo: {
    borderWidth: 1,
    borderColor: neblina.borda,
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 46,
    fontSize: 15,
    color: neblina.texto,
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  pesquisa: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: neblina.cartao,
    borderRadius: 14,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: neblina.borda,
  },
  selo: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  seloTexto: { fontSize: 11, fontWeight: '700' },
});

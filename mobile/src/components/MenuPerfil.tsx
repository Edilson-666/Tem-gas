import { useEffect, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { FundoNeblina, neblina } from './TemaNeblina';
import { useSessao } from '../lib/sessao';
import { OPCOES_PAPEL } from '../lib/papeis';
import { formatarPreco } from '../lib/formatar';
import type { Advertencias, Loja, Mota, Papel, Verificacao } from '../lib/tipos';
import { estadoAtualizacao, versaoActual } from '../lib/atualizacoes';
import { estadoNotificacoes } from '../lib/notificacoes';
import { Aviso, Botao, Campo, cores } from './ui';
import { EscolherProvincia, PainelVerificacao, minhaVerificacao, textoEstadoVerificacao } from './Verificacao';

type Icone = keyof typeof MaterialCommunityIcons.glyphMap;

const ESCURO = '#16202A';
const PAGINAS = 'https://edilson-666.github.io/Tem-gas';
const ICONES: Record<Papel, Icone> = { comprador: 'cart', vendedor: 'storefront', motoqueiro: 'rickshaw' };
const NOMES_PAPEL: Record<Papel, string> = { comprador: 'Comprador', vendedor: 'Vendedor', motoqueiro: 'Motoqueiro' };
const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

/** Números do perfil, conforme o papel. */
interface Resumo {
  loja?: Loja | null;
  mota?: Mota | null;
  nota?: { media: number; total: number } | null;
  telefone?: string | null;
  advertencias?: Advertencias | null;
  verificacao?: Verificacao | null;
  levantadas?: number; // comprador: botijas levantadas
  poupado?: number; // comprador: Kz poupados com o Bónus Tem Gás
  entregas?: number; // comprador: entregas recebidas · motoqueiro: entregas feitas
  clientesMes?: number; // vendedor
  clientesTotal?: number; // vendedor
}

async function carregarResumo(id: string, papel: Papel): Promise<Resumo> {
  const [{ data: telefone }, { data: advertencias }, verificacao] = await Promise.all([
    supabase.rpc('telefone_de', { p_id: id }),
    supabase.rpc('minhas_advertencias'),
    minhaVerificacao(id),
  ]);
  const base: Resumo = {
    telefone: (telefone as string | null) ?? null,
    advertencias: (advertencias as Advertencias | null) ?? null,
    verificacao,
  };

  if (papel === 'comprador') {
    const [{ data: levantadas }, { count: entregas }] = await Promise.all([
      supabase.from('reservas').select('quantidade, desconto_kz').eq('comprador_id', id).eq('estado', 'levantada'),
      supabase.from('pedidos').select('id', { count: 'exact', head: true }).eq('comprador_id', id).eq('estado', 'entregue'),
    ]);
    const l = (levantadas ?? []) as { quantidade: number; desconto_kz: number }[];
    return {
      ...base,
      levantadas: l.reduce((t, r) => t + r.quantidade, 0),
      poupado: l.reduce((t, r) => t + r.quantidade * r.desconto_kz, 0),
      entregas: entregas ?? 0,
    };
  }

  if (papel === 'vendedor') {
    const { data: loja } = await supabase.from('lojas').select('*').eq('dono_id', id).maybeSingle();
    if (!loja) return { ...base, loja: null };
    const inicioMes = new Date();
    inicioMes.setDate(1);
    inicioMes.setHours(0, 0, 0, 0);
    const levantadas = () =>
      supabase.from('reservas').select('id', { count: 'exact', head: true }).eq('loja_id', loja.id).eq('estado', 'levantada');
    const [mes, total, { data: nota }] = await Promise.all([
      levantadas().gte('levantada_em', inicioMes.toISOString()),
      levantadas(),
      supabase.from('notas').select('media, total').eq('alvo_id', loja.id).maybeSingle(),
    ]);
    return { ...base, loja: loja as Loja, nota, clientesMes: mes.count ?? 0, clientesTotal: total.count ?? 0 };
  }

  const [{ data: mota }, { count: entregas }, { data: nota }] = await Promise.all([
    supabase.from('motas').select('*').eq('id', id).maybeSingle(),
    supabase.from('pedidos').select('id', { count: 'exact', head: true }).eq('mota_id', id).eq('estado', 'entregue'),
    supabase.from('notas').select('media, total').eq('alvo_id', id).maybeSingle(),
  ]);
  return { ...base, mota: mota as Mota | null, nota, entregas: entregas ?? 0 };
}

const dataCurta = (iso: string) => new Date(iso).toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' });
const notaTexto = (n?: { media: number; total: number } | null) =>
  n && n.total > 0 ? `★ ${n.media.toFixed(1).replace('.', ',')} (${n.total})` : 'Ainda sem avaliações';

/**
 * Perfil (ecrã inteiro): cartão Tem Gás, números do papel actual, os meus dados,
 * mudar de perfil, notificações, termos, sair e apagar a conta.
 * `aparencia`: "icone" para o canto do cabeçalho, "botao" para um botão largo.
 */
export function MenuPerfil({ aparencia = 'icone', corIcone = cores.cinza }: { aparencia?: 'icone' | 'botao'; corIcone?: string }) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      {aparencia === 'icone' ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Abrir o meu perfil" onPress={() => setAberto(true)} hitSlop={10} style={s.icone}>
          <MaterialCommunityIcons name="account-circle" size={28} color={corIcone} />
        </Pressable>
      ) : (
        <Botao titulo="O meu perfil" variante="contorno" onPress={() => setAberto(true)} />
      )}
      <Modal
        visible={aberto}
        animationType="slide"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => setAberto(false)}
      >
        {aberto && <PerfilConteudo onFechar={() => setAberto(false)} />}
      </Modal>
    </>
  );
}

/**
 * O conteúdo do perfil. Usado no separador "Perfil" da barra de baixo e no ecrã inteiro de MenuPerfil.
 * `onFechar`: mostra o botão ✕ (no ecrã inteiro).
 */
export function PerfilConteudo({ onFechar }: { onFechar?: () => void }) {
  const { sessao, perfil, mudarPapel, sair, apagarConta, recarregarPerfil } = useSessao();
  const insets = useSafeAreaInsets();
  const [resumo, setResumo] = useState<Resumo | null>(null);
  // Quem ainda não está verificado vê logo o formulário da verificação
  const [painel, setPainel] = useState<'dados' | 'papel' | 'verificacao' | null>(perfil?.verificado ? null : 'verificacao');
  const [aMudar, setAMudar] = useState<Papel | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aApagar, setAApagar] = useState(false);
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [provincia, setProvincia] = useState('');
  const [cidade, setCidade] = useState('');
  const [aGuardar, setAGuardar] = useState(false);

  const id = sessao?.user.id;
  const papel = perfil?.papel ?? 'comprador';

  useEffect(() => {
    if (!id) return;
    let cancelado = false;
    setResumo(null);
    carregarResumo(id, papel).then((r) => !cancelado && setResumo(r));
    return () => {
      cancelado = true;
    };
  }, [id, papel]);

  function abrirDados() {
    setNome(perfil?.nome ?? '');
    setTelefone(resumo?.telefone ?? '');
    setProvincia(perfil?.provincia ?? '');
    setCidade(perfil?.cidade ?? '');
    setPainel(painel === 'dados' ? null : 'dados');
  }

  async function guardarDados() {
    if (!id) return;
    const n = nome.trim();
    if (n.length < 2 || n.length > 60) return setErro('O nome deve ter entre 2 e 60 letras.');
    setErro(null);
    setAGuardar(true);
    // O telefone vai para uma tabela privada (o servidor trata disso)
    const c = cidade.trim();
    if (c.length === 1) return setErro('Escreve o nome da cidade.');
    const { error } = await supabase
      .from('perfis')
      .update({ nome: n, telefone: telefone.trim(), provincia: provincia || null, cidade: c || null })
      .eq('id', id);
    setAGuardar(false);
    if (error) return setErro(`Não foi possível guardar: ${error.message}`);
    await recarregarPerfil();
    setResumo((r) => (r ? { ...r, telefone: telefone.trim() || null } : r));
    setPainel(null);
  }

  async function escolher(p: Papel) {
    if (p === papel) return setPainel(null);
    setErro(null);
    setAMudar(p);
    const e = await mudarPapel(p);
    setAMudar(null);
    if (e) setErro(`Não foi possível mudar: ${e}`);
    else onFechar?.();
  }

  function confirmarApagar() {
    Alert.alert(
      'Apagar a tua conta?',
      'Isto apaga para sempre o teu perfil, a tua loja e a foto, a tua mota, os teus pedidos e as avaliações que fizeste. Não dá para desfazer.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Apagar para sempre',
          style: 'destructive',
          onPress: async () => {
            setErro(null);
            setAApagar(true);
            const e = await apagarConta();
            setAApagar(false);
            if (e) setErro(`Não foi possível apagar a conta: ${e}`);
            else onFechar?.();
          },
        },
      ],
    );
  }

  // ---------- Conteúdo do cartão e dos blocos ----------
  const adv = resumo?.advertencias;
  const membroDesde = perfil?.criado_em
    ? `Membro desde ${MESES[new Date(perfil.criado_em).getMonth()]} ${new Date(perfil.criado_em).getFullYear()}`
    : '';
  const numero = id ? `TG · ${id.slice(0, 4).toUpperCase()} · ${id.slice(4, 8).toUpperCase()}` : '';

  let cartao: { tipo: string; titulo: string; verificada?: boolean; sub: string; selo: string; seloMau?: boolean };
  let blocos: { icone: Icone; valor: string; texto: string }[];

  if (papel === 'vendedor') {
    const l = resumo?.loja;
    cartao = {
      tipo: 'Loja parceira',
      titulo: l?.nome ?? 'A minha loja',
      verificada: l?.verificada,
      sub: `${notaTexto(resumo?.nota)} · ${perfil?.nome ?? ''}`,
      selo: adv?.loja_bloqueada_ate
        ? `Fora do mapa até ${dataCurta(adv.loja_bloqueada_ate)}`
        : adv && adv.loja > 0
          ? `${adv.loja} advertência(s)`
          : 'Sem advertências',
      seloMau: !!adv?.loja_bloqueada_ate || (adv?.loja ?? 0) > 0,
    };
    blocos = [
      { icone: 'account-group', valor: `${resumo?.clientesMes ?? '–'}`, texto: 'clientes este mês' },
      { icone: 'trending-up', valor: `${resumo?.clientesTotal ?? '–'}`, texto: 'clientes no total' },
      { icone: 'gas-cylinder', valor: l ? `${l.stock_12kg} · ${l.stock_6kg}` : '–', texto: 'botijas laranja / azul' },
      {
        icone: 'gift-outline',
        valor: l ? ((l.desconto_kz ?? 0) > 0 ? `−${formatarPreco(l.desconto_kz ?? 0)}` : 'Sem bónus') : '–',
        texto: 'Bónus Tem Gás',
      },
    ];
  } else if (papel === 'motoqueiro') {
    const m = resumo?.mota;
    cartao = {
      tipo: 'Motoqueiro',
      titulo: perfil?.nome ?? '',
      verificada: m?.verificada,
      sub: `${notaTexto(resumo?.nota)} · ${membroDesde}`,
      selo: m?.disponivel ? 'Disponível' : 'Offline',
      seloMau: !m?.disponivel,
    };
    blocos = [
      { icone: 'check-decagram', valor: `${resumo?.entregas ?? '–'}`, texto: 'entregas feitas' },
      { icone: 'star', valor: resumo?.nota?.total ? resumo.nota.media.toFixed(1).replace('.', ',') : '–', texto: 'nota média' },
      { icone: 'gas-cylinder', valor: m ? `${m.stock_12kg} · ${m.stock_6kg}` : '–', texto: 'botijas laranja / azul' },
      { icone: 'map-marker-radius', valor: m?.disponivel ? 'No mapa' : 'Fora', texto: 'visível aos clientes' },
    ];
  } else {
    cartao = {
      tipo: 'Cliente',
      titulo: perfil?.nome ?? '',
      verificada: perfil?.verificado,
      sub: [membroDesde, perfil?.provincia].filter(Boolean).join(' · '),
      selo: adv?.comprador_bloqueado_ate
        ? `Bloqueado até ${dataCurta(adv.comprador_bloqueado_ate)}`
        : perfil?.verificado
          ? 'Conta em dia'
          : 'Por verificar',
      seloMau: !!adv?.comprador_bloqueado_ate || !perfil?.verificado,
    };
    blocos = [
      { icone: 'fire', valor: `${resumo?.levantadas ?? '–'}`, texto: 'botijas levantadas' },
      { icone: 'rickshaw', valor: `${resumo?.entregas ?? '–'}`, texto: 'entregas de mota' },
      { icone: 'piggy-bank-outline', valor: resumo ? formatarPreco(resumo.poupado ?? 0) : '–', texto: 'poupados com bónus' },
      {
        icone: 'shield-check',
        valor: adv?.comprador_bloqueado_ate ? 'Bloqueado' : resumo ? 'Em dia' : '–',
        texto: adv?.comprador_bloqueado_ate ? `até ${dataCurta(adv.comprador_bloqueado_ate)}` : 'sem bloqueios',
      },
    ];
  }

  const paginaWeb = (p: string) => WebBrowser.openBrowserAsync(`${PAGINAS}/${p}`).catch(() => {});

  return (
        <View style={s.ecra}>
          <StatusBar style="light" />
          <FundoNeblina />
          <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: (onFechar ? insets.bottom : 0) + 24 }}>
            {/* Topo */}
            <View style={s.topo}>
              <Text style={s.tituloEcra} accessibilityRole="header">
                Perfil
              </Text>
              {onFechar && (
                <Pressable accessibilityRole="button" accessibilityLabel="Fechar o perfil" onPress={onFechar} hitSlop={8} style={s.fechar}>
                  <MaterialCommunityIcons name="close" size={22} color="#FFFFFF" />
                </Pressable>
              )}
            </View>

            {/* Cartão Tem Gás */}
            <View style={s.cartao} accessible accessibilityLabel={`${cartao.tipo}: ${cartao.titulo}. ${cartao.sub}. ${cartao.selo}.`}>
              <View style={[s.circulo, { width: 260, height: 260, right: -90, top: -110 }]} />
              <View style={[s.circulo, { width: 180, height: 180, right: 40, bottom: -120, opacity: 0.7 }]} />
              <View style={s.cartaoTopo}>
                <View style={s.marca}>
                  <Image source={require('../../assets/icon.png')} style={s.marcaIcone} accessibilityIgnoresInvertColors />
                  <Text style={s.marcaTexto}>Tem Gás</Text>
                </View>
                <Text style={s.tipo}>{cartao.tipo.toUpperCase()}</Text>
              </View>
              <View style={{ flex: 1 }} />
              <View style={s.linhaNome}>
                <Text style={s.nomeCartao} numberOfLines={1}>
                  {cartao.titulo}
                </Text>
                {cartao.verificada && <MaterialCommunityIcons name="check-decagram" size={20} color="#FFFFFF" />}
              </View>
              <Text style={s.subCartao} numberOfLines={1}>
                {cartao.sub}
              </Text>
              <View style={s.cartaoBase}>
                <Text style={s.numero}>{numero}</Text>
                <View style={[s.selo, cartao.seloMau && { backgroundColor: 'rgba(22,32,42,0.45)' }]}>
                  <MaterialCommunityIcons name={cartao.seloMau ? 'alert-circle' : 'check-circle'} size={14} color="#FFFFFF" />
                  <Text style={s.seloTexto}>{resumo ? cartao.selo : '…'}</Text>
                </View>
              </View>
            </View>

            {/* Folha clara */}
            <View style={s.folha}>
              <View style={s.grelha}>
                {blocos.map((b) => (
                  <View key={b.texto} style={s.bloco}>
                    <MaterialCommunityIcons name={b.icone} size={22} color={neblina.laranjaClaro} />
                    <Text style={s.blocoValor} numberOfLines={1} adjustsFontSizeToFit>
                      {b.valor}
                    </Text>
                    <Text style={s.blocoTexto}>{b.texto}</Text>
                  </View>
                ))}
              </View>

              {erro && <Aviso tipo="erro">{erro}</Aviso>}

              <View style={s.lista}>
                <Item icone="card-account-details-outline" texto="Os meus dados" aberto={painel === 'dados'} onPress={abrirDados} />
                {painel === 'dados' && (
                  <View style={s.painel}>
                    <Campo rotulo="Nome" value={nome} onChangeText={setNome} autoCapitalize="words" maxLength={60} />
                    <Campo
                      rotulo="Telefone (só aparece a quem tem um pedido contigo)"
                      value={telefone}
                      onChangeText={setTelefone}
                      keyboardType="phone-pad"
                      placeholder="9XX XXX XXX"
                    />
                    <EscolherProvincia valor={provincia} onChange={setProvincia} />
                    <Campo rotulo="Cidade ou município" value={cidade} onChangeText={setCidade} autoCapitalize="words" maxLength={60} />
                    <Botao titulo="Guardar" onPress={guardarDados} carregando={aGuardar} />
                  </View>
                )}

                {id && (
                  <>
                    <Item
                      icone="shield-account-outline"
                      texto="Verificação de identidade"
                      fim={resumo ? textoEstadoVerificacao(resumo.verificacao, perfil?.verificado || cartao.verificada) : '…'}
                      aberto={painel === 'verificacao'}
                      onPress={() => setPainel(painel === 'verificacao' ? null : 'verificacao')}
                    />
                    {painel === 'verificacao' && resumo && (
                      <View style={s.painel}>
                        <PainelVerificacao
                          id={id}
                          verificacao={resumo.verificacao ?? null}
                          verificada={perfil?.verificado || cartao.verificada}
                          onEnviada={(v) => setResumo((r) => (r ? { ...r, verificacao: v } : r))}
                        />
                      </View>
                    )}
                  </>
                )}

                <Item
                  icone="swap-horizontal"
                  texto="Mudar de perfil"
                  fim={NOMES_PAPEL[papel]}
                  aberto={painel === 'papel'}
                  onPress={() => setPainel(painel === 'papel' ? null : 'papel')}
                />
                {painel === 'papel' && (
                  <View style={s.painel}>
                    {OPCOES_PAPEL.map((o) => {
                      const actual = o.papel === papel;
                      return (
                        <Pressable
                          key={o.papel}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: actual }}
                          disabled={aMudar !== null}
                          onPress={() => escolher(o.papel)}
                          style={({ pressed }) => [s.opcao, actual && s.opcaoActual, pressed && { opacity: 0.85 }]}
                        >
                          <View style={[s.opcaoIcone, actual && { backgroundColor: cores.laranja }]}>
                            <MaterialCommunityIcons name={ICONES[o.papel]} size={22} color={actual ? '#FFFFFF' : cores.laranja} />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={s.opcaoTitulo}>{o.titulo}</Text>
                            <Text style={s.cinza}>{aMudar === o.papel ? 'A mudar…' : o.texto}</Text>
                          </View>
                          {actual && <MaterialCommunityIcons name="check-circle" size={22} color={cores.laranja} />}
                        </Pressable>
                      );
                    })}
                  </View>
                )}

                <Item
                  icone="bell-outline"
                  texto="Notificações"
                  fim={estadoNotificacoes === 'notificações: ativas' ? 'Activas' : 'Desligadas'}
                  semSeta
                />
                <Item icone="file-document-outline" texto="Termos de uso" onPress={() => paginaWeb('termos.html')} />
                <Item icone="shield-lock-outline" texto="Política de privacidade" onPress={() => paginaWeb('privacidade.html')} />
                <Item
                  icone="logout"
                  texto="Sair da conta"
                  perigo
                  semSeta
                  onPress={() => {
                    onFechar?.();
                    sair();
                  }}
                />
              </View>

              <Pressable accessibilityRole="button" onPress={confirmarApagar} disabled={aApagar} style={s.apagarBotao}>
                <Text style={s.apagar}>{aApagar ? 'A apagar a conta…' : 'Apagar a minha conta'}</Text>
              </Pressable>
              <Text style={s.versao}>
                {versaoActual()} · {estadoAtualizacao} · {estadoNotificacoes}
              </Text>
            </View>
          </ScrollView>
          {/* Faixa escura atrás da barra de estado: o conteúdo não se mistura com a hora ao rolar */}
          <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top, backgroundColor: 'rgba(15,18,24,0.92)' }} />
        </View>
  );
}

function Item(props: {
  icone: Icone;
  texto: string;
  fim?: string;
  onPress?: () => void;
  aberto?: boolean;
  perigo?: boolean;
  semSeta?: boolean;
}) {
  const cor = props.perigo ? neblina.vermelhoClaro : neblina.texto;
  return (
    <Pressable
      accessibilityRole={props.onPress ? 'button' : 'text'}
      accessibilityState={props.aberto !== undefined ? { expanded: props.aberto } : undefined}
      onPress={props.onPress}
      disabled={!props.onPress}
      style={({ pressed }) => [s.item, pressed && { backgroundColor: 'rgba(255,255,255,0.06)' }]}
    >
      <MaterialCommunityIcons name={props.icone} size={22} color={props.perigo ? neblina.vermelhoClaro : neblina.suave} />
      <Text style={[s.itemTexto, { color: cor }]}>{props.texto}</Text>
      {props.fim && <Text style={s.itemFim}>{props.fim}</Text>}
      {!props.semSeta && (
        <MaterialCommunityIcons name={props.aberto ? 'chevron-down' : 'chevron-right'} size={22} color={neblina.suave} />
      )}
    </Pressable>
  );
}

const s = StyleSheet.create({
  icone: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  ecra: { flex: 1, backgroundColor: ESCURO },
  topo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingBottom: 14 },
  tituloEcra: { fontSize: 26, fontWeight: '800', color: '#FFFFFF' },
  fechar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cartao: {
    marginHorizontal: 18,
    height: 200,
    borderRadius: 22,
    padding: 18,
    overflow: 'hidden',
    backgroundColor: cores.laranja,
    elevation: 10,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 10 },
  },
  circulo: { position: 'absolute', borderRadius: 200, backgroundColor: 'rgba(255,255,255,0.10)' },
  cartaoTopo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  marca: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  marcaIcone: { width: 28, height: 28, borderRadius: 8 },
  marcaTexto: { fontSize: 16, fontWeight: '800', color: '#FFFFFF' },
  tipo: { fontSize: 11, fontWeight: '700', letterSpacing: 1.2, color: '#FFFFFF', opacity: 0.9 },
  linhaNome: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  nomeCartao: { flexShrink: 1, fontSize: 23, fontWeight: '800', color: '#FFFFFF' },
  subCartao: { fontSize: 13, color: '#FFFFFF', opacity: 0.92, marginTop: 2 },
  cartaoBase: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  numero: { fontSize: 12, letterSpacing: 2, color: '#FFFFFF', opacity: 0.75 },
  selo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
  },
  seloTexto: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
  folha: {
    marginTop: 22,
    padding: 16,
    gap: 12,
    flexGrow: 1,
  },
  grelha: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  bloco: { width: '48%', flexGrow: 1, backgroundColor: neblina.cartao, borderWidth: 1, borderColor: neblina.borda, borderRadius: 16, padding: 12, gap: 4 },
  blocoValor: { fontSize: 20, fontWeight: '800', color: neblina.texto },
  blocoTexto: { fontSize: 12, color: neblina.suave },
  lista: { backgroundColor: neblina.cartao, borderWidth: 1, borderColor: neblina.borda, borderRadius: 20, overflow: 'hidden' },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 52,
    paddingHorizontal: 14,
    borderTopWidth: 1,
    borderColor: neblina.linha,
  },
  itemTexto: { flex: 1, fontSize: 15, fontWeight: '500' },
  itemFim: { fontSize: 13, color: neblina.suave },
  // Os formulários abertos ficam numa folha clara dentro do cartão escuro (campos fáceis de ler)
  painel: { gap: 10, padding: 14, marginHorizontal: 10, marginBottom: 10, borderRadius: 16, backgroundColor: '#F7F3EF' },
  opcao: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: cores.linha,
    borderRadius: 14,
    padding: 10,
  },
  opcaoActual: { borderColor: cores.laranja, borderWidth: 2, backgroundColor: '#FFF7F2' },
  opcaoIcone: { width: 42, height: 42, borderRadius: 21, backgroundColor: cores.laranjaClaro, alignItems: 'center', justifyContent: 'center' },
  opcaoTitulo: { fontSize: 15, fontWeight: '700', color: cores.tinta },
  cinza: { fontSize: 13, lineHeight: 18, color: cores.cinza },
  apagarBotao: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  apagar: { fontSize: 14, fontWeight: '600', color: neblina.vermelhoClaro, textDecorationLine: 'underline' },
  versao: { fontSize: 11, lineHeight: 15, color: '#8B949E', textAlign: 'center' },
});

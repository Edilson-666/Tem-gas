import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSessao } from '../lib/sessao';
import { supabase } from '../lib/supabase';
import { usePedidos, useReservas } from '../lib/dados';
import { reservaActiva, reservaAguarda, type Papel } from '../lib/tipos';
import { Botao, cores } from '../components/ui';
import { useRede } from '../lib/rede';
import { BarraInferior, ContextoSeparador, type Separador } from '../components/BarraInferior';
import { PerfilConteudo } from '../components/MenuPerfil';
import Entrar from '../screens/Entrar';
import CriarPerfil from '../screens/CriarPerfil';
import Comprador from '../screens/Comprador';
import Motoqueiro from '../screens/Motoqueiro';
import Vendedor from '../screens/Vendedor';
import Reservas from '../screens/Reservas';
import Admin from '../screens/Admin';

/** Escolhe o ecrã conforme a pessoa entrou ou não, e o papel dela. */
export default function Inicio() {
  const { carregando, sessao, perfil, semPerfilPorRede } = useSessao();

  if (carregando) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: cores.fundo }}>
        <ActivityIndicator size="large" color={cores.laranja} />
      </View>
    );
  }
  // Sem Internet e sem cópia guardada: não manda para o login nem para "criar perfil"
  if (semPerfilPorRede && !perfil) return <SemInternet />;
  if (!sessao) return <Entrar />;
  if (!perfil) return <CriarPerfil />;
  return <ComSeparadores papel={perfil.papel} id={perfil.id} admin={!!perfil.admin} />;
}

/**
 * Os três separadores da barra de baixo. O ecrã principal (mapa, loja ou mota) fica sempre
 * montado (escondido) para não recarregar o mapa; Reservas, Admin e Perfil aparecem no lugar dele.
 */
function ComSeparadores({ papel, id, admin }: { papel: Papel; id: string; admin: boolean }) {
  const [separador, setSeparador] = useState<Separador>('inicio');
  const aviso = useAvisoReservas(papel, id);
  const avisoAdmin = useVerificacoesPendentes(admin, separador);

  // Ao mudar de perfil, volta ao ecrã principal
  useEffect(() => setSeparador('inicio'), [papel]);

  const Principal = papel === 'motoqueiro' ? Motoqueiro : papel === 'vendedor' ? Vendedor : Comprador;

  return (
    <ContextoSeparador.Provider value={setSeparador}>
      <View style={{ flex: 1, backgroundColor: cores.fundo }}>
        {/* O ecrã principal fica montado (o mapa não recarrega), mas escondido quando outro separador está aberto:
            assim não fica por baixo a apanhar os toques e os outros ecrãs deslizam normalmente. */}
        <View style={[{ flex: 1 }, separador !== 'inicio' && { display: 'none' }]}>
          <Principal />
        </View>
        {separador === 'reservas' && (
          <View style={{ flex: 1 }}>
            <Reservas visivel />
          </View>
        )}
        {separador === 'admin' && admin && (
          <View style={{ flex: 1 }}>
            <Admin />
          </View>
        )}
        {separador === 'perfil' && (
          <View style={{ flex: 1 }}>
            <PerfilConteudo />
          </View>
        )}
        <AvisoSemInternet />
        <BarraInferior papel={papel} actual={separador} onMudar={setSeparador} aviso={aviso} admin={admin} avisoAdmin={avisoAdmin} />
      </View>
    </ContextoSeparador.Provider>
  );
}

/** Ecrã inteiro quando a app abre sem Internet e ainda não tem dados guardados. */
function SemInternet() {
  const { tentarDeNovo } = useSessao();
  const [aTentar, setATentar] = useState(false);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: cores.fundo, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 14 }}>
      <MaterialCommunityIcons name="wifi-off" size={56} color={cores.laranja} />
      <Text style={{ fontSize: 22, fontWeight: '800', color: cores.tinta, textAlign: 'center' }}>Sem Internet</Text>
      <Text style={{ fontSize: 15, lineHeight: 21, color: cores.cinza, textAlign: 'center' }}>
        Não conseguimos ligar ao Tem Gás. Verifica os dados móveis ou o Wi-Fi. A app tenta de novo sozinha quando a rede voltar.
      </Text>
      <Botao
        titulo="Tentar de novo"
        carregando={aTentar}
        onPress={async () => {
          setATentar(true);
          await tentarDeNovo();
          setATentar(false);
        }}
      />
    </SafeAreaView>
  );
}

/** Faixa por cima da barra de baixo enquanto não há Internet. */
function AvisoSemInternet() {
  const online = useRede();
  if (online) return null;
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: cores.tinta }}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
    >
      <MaterialCommunityIcons name="wifi-off" size={18} color="#FFFFFF" />
      <Text style={{ flex: 1, color: '#FFFFFF', fontSize: 13, lineHeight: 18 }}>
        Sem Internet. Estás a ver os últimos dados guardados; actualiza sozinho quando a rede voltar.
      </Text>
    </View>
  );
}

/**
 * Número vermelho no separador Reservas:
 * comprador → reserva activa ou à espera; loja → pedidos à espera de resposta; motoqueiro → pedidos novos.
 */
function useAvisoReservas(papel: Papel, id: string): number {
  const [lojaId, setLojaId] = useState<string | undefined>();
  useEffect(() => {
    setLojaId(undefined);
    if (papel !== 'vendedor') return;
    supabase
      .from('lojas')
      .select('id')
      .eq('dono_id', id)
      .maybeSingle()
      .then(({ data }) => setLojaId(data?.id));
  }, [papel, id]);

  const minhas = useReservas('comprador_id', papel === 'comprador' ? id : undefined);
  const daLoja = useReservas('loja_id', lojaId);
  const pedidos = usePedidos('mota_id', papel === 'motoqueiro' ? id : undefined);

  if (papel === 'comprador') return minhas.filter((r) => reservaActiva(r) || reservaAguarda(r)).length;
  if (papel === 'vendedor') return daLoja.filter(reservaAguarda).length;
  return pedidos.filter((p) => p.estado === 'pendente').length;
}

/** Administrador: quantas verificações estão à espera (actualiza a cada 2 minutos e ao mudar de separador). */
function useVerificacoesPendentes(admin: boolean, separador: Separador): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!admin) return setN(0);
    let cancelado = false;
    const contar = () =>
      supabase
        .from('verificacoes')
        .select('id', { count: 'exact', head: true })
        .eq('estado', 'pendente')
        .then(({ count }) => !cancelado && setN(count ?? 0));
    contar();
    const t = setInterval(contar, 120000);
    return () => {
      cancelado = true;
      clearInterval(t);
    };
  }, [admin, separador]);
  return n;
}

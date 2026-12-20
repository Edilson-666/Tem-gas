import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useSessao } from '../lib/sessao';
import { supabase } from '../lib/supabase';
import { usePedidos, useReservas } from '../lib/dados';
import { reservaActiva, reservaAguarda, type Papel } from '../lib/tipos';
import { cores } from '../components/ui';
import { BarraInferior, ContextoSeparador, type Separador } from '../components/BarraInferior';
import { PerfilConteudo } from '../components/MenuPerfil';
import Entrar from '../screens/Entrar';
import CriarPerfil from '../screens/CriarPerfil';
import Comprador from '../screens/Comprador';
import Motoqueiro from '../screens/Motoqueiro';
import Vendedor from '../screens/Vendedor';
import Reservas from '../screens/Reservas';

/** Escolhe o ecrã conforme a pessoa entrou ou não, e o papel dela. */
export default function Inicio() {
  const { carregando, sessao, perfil } = useSessao();

  if (carregando) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: cores.fundo }}>
        <ActivityIndicator size="large" color={cores.laranja} />
      </View>
    );
  }
  if (!sessao) return <Entrar />;
  if (!perfil) return <CriarPerfil />;
  return <ComSeparadores papel={perfil.papel} id={perfil.id} />;
}

/**
 * Os três separadores da barra de baixo. O ecrã principal (mapa, loja ou mota) fica sempre
 * montado por baixo, para não recarregar o mapa; Reservas e Perfil aparecem por cima dele.
 */
function ComSeparadores({ papel, id }: { papel: Papel; id: string }) {
  const [separador, setSeparador] = useState<Separador>('inicio');
  const aviso = useAvisoReservas(papel, id);

  // Ao mudar de perfil, volta ao ecrã principal
  useEffect(() => setSeparador('inicio'), [papel]);

  const Principal = papel === 'motoqueiro' ? Motoqueiro : papel === 'vendedor' ? Vendedor : Comprador;

  return (
    <ContextoSeparador.Provider value={setSeparador}>
      <View style={{ flex: 1, backgroundColor: cores.fundo }}>
        <View style={{ flex: 1 }}>
          <Principal />
          {separador === 'reservas' && (
            <View style={StyleSheet.absoluteFill}>
              <Reservas visivel />
            </View>
          )}
          {separador === 'perfil' && (
            <View style={StyleSheet.absoluteFill}>
              <PerfilConteudo />
            </View>
          )}
        </View>
        <BarraInferior papel={papel} actual={separador} onMudar={setSeparador} aviso={aviso} />
      </View>
    </ContextoSeparador.Provider>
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

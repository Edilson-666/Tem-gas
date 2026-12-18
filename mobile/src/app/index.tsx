import { ActivityIndicator, View } from 'react-native';
import { useSessao } from '../lib/sessao';
import { cores } from '../components/ui';
import Entrar from '../screens/Entrar';
import CriarPerfil from '../screens/CriarPerfil';
import Comprador from '../screens/Comprador';
import Motoqueiro from '../screens/Motoqueiro';
import Vendedor from '../screens/Vendedor';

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
  if (perfil.papel === 'motoqueiro') return <Motoqueiro />;
  if (perfil.papel === 'vendedor') return <Vendedor />;
  return <Comprador />;
}

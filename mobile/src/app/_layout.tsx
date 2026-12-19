import { Slot } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ProvedorSessao, useSessao } from '../lib/sessao';
import { useNotificacoes } from '../lib/notificacoes';
import { useAtualizacoes } from '../lib/atualizacoes';

export default function Raiz() {
  useAtualizacoes();
  return (
    <SafeAreaProvider>
      <ProvedorSessao>
        <StatusBar style="light" />
        <Notificacoes />
        <Slot />
      </ProvedorSessao>
    </SafeAreaProvider>
  );
}

function Notificacoes() {
  const { perfil } = useSessao();
  useNotificacoes(perfil?.id);
  return null;
}

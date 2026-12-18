import { Slot } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ProvedorSessao } from '../lib/sessao';
import { useAtualizacoes } from '../lib/atualizacoes';

export default function Raiz() {
  useAtualizacoes();
  return (
    <SafeAreaProvider>
      <ProvedorSessao>
        <StatusBar style="dark" />
        <Slot />
      </ProvedorSessao>
    </SafeAreaProvider>
  );
}

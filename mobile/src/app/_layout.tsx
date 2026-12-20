import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Slot } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ProvedorSessao, useSessao } from '../lib/sessao';
import { useNotificacoes } from '../lib/notificacoes';
import { useAtualizacoes } from '../lib/atualizacoes';
import { Abertura } from '../components/Abertura';
import { useMenosMovimento } from '../components/Cena';

export default function Raiz() {
  useAtualizacoes();
  // Abertura animada uma vez por cada vez que a app abre (não aparece com "menos movimento")
  const [abertura, setAbertura] = useState(true);
  const menosMovimento = useMenosMovimento();
  useEffect(() => {
    if (menosMovimento) setAbertura(false);
  }, [menosMovimento]);

  return (
    <SafeAreaProvider>
      <ProvedorSessao>
        <StatusBar style="light" />
        <Notificacoes />
        <View style={{ flex: 1 }}>
          <Slot />
          {abertura && <Abertura onFim={() => setAbertura(false)} />}
        </View>
      </ProvedorSessao>
    </SafeAreaProvider>
  );
}

function Notificacoes() {
  const { perfil } = useSessao();
  useNotificacoes(perfil?.id);
  return null;
}

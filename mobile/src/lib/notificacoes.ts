import { useEffect } from 'react';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { supabase } from './supabase';

// Com a app aberta, a notificação também aparece no topo do ecrã e toca.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/** Último resultado do registo (mostrado no menu do perfil, para diagnóstico). */
export let estadoNotificacoes = 'notificações: ainda não registado';

/**
 * Pede licença para mostrar notificações e guarda o "endereço" deste telemóvel no Supabase,
 * para o servidor poder avisar: novo pedido (motoqueiro), pedido aceite/recusado/entregue (comprador)
 * e "voltou a ter gás" (quem pediu para ser avisado).
 */
export function useNotificacoes(perfilId: string | undefined) {
  useEffect(() => {
    if (!perfilId) return;
    (async () => {
      if (!Device.isDevice) {
        estadoNotificacoes = 'notificações: só funcionam num telemóvel';
        return;
      }
      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('pedidos', {
          name: 'Pedidos e avisos de gás',
          importance: Notifications.AndroidImportance.MAX,
          vibrationPattern: [0, 300, 200, 300],
          lightColor: '#C2410C',
          sound: 'default',
        });
      }
      let { status } = await Notifications.getPermissionsAsync();
      if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
      if (status !== 'granted') {
        estadoNotificacoes = 'notificações: sem licença (ativa nas definições do telemóvel)';
        return;
      }
      const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
      const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
      const { error } = await supabase
        .from('tokens_push')
        .upsert({ perfil_id: perfilId, token, actualizado_em: new Date().toISOString() });
      estadoNotificacoes = error ? `notificações: erro ao guardar (${error.message})` : 'notificações: ativas';
    })().catch((e: unknown) => {
      estadoNotificacoes = `notificações: ${e instanceof Error ? e.message : String(e)}`;
    });
  }, [perfilId]);
}

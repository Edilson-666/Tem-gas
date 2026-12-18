import { useEffect } from 'react';
import * as Updates from 'expo-updates';

/**
 * Ao abrir a app, procura uma versão nova publicada no Expo.
 * Se houver, descarrega-a e reinicia a app já com as alterações (demora 1 a 2 segundos).
 */
export function useAtualizacoes() {
  useEffect(() => {
    if (__DEV__ || !Updates.isEnabled) return;
    (async () => {
      const { isAvailable } = await Updates.checkForUpdateAsync();
      if (!isAvailable) return;
      const { isNew } = await Updates.fetchUpdateAsync();
      if (isNew) await Updates.reloadAsync();
    })().catch(() => {
      // Sem internet ou servidor indisponível: continua com a versão que já tem.
    });
  }, []);
}

import { useEffect } from 'react';
import * as Updates from 'expo-updates';

/** Último estado da procura de atualizações (mostrado no menu do perfil, para diagnóstico). */
export let estadoAtualizacao = 'ainda não verificado';

/** Texto curto que identifica a versão que está a correr agora. */
export function versaoActual(): string {
  const id = Updates.updateId ? Updates.updateId.slice(0, 8) : 'sem id';
  const origem = Updates.isEmbeddedLaunch ? 'embutida' : 'atualização';
  return `${origem} ${id} · canal ${Updates.channel ?? '?'} · ${Updates.runtimeVersion ?? '?'}`;
}

/**
 * Ao abrir a app, procura uma versão nova publicada no Expo.
 * Se houver, descarrega-a e reinicia a app já com as alterações (demora 1 a 2 segundos).
 */
export function useAtualizacoes() {
  useEffect(() => {
    if (__DEV__) {
      estadoAtualizacao = 'modo de desenvolvimento';
      return;
    }
    if (!Updates.isEnabled) {
      estadoAtualizacao = 'atualizações desligadas';
      return;
    }
    (async () => {
      estadoAtualizacao = 'a procurar…';
      const { isAvailable } = await Updates.checkForUpdateAsync();
      if (!isAvailable) {
        estadoAtualizacao = 'já está na versão mais recente';
        return;
      }
      estadoAtualizacao = 'a descarregar…';
      const { isNew } = await Updates.fetchUpdateAsync();
      estadoAtualizacao = isNew ? 'a reiniciar…' : 'nada de novo';
      if (isNew) await Updates.reloadAsync();
    })().catch((e: unknown) => {
      // Sem internet ou servidor indisponível: continua com a versão que já tem.
      estadoAtualizacao = `erro: ${e instanceof Error ? e.message : String(e)}`;
    });
  }, []);
}

import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Cópia no telemóvel dos últimos dados vindos do servidor, para a app abrir
 * e mostrar alguma coisa mesmo com a Internet fraca ou sem Internet.
 */

const PREFIXO = 'temgas:cache:';

export async function lerCache<T>(chave: string): Promise<T | null> {
  try {
    const texto = await AsyncStorage.getItem(PREFIXO + chave);
    return texto ? (JSON.parse(texto) as T) : null;
  } catch {
    return null;
  }
}

export function guardarCache(chave: string, valor: unknown) {
  AsyncStorage.setItem(PREFIXO + chave, JSON.stringify(valor)).catch(() => {});
}

/** Apaga todas as cópias (ao sair da conta ou apagá-la). */
export async function limparCache() {
  try {
    const chaves = await AsyncStorage.getAllKeys();
    await AsyncStorage.multiRemove(chaves.filter((c) => c.startsWith(PREFIXO)));
  } catch {
    // sem problema: fica para a próxima
  }
}

import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

/**
 * Estado da ligação à Internet, deduzido dos próprios pedidos ao servidor
 * (sem bibliotecas nativas): um pedido que falha marca "sem rede", um que responde marca "com rede".
 * Sem rede, a app tenta de 10 em 10 segundos até voltar.
 */

const LIMITE_MS = 25000; // um pedido que demora mais do que isto conta como falhado
const SONDA_MS = 10000;

let online = true;
const ouvintes = new Set<(online: boolean) => void>();
let sonda: ReturnType<typeof setInterval> | null = null;

function marcar(estado: boolean) {
  if (estado === online) return;
  online = estado;
  ouvintes.forEach((f) => f(estado));
  if (!estado && !sonda) sonda = setInterval(sondar, SONDA_MS);
  if (estado && sonda) {
    clearInterval(sonda);
    sonda = null;
  }
}

/** Pergunta ao servidor se está acessível (pedido pequeno, sem dados). */
export function sondar() {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const chave = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !chave) return;
  fetchComLimite(`${url}/auth/v1/health`, { headers: { apikey: chave } }).catch(() => {});
}

// Ao voltar à app, confirma logo se há rede
AppState.addEventListener('change', (estado) => {
  if (estado === 'active' && !online) sondar();
});

/**
 * fetch com tempo limite e registo do estado da rede. Os envios de ficheiros (fotos) não têm limite,
 * porque numa rede lenta podem demorar mais.
 */
export const fetchComLimite: typeof fetch = async (entrada, opcoes) => {
  const endereco = typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
  const ficheiro = endereco.includes('/storage/v1/object/') && (opcoes?.method ?? 'GET') !== 'GET';
  const controlo = new AbortController();
  const original = opcoes?.signal;
  let cancelouQuemPediu = false;
  if (original) {
    if (original.aborted) controlo.abort();
    else
      original.addEventListener('abort', () => {
        cancelouQuemPediu = true;
        controlo.abort();
      });
  }
  const relogio = ficheiro ? null : setTimeout(() => controlo.abort(), LIMITE_MS);
  try {
    const resposta = await fetch(entrada, { ...opcoes, signal: controlo.signal });
    marcar(true);
    return resposta;
  } catch (e) {
    if (!cancelouQuemPediu) marcar(false);
    throw e;
  } finally {
    if (relogio) clearTimeout(relogio);
  }
};

/** true com Internet, false sem. */
export function useRede(): boolean {
  const [estado, setEstado] = useState(online);
  useEffect(() => {
    setEstado(online);
    ouvintes.add(setEstado);
    return () => {
      ouvintes.delete(setEstado);
    };
  }, []);
  return estado;
}

/** Chama `fn` sempre que a Internet volta (para recarregar os dados que podem ter mudado). */
export function useAoVoltarRede(fn: () => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const ouvir = (estado: boolean) => estado && ref.current();
    ouvintes.add(ouvir);
    return () => {
      ouvintes.delete(ouvir);
    };
  }, []);
}

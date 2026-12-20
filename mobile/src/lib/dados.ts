import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from './supabase';
import { guardarCache, lerCache } from './cache';
import { useAoVoltarRede } from './rede';
import type { Advertencias, LocalLoja, Loja, Mota, Nota, Pedido, Reserva } from './tipos';

// Uma mota que não manda a posição há mais de 10 minutos deixa de aparecer
// (por exemplo, o motoqueiro fechou a app sem ficar offline).
const MOTA_EXPIRA_MS = 10 * 60 * 1000;

function substituir<T extends { id: string }>(lista: T[], item: T): T[] {
  const i = lista.findIndex((x) => x.id === item.id);
  if (i === -1) return [...lista, item];
  const nova = lista.slice();
  nova[i] = item;
  return nova;
}

/** Todas as lojas, actualizadas em tempo real. */
export function useLojas() {
  const [lojas, setLojas] = useState<Loja[]>([]);
  const doServidor = useRef(false);

  const carregar = useCallback(() => {
    supabase
      .from('lojas')
      .select('*')
      .then(({ data }) => {
        if (!data) return;
        doServidor.current = true;
        setLojas(data as Loja[]);
      });
  }, []);

  useEffect(() => {
    // Primeiro a cópia guardada (abre logo, mesmo sem Internet); depois a lista do servidor
    lerCache<Loja[]>('lojas').then((copia) => copia && !doServidor.current && setLojas(copia));
    carregar();
    const canal = supabase
      .channel('lojas')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lojas' }, (p) => {
        if (p.eventType === 'DELETE') setLojas((l) => l.filter((x) => x.id !== (p.old as Loja).id));
        else setLojas((l) => substituir(l, p.new as Loja));
      })
      .subscribe();
    return () => {
      supabase.removeChannel(canal);
    };
  }, [carregar]);

  // Guarda cada nova versão da lista (só depois de a ter lido do servidor)
  useEffect(() => {
    if (doServidor.current) guardarCache('lojas', lojas);
  }, [lojas]);

  // Ao voltar a Internet, relê (pode ter mudado alguma coisa enquanto estava sem rede)
  useAoVoltarRede(carregar);

  return lojas;
}

/** Motas disponíveis, com a posição em tempo real. */
export function useMotasDisponiveis() {
  const [motas, setMotas] = useState<Mota[]>([]);
  const [agora, setAgora] = useState(Date.now());

  const carregar = useCallback(() => {
    supabase
      .from('motas')
      .select('*')
      .eq('disponivel', true)
      .then(({ data }) => data && setMotas(data as Mota[]));
  }, []);

  useEffect(() => {
    carregar();
    const canal = supabase
      .channel('motas')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'motas' }, (p) => {
        if (p.eventType === 'DELETE') setMotas((l) => l.filter((x) => x.id !== (p.old as Mota).id));
        else {
          const m = p.new as Mota;
          setMotas((l) => (m.disponivel ? substituir(l, m) : l.filter((x) => x.id !== m.id)));
        }
      })
      .subscribe();
    // De minuto a minuto: recarrega e esconde motas "esquecidas".
    const relogio = setInterval(() => {
      setAgora(Date.now());
      carregar();
    }, 60000);
    return () => {
      clearInterval(relogio);
      supabase.removeChannel(canal);
    };
  }, [carregar]);

  useAoVoltarRede(carregar);

  return motas.filter(
    (m) => m.lat != null && m.lng != null && agora - new Date(m.actualizado_em).getTime() < MOTA_EXPIRA_MS,
  );
}

/**
 * Pedidos de um utilizador (como comprador ou como motoqueiro), em tempo real.
 * Devolve só os que ainda estão em curso, mais o último que terminou (para mostrar o resultado).
 */
export function usePedidos(campo: 'comprador_id' | 'mota_id', id: string | undefined) {
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [recarga, setRecarga] = useState(0);
  useAoVoltarRede(() => setRecarga((n) => n + 1));

  useEffect(() => {
    if (!id) return;
    const chave = `pedidos:${campo}:${id}`;
    let lido = false;
    lerCache<Pedido[]>(chave).then((copia) => copia && !lido && setPedidos(copia));
    const desde = new Date(Date.now() - 6 * 3600 * 1000).toISOString();
    supabase
      .from('pedidos')
      .select('*')
      .eq(campo, id)
      .gte('criado_em', desde)
      .order('criado_em', { ascending: false })
      .then(({ data }) => {
        if (!data) return;
        lido = true;
        setPedidos(data as Pedido[]);
        guardarCache(chave, data);
      });
    const canal = supabase
      .channel(`pedidos-${campo}-${id}-${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pedidos', filter: `${campo}=eq.${id}` }, (p) => {
        if (p.eventType === 'DELETE') return;
        setPedidos((l) => {
          const nova = substituir(l, p.new as Pedido).sort((a, b) => b.criado_em.localeCompare(a.criado_em));
          guardarCache(chave, nova);
          return nova;
        });
      })
      .subscribe();
    return () => {
      supabase.removeChannel(canal);
    };
  }, [campo, id, recarga]);

  return pedidos;
}

/** Nome e telefone da outra pessoa de um pedido. */
export function usePerfilBasico(id: string | undefined) {
  const [perfil, setPerfil] = useState<{ nome: string; telefone: string | null } | null>(null);
  useEffect(() => {
    if (!id) {
      setPerfil(null);
      return;
    }
    let cancelado = false;
    // O telefone não está no perfil: o servidor só o dá com um pedido em curso entre as duas pessoas.
    Promise.all([
      supabase.from('perfis').select('nome').eq('id', id).maybeSingle(),
      supabase.rpc('telefone_de', { p_id: id }),
    ]).then(([perfilRes, telefoneRes]) => {
      if (cancelado || !perfilRes.data) return;
      setPerfil({ nome: perfilRes.data.nome, telefone: (telefoneRes.data as string | null) ?? null });
    });
    return () => {
      cancelado = true;
    };
  }, [id]);
  return perfil;
}

/** Caminho da foto dentro do bucket (aceita também os endereços públicos antigos). */
export function caminhoFoto(foto: string): string {
  const i = foto.indexOf('/fotos-lojas/');
  return i >= 0 ? foto.slice(i + '/fotos-lojas/'.length) : foto;
}

/**
 * Endereço temporário (1 hora) para mostrar a foto de uma loja.
 * As fotos não são públicas: o servidor só dá o endereço a quem pode ver o local exacto.
 */
export function useFotoLoja(foto: string | null | undefined) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(null);
    if (!foto) return;
    let cancelado = false;
    supabase.storage
      .from('fotos-lojas')
      .createSignedUrl(caminhoFoto(foto), 3600)
      .then(({ data }) => !cancelado && setUrl(data?.signedUrl ?? null));
    return () => {
      cancelado = true;
    };
  }, [foto]);
  return url;
}

/** As minhas advertências (como cliente e como loja). `chave` força nova leitura. */
export function useAdvertencias(chave?: string | number) {
  const [adv, setAdv] = useState<Advertencias | null>(null);
  useEffect(() => {
    let cancelado = false;
    supabase.rpc('minhas_advertencias').then(({ data }) => !cancelado && data && setAdv(data as Advertencias));
    return () => {
      cancelado = true;
    };
  }, [chave]);
  return adv;
}

/** Médias de estrelas de todas as lojas e motoqueiros (id → nota), em tempo real. */
export function useNotas() {
  const [notas, setNotas] = useState<Map<string, Nota>>(new Map());

  const lidas = useRef(false);

  const carregar = useCallback(() => {
    supabase
      .from('notas')
      .select('alvo_id, media, total')
      .then(({ data }) => {
        if (!data) return;
        lidas.current = true;
        guardarCache('notas', data);
        setNotas(new Map(data.map((n) => [n.alvo_id as string, { media: n.media, total: n.total }])));
      });
  }, []);
  useAoVoltarRede(carregar);

  useEffect(() => {
    lerCache<{ alvo_id: string; media: number; total: number }[]>('notas').then(
      (copia) =>
        copia && !lidas.current && setNotas(new Map(copia.map((n) => [n.alvo_id, { media: n.media, total: n.total }]))),
    );
    carregar();
    const canal = supabase
      .channel('avaliacoes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'avaliacoes' }, carregar)
      .subscribe();
    return () => {
      supabase.removeChannel(canal);
    };
  }, [carregar]);

  return notas;
}

/** Reservas "Vou buscar" de um comprador ou de uma loja (últimos 7 dias), em tempo real. */
export function useReservas(campo: 'comprador_id' | 'loja_id', id: string | undefined) {
  const [reservas, setReservas] = useState<Reserva[]>([]);
  const [, setTique] = useState(0);
  const [recarga, setRecarga] = useState(0);
  useAoVoltarRede(() => setRecarga((n) => n + 1));

  useEffect(() => {
    if (!id) return;
    const chave = `reservas:${campo}:${id}`;
    let lido = false;
    lerCache<Reserva[]>(chave).then((copia) => copia && !lido && setReservas(copia));
    const desde = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
    supabase
      .from('reservas')
      .select('*')
      .eq(campo, id)
      .gte('criado_em', desde)
      .order('criado_em', { ascending: false })
      .then(({ data }) => {
        if (!data) return;
        lido = true;
        setReservas(data as Reserva[]);
        guardarCache(chave, data);
      });
    const canal = supabase
      .channel(`reservas-${campo}-${id}-${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reservas', filter: `${campo}=eq.${id}` }, (p) => {
        if (p.eventType === 'DELETE') return;
        setReservas((l) => {
          const nova = substituir(l, p.new as Reserva).sort((a, b) => b.criado_em.localeCompare(a.criado_em));
          guardarCache(chave, nova);
          return nova;
        });
      })
      .subscribe();
    // De minuto a minuto, para as reservas expiradas saírem da lista
    const relogio = setInterval(() => setTique((n) => n + 1), 60000);
    return () => {
      clearInterval(relogio);
      supabase.removeChannel(canal);
    };
  }, [campo, id, recarga]);

  return reservas;
}

/**
 * Local exacto, referência e foto de uma loja. O servidor só os devolve ao dono
 * e a quem tem lá uma reserva activa; para os outros fica null.
 * `chave` força nova leitura (ex.: quando a reserva muda).
 */
export function useLocalLoja(lojaId: string | null | undefined, chave?: string | null) {
  const [local, setLocal] = useState<LocalLoja | null>(null);
  useEffect(() => {
    setLocal(null);
    if (!lojaId) return;
    let cancelado = false;
    supabase
      .from('lojas_local')
      .select('*')
      .eq('loja_id', lojaId)
      .maybeSingle()
      .then(({ data }) => !cancelado && setLocal((data as LocalLoja | null) ?? null));
    return () => {
      cancelado = true;
    };
  }, [lojaId, chave]);
  return [local, setLocal] as const;
}

/**
 * Código de 4 números (entrega ou reserva) que só o comprador vê. Fica guardado no telemóvel
 * para aparecer mesmo sem Internet, no balcão da loja ou à porta.
 */
export function useCodigo(tabela: 'codigos_entrega' | 'codigos_reserva', campo: 'pedido_id' | 'reserva_id', id: string | undefined) {
  const [codigo, setCodigo] = useState<string | null>(null);
  const [recarga, setRecarga] = useState(0);
  useAoVoltarRede(() => setRecarga((n) => n + 1));
  const anterior = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (anterior.current !== id) setCodigo(null); // outro pedido/reserva: não mostra o código antigo
    anterior.current = id;
    if (!id) return;
    let cancelado = false;
    const chave = `codigo:${id}`;
    lerCache<string>(chave).then((copia) => !cancelado && setCodigo((c) => c ?? copia));
    supabase
      .from(tabela)
      .select('codigo')
      .eq(campo, id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelado || error) return;
        setCodigo(data?.codigo ?? null);
        if (data?.codigo) guardarCache(chave, data.codigo);
      });
    return () => {
      cancelado = true;
    };
  }, [tabela, campo, id, recarga]);
  return codigo;
}

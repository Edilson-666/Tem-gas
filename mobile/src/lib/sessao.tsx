import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import type { Papel, Perfil } from './tipos';

interface EstadoSessao {
  carregando: boolean;
  sessao: Session | null;
  perfil: Perfil | null;
  recarregarPerfil: () => Promise<void>;
  mudarPapel: (papel: Papel) => Promise<string | null>;
  sair: () => Promise<void>;
  apagarConta: () => Promise<string | null>;
}

const Contexto = createContext<EstadoSessao | null>(null);

export function ProvedorSessao({ children }: { children: ReactNode }) {
  const [sessao, setSessao] = useState<Session | null>(null);
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [carregando, setCarregando] = useState(true);

  const carregarPerfil = useCallback(async (s: Session | null) => {
    if (!s) {
      setPerfil(null);
      return;
    }
    const { data } = await supabase.from('perfis').select('*').eq('id', s.user.id).maybeSingle();
    setPerfil((data as Perfil | null) ?? null);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSessao(data.session);
      await carregarPerfil(data.session);
      setCarregando(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_evento, s) => {
      setSessao(s);
      carregarPerfil(s);
    });
    return () => data.subscription.unsubscribe();
  }, [carregarPerfil]);

  // Ao voltar à app, relê o perfil (ex.: o administrador acabou de verificar a conta)
  useEffect(() => {
    const sub = AppState.addEventListener('change', (estado) => {
      if (estado === 'active') carregarPerfil(sessao);
    });
    return () => sub.remove();
  }, [carregarPerfil, sessao]);

  const valor: EstadoSessao = {
    carregando,
    sessao,
    perfil,
    recarregarPerfil: () => carregarPerfil(sessao),
    /** Muda o perfil (comprador / vendedor / motoqueiro). Devolve a mensagem de erro, ou null se correu bem. */
    mudarPapel: async (papel) => {
      if (!sessao) return 'Sem sessão';
      const id = sessao.user.id;
      // Ao sair do perfil de motoqueiro, a mota fica onde estava: deixa de enviar a posição
      // e sai do mapa sozinha 10 minutos depois (permite testar no mesmo telemóvel).
      if (papel === 'motoqueiro') {
        await supabase.from('motas').upsert({ id }, { onConflict: 'id', ignoreDuplicates: true });
      }
      const { error } = await supabase.from('perfis').update({ papel }).eq('id', id);
      if (error) return error.message;
      await carregarPerfil(sessao);
      return null;
    },
    sair: async () => {
      // Este telemóvel deixa de receber as notificações desta conta
      if (sessao) await supabase.from('tokens_push').delete().eq('perfil_id', sessao.user.id);
      await supabase.auth.signOut();
    },
    /** Apaga para sempre a conta e todos os dados. Devolve a mensagem de erro, ou null se correu bem. */
    apagarConta: async () => {
      if (!sessao) return 'Sem sessão';
      const id = sessao.user.id;
      // 1. Fotos da loja (os ficheiros não se apagam sozinhos com a conta)
      const { data: fotos } = await supabase.storage.from('fotos-lojas').list(id, { limit: 100 });
      if (fotos && fotos.length > 0) {
        await supabase.storage.from('fotos-lojas').remove(fotos.map((f) => `${id}/${f.name}`));
      }
      // Documentos da verificação de identidade
      const { data: docs } = await supabase.storage.from('documentos').list(id, { limit: 100 });
      if (docs && docs.length > 0) {
        await supabase.storage.from('documentos').remove(docs.map((f) => `${id}/${f.name}`));
      }
      // 2. A conta, e com ela perfil, loja, mota, pedidos, avisos, avaliações e notificações
      const { error } = await supabase.rpc('apagar_minha_conta');
      if (error) return error.message;
      await supabase.auth.signOut({ scope: 'local' });
      return null;
    },
  };

  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function useSessao() {
  const c = useContext(Contexto);
  if (!c) throw new Error('useSessao fora do ProvedorSessao');
  return c;
}

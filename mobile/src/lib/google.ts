import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { supabase } from './supabase';

WebBrowser.maybeCompleteAuthSession();

/**
 * Entrar com a conta Google.
 * Abre a página de login do Google no navegador e, no fim, volta à app (temgas://auth).
 * Devolve true se entrou, false se a pessoa cancelou. Lança um erro se algo falhar.
 */
export async function entrarComGoogle(): Promise<boolean> {
  const redirectTo = Linking.createURL('auth');
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo, skipBrowserRedirect: true },
  });
  if (error || !data.url) throw error ?? new Error('Sem endereço de login');

  const resultado = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (resultado.type !== 'success') return false;

  const url = new URL(resultado.url);
  const erro = url.searchParams.get('error_description');
  if (erro) throw new Error(erro);

  const codigo = url.searchParams.get('code');
  if (codigo) {
    const { error: e } = await supabase.auth.exchangeCodeForSession(codigo);
    if (e) throw e;
    return true;
  }

  // Alternativa: tokens no fim do endereço (#access_token=...&refresh_token=...)
  const fragmento = new URLSearchParams(url.hash.replace(/^#/, ''));
  const access_token = fragmento.get('access_token');
  const refresh_token = fragmento.get('refresh_token');
  if (access_token && refresh_token) {
    const { error: e } = await supabase.auth.setSession({ access_token, refresh_token });
    if (e) throw e;
    return true;
  }
  throw new Error('Resposta do Google sem código');
}

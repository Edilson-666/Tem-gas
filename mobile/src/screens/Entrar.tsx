import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '../lib/supabase';
import { entrarComGoogle } from '../lib/google';
import { Aviso, Botao, Campo, cores } from '../components/ui';

/** Entrada com o número de telefone (código por SMS). */
export default function Entrar() {
  const [numero, setNumero] = useState('');
  const [codigo, setCodigo] = useState('');
  const [enviado, setEnviado] = useState(false);
  const [aCarregar, setACarregar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  // "923 456 789" -> +244923456789 (Angola). Números de outros países: escrever com "+" (ex.: +55 11 91234 5678).
  const telefone = (() => {
    const digitos = numero.replace(/\D/g, '');
    if (numero.trim().startsWith('+') || digitos.startsWith('244')) return `+${digitos}`;
    return `+244${digitos}`;
  })();
  const numeroValido = telefone.startsWith('+244') ? /^\+2449\d{8}$/.test(telefone) : /^\+\d{8,15}$/.test(telefone);
  const [aEntrarGoogle, setAEntrarGoogle] = useState(false);

  async function google() {
    setErro(null);
    setAEntrarGoogle(true);
    try {
      await entrarComGoogle(); // se correr bem, o ProvedorSessao muda de ecrã sozinho
    } catch (e) {
      setErro(`Não foi possível entrar com o Google: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setAEntrarGoogle(false);
    }
  }

  async function enviarCodigo() {
    setErro(null);
    setACarregar(true);
    const { error } = await supabase.auth.signInWithOtp({ phone: telefone });
    setACarregar(false);
    if (error) setErro(`Não foi possível enviar o SMS: ${error.message}`);
    else setEnviado(true);
  }

  async function confirmarCodigo() {
    setErro(null);
    setACarregar(true);
    const { error } = await supabase.auth.verifyOtp({ phone: telefone, token: codigo.trim(), type: 'sms' });
    setACarregar(false);
    if (error) setErro('Código errado ou expirado.');
    // Se correr bem, o ProvedorSessao muda de ecrã sozinho.
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: cores.fundo }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.conteudo}>
        <View style={s.logo}>
          <Text style={s.logoTexto}>Tem Gás</Text>
        </View>
        <Text style={s.titulo}>Encontra gás perto de ti</Text>
        <Text style={s.texto}>Vê no mapa onde ainda há botijas e pede à mota que passa na tua rua.</Text>

        {!enviado ? (
          <>
            <Botao titulo="Entrar com Google" variante="escuro" onPress={google} carregando={aEntrarGoogle} />
            <View style={s.ou}>
              <View style={s.traco} />
              <Text style={s.texto}>ou com o número de telemóvel</Text>
              <View style={s.traco} />
            </View>
            <Campo
              rotulo="Número de telemóvel"
              placeholder="9XX XXX XXX  (outro país: +código)"
              keyboardType="phone-pad"
              autoComplete="tel"
              value={numero}
              onChangeText={setNumero}
            />
            <Botao titulo="Receber código por SMS" onPress={enviarCodigo} carregando={aCarregar} desactivado={!numeroValido} />
          </>
        ) : (
          <>
            <Text style={s.texto}>Enviámos um código para {telefone}.</Text>
            <Campo
              rotulo="Código do SMS"
              placeholder="123456"
              keyboardType="number-pad"
              autoComplete="sms-otp"
              textContentType="oneTimeCode"
              value={codigo}
              onChangeText={setCodigo}
            />
            <Botao titulo="Entrar" onPress={confirmarCodigo} carregando={aCarregar} desactivado={codigo.trim().length < 4} />
            <Botao titulo="Mudar número" variante="contorno" onPress={() => { setEnviado(false); setCodigo(''); }} />
          </>
        )}
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  conteudo: { flex: 1, padding: 24, gap: 16, justifyContent: 'center' },
  logo: { alignSelf: 'flex-start', backgroundColor: cores.laranja, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 8 },
  logoTexto: { color: '#FFFFFF', fontWeight: '800', fontSize: 20 },
  titulo: { fontSize: 28, fontWeight: '800', color: cores.tinta },
  texto: { fontSize: 15, lineHeight: 22, color: cores.cinza },
  ou: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  traco: { flex: 1, height: 1, backgroundColor: cores.linha },
});

import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '../lib/supabase';
import { Aviso, Botao, Campo, cores } from '../components/ui';

/** Entrada com o número de telefone (código por SMS). */
export default function Entrar() {
  const [numero, setNumero] = useState('');
  const [codigo, setCodigo] = useState('');
  const [enviado, setEnviado] = useState(false);
  const [aCarregar, setACarregar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  // Aceita "923 456 789" ou "+244923456789" e devolve "+244923456789"
  const telefone = (() => {
    const digitos = numero.replace(/\D/g, '');
    if (digitos.startsWith('244')) return `+${digitos}`;
    return `+244${digitos}`;
  })();
  const numeroValido = /^\+2449\d{8}$/.test(telefone);

  async function enviarCodigo() {
    setErro(null);
    setACarregar(true);
    const { error } = await supabase.auth.signInWithOtp({ phone: telefone });
    setACarregar(false);
    if (error) setErro('Não foi possível enviar o SMS. Confirma o número e tenta outra vez.');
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
            <Campo
              rotulo="Número de telemóvel"
              placeholder="9XX XXX XXX"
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
});

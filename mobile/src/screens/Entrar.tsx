import { useEffect, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { entrarComGoogle } from '../lib/google';
import { Aviso, Botao, Campo, cores } from '../components/ui';
import { Cena } from '../components/Cena';

const ESCURO = '#16202A';
const PAGINAS = 'https://edilson-666.github.io/Tem-gas';
const CHAVE_ULTIMO = 'temgas.ultimoMetodo';
type Metodo = 'google' | 'telefone';
// Login por SMS escondido até haver uma empresa de SMS (ex.: Twilio) ligada ao Supabase.
// Para voltar a mostrar o botão: mudar para true.
const SMS_LIGADO = false;

/** Ecrã de entrada: ilustração do Tem Gás, marca e formas de entrar (Google ou telefone). */
export default function Entrar() {
  const [modo, setModo] = useState<'inicio' | 'telefone'>('inicio');
  const [ultimo, setUltimo] = useState<Metodo | null>(null);
  const [numero, setNumero] = useState('');
  const [codigo, setCodigo] = useState('');
  const [enviado, setEnviado] = useState(false);
  const [aCarregar, setACarregar] = useState(false);
  const [aEntrarGoogle, setAEntrarGoogle] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(CHAVE_ULTIMO).then((v) => (v === 'google' || v === 'telefone') && setUltimo(v));
  }, []);
  const lembrar = (m: Metodo) => AsyncStorage.setItem(CHAVE_ULTIMO, m).catch(() => {});

  // "923 456 789" -> +244923456789 (Angola). Números de outros países: escrever com "+" (ex.: +55 11 91234 5678).
  const telefone = (() => {
    const digitos = numero.replace(/\D/g, '');
    if (numero.trim().startsWith('+') || digitos.startsWith('244')) return `+${digitos}`;
    return `+244${digitos}`;
  })();
  const numeroValido = telefone.startsWith('+244') ? /^\+2449\d{8}$/.test(telefone) : /^\+\d{8,15}$/.test(telefone);

  async function google() {
    setErro(null);
    setAEntrarGoogle(true);
    try {
      if (await entrarComGoogle()) await lembrar('google'); // o ProvedorSessao muda de ecrã sozinho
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
    else await lembrar('telefone');
  }

  function voltar() {
    setModo('inicio');
    setEnviado(false);
    setCodigo('');
    setErro(null);
  }

  // Com o teclado aberto, a ilustração encolhe para o campo ficar à vista
  const [tecladoAberto, setTecladoAberto] = useState(false);
  useEffect(() => {
    const abriu = Keyboard.addListener('keyboardDidShow', () => setTecladoAberto(true));
    const fechou = Keyboard.addListener('keyboardDidHide', () => setTecladoAberto(false));
    return () => {
      abriu.remove();
      fechou.remove();
    };
  }, []);

  const abrir = (pagina: string) => WebBrowser.openBrowserAsync(`${PAGINAS}/${pagina}`).catch(() => {});

  return (
    <View style={{ flex: 1, backgroundColor: ESCURO }}>
      <StatusBar style="light" />
      {/* 'padding' também no Android: com o ecrã de ponta a ponta, o Android já não encolhe a app sozinho */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        {/* Ilustração animada: Luanda ao pôr do sol, a loja com gás e a mota de 3 rodas */}
        <View style={{ flex: 1, minHeight: tecladoAberto ? 40 : 160 }}>
          <View
            style={StyleSheet.absoluteFill}
            accessible
            accessibilityRole="image"
            accessibilityLabel="Ilustração: uma mota de gás numa estrada ao pôr do sol, a caminho de uma loja de gás"
          >
            <Cena estilo={StyleSheet.absoluteFill} parado={tecladoAberto} />
          </View>
        </View>

        <SafeAreaView edges={['bottom']} style={s.painel}>
          <ScrollView contentContainerStyle={{ gap: 14 }} keyboardShouldPersistTaps="handled" bounces={false}>
            {/* Marca */}
            <View style={s.marca}>
              <Image source={require('../../assets/icon.png')} style={s.icone} accessibilityIgnoresInvertColors />
              <Text style={s.nome} accessibilityRole="header">
                Tem Gás
              </Text>
            </View>
            <Text style={s.frase}>Vê onde ainda há gás e pede à mota que passa na tua rua.</Text>

            {modo === 'inicio' ? (
              <View style={{ gap: 12, marginTop: 6 }}>
                <BotaoEntrada
                  icone="google"
                  titulo="Continuar com Google"
                  claro
                  carregando={aEntrarGoogle}
                  onPress={google}
                  ultimo={SMS_LIGADO && ultimo === 'google'}
                />
                {SMS_LIGADO && (
                  <BotaoEntrada
                    icone="phone"
                    titulo="Continuar com telefone"
                    onPress={() => setModo('telefone')}
                    ultimo={ultimo === 'telefone'}
                  />
                )}
              </View>
            ) : (
              <View style={s.cartao}>
                {!enviado ? (
                  <>
                    <Campo
                      rotulo="Número de telemóvel"
                      placeholder="9XX XXX XXX  (outro país: +código)"
                      keyboardType="phone-pad"
                      autoComplete="tel"
                      autoFocus
                      value={numero}
                      onChangeText={setNumero}
                    />
                    <Botao titulo="Receber código por SMS" onPress={enviarCodigo} carregando={aCarregar} desactivado={!numeroValido} />
                  </>
                ) : (
                  <>
                    <Text style={{ fontSize: 15, color: cores.cinza }}>Enviámos um código para {telefone}.</Text>
                    <Campo
                      rotulo="Código do SMS"
                      placeholder="123456"
                      keyboardType="number-pad"
                      autoComplete="sms-otp"
                      textContentType="oneTimeCode"
                      autoFocus
                      value={codigo}
                      onChangeText={setCodigo}
                    />
                    <Botao titulo="Entrar" onPress={confirmarCodigo} carregando={aCarregar} desactivado={codigo.trim().length < 4} />
                  </>
                )}
                <Botao titulo="Voltar" variante="contorno" onPress={voltar} />
              </View>
            )}

            {erro && <Aviso tipo="erro">{erro}</Aviso>}

            {/* Políticas */}
            <View style={s.rodape}>
              <Text style={s.legal}>Ao continuar, aceitas os</Text>
              <View style={s.links}>
                <Pressable accessibilityRole="link" onPress={() => abrir('termos.html')} hitSlop={8} style={s.link}>
                  <Text style={s.linkTexto}>Termos de uso</Text>
                </Pressable>
                <Text style={s.legal}>e a</Text>
                <Pressable accessibilityRole="link" onPress={() => abrir('privacidade.html')} hitSlop={8} style={s.link}>
                  <Text style={s.linkTexto}>Política de privacidade</Text>
                </Pressable>
              </View>
            </View>
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </View>
  );
}

/** Botão largo das formas de entrar, com a etiqueta "Último usado". */
function BotaoEntrada(props: {
  icone: 'google' | 'phone';
  titulo: string;
  onPress: () => void;
  claro?: boolean;
  carregando?: boolean;
  ultimo?: boolean;
}) {
  const cor = props.claro ? ESCURO : '#FFFFFF';
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ busy: !!props.carregando }}
        accessibilityHint={props.ultimo ? 'Foi a forma que usaste da última vez' : undefined}
        onPress={props.onPress}
        disabled={props.carregando}
        style={({ pressed }) => [
          s.entrada,
          props.claro ? { backgroundColor: '#FFFFFF' } : { borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.45)' },
          { opacity: props.carregando ? 0.6 : pressed ? 0.85 : 1 },
        ]}
      >
        <MaterialCommunityIcons name={props.icone} size={22} color={props.claro ? '#4285F4' : '#FFFFFF'} />
        <Text style={[s.entradaTexto, { color: cor }]}>{props.carregando ? 'A abrir o Google…' : props.titulo}</Text>
      </Pressable>
      {props.ultimo && (
        <View style={s.etiqueta} pointerEvents="none">
          <Text style={s.etiquetaTexto}>Último usado</Text>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  painel: { flexShrink: 1, backgroundColor: ESCURO, paddingHorizontal: 24, paddingTop: 4, paddingBottom: 12 },
  marca: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  icone: { width: 48, height: 48, borderRadius: 12 },
  nome: { fontSize: 36, fontWeight: '800', color: '#FFFFFF', letterSpacing: -0.5 },
  frase: { fontSize: 16, lineHeight: 23, color: '#C9D1D9', textAlign: 'center' },
  entrada: {
    minHeight: 56,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 16,
  },
  entradaTexto: { fontSize: 17, fontWeight: '700' },
  etiqueta: {
    position: 'absolute',
    top: -10,
    right: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: ESCURO,
  },
  etiquetaTexto: { fontSize: 11, fontWeight: '700', color: ESCURO },
  cartao: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 16, gap: 12 },
  rodape: { alignItems: 'center', marginTop: 4 },
  links: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center' },
  link: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 4 },
  legal: { fontSize: 13, color: '#8B96A1' },
  linkTexto: { fontSize: 13, color: '#E6EBF0', fontWeight: '600', textDecorationLine: 'underline' },
});

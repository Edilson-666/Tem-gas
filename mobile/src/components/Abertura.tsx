import { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import { Cena } from './Cena';

const DURACAO = 3200;
const LOGO = 96;
/** Tamanho do logo no ecrã de arranque nativo (app.json → expo-splash-screen → imageWidth). */
const LOGO_ARRANQUE = 140;
const TOPO_LOGO = 90;
/** Fundo do ecrã de arranque nativo: o mesmo laranja do fundo do logo. */
const COR_ARRANQUE = '#C2410C';

/**
 * Abertura de ~3 segundos ao abrir a app: a cena animada com o logo e o nome a aparecer.
 * Começa igual ao ecrã de arranque nativo (fundo laranja, logo ao centro) e o logo sobe
 * enquanto a cena aparece. Toca no ecrã para saltar. `onFim` é chamado quando acaba de desaparecer.
 */
export function Abertura({ onFim }: { onFim: () => void }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const ceu = useRef(new Animated.Value(0)).current;
  const tudo = useRef(new Animated.Value(1)).current;
  const logo = useRef(new Animated.Value(0)).current;
  const nome = useRef(new Animated.Value(0)).current;
  const frase = useRef(new Animated.Value(0)).current;
  const acabou = useRef(false);

  function sair() {
    if (acabou.current) return;
    acabou.current = true;
    Animated.timing(tudo, { toValue: 0, duration: 450, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(
      () => onFim(),
    );
  }

  useEffect(() => {
    Animated.sequence([
      Animated.delay(200),
      Animated.parallel([
        Animated.timing(logo, { toValue: 1, duration: 750, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
        Animated.timing(ceu, { toValue: 1, duration: 650, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      ]),
    ]).start();
    Animated.sequence([
      Animated.delay(800),
      Animated.timing(nome, { toValue: 1, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
    Animated.sequence([
      Animated.delay(1100),
      Animated.timing(frase, { toValue: 1, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
    const t = setTimeout(sair, DURACAO);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Distância entre o centro do ecrã (onde o Android mostra o logo) e o sítio final do logo.
  const desce = height / 2 - (insets.top + TOPO_LOGO + LOGO / 2);

  const subir = (v: Animated.Value) => ({
    opacity: v,
    transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }],
  });

  return (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity: tudo, zIndex: 100, elevation: 100, backgroundColor: COR_ARRANQUE }]}>
      <StatusBar style="light" />
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={sair}
        accessibilityRole="button"
        accessibilityLabel="Tem Gás. Toca para continuar"
      >
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: ceu }]}>
          <Cena estilo={StyleSheet.absoluteFill} />
        </Animated.View>
        <Animated.View style={[s.marca, { paddingTop: insets.top + TOPO_LOGO }]} pointerEvents="none">
          <Animated.View
            style={{
              transform: [
                { translateY: logo.interpolate({ inputRange: [0, 1], outputRange: [desce, 0] }) },
                { scale: logo.interpolate({ inputRange: [0, 1], outputRange: [LOGO_ARRANQUE / LOGO, 1] }) },
              ],
            }}
          >
            <Image source={require('../../assets/icon.png')} style={s.logo} accessibilityIgnoresInvertColors />
          </Animated.View>
          <Animated.Text style={[s.nome, subir(nome)]}>Tem Gás</Animated.Text>
          <Animated.Text style={[s.frase, subir(frase)]}>O gás mais perto de ti, laranja ou azul.</Animated.Text>
        </Animated.View>
        <Text style={[s.saltar, { bottom: insets.bottom + 18 }]}>Toca para continuar</Text>
      </Pressable>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  marca: { position: 'absolute', left: 0, right: 0, top: 0, alignItems: 'center', gap: 10, paddingHorizontal: 24 },
  logo: {
    width: LOGO,
    height: LOGO,
    borderRadius: 26,
  },
  nome: {
    fontSize: 40,
    fontWeight: '800',
    color: '#FFFFFF',
    textShadowColor: 'rgba(80,25,5,0.35)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 8,
  },
  frase: {
    fontSize: 17,
    fontWeight: '600',
    color: '#FFF3E8',
    textAlign: 'center',
    textShadowColor: 'rgba(80,25,5,0.35)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  saltar: { position: 'absolute', alignSelf: 'center', fontSize: 13, color: 'rgba(255,255,255,0.8)' },
});

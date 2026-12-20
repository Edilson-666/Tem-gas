import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';

// Desenho feito a 1080 x 1350 (ver ferramentas/gerar-cena.py). As peças são posicionadas nessa escala.
const LARGURA = 1080;
const ALTURA = 1350;
export const COR_CEU = '#E8743B';

const CEU = require('../../assets/cena/ceu.jpg');
const TERRA = require('../../assets/cena/terra.png');
const MOTA = require('../../assets/cena/mota.png');
const PASSARO = require('../../assets/cena/passaro.png');
const PINO = require('../../assets/cena/pino.png');

/** A pessoa pediu menos movimento nas definições do telemóvel? */
export function useMenosMovimento() {
  const [menos, setMenos] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setMenos);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setMenos);
    return () => sub.remove();
  }, []);
  return menos;
}

const ciclo = (valor: Animated.Value, para: number, ms: number, easing = Easing.inOut(Easing.sin)) =>
  Animated.loop(
    Animated.sequence([
      Animated.timing(valor, { toValue: para, duration: ms, easing, useNativeDriver: true }),
      Animated.timing(valor, { toValue: 0, duration: ms, easing, useNativeDriver: true }),
    ]),
  );

/**
 * Luanda ao pôr do sol, animada: o céu respira, os pássaros passam, o pino da loja salta
 * e a mota com botijas laranja e azul atravessa a estrada. O desenho fica preso em baixo e
 * ocupa a largura toda; o que sobra em cima é céu.
 */
export function Cena({ estilo, parado }: { estilo?: StyleProp<ViewStyle>; parado?: boolean }) {
  const [tamanho, setTamanho] = useState<{ w: number; h: number } | null>(null);
  const menosMovimento = useMenosMovimento();
  const quieto = parado || menosMovimento;

  const ceu = useRef(new Animated.Value(0)).current;
  const sol = useRef(new Animated.Value(0)).current;
  const passaros = useRef(new Animated.Value(0)).current;
  const asas = useRef(new Animated.Value(0)).current;
  const pino = useRef(new Animated.Value(0)).current;
  const onda = useRef(new Animated.Value(0)).current;
  // Começa parada em frente à loja (é assim que fica com "menos movimento")
  const mota = useRef(new Animated.Value(1)).current;
  const solavanco = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (quieto) return;
    const animacoes = [
      ciclo(ceu, 1, 9000),
      ciclo(sol, 1, 2600),
      Animated.loop(Animated.timing(passaros, { toValue: 1, duration: 17000, easing: Easing.linear, useNativeDriver: true })),
      ciclo(asas, 1, 320),
      ciclo(pino, 1, 650, Easing.out(Easing.quad)),
      Animated.loop(Animated.timing(onda, { toValue: 1, duration: 1600, easing: Easing.out(Easing.quad), useNativeDriver: true })),
      ciclo(solavanco, 1, 140),
      // A mota: entra pela esquerda, pára em frente à loja, segue para a direita e volta a entrar
      Animated.loop(
        Animated.sequence([
          Animated.timing(mota, { toValue: 0, duration: 0, useNativeDriver: true }),
          Animated.timing(mota, { toValue: 1, duration: 2600, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
          Animated.delay(1500),
          Animated.timing(mota, { toValue: 2, duration: 2300, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
          Animated.delay(900),
        ]),
      ),
    ];
    animacoes.forEach((a) => a.start());
    return () => animacoes.forEach((a) => a.stop());
  }, [quieto, ceu, sol, passaros, asas, pino, onda, mota, solavanco]);

  function medir(e: LayoutChangeEvent) {
    const { width, height } = e.nativeEvent.layout;
    if (!tamanho || tamanho.w !== width || tamanho.h !== height) setTamanho({ w: width, h: height });
  }

  // k: pontos do ecrã por unidade do desenho
  const k = tamanho ? tamanho.w / LARGURA : 0;
  const topo = tamanho ? tamanho.h - ALTURA * k : 0;
  const caixa = (x: number, y: number, w: number, h: number) => ({
    position: 'absolute' as const,
    left: x * k,
    top: y * k,
    width: w * k,
    height: h * k,
  });

  return (
    <View style={[s.fundo, estilo]} onLayout={medir} accessible={false} importantForAccessibility="no-hide-descendants">
      {tamanho && (
        <View style={{ position: 'absolute', left: 0, top: topo, width: tamanho.w, height: ALTURA * k }}>
          {/* Céu, a respirar devagar */}
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              { transform: [{ scale: ceu.interpolate({ inputRange: [0, 1], outputRange: [1.02, 1.07] }) }] },
            ]}
          >
            <Image source={CEU} style={StyleSheet.absoluteFill} contentFit="cover" />
          </Animated.View>
          {/* Brilho do sol */}
          <Animated.View
            style={[
              caixa(770 - 230, 700 - 230, 460, 460),
              s.brilho,
              {
                opacity: sol.interpolate({ inputRange: [0, 1], outputRange: [0.25, 0.5] }),
                transform: [{ scale: sol.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.08] }) }],
              },
            ]}
          />
          {/* Pássaros a atravessar o céu */}
          <Animated.View
            style={[
              caixa(0, 0, LARGURA, 500),
              {
                transform: [
                  { translateX: passaros.interpolate({ inputRange: [0, 1], outputRange: [-520 * k, 1180 * k] }) },
                ],
              },
            ]}
          >
            {[
              [330, 270, 1],
              [250, 318, 0.85],
              [190, 392, 0.7],
            ].map(([x, y, t], i) => (
              <Animated.View
                key={i}
                style={[
                  caixa(x - 330, y, 70 * t, 26 * t),
                  {
                    transform: [
                      { scaleY: asas.interpolate({ inputRange: [0, 1], outputRange: i % 2 ? [0.55, 1] : [1, 0.55] }) },
                    ],
                  },
                ]}
              >
                <Image source={PASSARO} style={StyleSheet.absoluteFill} contentFit="contain" />
              </Animated.View>
            ))}
          </Animated.View>
          {/* Colinas, estrada, embondeiro e loja */}
          <Image source={TERRA} style={StyleSheet.absoluteFill} contentFit="cover" />
          {/* Onda e pino da loja */}
          <Animated.View
            style={[
              caixa(890 - 75, 700 - 75, 150, 150),
              s.onda,
              {
                opacity: onda.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] }),
                transform: [{ scale: onda.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1.6] }) }],
              },
            ]}
          />
          <Animated.View
            style={[
              caixa(810, 628, 160, 180),
              { transform: [{ translateY: pino.interpolate({ inputRange: [0, 1], outputRange: [0, -14 * k] }) }] },
            ]}
          >
            <Image source={PINO} style={StyleSheet.absoluteFill} contentFit="contain" />
          </Animated.View>
          {/* A mota com as botijas */}
          <Animated.View
            style={[
              caixa(310, 985, 400, 220),
              {
                transform: [
                  { translateX: mota.interpolate({ inputRange: [0, 1, 2], outputRange: [-760 * k, 0, 820 * k] }) },
                  { translateY: solavanco.interpolate({ inputRange: [0, 1], outputRange: [0, -3 * k] }) },
                ],
              },
            ]}
          >
            <Image source={MOTA} style={StyleSheet.absoluteFill} contentFit="contain" />
          </Animated.View>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  fundo: { overflow: 'hidden', backgroundColor: COR_CEU },
  brilho: { borderRadius: 1000, backgroundColor: '#FFE9B8' },
  onda: { borderRadius: 1000, borderWidth: 6, borderColor: '#FFFFFF', backgroundColor: 'rgba(31,138,76,0.25)' },
});

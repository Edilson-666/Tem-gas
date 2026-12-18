import { useEffect, useState } from 'react';
import * as Location from 'expo-location';
import type { Coordenada } from './tipos';

// Centro de Luanda — usado enquanto não temos a localização real.
export const LUANDA: Coordenada = { latitude: -8.8383, longitude: 13.2344 };

/**
 * Pede permissão e acompanha a localização do telemóvel.
 * `intervaloMs` controla de quanto em quanto tempo actualiza (poupa bateria e dados).
 */
export function useLocalizacao(intervaloMs = 10000) {
  const [posicao, setPosicao] = useState<Coordenada | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let sub: Location.LocationSubscription | null = null;
    let cancelado = false;

    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setErro('Sem permissão de localização. Activa-a nas definições do telemóvel.');
        return;
      }
      const actual = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      if (!cancelado) setPosicao({ latitude: actual.coords.latitude, longitude: actual.coords.longitude });

      sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, timeInterval: intervaloMs, distanceInterval: 15 },
        (p) => setPosicao({ latitude: p.coords.latitude, longitude: p.coords.longitude }),
      );
      if (cancelado) sub.remove();
    })().catch(() => setErro('Não foi possível obter a localização.'));

    return () => {
      cancelado = true;
      sub?.remove();
    };
  }, [intervaloMs]);

  return { posicao, erro };
}

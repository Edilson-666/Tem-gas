import { forwardRef, useImperativeHandle, useRef, type ReactElement } from 'react';
import { StyleSheet } from 'react-native';
import { Camera, GeoJSONSource, Layer, Map, Marker, NativeUserLocation, type CameraRef } from '@maplibre/maplibre-react-native';
import type { Coordenada } from '../lib/tipos';
import { cores } from './ui';

// Mapa gratuito do OpenStreetMap servido pelo OpenFreeMap: sem chave e sem cartão.
const ESTILO_MAPA = 'https://tiles.openfreemap.org/styles/liberty';

export interface Marcador {
  id: string;
  pos: Coordenada;
  onPress?: () => void;
  conteudo: ReactElement;
  /** Que parte do desenho fica em cima do local: o centro (por omissão) ou a ponta de baixo (pinos). */
  ancora?: 'center' | 'bottom';
}

export interface MapaRef {
  /** Enquadra o mapa para mostrar todos estes pontos. */
  enquadrar: (pontos: Coordenada[]) => void;
}

const lngLat = (c: Coordenada): [number, number] => [c.longitude, c.latitude];

export const Mapa = forwardRef<MapaRef, { centro: Coordenada; marcadores: Marcador[]; rota?: Coordenada[] | null }>(
  function Mapa({ centro, marcadores, rota }, ref) {
    const camera = useRef<CameraRef>(null);

    useImperativeHandle(ref, () => ({
      enquadrar(pontos) {
        if (pontos.length === 0) return;
        const lngs = pontos.map((p) => p.longitude);
        const lats = pontos.map((p) => p.latitude);
        camera.current?.fitBounds([Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)], {
          padding: { top: 60, right: 60, bottom: 60, left: 60 },
          duration: 600,
        });
      },
    }));

    return (
      <Map style={StyleSheet.absoluteFill} mapStyle={ESTILO_MAPA} logo={false} compass={false}>
        <Camera ref={camera} initialViewState={{ center: lngLat(centro), zoom: 14 }} />
        <NativeUserLocation />
        {rota && rota.length > 1 && (
          <GeoJSONSource
            id="rota"
            data={{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: rota.map(lngLat) } }}
          >
            <Layer id="rota-linha" type="line" style={{ lineColor: cores.azul, lineWidth: 5, lineCap: 'round', lineJoin: 'round' }} />
          </GeoJSONSource>
        )}
        {marcadores.map((m) => (
          <Marker key={m.id} id={m.id} lngLat={lngLat(m.pos)} anchor={m.ancora ?? 'center'} onPress={m.onPress}>
            {m.conteudo}
          </Marker>
        ))}
      </Map>
    );
  },
);

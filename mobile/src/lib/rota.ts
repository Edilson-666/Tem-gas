import type { Coordenada } from './tipos';
import { distanciaMetros } from './formatar';

export interface Rota {
  pontos: Coordenada[];
  metros: number;
  segundos: number;
  aproximada: boolean; // true quando não houve internet/servidor e desenhámos uma linha recta
}

export type Modo = 'a-pe' | 'mota';

// Servidores públicos OSRM (OpenStreetMap). Servem para testes e pouco tráfego.
// Para produção: instalar um servidor OSRM próprio ou usar a Google Directions API.
const SERVIDORES: Record<Modo, string> = {
  'a-pe': 'https://routing.openstreetmap.de/routed-foot/route/v1/foot',
  mota: 'https://routing.openstreetmap.de/routed-car/route/v1/driving',
};

/** Calcula o caminho pelas ruas entre dois pontos. */
export async function calcularRota(de: Coordenada, para: Coordenada, modo: Modo): Promise<Rota> {
  const url =
    `${SERVIDORES[modo]}/${de.longitude},${de.latitude};${para.longitude},${para.latitude}` +
    '?overview=full&geometries=geojson';
  try {
    const controlo = new AbortController();
    const temporizador = setTimeout(() => controlo.abort(), 8000);
    const resp = await fetch(url, { signal: controlo.signal });
    clearTimeout(temporizador);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const dados = await resp.json();
    const r = dados.routes?.[0];
    if (!r) throw new Error('sem rota');
    return {
      pontos: (r.geometry.coordinates as [number, number][]).map(([lng, lat]) => ({ latitude: lat, longitude: lng })),
      metros: r.distance,
      segundos: r.duration,
      aproximada: false,
    };
  } catch {
    // Sem rede ou servidor em baixo: linha recta, com tempo estimado.
    const metros = distanciaMetros(de, para);
    const velocidade = modo === 'a-pe' ? 1.3 : 6; // metros por segundo
    return { pontos: [de, para], metros, segundos: metros / velocidade, aproximada: true };
  }
}

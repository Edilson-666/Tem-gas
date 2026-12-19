export type Papel = 'comprador' | 'vendedor' | 'motoqueiro';
export type Tamanho = '6kg' | '12kg';
export type EstadoPedido = 'pendente' | 'aceite' | 'recusado' | 'cancelado' | 'entregue';

export interface Perfil {
  id: string;
  nome: string;
  telefone: string | null;
  papel: Papel;
}

export interface Loja {
  id: string;
  dono_id: string;
  nome: string;
  /** Zona aproximada (300–600 m ao lado); o local exacto está em LocalLoja. */
  lat_aprox: number | null;
  lng_aprox: number | null;
  /** Bónus Tem Gás: desconto em Kz por botija para quem reserva pela app (0 = sem bónus). */
  desconto_kz?: number;
  stock_6kg: number;
  stock_12kg: number;
  preco_6kg: number | null;
  preco_12kg: number | null;
  verificada: boolean;
  oculta?: boolean;
  actualizado_em: string;
}

/** Local exacto, referência e foto: só o dono e quem reservou ("Vou buscar") os vêem. */
export interface LocalLoja {
  loja_id: string;
  lat: number;
  lng: number;
  referencia: string | null;
  foto_url: string | null;
}

export interface Mota {
  id: string;
  disponivel: boolean;
  lat: number | null;
  lng: number | null;
  stock_6kg: number;
  stock_12kg: number;
  preco_6kg: number | null;
  preco_12kg: number | null;
  verificada: boolean;
  oculta?: boolean;
  actualizado_em: string;
}

export interface Pedido {
  id: string;
  comprador_id: string;
  mota_id: string;
  tamanho: Tamanho;
  quantidade: number;
  lat: number;
  lng: number;
  referencia: string | null;
  estado: EstadoPedido;
  criado_em: string;
  actualizado_em: string;
}

export interface Reserva {
  id: string;
  comprador_id: string;
  loja_id: string;
  tamanho: Tamanho;
  quantidade: number;
  desconto_kz: number;
  estado: 'pendente' | 'levantada' | 'cancelada';
  criado_em: string;
  expira_em: string;
  levantada_em: string | null;
}

/** Reserva à espera do cliente e ainda dentro da hora. */
export const reservaActiva = (r: Reserva) => r.estado === 'pendente' && new Date(r.expira_em).getTime() > Date.now();

/** Média de estrelas de uma loja ou motoqueiro. */
export interface Nota {
  media: number;
  total: number;
}

export interface Coordenada {
  latitude: number;
  longitude: number;
}

export const temGas = (v: { stock_6kg: number; stock_12kg: number }) => v.stock_6kg + v.stock_12kg > 0;

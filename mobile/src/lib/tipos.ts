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
  referencia: string | null;
  lat: number;
  lng: number;
  foto_url: string | null;
  stock_6kg: number;
  stock_12kg: number;
  preco_6kg: number | null;
  preco_12kg: number | null;
  verificada: boolean;
  oculta?: boolean;
  actualizado_em: string;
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

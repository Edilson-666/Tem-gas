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
  /**
   * aguarda: à espera que a loja confirme (5 min) · pendente: a loja aceitou, guardada 1 hora ·
   * levantada · recusada (a loja negou) · cancelada (pelo cliente) · cancelada_loja (a loja cancelou depois de aceitar)
   */
  estado: 'aguarda' | 'pendente' | 'levantada' | 'recusada' | 'cancelada' | 'cancelada_loja';
  criado_em: string;
  /** aguarda: prazo da loja responder; pendente: até quando a botija fica guardada. */
  expira_em: string;
  levantada_em: string | null;
  aceite_em?: string | null;
  cancelada_em?: string | null;
  /** Quando o cliente tocou em "Estou na loja" (confirmado pelo GPS). */
  cheguei_em?: string | null;
}

const dentroDoPrazo = (r: Reserva) => new Date(r.expira_em).getTime() > Date.now();

/** Reserva aceite pela loja, à espera do cliente e ainda dentro da hora. */
export const reservaActiva = (r: Reserva) => r.estado === 'pendente' && dentroDoPrazo(r);

/** Pedido "Vou buscar" à espera que a loja confirme (5 minutos). */
export const reservaAguarda = (r: Reserva) => r.estado === 'aguarda' && dentroDoPrazo(r);

/** Advertências (últimos 30 dias). Com 3: 7 dias sem reservar (cliente) ou fora do mapa (loja). */
export interface Advertencias {
  comprador: number;
  comprador_bloqueado_ate: string | null;
  loja: number;
  loja_bloqueada_ate: string | null;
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

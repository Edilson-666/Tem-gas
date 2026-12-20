export type Papel = 'comprador' | 'vendedor' | 'motoqueiro';
export type Tamanho = '6kg' | '12kg';

/**
 * Em Angola as botijas conhecem-se pela cor: 12kg = gás laranja, 6kg = gás azul.
 * (Os valores guardados continuam '12kg' / '6kg'; só muda o que a pessoa lê.)
 */
export const NOME_GAS: Record<Tamanho, string> = { '12kg': 'Gás laranja', '6kg': 'Gás azul' };
export const COR_GAS: Record<Tamanho, string> = { '12kg': '#EA580C', '6kg': '#1C64F2' };
export const nomeGas = (t: string) => NOME_GAS[t as Tamanho] ?? t;
/** "gás laranja" — para o meio de uma frase. */
export const gas = (t: string) => nomeGas(t).toLowerCase();
/** Ordem em que aparecem: laranja primeiro. */
export const TAMANHOS: Tamanho[] = ['12kg', '6kg'];
export type EstadoPedido = 'pendente' | 'aceite' | 'recusado' | 'cancelado' | 'entregue';

export interface Perfil {
  id: string;
  nome: string;
  telefone: string | null;
  papel: Papel;
  criado_em?: string;
  /** Conta de administrador (só se muda no Supabase). */
  admin?: boolean;
  /** Conta verificada pelo administrador: só assim pode comprar e vender. */
  verificado?: boolean;
  provincia?: string | null;
  cidade?: string | null;
}

/** Pedido de verificação de identidade (lojas e motoqueiros). */
export interface Verificacao {
  id: string;
  perfil_id: string;
  papel: Papel;
  nome_completo: string;
  numero_bi: string;
  provincia?: string | null;
  cidade?: string | null;
  foto_bi_frente: string;
  foto_bi_verso: string;
  foto_rosto: string;
  estado: 'pendente' | 'aprovada' | 'reprovada';
  motivo: string | null;
  criado_em: string;
  analisada_em: string | null;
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
}

const dentroDoPrazo = (r: Reserva) => new Date(r.expira_em).getTime() > Date.now();

/** Reserva aceite pela loja, à espera do cliente e ainda dentro da hora. */
export const reservaActiva = (r: Reserva) => r.estado === 'pendente' && dentroDoPrazo(r);

/** Pedido "Vou buscar" à espera que a loja confirme (5 minutos). */
export const reservaAguarda = (r: Reserva) => r.estado === 'aguarda' && dentroDoPrazo(r);

/**
 * Cliente: não deu o código de uma reserva aceite → 30 dias sem reservar nem pedir gás.
 * Loja: advertências por cancelar depois de aceitar (3 em 30 dias → 7 dias fora do mapa).
 */
export interface Advertencias {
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

import type { Papel } from './tipos';

export const OPCOES_PAPEL: { papel: Papel; titulo: string; texto: string }[] = [
  { papel: 'comprador', titulo: 'Quero comprar gás', texto: 'Ver onde há gás e pedir entrega.' },
  { papel: 'vendedor', titulo: 'Tenho uma loja ou depósito', texto: 'Mostrar no mapa se tenho gás.' },
  { papel: 'motoqueiro', titulo: 'Vendo gás de mota', texto: 'Aparecer no mapa e receber pedidos.' },
];

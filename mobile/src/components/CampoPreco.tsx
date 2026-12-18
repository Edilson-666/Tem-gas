import { useEffect, useState } from 'react';
import { Campo } from './ui';

/** Campo de preço que só grava quando a pessoa sai do campo. */
export function CampoPreco(props: { rotulo: string; valor: number | null; onGuardar: (v: number | null) => void }) {
  const [texto, setTexto] = useState(props.valor?.toString() ?? '');
  useEffect(() => setTexto(props.valor?.toString() ?? ''), [props.valor]);
  return (
    <Campo
      rotulo={props.rotulo}
      keyboardType="number-pad"
      placeholder="Ex.: 7500"
      value={texto}
      onChangeText={(t) => setTexto(t.replace(/\D/g, ''))}
      onEndEditing={() => props.onGuardar(texto ? parseInt(texto, 10) : null)}
    />
  );
}

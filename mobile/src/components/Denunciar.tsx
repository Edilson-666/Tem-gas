import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { Aviso, Botao, cores } from './ui';

const MOTIVOS = [
  ['golpe', 'Tentativa de golpe'],
  ['pagamento_adiantado', 'Pediu pagamento adiantado'],
  ['sem_gas', 'Diz que tem gás mas não tem'],
  ['preco_errado', 'Preço diferente do anunciado'],
  ['local_falso', 'O local não existe ou está errado'],
  ['mau_atendimento', 'Mau atendimento'],
  ['outro', 'Outro motivo'],
] as const;
type Motivo = (typeof MOTIVOS)[number][0];

/** Link "Denunciar" com a janela de motivos. Com 3 denúncias de pessoas diferentes, o vendedor fica escondido. */
export function Denunciar({
  alvo,
  nome,
  autorId,
  escuro,
}: {
  alvo: { loja_id: string } | { mota_id: string };
  nome: string;
  autorId: string;
  escuro?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const [aberto, setAberto] = useState(false);
  const [motivo, setMotivo] = useState<Motivo | null>(null);
  const [detalhe, setDetalhe] = useState('');
  const [estado, setEstado] = useState<'nada' | 'a-enviar' | 'feito' | 'ja-feito'>('nada');
  const [erro, setErro] = useState<string | null>(null);
  const alvoId = 'loja_id' in alvo ? alvo.loja_id : alvo.mota_id;
  const coluna = 'loja_id' in alvo ? 'loja_id' : 'mota_id';

  // Já denunciei este vendedor?
  useEffect(() => {
    setEstado('nada');
    supabase
      .from('denuncias')
      .select('id')
      .eq('autor_id', autorId)
      .eq(coluna, alvoId)
      .maybeSingle()
      .then(({ data }) => data && setEstado('ja-feito'));
  }, [alvoId, autorId, coluna]);

  async function enviar() {
    if (!motivo) return;
    setErro(null);
    setEstado('a-enviar');
    const { error } = await supabase
      .from('denuncias')
      .insert({ autor_id: autorId, ...alvo, motivo, detalhe: detalhe.trim() || null });
    if (error) {
      setEstado('nada');
      setErro(error.code === '23505' ? 'Já denunciaste este vendedor.' : `Não foi possível enviar: ${error.message}`);
      return;
    }
    setEstado('feito');
  }

  if (estado === 'ja-feito') {
    return <Text style={[s.feito, escuro && { color: '#B4ADA6' }]}>Já denunciaste {nome}. A equipa Tem Gás vai analisar.</Text>;
  }

  return (
    <>
      <Pressable accessibilityRole="button" onPress={() => setAberto(true)} style={s.link} hitSlop={6}>
        <MaterialCommunityIcons name="flag-outline" size={18} color={escuro ? '#FCA5A5' : cores.vermelho} />
        <Text style={[s.linkTexto, escuro && { color: '#FCA5A5' }]}>Denunciar</Text>
      </Pressable>

      <Modal visible={aberto} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={() => setAberto(false)}>
        <Pressable style={s.fundo} onPress={() => setAberto(false)} accessibilityLabel="Fechar" />
        <View style={[s.folha, { paddingBottom: insets.bottom + 16 }]}>
          {estado === 'feito' ? (
            <>
              <Text style={s.titulo}>Obrigado</Text>
              <Aviso tipo="sucesso">
                A denúncia foi enviada. Quando várias pessoas denunciam o mesmo vendedor, ele sai do mapa até a equipa Tem Gás ver o caso.
              </Aviso>
              <Botao titulo="Fechar" onPress={() => { setAberto(false); setEstado('ja-feito'); }} />
            </>
          ) : (
            <>
              <Text style={s.titulo}>Denunciar {nome}</Text>
              <Text style={s.cinza}>O que aconteceu?</Text>
              {MOTIVOS.map(([id, texto]) => {
                const activo = motivo === id;
                return (
                  <Pressable
                    key={id}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: activo }}
                    onPress={() => setMotivo(id)}
                    style={[s.opcao, activo && s.opcaoActiva]}
                  >
                    <MaterialCommunityIcons
                      name={activo ? 'radiobox-marked' : 'radiobox-blank'}
                      size={22}
                      color={activo ? cores.laranja : '#B9A79A'}
                    />
                    <Text style={s.opcaoTexto}>{texto}</Text>
                  </Pressable>
                );
              })}
              <TextInput
                placeholder="Conta o que aconteceu (opcional)"
                placeholderTextColor="#8A8478"
                value={detalhe}
                onChangeText={setDetalhe}
                maxLength={500}
                multiline
                style={s.campo}
                accessibilityLabel="Detalhes da denúncia"
              />
              {erro && <Aviso tipo="erro">{erro}</Aviso>}
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Botao titulo="Cancelar" variante="contorno" estilo={{ flex: 1 }} onPress={() => setAberto(false)} />
                <Botao
                  titulo="Enviar denúncia"
                  variante="perigo"
                  estilo={{ flex: 1 }}
                  onPress={enviar}
                  carregando={estado === 'a-enviar'}
                  desactivado={!motivo}
                />
              </View>
            </>
          )}
        </View>
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  link: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', minHeight: 44, paddingHorizontal: 8 },
  linkTexto: { fontSize: 14, fontWeight: '600', color: cores.vermelho },
  feito: { fontSize: 13, color: cores.cinza, textAlign: 'center' },
  fundo: { flex: 1, backgroundColor: 'rgba(22,32,42,0.5)' },
  folha: { backgroundColor: cores.fundo, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, gap: 10 },
  titulo: { fontSize: 20, fontWeight: '800', color: cores.tinta },
  cinza: { fontSize: 14, color: cores.cinza },
  opcao: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: cores.linha,
  },
  opcaoActiva: { borderColor: cores.laranja, borderWidth: 2 },
  opcaoTexto: { fontSize: 15, color: cores.tinta, flex: 1 },
  campo: {
    minHeight: 64,
    borderWidth: 1,
    borderColor: cores.linha,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    padding: 12,
    fontSize: 15,
    color: cores.tinta,
    textAlignVertical: 'top',
  },
});

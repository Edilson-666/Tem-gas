import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '../lib/supabase';
import { useSessao } from '../lib/sessao';
import type { Papel } from '../lib/tipos';
import { Aviso, Botao, Campo, cores } from '../components/ui';

const OPCOES: { papel: Papel; titulo: string; texto: string }[] = [
  { papel: 'comprador', titulo: 'Quero comprar gás', texto: 'Ver onde há gás e pedir entrega.' },
  { papel: 'vendedor', titulo: 'Tenho uma loja ou depósito', texto: 'Mostrar no mapa se tenho gás.' },
  { papel: 'motoqueiro', titulo: 'Vendo gás de mota', texto: 'Aparecer no mapa e receber pedidos.' },
];

export default function CriarPerfil() {
  const { sessao, recarregarPerfil, sair } = useSessao();
  const [nome, setNome] = useState('');
  const [contacto, setContacto] = useState(sessao?.user.phone ? `+${sessao.user.phone.replace(/^\+/, '')}` : '');
  const [papel, setPapel] = useState<Papel>('comprador');
  const [aGuardar, setAGuardar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function guardar() {
    if (!sessao) return;
    setErro(null);
    setAGuardar(true);
    const id = sessao.user.id;
    const { error } = await supabase.from('perfis').insert({ id, nome: nome.trim(), papel, telefone: contacto.trim() || null });
    if (!error && papel === 'motoqueiro') {
      await supabase.from('motas').insert({ id });
    }
    setAGuardar(false);
    if (error) setErro('Não foi possível guardar. Tenta outra vez.');
    else await recarregarPerfil();
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: cores.fundo }}>
      <ScrollView contentContainerStyle={s.conteudo}>
        <Text style={s.titulo}>Bem-vindo ao Tem Gás</Text>
        <Campo rotulo="O teu nome" placeholder="Ex.: Ana" value={nome} onChangeText={setNome} autoCapitalize="words" />
        <Campo
          rotulo="Número para contacto (opcional)"
          placeholder="Para o motoqueiro ou o cliente te ligar"
          keyboardType="phone-pad"
          value={contacto}
          onChangeText={setContacto}
        />
        <Text style={s.rotulo}>Como vais usar a app?</Text>
        {OPCOES.map((o) => {
          const activo = papel === o.papel;
          return (
            <Pressable
              key={o.papel}
              accessibilityRole="radio"
              accessibilityState={{ selected: activo }}
              onPress={() => setPapel(o.papel)}
              style={[s.opcao, activo && { borderColor: cores.laranja, borderWidth: 2, backgroundColor: '#FFF7F2' }]}
            >
              <Text style={s.opcaoTitulo}>{o.titulo}</Text>
              <Text style={s.opcaoTexto}>{o.texto}</Text>
            </Pressable>
          );
        })}
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        <Botao titulo="Continuar" onPress={guardar} carregando={aGuardar} desactivado={nome.trim().length < 2} />
        <Botao titulo="Sair" variante="contorno" onPress={sair} />
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  conteudo: { padding: 24, gap: 14 },
  titulo: { fontSize: 26, fontWeight: '800', color: cores.tinta, marginBottom: 6 },
  rotulo: { fontSize: 14, fontWeight: '600', color: cores.tinta, marginTop: 6 },
  opcao: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: cores.linha, borderRadius: 14, padding: 16, gap: 4 },
  opcaoTitulo: { fontSize: 16, fontWeight: '700', color: cores.tinta },
  opcaoTexto: { fontSize: 14, color: cores.cinza },
});

import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../lib/supabase';
import { useSessao } from '../lib/sessao';
import type { Papel } from '../lib/tipos';
import { OPCOES_PAPEL as OPCOES } from '../lib/papeis';
import { Aviso, Botao, Campo, cores } from '../components/ui';
import { EscolherProvincia } from '../components/Verificacao';
import { Cabecalho, Fundo, TituloCabecalho } from '../components/Tema';


export default function CriarPerfil() {
  const { sessao, recarregarPerfil, sair } = useSessao();
  const [nome, setNome] = useState('');
  const [contacto, setContacto] = useState(sessao?.user.phone ? `+${sessao.user.phone.replace(/^\+/, '')}` : '');
  const [papel, setPapel] = useState<Papel>('comprador');
  const [provincia, setProvincia] = useState('');
  const [cidade, setCidade] = useState('');
  const [aGuardar, setAGuardar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function guardar() {
    if (!sessao) return;
    setErro(null);
    setAGuardar(true);
    const id = sessao.user.id;
    const { error } = await supabase.from('perfis').insert({ id, nome: nome.trim(), papel, telefone: contacto.trim() || null });
    if (!error) {
      // Província e cidade à parte: se falhar, o perfil fica criado na mesma
      await supabase.from('perfis').update({ provincia, cidade: cidade.trim() || null }).eq('id', id);
    }
    if (!error && papel === 'motoqueiro') {
      await supabase.from('motas').insert({ id });
    }
    setAGuardar(false);
    if (error) setErro(`Não foi possível guardar: ${error.message}`);
    else await recarregarPerfil();
  }

  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: cores.fundo }}>
      <Fundo />
      <Cabecalho>
        <TituloCabecalho titulo="Bem-vindo ao Tem Gás" subtitulo="Só falta o teu nome, onde vives e como vais usar a app." />
      </Cabecalho>
      <ScrollView contentContainerStyle={[s.conteudo, { paddingBottom: insets.bottom + 24 }]}>
        <Campo rotulo="O teu nome" placeholder="Ex.: Ana" value={nome} onChangeText={setNome} autoCapitalize="words" />
        <Campo
          rotulo="Número para contacto (opcional)"
          placeholder="Para o motoqueiro ou o cliente te ligar"
          keyboardType="phone-pad"
          value={contacto}
          onChangeText={setContacto}
        />
        <EscolherProvincia valor={provincia} onChange={setProvincia} />
        <Campo rotulo="Cidade ou município" placeholder="Ex.: Viana, Lobito, Lubango" value={cidade} onChangeText={setCidade} autoCapitalize="words" maxLength={60} />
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
        <Botao titulo="Continuar" onPress={guardar} carregando={aGuardar} desactivado={nome.trim().length < 2 || !provincia} />
        <Botao titulo="Sair" variante="contorno" onPress={sair} />
      </ScrollView>
    </View>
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

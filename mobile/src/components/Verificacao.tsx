import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import type { Verificacao } from '../lib/tipos';
import { PROVINCIAS } from '../lib/provincias';
import { useSessao } from '../lib/sessao';
import { useMudarSeparador } from './BarraInferior';
import { Aviso, Botao, Campo, cores } from './ui';

type Foto = 'frente' | 'verso' | 'rosto';

const FOTOS: { id: Foto; titulo: string; dica: string; icone: keyof typeof MaterialCommunityIcons.glyphMap }[] = [
  { id: 'frente', titulo: 'BI — frente', dica: 'Bem focado, sem reflexos', icone: 'card-account-details-outline' },
  { id: 'verso', titulo: 'BI — verso', dica: 'O lado de trás do BI', icone: 'card-bulleted-outline' },
  { id: 'rosto', titulo: 'Foto do teu rosto', dica: 'Segura o BI ao lado da cara', icone: 'face-recognition' },
];

/** A última verificação desta pessoa (ou null se nunca enviou). */
export async function minhaVerificacao(id: string): Promise<Verificacao | null> {
  const { data } = await supabase
    .from('verificacoes')
    .select('*')
    .eq('perfil_id', id)
    .order('criado_em', { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as Verificacao | null) ?? null;
}

export function textoEstadoVerificacao(v: Verificacao | null | undefined, verificada?: boolean) {
  if (verificada || v?.estado === 'aprovada') return 'Verificado';
  if (v?.estado === 'pendente') return 'Em análise';
  if (v?.estado === 'reprovada') return 'Recusada';
  return 'Por fazer';
}

/** Tira (ou escolhe) uma foto e envia-a para a pasta privada da pessoa. Devolve o caminho. */
async function enviarDocumento(id: string, foto: Foto, origem: 'camera' | 'galeria'): Promise<string | null> {
  // A galeria usa o selector de fotos do Android: não precisa de permissão (regra da Play Store)
  const perm = origem === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : { granted: true };
  if (!perm.granted) {
    Alert.alert('Sem permissão', 'Activa a permissão nas definições do telemóvel.');
    return null;
  }
  const opcoes: ImagePicker.ImagePickerOptions = {
    mediaTypes: 'images',
    allowsEditing: true,
    aspect: foto === 'rosto' ? [3, 4] : [16, 10],
    quality: 0.6,
    cameraType: foto === 'rosto' ? ImagePicker.CameraType.front : ImagePicker.CameraType.back,
  };
  const r = origem === 'camera' ? await ImagePicker.launchCameraAsync(opcoes) : await ImagePicker.launchImageLibraryAsync(opcoes);
  if (r.canceled || !r.assets[0]) return null;
  const ficheiro = r.assets[0];
  const bytes = await (await fetch(ficheiro.uri)).arrayBuffer();
  const tipo = ficheiro.mimeType ?? 'image/jpeg';
  const caminho = `${id}/${foto}-${Date.now()}.${tipo.split('/')[1] ?? 'jpg'}`;
  const { error } = await supabase.storage.from('documentos').upload(caminho, bytes, { contentType: tipo });
  if (error) {
    Alert.alert('Erro', `Não foi possível enviar a foto: ${error.message}`);
    return null;
  }
  return caminho;
}

/** Endereço temporário (1 hora) de um documento privado. */
export function useDocumento(caminho: string | null | undefined) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(null);
    if (!caminho) return;
    let cancelado = false;
    supabase.storage
      .from('documentos')
      .createSignedUrl(caminho, 3600)
      .then(({ data }) => !cancelado && setUrl(data?.signedUrl ?? null));
    return () => {
      cancelado = true;
    };
  }, [caminho]);
  return url;
}

/** Escolher a província (botões) — usado na verificação e em "Os meus dados". */
export function EscolherProvincia({ valor, onChange }: { valor: string; onChange: (p: string) => void }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.rotulo}>Província</Text>
      <View style={s.chips}>
        {PROVINCIAS.map((p) => {
          const activa = p === valor;
          return (
            <Pressable
              key={p}
              accessibilityRole="radio"
              accessibilityState={{ selected: activa }}
              onPress={() => onChange(p)}
              style={[s.chip, activa && s.chipActivo]}
            >
              <Text style={[s.chipTexto, activa && { color: '#FFFFFF', fontWeight: '700' }]}>{p}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/**
 * Aviso para quem ainda não está verificado, com botão que abre o Perfil.
 * `para`: o que fica bloqueado (comprar, aparecer no mapa como loja ou como mota).
 */
export function AvisoVerificar({ para }: { para: 'comprar' | 'loja' | 'mota' }) {
  const { perfil } = useSessao();
  const mudar = useMudarSeparador();
  if (!perfil || perfil.verificado) return null;
  const texto =
    para === 'comprar'
      ? 'Para comprar gás tens de verificar a tua conta. Só demora um minuto: BI e uma foto tua.'
      : para === 'loja'
        ? 'A tua loja ainda NÃO aparece no mapa. Verifica a tua conta (BI e uma foto tua) e o administrador aprova.'
        : 'A tua mota ainda NÃO aparece no mapa. Verifica a tua conta (BI e uma foto tua) e o administrador aprova.';
  return (
    <View style={s.aviso}>
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
        <MaterialCommunityIcons name="shield-alert-outline" size={24} color={cores.ambarTexto} />
        <Text style={s.avisoTexto}>{texto}</Text>
      </View>
      <Botao titulo="Verificar a minha conta" onPress={() => mudar('perfil')} />
    </View>
  );
}

/** Pergunta se quer verificar agora (quando tenta comprar sem estar verificado). */
export function pedirParaVerificar(abrirPerfil: () => void) {
  Alert.alert(
    'Verifica a tua conta',
    'Para comprar gás, primeiro o administrador do Tem Gás tem de verificar a tua conta. Envia o teu BI e uma foto tua — só demora um minuto.',
    [
      { text: 'Agora não', style: 'cancel' },
      { text: 'Verificar agora', onPress: abrirPerfil },
    ],
  );
}

/**
 * Painel "Verificação de identidade": mostra o estado e, se ainda não foi aprovada nem está
 * em análise, o formulário com nome, nº do BI, província, cidade e três fotos.
 */
export function PainelVerificacao(props: {
  id: string;
  verificacao: Verificacao | null;
  verificada?: boolean;
  onEnviada: (v: Verificacao | null) => void;
}) {
  const v = props.verificacao;
  const [nome, setNome] = useState(v?.nome_completo ?? '');
  const [bi, setBi] = useState(v?.numero_bi ?? '');
  const { perfil, recarregarPerfil } = useSessao();
  const [provincia, setProvincia] = useState(v?.provincia ?? perfil?.provincia ?? '');
  const [cidade, setCidade] = useState(v?.cidade ?? perfil?.cidade ?? '');
  const [fotos, setFotos] = useState<Partial<Record<Foto, string>>>({});
  const [aEnviarFoto, setAEnviarFoto] = useState<Foto | null>(null);
  const [aEnviar, setAEnviar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  if (props.verificada || v?.estado === 'aprovada') {
    return <Aviso tipo="sucesso">A tua conta está verificada. Já podes comprar e vender no Tem Gás.</Aviso>;
  }
  if (v?.estado === 'pendente') {
    return (
      <Aviso tipo="espera">
        Recebemos os teus documentos. A equipa Tem Gás vai analisar e recebes uma notificação com a resposta.
      </Aviso>
    );
  }

  function escolher(foto: Foto) {
    Alert.alert('Foto', 'De onde queres a foto?', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Galeria', onPress: () => enviar(foto, 'galeria') },
      { text: 'Câmara', onPress: () => enviar(foto, 'camera') },
    ]);
  }

  async function enviar(foto: Foto, origem: 'camera' | 'galeria') {
    setAEnviarFoto(foto);
    const caminho = await enviarDocumento(props.id, foto, origem);
    setAEnviarFoto(null);
    if (caminho) setFotos((f) => ({ ...f, [foto]: caminho }));
  }

  async function submeter() {
    if (nome.trim().length < 5) return setErro('Escreve o teu nome completo, como está no BI.');
    if (bi.replace(/\s/g, '').length < 6) return setErro('Escreve o número do BI.');
    if (!provincia) return setErro('Escolhe a tua província.');
    if (cidade.trim().length < 2) return setErro('Escreve a tua cidade ou município.');
    if (!fotos.frente || !fotos.verso || !fotos.rosto) return setErro('Faltam fotos: precisamos das três.');
    setErro(null);
    setAEnviar(true);
    const { error } = await supabase.rpc('pedir_verificacao', {
      p_nome: nome.trim(),
      p_bi: bi,
      p_provincia: provincia,
      p_cidade: cidade.trim(),
      p_frente: fotos.frente,
      p_verso: fotos.verso,
      p_rosto: fotos.rosto,
    });
    setAEnviar(false);
    if (error) return setErro(error.message);
    await recarregarPerfil();
    props.onEnviada(await minhaVerificacao(props.id));
  }

  return (
    <View style={{ gap: 10 }}>
      {v?.estado === 'reprovada' ? (
        <Aviso tipo="erro">Não foi aprovada{v.motivo ? `: ${v.motivo}` : ''}. Corrige e envia de novo.</Aviso>
      ) : (
        <Text style={s.cinza}>
          Para comprar e vender no Tem Gás, a tua conta tem de ser verificada. Os documentos só são vistos pelo administrador.
        </Text>
      )}
      <Campo rotulo="Nome completo (como no BI)" value={nome} onChangeText={setNome} autoCapitalize="words" maxLength={80} />
      <Campo rotulo="Número do BI" value={bi} onChangeText={setBi} autoCapitalize="characters" maxLength={20} placeholder="000000000LA000" />
      <EscolherProvincia valor={provincia} onChange={setProvincia} />
      <Campo rotulo="Cidade ou município" value={cidade} onChangeText={setCidade} autoCapitalize="words" maxLength={60} placeholder="Ex.: Viana, Lobito, Lubango" />
      {FOTOS.map((f) => (
        <FotoDocumento
          key={f.id}
          titulo={f.titulo}
          dica={f.dica}
          icone={f.icone}
          caminho={fotos[f.id]}
          aEnviar={aEnviarFoto === f.id}
          onPress={() => escolher(f.id)}
        />
      ))}
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      <Botao titulo="Enviar para verificação" onPress={submeter} carregando={aEnviar} desactivado={aEnviarFoto !== null} />
    </View>
  );
}

function FotoDocumento(props: {
  titulo: string;
  dica: string;
  icone: keyof typeof MaterialCommunityIcons.glyphMap;
  caminho?: string;
  aEnviar: boolean;
  onPress: () => void;
}) {
  const url = useDocumento(props.caminho);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${props.titulo}. ${props.caminho ? 'Enviada, toca para trocar' : 'Toca para tirar a foto'}`}
      onPress={props.onPress}
      disabled={props.aEnviar}
      style={({ pressed }) => [s.foto, props.caminho && s.fotoFeita, pressed && { opacity: 0.85 }]}
    >
      {url ? (
        <Image source={{ uri: url }} style={s.miniatura} contentFit="cover" accessibilityIgnoresInvertColors />
      ) : (
        <View style={[s.miniatura, s.miniaturaVazia]}>
          <MaterialCommunityIcons name={props.icone} size={26} color={cores.laranja} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={s.fotoTitulo}>{props.titulo}</Text>
        <Text style={s.cinza}>{props.aEnviar ? 'A enviar…' : props.caminho ? 'Enviada ✓ · toca para trocar' : props.dica}</Text>
      </View>
      <MaterialCommunityIcons
        name={props.caminho ? 'check-circle' : 'camera-plus-outline'}
        size={24}
        color={props.caminho ? cores.verde : cores.cinza}
      />
    </Pressable>
  );
}

const s = StyleSheet.create({
  cinza: { fontSize: 13, lineHeight: 18, color: cores.cinza },
  rotulo: { fontSize: 14, fontWeight: '600', color: cores.tinta },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderWidth: 1, borderColor: '#EDC3A6', borderRadius: 16, paddingHorizontal: 11, minHeight: 34, justifyContent: 'center', backgroundColor: '#FFFFFF' },
  chipActivo: { backgroundColor: cores.laranja, borderColor: cores.laranja },
  chipTexto: { fontSize: 13, color: cores.tinta },
  aviso: { backgroundColor: cores.ambarClaro, borderRadius: 14, padding: 12, gap: 10 },
  avisoTexto: { flex: 1, fontSize: 14, lineHeight: 20, color: cores.ambarTexto },
  foto: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#EDC3A6',
    borderRadius: 14,
    padding: 10,
    backgroundColor: '#FFFFFF',
  },
  fotoFeita: { borderStyle: 'solid', borderColor: cores.verde, backgroundColor: '#F4FBF6' },
  miniatura: { width: 56, height: 56, borderRadius: 10 },
  miniaturaVazia: { backgroundColor: cores.laranjaClaro, alignItems: 'center', justifyContent: 'center' },
  fotoTitulo: { fontSize: 15, fontWeight: '700', color: cores.tinta },
});

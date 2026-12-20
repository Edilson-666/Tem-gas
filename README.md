# Tem Gás

App para encontrar gás de cozinha (botijas) em Angola:

- **Comprador**: vê no mapa as lojas e as motas de 3 rodas que **têm gás** (verde) ou que **já acabaram** (vermelho). Toca numa loja com gás e a **rota até lá** aparece logo. Pode pedir gás a uma mota e acompanhá-la no mapa até chegar.
- **Motoqueiro**: fica "Disponível" e aparece no mapa. Recebe pedidos e **aceita ou recusa**. Ao aceitar, vê a rota até ao cliente. Ao entregar, o stock da mota desce sozinho.
- **Vendedor (loja/depósito)**: regista a loja com **foto da frente** e localização. Actualiza o número de botijas de 6 kg e 12 kg, e o mapa mostra "Tem gás" ou "Acabou" automaticamente.

## Estrutura

```
mobile/      App (Expo / React Native, TypeScript): Android e iPhone
  src/app/        rotas (Expo Router)
  src/screens/    ecrãs: Entrar, CriarPerfil, Comprador, Motoqueiro, Vendedor
  src/components/ botões, pinos do mapa, campos
  src/lib/        Supabase, sessão, dados em tempo real, localização, rotas
supabase/
  schema.sql      base de dados, regras de segurança, tempo real e fotos
```

## Como pôr a funcionar

### 1. Supabase (base de dados, login e fotos), gratuito para começar
1. Cria uma conta e um projecto em supabase.com.
2. Em **SQL Editor**, cola o conteúdo de `supabase/schema.sql` e carrega em **Run**.
3. Em **Authentication › Sign In / Providers › Phone**, activa o login por telefone e liga um fornecedor de SMS (Twilio, MessageBird, Vonage…).
   Para testar sem gastar SMS, adiciona **números de teste** (ex.: `244923000000` com o código `123456`).
4. Em **Project Settings › API**, copia o *Project URL* e a *anon key*.
5. **Entrar com Google** (opcional, mas recomendado):
   - Na Google Cloud Console (não precisa de cartão): **APIs e serviços › Ecrã de consentimento OAuth** e depois **Credenciais › Criar credenciais › ID do cliente OAuth › Aplicação Web**.
     Em *URIs de redireccionamento autorizados* põe `https://<o-teu-projecto>.supabase.co/auth/v1/callback`.
   - No Supabase: **Authentication › Sign In / Providers › Google**: activa e cola o *Client ID* e o *Client Secret*.
   - No Supabase: **Authentication › URL Configuration › Redirect URLs**: adiciona `temgas://**`.

### 2. Mapa
O mapa é do OpenStreetMap, servido pelo OpenFreeMap (biblioteca MapLibre): é grátis e não precisa de chave nem de cartão.

### 3. Correr a app
```bash
cd mobile
cp .env.example .env      # e preenche com os dados do Supabase
npm install
npx expo run:android      # instala no telemóvel ligado por USB ou no emulador
```
> O mapa usa código nativo (MapLibre), por isso é preciso uma *development build* (`npx expo run:android` ou EAS Build); a app Expo Go não basta.

Para gerar o ficheiro de instalação (APK/AAB) para a Play Store: `npx eas build -p android`.

### Sem computador: APK construído pelo GitHub
1. No GitHub do projecto: **Settings › Secrets and variables › Actions › New repository secret**. Cria estes dois:
   `SUPABASE_URL` (sem `/rest/v1` no fim) e `SUPABASE_ANON_KEY`.
2. **Actions › Gerar APK Android › Run workflow**. Demora cerca de 15 a 20 minutos.
3. Em **Releases › APK de teste**, descarrega `tem-gas.apk` no telemóvel e instala.
   (O Android pede para permitir "instalar apps desconhecidas" do navegador.)

## Atualizações automáticas (sem reinstalar)
- Alterações no código da app (`mobile/src`, `mobile/assets`) são enviadas pelo GitHub para o **Expo Updates**
  (`.github/workflows/atualizacao.yml`). A app descarrega a versão nova sozinha ao abrir.
- Precisa do segredo `EXPO_TOKEN` no GitHub (expo.dev › Account settings › Access tokens).
- Quando mudam bibliotecas ou a configuração (`package.json`, `app.json`), é construído um **APK novo**
  (`apk.yml`) e é preciso instalá-lo. Nesses casos, aumentar `version` em `app.json`: só telemóveis com a
  mesma versão recebem as atualizações.

## Notificações

O servidor avisa: o motoqueiro quando chega um pedido; o comprador quando o pedido é aceite, recusado ou entregue; e quem carregou em "Avisar-me" quando a loja volta a ter gás. As notificações passam pelo serviço gratuito do Expo, que usa o Firebase da Google no Android.

1. **Supabase:** no SQL Editor, corre `supabase/notificacoes.sql` (uma vez).
2. **Firebase** (console.firebase.google.com): cria um projecto e junta uma app Android com o pacote `ao.temgas.app`. Descarrega o `google-services.json` e põe-no em `mobile/` (não é segredo; o GitHub Actions gera o APK novo sozinho).
3. **Chave do Firebase para o Expo:** em Firebase › Definições do projecto › Contas de serviço › "Gerar nova chave privada". Esse ficheiro **é segredo**: não o ponhas no GitHub. Envia-o só em expo.dev › projecto Tem Gás › Credentials › Android › `ao.temgas.app` › FCM V1 service account key.

O menu "Mudar de perfil" mostra no fundo se as notificações estão ativas neste telemóvel.

## Proteção contra golpes

Corre `supabase/seguranca.sql` uma vez no SQL Editor.

- **Código de entrega:** cada pedido tem um código de 4 números que só o comprador vê. O motoqueiro só marca "entregue" com esse código (5 tentativas); em alternativa, o comprador toca em "Recebi o gás".
- **Denúncias:** com 3 denúncias de pessoas diferentes, a loja ou mota fica escondida (`oculta = true`). Só contam denúncias de contas com mais de 7 dias que já reservaram nessa loja / fizeram um pedido a essa mota (com `correcoes-seguranca.sql`). Para rever: Table Editor › `denuncias`; para voltar a mostrar: `oculta = false` na loja/mota.
- **Limites:** 1 pedido em curso de cada vez; contas com menos de 3 dias fazem até 3 pedidos por dia.
- **Foto da loja** só pela câmara, tirada na hora.

## Reservas nas lojas ("Vou buscar") e Bónus Tem Gás

Corre `supabase/reservas.sql` (depois de `seguranca.sql` e `notificacoes.sql`).

- O comprador toca em **Vou buscar** numa loja com gás: a botija fica guardada 1 hora e recebe um código de 4 números.
- No balcão, a loja escreve o código em **Confirmar levantamento**: o stock desce sozinho e o cliente conta como "Cliente do Tem Gás" (contador do mês e total).
- **Bónus Tem Gás:** cada loja pode dar um desconto em Kz por botija a quem reserva pela app; aparece no mapa com 🎁.
- Só quem levantou uma botija numa loja pode avaliá-la.
- **Local escondido** (`supabase/local-escondido.sql`): no mapa só aparecem vendedores com gás, e as lojas mostram só uma zona aproximada (300–600 m). O local exacto, a referência e a foto (tabela `lojas_local`) só são lidos pelo dono e por quem tem lá uma reserva activa.

## Como funcionam as rotas
As rotas pelas ruas vêm dos servidores públicos do OpenStreetMap (OSRM), em `src/lib/rota.ts`.
Servem para testes. Com muitos utilizadores, é preciso um servidor OSRM próprio ou a Google Directions API.
Se não houver internet, a app desenha uma linha recta com o tempo estimado.

## Próximos passos
- Notificações push: aviso de "chegou gás" e de novo pedido com a app fechada (Expo Notifications + Supabase Edge Function). A tabela `avisos` já guarda quem quer ser avisado.
- Localização do motoqueiro com a app em segundo plano.
- Avaliações de lojas e motoqueiros.
- Pagamento (Multicaixa Express / Unitel Money).
- Confirmação de quem é vendedor (para evitar lojas falsas).

### Correcções de segurança

Corre `supabase/correcoes-seguranca.sql` uma vez no SQL Editor (depois dos outros ficheiros).
**Primeiro deixa a actualização da app chegar aos telemóveis** (a app nova já sabe ler as fotos privadas e o telefone pela função nova).

- **Pedidos:** só a motas disponíveis e não escondidas; no máximo 3 cancelamentos e 10 pedidos por dia (3 nas contas novas).
- **Reservas:** no máximo 2 cancelamentos e 6 reservas por dia (3 nas contas novas), para não se descobrir o local de todas as lojas a reservar e cancelar.
- **Telefone:** sai da tabela `perfis` para `contactos`, que ninguém lê directamente. O comprador só vê o telefone do motoqueiro depois de o pedido ser aceite; o motoqueiro vê o do cliente que lhe fez o pedido. A loja só vê o nome de quem reservou.
- **Fotos das lojas:** o bucket `fotos-lojas` deixa de ser público. A app pede um endereço temporário (1 hora), que o servidor só dá ao dono e a quem tem uma reserva nessa loja.
- **APK:** assinado com uma chave verdadeira e secreta (ver `chaves/LEIA-ME.md`).

Na consola do Supabase, vale a pena também:
- **Authentication › Attack Protection:** ligar o CAPTCHA (cada SMS de login custa dinheiro).
- **Authentication › Rate Limits:** confirmar o limite de SMS por hora.

Na Google Cloud Console (projecto do Firebase) › **APIs e serviços › Credenciais**: restringir a chave do `google-services.json` a apps Android com o pacote `ao.temgas.app` e a impressão digital SHA-1 da chave verdadeira.

### "Vou buscar" com confirmação da loja

Corre `supabase/reservas-confirmacao.sql` uma vez no SQL Editor (depois de `correcoes-seguranca.sql`).
**Primeiro deixa a actualização da app chegar aos telemóveis.**

1. O cliente escolhe o tamanho e **quantas botijas** (até 3) e toca em "Vou buscar".
2. A loja recebe uma notificação e tem **5 minutos** para **Aceitar** (tem as botijas e guarda-as) ou **Negar**.
3. Se aceitar, o cliente tem **1 hora**, vê o local exacto, a foto, o caminho e o **código**. A loja escreve o código quando o cliente o mostra.
Uma reserva de cada vez, numa só loja.

**Quem não dá o código fica 30 dias sem usar a app** (sem reservar nem pedir gás às motas). Conta a partir do fim da hora, com 2 horas de margem para a loja escrever o código se a internet tiver falhado. Para perdoar um bloqueio injusto: Table Editor › `reservas` › `perdoada = true` nessa reserva.

**Loja:** cancelar depois de aceitar ("Já não tenho") dá uma advertência; com 3 em 30 dias, a loja fica 7 dias fora do mapa (também se perdoa com `perdoada = true`).

**Cancelamentos do cliente no mesmo dia:** 1.º → espera 10 minutos · 2.º → espera 1 hora · 3.º → só no dia seguinte.


## Conta de administrador

1. Correr `supabase/admin.sql` no SQL Editor do Supabase.
2. Tornar a sua conta administradora (no SQL Editor, com o seu e-mail do Google):
   `update perfis set admin = true where id = (select id from auth.users where email = 'o-seu-email@gmail.com');`
3. Fechar e abrir a app: aparece o separador **Admin** na barra de baixo.

No painel: números do dia, verificações de identidade (BI frente e verso + foto do rosto) para aprovar ou recusar,
pessoas (pesquisa, dar/tirar o selo, esconder/mostrar no mapa), denúncias e reservas (perdoar castigos).
Lojas e motoqueiros enviam a verificação em Perfil → Verificação de identidade. Os documentos ficam numa pasta
privada (`documentos`) que só a própria pessoa e o administrador conseguem abrir.

### Verificação obrigatória (supabase/verificacao-todos.sql)

- Quem entra pode ver o mapa. Para **comprar** (reservar ou pedir a uma mota) a conta tem de estar verificada.
- Lojas e motas só aparecem no mapa depois de verificadas. Só o administrador aprova.
- Cada pessoa indica a província e a cidade (ao criar o perfil, na verificação ou em "Os meus dados").
  No painel: Resumo → "Por província", e o filtro por província em Pessoas.

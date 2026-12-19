# Chave de assinatura do Android

O APK é assinado com uma **chave verdadeira e secreta**, que **nunca entra no GitHub**.
O GitHub Actions (`apk.yml`) recebe-a pelos segredos do repositório:

| Segredo | O que é |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | o ficheiro `.jks` em base64 (uma linha) |
| `ANDROID_KEYSTORE_PASSWORD` | a senha da chave |
| `ANDROID_KEY_ALIAS` | o alias (`tem-gas`) |

Criam-se em **Settings › Secrets and variables › Actions › New repository secret**.
Sem estes segredos o APK é construído mas **não é publicado**.

**Guarda uma cópia do `.jks` e da senha num sítio seguro.** Se a chave se perder, as actualizações
deixam de instalar por cima da app (a assinatura tem de ser sempre a mesma). Se a chave for roubada,
alguém pode fazer um APK falso que o Android aceita como actualização.

## Porque já não se usa a chave de teste

A chave de teste antiga (`tem-gas-teste.jks`, senha `android`) é igual em todos os projectos Expo:
qualquer pessoa a tem. Com ela, um APK falso com o pacote `ao.temgas.app` instalava-se por cima
do Tem Gás verdadeiro e ficava com a sessão do utilizador. Foi retirada do repositório.

Quem tinha a versão assinada com a chave de teste tem de **desinstalar e instalar** o APK novo uma vez.
Também deve ser trocada em expo.dev › Credentials › Android, se lá estiver.

## Gerar uma chave nova (só se for preciso)

```bash
keytool -genkeypair -v -storetype PKCS12 -keystore tem-gas-release.jks -alias tem-gas \
  -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 tem-gas-release.jks   # o resultado vai para ANDROID_KEYSTORE_BASE64
```

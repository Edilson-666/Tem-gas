# Chave de teste do Android

`tem-gas-teste.jks` é a chave de assinatura de **teste** que o Android/Expo usa em todos os projetos (não é segredo).
O APK de teste (`apk.yml`) é assinado com ela. Foi enviada ao expo.dev só porque o formulário de credenciais a exige.

- Senha da keystore: `android`
- Alias: `androiddebugkey`
- Senha da chave: `android`

Antes de publicar na Play Store, gera-se uma chave verdadeira e secreta (que nunca entra no GitHub).

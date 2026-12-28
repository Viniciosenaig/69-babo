# 69 BABO Aurora — Android Beta
Candidato isolado, não é o APK oficial. O aplicativo usa Trusted Web Activity / Custom Tabs via navegador confiável, sem WebView próprio ou permissões nativas de câmera/microfone. A origem é exclusivamente a do Beta, e os controles de autenticação, convite, câmera e consentimento existentes continuam no servidor/navegador. Nenhuma conta, token ou chave financeira no pacote.

## Compilação
JDK 17, Gradle 8.13, Android SDK 36 e Build Tools 35.0.0; AGP 8.11.1 e Android Browser Helper 2.8.0 fixados. Com o SDK instalado, execute a partir de android-beta:

    gradle --no-daemon :app:assembleDebug :app:lintDebug

A saída é app/build/outputs/apk/debug/app-debug.apk. A assinatura debug é temporária/local, não deve ser usada para publicar nem substituir a chave oficial. O identificador br.com.babo69.aurora.beta é separado; Android 8+.

## Validação e publicação
Verificar assinatura com apksigner verify --verbose --print-certs, inspecionar manifesto com aapt2 dump badging e testar instalação em dois Android de teste. A tela cheia de TWA exige a associação Digital Asset Links entre a origem Beta e o certificado escolhido; sem ela, a interface deve manter uma aba do navegador com endereço visível. Não alterar assetlinks.json, domínio oficial ou chaves até autorização e homologação. Sem deep links, armazenamento nativo de sessão, serviço em segundo plano, publicação Play Store ou integração adicional de pagamento.
A versão web carregada é a publicada no Beta naquele instante, não uma cópia das telas da branch.

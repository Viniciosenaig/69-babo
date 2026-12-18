# Validação automática de fotos de perfil

Regra vigente: sem aprovação humana prévia. Publicação somente após validação automática no servidor.

- Bucket profile-avatars permanece privado. Upload do titular não concede leitura a terceiros.
- Validar bytes reais, decodificação, tamanho, dimensões e conteúdo no servidor; não confiar no MIME ou no resultado enviado pelo navegador.
- Classificador de conteúdo ainda não selecionado. Bloquear publicação em caso de erro, indisponibilidade ou resultado inconclusivo. Permitir nova tentativa.
- Vincular resultado à versão exata do objeto; substituição ou exclusão invalida a autorização anterior. Evitar corrida entre leitura, classificação e publicação usando objetos imutáveis por versão.
- Apenas serviço confiável pode registrar resultado automático. Nunca conceder escrita desse resultado ao cliente.
- Administrador com MFA pode remover foto denunciada; registrar decisão e motivo. Não exigir aprovação manual para fotos regulares.
- Antes de liberar leitura entre contas: testar arquivo inválido, imagem imprópria, falha do classificador, substituição concorrente, exclusão, acesso de terceiros e revogação. Integrar perfil, LIVE, CHAT, MOMENTS, CONNECT e Ranking somente depois.
- Não contratar fornecedor sem autorização. Nenhuma publicação automática está habilitada neste momento.

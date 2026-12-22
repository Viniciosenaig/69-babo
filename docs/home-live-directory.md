# Vitrine Ao vivo agora

O início não mostra perfis fictícios nem salas de ensaio. A implementação visual e a validação de registros estão em home-live-preview.mjs. Na versão beta a fonte está deliberadamente desativada: não há ainda catálogo de broadcasts reais nem player conectado a um provedor.

Para habilitar, implementar primeiro um serviço autorizado de playback e diretório, verificação de idade/identidade e consentimento para prévia pública, heartbeat de transmissão, autorização de acesso por sala e URLs efêmeras de mídia. A integração deve chamar mountLivePreview com readAuthorizedDirectory autenticado, retornando registros verificados: id, hostId, status=live, visibility=public, previewAllowed=true, playbackReady=true, test=false, username, displayName, title, heartbeatAt, previewExpiresAt, roomUrl=/live.html?broadcast=<id>, posterUrl, previewUrl e avatarUrl opcionais (exceto poster), viewerCount opcional. Os caminhos de mídia devem ser protegidos e da mesma origem, sob /api/live/. O player real deve validar esse broadcast no servidor antes de abrir a sala. Não habilitar baseado apenas no status enviado por um cliente. Não expor mídia privada, Premium ou da câmera local.

Cartões possuem clipe mudo quando em vista, poster quando não disponível ou movimento reduzido, expiração e estado vazio. A UI não cria nem transmite vídeos reais.

Testes locais: node --test tests/home-live-preview.test.mjs.

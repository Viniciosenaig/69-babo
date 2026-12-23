# 69 BABO — critérios de aceite da versão candidata

Estado: prévia visual e funcional em homologação; não autoriza lançamento comercial. A branch beta-fechado deve continuar separada, com seu próprio Supabase.

## Concluído nesta rodada
- Carteira: simulador e estimativa de moedas recebidas usam o mesmo catálogo validado, com aritmética inteira e taxa de 30% para criador. A estimativa não equivale ao saldo histórico ou sacável.
- Página inicial e estúdio com preparação única de LIVE; categoria, título e descrição.
- Testes automatizados de conversão e navegação. Documentação interna e testes excluídos dos assets públicos.

## Bloqueios para produção
- [ ] Confirmar deploy da versão candidata; testar cadastro, recuperação de senha, confirmação de e-mail e logout em duas contas convidadas.
- [ ] Testar dois usuários de ponta a ponta: perfil, publicação privada, acesso cruzado negado, denúncia, bloqueio, moderação, MFA. Testes em Android e iPhone.
- [ ] Definir política final de conteúdo, verificação de idade, identidade e consentimento conforme finalidade; revisar termos e privacidade, capacidade real de remoção/atendimento e autorizações de provedores.
- [x] DNS e HTTPS do domínio 69babo.com.br confirmados em 18/12/2026.
- [ ] Validar origens Auth e redirecionamentos de confirmação e recuperação no domínio oficial.
- [ ] Integrar provedor de transmissão autorizado e testado (sem contratação automática); servidor emite autorização limitada e verifica elegibilidade. Validar dois espectadores, chat e moderação, encerramento e desconexões.
- [ ] Escolher e validar pacotes de moedas com o OWNER (README antigo não corresponde ao catálogo), provedor e webhooks idempotentes; conciliar ganhos históricos, saldos, taxas e estornos. Nenhum pagamento ou saque deverá ser desbloqueado por esta versão.
- [ ] Revisar backups, restore, alertas, limites de abuso, controles de acesso e plano de rollback.
- [ ] Homologar a prévia integrada no domínio oficial, sem mesclar beta-fechado. Liberar recursos comerciais apenas após aceite.
- [ ] PWA em aparelhos reais; revisar elegibilidade e empacotamento de Android/iPhone.

A execução dos testes de referência não comprova funcionamento de ponta a ponta. Não trocar o domínio ou mesclar em produção até resolver os bloqueios aplicáveis.

## Integração visual em 18/12
- A interface completa Obsidian e demonstrações são integradas no domínio oficial, com o envio real de mensagens e anexos pausado nesta compilação. Chat funciona apenas como simulação local. A implementação de chat real permanece no commit candidato c7736006 e na branch de origem.
- Conta, ambiente privado e moderação ainda requerem os testes com contas convidadas e aparelhos reais. Não disponibilizar publicações privadas, transmissão pela internet, pagamento real ou saque.

## Avanços de homologação — 18/12/2026
- [x] Testes automáticos de presença, seleção de perfil, seguir/deixar de seguir e privacidade do estúdio (6 cenários de interface simulada). A presença compartilhada não transmite vídeo; o OWNER não é listado.
- [x] Funções administrativas públicas alteradas para invocadores; implementação protegida em schema interno. Testes transacionais verificam bloqueio de visitantes, conta comum e exigência AAL2 para decisão de denúncia, sem alterar dados. Avisos anteriores de SECURITY DEFINER público removidos no advisor.
- [x] Interface de recuperação de senha adicionada; testes com serviço simulado. Não envia e-mails nos testes.
- [ ] Confirmar em Auth > URL Configuration o Site URL https://69babo.com.br e os redirects https://69babo.com.br/recuperar.html e https://69babo.com.br/recuperar; confirmar remetente e entrega com conta convidada, inclusive clique no link e nova senha.
- [ ] Habilitar proteção contra senhas comprometidas, se disponível no plano contratado; manter senha forte e MFA. O advisor ainda sinaliza esse item.
- [ ] Confirmar login Google OAuth se realmente necessário; exige provedor e configuração específicos. Não ativado automaticamente.
- [ ] Validar visual da LIVE com duas contas autenticadas em aparelhos reais.
- [ ] Confirmar as políticas aplicáveis de conteúdo e consentimento, backups, monitoramento, transmissão real e pagamentos antes da liberação comercial.

- Privacidade beta: políticas restritivas de leitura legado e atualização de conteúdos privados confirmadas no banco principal; buckets post-images e post-videos confirmados como privados. Liberação futura exige gestão de visibilidade auditada.

## Segurança — nova rodada de homologação
- [x] Autodeclaração de maioridade e regras beta com registro individual imutável; não comprova identidade, não autoriza recursos. Não coleta documentos.
- [x] Registro de denúncias restaurado com permissão limitada a três campos, estado inicial pendente, limite de 20/hora por conta, auditoria de decisões mantida; testes transacionais sem dados persistidos.
- [x] Protocolos e acompanhamento de denúncias da própria conta, filtros de categoria na moderação.
- [ ] Validar a entrega dos e-mails, a verificação independente de idade/identidade, o fluxo de consentimento de terceiros e a revisão dos termos definitivos. Regras beta não substituem esses controles.

## Identidade e bloqueio de mídia
- [x] Registro de interesse individual, exige autodeclaração prévia e pode ser cancelado; nenhum documento coletado e nenhuma verificação aprovada pelo usuário.
- [x] Bloqueio restritivo de upload/alteração direto nos buckets de criadores, bem como inserção e edição nas tabelas de publicações. Leitura privada e exclusão existentes preservadas; avatares fora do bloqueio.
- [x] Interface comunica a suspensão de envios/edições; rota de verificação e guia de critérios de autorização adicionados.
- [ ] Integrar e homologar verificação externa e consentimento independente de participantes. CONTENT-REVIEW.md documenta condições de desbloqueio; não constitui uma implementação completa de verificação.

## Documentos e privacidade
- [x] Minutas públicas da beta, links no cadastro e segurança, registro versionado por conta, central de solicitações e fila OWNER com AAL2.
- [x] Testes de isolamento, bloqueio de resposta pelo próprio usuário, exigência de AAL2 e registro de responsável/data. Resposta não exclui conta nem realiza automaticamente o pedido.
- [ ] Definir identidade do controlador, contato público (inclusive pessoas sem conta), finalidades e bases legais aplicáveis, retenção, fornecedores/transferências, atendimento com responsáveis e prazos, revisão jurídica final e aceite comercial específico. Minutas beta não são documentos definitivos.

## Verificação única de criador
- [x] Caso único por conta: estado derivado de comprovação de maioridade, cadastro, titularidade e selfie com prova de vida e correspondência facial. Teste/sandbox nunca libera recursos; verificação expirada/revogada não autoriza criação ou novos saques.
- [x] Revisão de exceções com MFA: recusar ou solicitar nova confirmação; aprovação positiva exige confirmação confiável do fornecedor. Sem envio de CPF ou selfie nesta beta.
- [x] Guardas no banco exigem identidade verificada para inserir conteúdo nas tabelas de criadores e solicitar novo saque. Compras e uso de moedas não receberam essa exigência. Os bloqueios comerciais antigos continuam ativos.
- [ ] Autorizar e configurar fornecedor externo, verificação do titular com CPF/data de nascimento e selfie comparada a fonte confiável, teste do webhook autenticado e integração de retorno. Habilitar apenas após teste e revisão de privacidade, sem cobrança automática.

## Candidata oficial — rodada 21/12/2026

- Branch `release/official-candidate-20261220` baseada no main `95ad2a9`. Comparação: 68 commits exclusivos do beta, 99 exclusivos do main. A separação entre os ambientes deve ser preservada; não fazer merge global.
- Inventário para integração seletiva: (1) recuperação e e-mail: comparar com `auth-recovery-route.js` e `password-recovery.js` oficiais, preservando os guardas; (2) chat/mídia: adaptar os contratos isolados de `beta-chat.js` e `beta-chat-media.js` às interfaces e RPC oficiais, sem usar os testadores ou saldo do beta; (3) LIVE/chamadas: avaliar `beta-device-rtc.js`, `beta-rtc.js` e `beta-dual-rtc.js` contra o transporte oficial fechado e exigir evidência de dois aparelhos; (4) carteira e presentes: comparar os modelos de laboratório da beta com o catálogo e os bloqueios financeiros oficiais. Não copiar chaves, URLs, usuários, saldo, migrações de laboratório, ou serviços do beta.
- Suite local da base: 175/175. Após reforçar o service worker, exclusão de diretórios internos e testes de regressão: 183/183. Adicionada rotina de CI para todas as suítes Node em branches de release e main, sem etapas de deploy ou credenciais.
- O service worker agora diferencia variantes de recursos estáticos pelo URL completo, inclusive versão numérica; não armazena respostas privadas, sem cache ou redirecionadas no precache, e descarta uma cópia anterior se a resposta da rede não é cacheável. Testes simulados; não comprova comportamento em iOS/Android real.
- Advisor de segurança consultado nos dois projetos: apenas aviso de proteção contra senhas vazadas desabilitada. Não constitui auditoria de penetração.
- A branch candidata ainda refere-se ao Supabase oficial nos assets, portanto não é um ambiente de dados de staging isolado. Antes de disponibilizar a candidata para novos ensaios, preparar configuração e ambiente isolados, sem alteração dos portões e sem implantação sobre produção. Não contratar serviço nem migrar dados sem a autorização apropriada.
- Permanecem pendentes: integração seletiva dos recursos reais, validação de domínio e Auth em ambiente candidato, testes físicos, consentimento/identidade independente, homologação de transporte e gateway, conciliação e eventual distribuição. Nenhuma cobrança ou transmissão pública autorizada por esta rodada.

### Integração seletiva — texto do chat (21/12/2026)
- [x] Adaptado o ciclo de atualização e invalidação do beta ao cliente oficial, com sincronização restrita a sessões autorizadas em primeiro plano, rascunho durante atualização normal, retirada de consentimento, limpeza de interface na perda de acesso e isolamento de conta/conversa.
- [x] 194/194 testes Node locais, incluindo 11 novos; detalhes e limites em CHAT-MEDIA-RELEASE.md.
- [ ] Homologar com duas contas em um ambiente isolado; manter o portão oficial desligado. Mídia, áudio, chamadas, presentes e pagamentos reais não foram integrados nesta rodada.

### Ensaio isolado — fotos, vídeos, áudio, presentes e chamadas (21/12/2026)
- [x] Inspeção dos bytes e SHA-256 de arquivos sintéticos de foto/vídeo/áudio no worker local candidato; protocolo de mediação de presentes e ciclo de chamadas em memória.
- [x] 210/210 testes da candidata (16 novos) e 41/41 testes separados de referência do beta. Consulta dos 13 IDs do catálogo privado e portões fechados do oficial.
- [ ] Integrar ingestão isolada ao armazenamento e à verificação independente de consentimento, moderação e identidade; implementar autorização persistente, entrega, reversões e concorrência. A inspeção FFprobe não equivale a segurança integral ou comprovação de conteúdo.
- [ ] Homologar WebRTC com dois aparelhos reais; o browser local não iniciou por falta do executável Chromium. A chamada/saldo no novo ensaio são inteiramente fictícios.

### Armazenamento privado — candidata (21/12/2026)
- [x] Conferidos limites e tipos dos três buckets privados oficiais; entrega continua fechada. Restrição de áudio oficial (10 MiB, MP3/Ogg/WebM) separada do laboratório WAV.
- [x] Implementados armazenamento local imutável de amostras, fronteira HTTP privada e adaptador autenticado candidato do Storage; 228/228 testes locais (18 novos), incluindo dois clientes HTTP locais com acesso distinto.
- [ ] Rascunho SQL do descriptor não aplicado; integrar autorização confiável, Storage privado real e RLS por recibo/consentimento, verificar identidade e moderação, investigar limites de desempenho e corridas antes da abertura. Avaliar fluxo separado de áudio gratuito.
- [ ] Confirmar playback e chamadas em Android/iPhone, não homologados por HTTP local.

### 21/12/2026 — verificação de identidade, persistência candidata
- [x] 299 testes locais incluindo os 10 do adaptador de identidade PostgreSQL sandbox.
- [x] Transação de ensaio no PostgreSQL Beta com dados sintéticos: idempotência, vínculo da sessão/titular, revogação, expiração, negativa manual, substituição da tentativa, permissões e RLS forçada. ROLLBACK confirmado; nenhuma alteração em banco oficial.
- [ ] Homologar concorrência de conexões PostgreSQL, criar escritor de privilégio mínimo com transação revisada, reconciliar expiração/revogação.
- [ ] Escolher e testar fornecedor externo aprovado, configurar integração segura e prova de titularidade; Datavalid possui demonstração gratuita, mas produção requer credenciamento/contratação. Não ativar sandbox como produção.

### 21/12/2026 — concorrência e fornecedor
- [x] Roteiro para seis corridas reais entre conexões PostgreSQL independentes e execução automática em banco descartável no CI; aprovação depende da execução remota.
- [x] 299/299 testes JavaScript e barreira de execução da rotina SQL confirmados localmente; PostgreSQL não está instalado no executor local.
- [ ] Testar API externa autenticada em sandbox: o simulador web gratuito do Datavalid aceitou seleção fictícia mas não retornou resultado (Failed to fetch). Não houve contratação.
- [ ] Homologar o serviço de identidade produtivo, consentimento independente, moderação, dispositivos físicos, transporte e pagamentos antes da abertura.

### 21/12/2026 — autorização do transporte LIVE
- [x] Concluído o ensaio anterior de identidade: GitHub Actions 50790471818, seis cenários concorrentes PostgreSQL 17 aprovados com a segunda conexão efetivamente aguardando bloqueio.
- [x] Motor de admissão candidato separado de produtor e espectador, desligado por padrão, com verificação de identidade, moderação vigente, consentimento por revisão de sala, portão, bloqueios, suspensão, encerramento e evidência recente de mídia. A primeira etapa contempla apenas salas gratuitas; Premium, presentes e pagamentos mantêm seus portões separados.
- [x] Credencial de transmissão escopada a uma sessão/conta/sala/função/revisão, expiração no máximo 10 segundos limitada por cada evidência; Nova consulta antes de devolver autorização, revogação de grant caso fatos mudem, e encerramento defensivo do cliente por expiração.
- [x] 359/359 testes Node locais, incluindo 60 novos testes de admissão e ciclo de transporte.
- [ ] Homologar execução do roteiro Chromium isolado no job live-webrtc-browser. O ensaio mede bytes de áudio/vídeo e quadros decodificados entre dois contextos do browser local, além de encerramento após expiração. Não é teste comercial, SFU, TURN ou aparelhos reais.
- [ ] Selecionar fornecedor de transmissão com suporte a autorização e expiração no servidor/SFU, renovação revalidada, revogação imediata, auditoria de sessões e moderação ao vivo. O contrato candidato não comprova essas capacidades e não emite tokens reais.
- [ ] Homologar Android e iPhone físicos em redes distintas; validar câmera, som, reconexão, consumo, moderação, encerramento e privacidade. Não ativar transmissão oficial ou dinheiro real.

### 21/12/2026 — preparação de cobranças
- [x] Auditoria de leitura do catálogo e registros financeiros oficiais: dez pacotes convergentes, 70/30, nenhum pagamento ou crédito real registrado nas tabelas consultadas; portões comerciais mantidos desligados. Checkout legado de publicação não equivale a checkout de recarga.
- [x] Novo contrato server-only para recarga e notificação sandbox, 36 testes sintéticos: sessão, pacote, promoção única, reserva e deduplicação, assinatura, ambiente, conta recebedora, crédito, estorno e bloqueio de casos em disputa.
- [ ] Implementar persistência transacional, conciliação de ganhos e integração real de teste com gateway isolado, validar aceitação do modelo comercial e comprovação de idade antes de abrir pagamentos reais. Detalhes em FINANCE-RECONCILIATION.md. Não alterar Edge Function produtiva, saldo real ou portões nesta rodada.

### 21/12/2026 — persistência de recargas
- [x] Esquema privado transacional candidato: reserva, claims, crédito, movimentos por lote, estornos integrais e revisão; catálogo conferido; sem ligação ao saldo produtivo.
- [x] 62 asserções no PostgreSQL Beta com contas sintéticas e rollback confirmado; 401/401 testes Node locais (seis novos do adaptador).
- [ ] Nove corridas de recarga com PostgreSQL independente no CI descartável, incluindo crédito/estorno repetido, disputa de pagamento e gasto concorrente.
- [ ] Homologar escritor restrito, gateway externo de teste, consentimento e idade reais, conciliação dos ganhos 70/30 e modelo comercial antes de produção. Nenhum portão de dinheiro foi ativado.


## Fiscalização pelo OWNER
- Preservar a conta de dono no servidor e sessão com duas etapas; o papel administrativo não deve ser concedido por interface, e-mail inserido no navegador ou permissões comuns de equipe.
- Antes de abrir LIVE gratuita ou Premium, validar duas contas: acesso de fiscalização da conta OWNER autenticada e bloqueio para conta comum. Acesso de fiscalização não deve cobrar moedas, criar uma compra, publicar uma sala ou registrar a entrada do OWNER para o público. As ações administrativas devem registrar operador, motivo, alvo, ação e data.
- Antes de publicar conteúdo pago, validar entrada na fila de revisão mediante envio do criador e autorização dos participantes. Rascunhos privados não entram automaticamente. Para chat, validar a análise de evidências enviadas em uma denúncia sem conceder leitura geral das conversas ou arquivos.
- Na homologação, confirmar que conta comum e sessão sem duas etapas não veem dados de fiscalização, que o encerramento da sessão limpa a interface e que as proteções de maioridade, consentimento e pagamento não foram alteradas.

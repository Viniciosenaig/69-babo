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
- [x] Configurar origens Auth e lista de redirecionamento no domínio oficial.
- [ ] Validar confirmação de e-mail e recuperação de senha de ponta a ponta com uma conta de teste.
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
- [x] Site URL corrigido e três URLs exatas cadastradas no painel Auth oficial: https://69babo.com.br/, https://69babo.com.br/recuperar.html e https://69babo.com.br/recuperar.
- [ ] Confirmar remetente e entrega com conta convidada, inclusive clique no link e nova senha.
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

## Revisão técnica — 22/12/2026 (Brasília)
- [x] Domínio oficial HTTPS acessível; redirecionamento de visitantes para login na carteira e na central de documentos; tela de recuperação e regras públicas acessíveis.
- [x] Correção do Site URL de Auth (antes localhost) e confirmação dos três redirecionamentos permitidos no projeto oficial.
- [x] Exclusão de diretórios de servidores, scripts internos, Supabase e arquivos de ambiente dos assets; cabeçalhos no-store ampliados; proteção de navegação da central de documentos.
- [x] 11/11 testes de regressão locais (`node --test tests/release-safety.test.mjs`); não substituem testes integrados reais.
- [x] Consulta de banco oficial: 44/44 tabelas públicas com RLS; advisor sem ERROR; proteção de senhas comprometidas ainda sinalizada. RLS ativo não comprova, por si só, todas as políticas corretas.
- [x] Flags oficiais de chat real, mídia de chat e presentes em LIVE continuam desabilitadas no banco. Catálogo permanece Pix exclusivamente, pagamentos reais desativados e aprovação comercial pendente.
- [ ] Verificar o novo deploy e homologação em aparelhos reais: entrega do e-mail, instalação, duas contas, câmera/microfone e transmissão, mídia/consentimento e privacidade. Não ativar operações reais.

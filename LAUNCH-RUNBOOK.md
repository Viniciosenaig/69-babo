# 69 BABO — roteiro de lançamento
## 18/12/2026 — candidato
- Revisão nº 3: 11 rotinas GitHub concluídas com sucesso no commit 937d71e9. Não promovida para main.
- Banco principal: divisão 70/30, saque por aprovação. RPC legado de saque indisponível a anon/authenticated. A API antiga de chat permitia inserir mensagens e metadados de anexo mesmo com UI pausada: seis políticas restritivas aplicadas para bloquear escrita em mensagens, anexos e buckets de chat. Leitura/deleção existentes preservadas. Teste de texto/anexo negados e leitura do participante preservada com rollback. Contagens posteriores: zero mensagens/anexos. Não houve transferência.
- Beta isolada: backend de solicitações/consentimento e mensagens aprovado com contas sintéticas; chave de liberação continua false. Sem anexos reais, chamadas, presentes ou cobranças.
## Portões de lançamento
1. Validar o candidato em preview no Cloudflare, confirmar serviço beta separado, origens Auth, headers e domínio. Não alterar o DNS ativo automaticamente; conferir versão atual e rollback.
2. Homologar duas contas confirmadas: uma comum e uma moderadora. Testar cadastro, login, confirmação de e-mail, recuperação, logout, perfil, bloqueio, denúncia, MFA e isolamento em Android/iPhone; não usar e-mails de terceiros sem autorização.
3. Integrar UI do chat beta ao backend; testar consentimento, envio, isolamento, limites, concorrência, expiração/revogação, denúncias específicas, política de retenção e revogação de sessão. Sem monitoramento geral de conversas privadas. Validar controles no servidor, não apenas na tela.
4. Verificação independente 18+ e identidade dos criadores; fornecedor autorizado, autenticação de webhook, expiração e consentimento de todas as pessoas retratadas. Não armazenar documentos/biometria sem desenho e revisão adequados.
5. Homologar transmissão e moderação, anexos e chamadas; usar provedor permitido e autorizado. Não ativar serviços pagos automaticamente.
6. Testar conciliação, estorno, idempotência, saldos, taxas, saque manual e limites, sempre em sandbox antes de transações reais. Preservar 70/30.
7. Finalizar termos e privacidade com controlador/contato, bases e finalidade, retenção e atendimento; revisão de política dos provedores e lojas; confirmar backups/restauração, monitoramento, abuso e rollback.
8. Aprovar lançamento em etapas: primeiro acesso limitado sem comercialização; depois habilitar apenas funcionalidades verificadas. Produção comercial permanece bloqueada até aceite dos portões aplicáveis.

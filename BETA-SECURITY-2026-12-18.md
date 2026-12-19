# 69 BABO Beta — auditoria 18/12/2026
## Aplicação
Migração beta_private_rpc_hardening aplicada somente ao projeto Supabase Beta isolado. Não executar no principal. Os cinco RPCs públicos mantêm as assinaturas, mas são SECURITY INVOKER; implementações privilegiadas foram movidas para beta_internal, preservando referências RLS. O esquema privado não concede acesso às tabelas de convites e auditoria. Os auxiliares de moderação continuam exigindo convite ativo, e-mail confirmado, permissão e MFA AAL2.

## Verificação
- Antes: cinco advertências de SECURITY DEFINER executável por authenticated.
- Depois: zero dessas advertências. Dois registros informativos de RLS sem políticas são intencionais nas tabelas internas bloqueadas. O aviso de proteção de senha vazada permanece.
- SQL transacional de integração passou: membros convidados, não convidados, bloqueio bilateral, titularidade do bloqueio, moderador AAL1 negado, moderador AAL2 permitido e registro de auditoria. Contas sintéticas e alterações revertidas com ROLLBACK. Não significa que os aparelhos reais foram testados.
- O teste inicial tentou escrever coluna blocker_id protegida e foi negado. Teste corrigido para enviar blocked_id, com titular preenchido pelo servidor.
- Antes dos testes, havia zero contas convidadas confirmadas no projeto beta. Nenhuma conta real foi criada ou liberada. Não ativar pagamentos, saques ou transmissão real. Conferir Auth, convites e sessões de duas contas em Android/iPhone antes de homologar.
- Não mesclar/implantar beta-fechado no Worker principal. Revisão nº 3 mantém alterações de frontend em candidato sem alterar produção.

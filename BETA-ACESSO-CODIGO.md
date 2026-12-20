# Acesso por código de e-mail no beta fechado

Esta mudança é exclusiva do projeto Supabase **69 BABO Beta** (`qbqwppcpihcunmdbcodv`); não aplique em produção.

## Configuração necessária antes da homologação

1. No dashboard Supabase do projeto beta, vá a Authentication → Email Templates → Magic Link.
2. Preserve a configuração atual para rollback e ajuste o modelo para código de uso único (sem link de login, para impedir que o link da sessão 2 abra acidentalmente a sessão 1). Exemplo de corpo HTML:

```html
<h2>69 BABO Beta — código de acesso</h2>
<p>Seu código de uso único é:</p>
<p><strong>{{ .Token }}</strong></p>
<p>Digite o código na mesma sessão do beta em que solicitou o acesso. Nunca compartilhe este código. Se você não solicitou, ignore este e-mail.</p>
```

3. Mantenha o convite e as políticas existentes. Não desative verificações nem habilite cadastro automático. A solicitação usa `shouldCreateUser: false`.
4. Confira os limites e expiração de OTP do projeto; mantenha o limite do provedor, não aumente a cota sem necessidade. Cuidado com o limite do serviço padrão de e-mails.
5. Homologue com duas contas autorizadas: sessão 1 e sessão 2, solicitando o código separadamente e digitando na aba correta. Teste erros, logout local e bloqueio de conta sem convite. Não consulte nem compartilhe os códigos de terceiros.

## Acessos após publicação na versão beta

- Sessão 1: https://69-babo-beta.viniciosenaig0.workers.dev/?sessao=1
- Sessão 2: https://69-babo-beta.viniciosenaig0.workers.dev/?sessao=2&convite=1

A alteração não cria contas, não altera senhas e não muda o estado de monetização ou transmissões. O modelo de e-mail deve ser publicado em conjunto com o novo cliente; até lá, este branch é somente preparação.

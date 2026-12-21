# Acesso por e-mail no beta fechado

O serviço gratuito de e-mail do Supabase exige plano pago ou SMTP próprio para personalizar o modelo. Mantemos o modelo padrão de link de acesso, sem contratar serviços. O campo de código permanece compatível com um futuro SMTP que forneça OTP, sem ser necessário no fluxo padrão.

O projeto beta `qbqwppcpihcunmdbcodv` foi configurado com Site URL `https://69-babo-beta.viniciosenaig0.workers.dev/` e retornos exatos para `/acesso-email-1` e `/acesso-email-2`. O antigo retorno para a prévia foi preservado por compatibilidade. Não foi alterado o Supabase principal.

- Sessão 1: https://69-babo-beta.viniciosenaig0.workers.dev/?sessao=1
- Sessão 2: https://69-babo-beta.viniciosenaig0.workers.dev/?sessao=2&convite=1

Cada link entra apenas na sessão que o solicitou, sem senha e sem cadastro automático. A página de retorno verifica uma marca de sessão por aba, sem guardar tokens, antes de permitir ao SDK consumir o fragmento no armazenamento daquela sessão. Retornos de magic link sem rota válida são rejeitados. A recuperação de senha e a confirmação de cadastro mantêm suas rotas anteriores.

Para homologar: solicitar links nas sessões 1 e 2 para duas contas convidadas já cadastradas, abrir cada mensagem, confirmar os nomes distintos e testar logout local e convites. Não compartilhar links de acesso nem códigos. Respeitar limites do serviço padrão; não ampliar permissões da organização para contornar restrições. O beta segue sem transmissão pública, cobranças reais ou saques.

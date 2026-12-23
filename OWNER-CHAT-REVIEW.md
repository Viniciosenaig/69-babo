# Fiscalização de chat pelo dono — laboratório isolado

A solicitação do proprietário é poder investigar conteúdo inadequado ou ilegal por iniciativa própria, inclusive sem denúncia prévia, sem aparecer como participante ou interromper a conversa. O modo deve ser somente leitura, destinado à moderação e exclusivo da conta OWNER, não da equipe.

O laboratório em `tests/fixtures/owner-chat-review-lab.mjs` usa três perfis e mensagens inventados, sem qualquer conexão a chat real, autenticação real ou armazenamento. O histórico em memória é apenas uma simulação. Execute `node --test tests/owner-chat-review-lab.test.mjs`.

## Critérios para a futura liberação
- Informar a possibilidade de fiscalização e a finalidade aos participantes em linguagem clara e revisar os termos e a política de privacidade antes de liberar dados reais.
- Validar no servidor a identidade imutável do proprietário e uma sessão AAL2 ativa; não permitir que clientes, equipe ou outras contas elevem o próprio papel.
- Abrir revisão por indicação de infração, segurança ou denúncia; identificar o caso, a conversa, a justificativa específica e limitar o período. O dono pode abrir seu próprio caso sem uma denúncia de terceiros ou aprovação da equipe.
- Retornar somente os dados necessários ao caso; sem histórico global, consulta indiscriminada, mídia de terceiros, extração em massa ou acesso a rascunhos. Usar lista pequena e sem busca transversal de conversas.
- Registrar cada leitura antes de expor dados, incluindo operador, caso, motivo, conversa, período e momento; proteger esses registros contra alteração e limitar a retenção.
- Operar fora do chat de participantes: sem ingressar na conversa, alterar presença, marcar como lida, enviar, editar ou apagar mensagens e sem acessar a conta de outra pessoa.
- Antes de ativar: verificar os controles com duas contas de teste, sessão de dono e sessão sem MFA. Confirmar que o acesso é negado na API e armazenamento, não apenas na interface. Não abrir o chat oficial ou alterar as políticas de acesso atuais para este laboratório.

Nenhuma leitura de conversa real está habilitada por este trabalho.

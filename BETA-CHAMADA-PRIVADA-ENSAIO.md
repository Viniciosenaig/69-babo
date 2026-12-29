# 69 BABO • Ensaio de chamada privada
Somente beta fechado com os dois perfis já homologados. Não há captação de câmera/microfone, áudio ou vídeo ao vivo, nem integração de sinalização WebRTC. O painel simula a negociação para homologar o fluxo e a cobrança por duração antes de integrar transporte de mídia.

## Parâmetros fictícios provisórios
- 300 moedas fictícias de ensaio em carteira isolada por perfil.
- Quem convida paga; a outra conta precisa aceitar. 30 moedas por minuto (1 por 2 segundos completos), com teto de 120 s / 60 moedas. Exige saldo para o teto.
- O relógio e cálculo são do servidor. Convite expira em 3 minutos. A chamada simulada termina por ação de qualquer participante ou por limite de tempo, reconciliado na próxima consulta; não há monitoramento de presença ou conexão de mídia nesta fase.
- O valor é debitado somente ao finalizar; 30% líquido ao criador e 70% plataforma, sem integração financeira real. O mesmo encerramento não gera cobrança duplicada.
- Bloqueio entre perfis ou desligamento de uma chave de release cancela chamada pendente/ativa sem cobrança. Acesso exige chat aceito, convite ativo, teste autorizado e nenhuma relação de bloqueio.
- Somente RPC invoker público, funções internas com autorização e tabelas privadas sem grants diretos.

## Verificação
Execute tests/beta-call-rehearsal-integration.sql no projeto beta antes de habilitar o gate; usa transação com rollback. Testes JS: node --test tests/*.test.cjs tests/*.test.mjs.
Após deploy verificado, habilite no projeto beta: update beta_internal.call_release set enabled=true where singleton.
Desligamento: update beta_internal.call_release set enabled=false where singleton.
Roteiro: primeira sessão convida dentro de Mensagens; segunda entra na conversa aceita, atualiza painel, aceita ensaio. Aguarde ao menos 20 segundos, encerre e confira o saldo fictício e os ganhos líquidos. A fase seguinte demanda testar transporte privado e consentimento de câmera/mic; ainda não é chamada real, nem monetização real.

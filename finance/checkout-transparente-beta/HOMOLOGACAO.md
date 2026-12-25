
# Homologação isolada do Pix Checkout Transparente

Este diretório não publica Worker, não agenda rotinas e não toca na base remota. Banco e credenciais são exclusivamente locais/fictícios nos testes. Não dê deploy no financeiro enquanto o vínculo da aplicação não estiver documentado e confirmado.

## Reproduzir
```sh
npm install --ignore-scripts --no-audit --no-fund
npm test
npm install --no-save --ignore-scripts --no-audit --no-fund embedded-postgres@17.12.0-beta.19 pg@8.16.3
BABO_NATIVE_PG=1 npm test
```

O teste nativo inicia e remove um cluster PostgreSQL temporário em loopback. Usa dois clientes SQL competindo pelo mesmo pedido e um terceiro que verifica o bloqueio. Testa tanto confirmação como rollback da primeira transação. A suíte também verifica QR/cópia, assinatura, aplicação, recebedor, meio de pagamento, valor, estorno, histórico autorizado e idempotência de crédito.

## Recuperação
`recovery.mjs` é interno e nunca deve ser exposto por HTTP. É bloqueado antes de consultar a fila se o vínculo de teste não estiver verificado. Só recupera um pedido já vinculado por meio de GET autenticado no provider e usa a mesma operação atômica de liquidação que o webhook. Os testes simulam notificação não entregue, erro temporário, resposta perdida após commit e trabalhador interrompido.

Ainda faltam a fila persistente e o agendador do Beta. O adaptador deve registrar a entrada na mesma transação do vínculo do pedido, selecionar atomicamente itens elegíveis sob `FOR UPDATE SKIP LOCKED`, incrementar tentativas com relógio de banco, expirar leases, e só aceitar conclusão para o token vigente. Encaminhar estouros de tentativas para revisão; jamais expor esse armazenamento a anon/authenticated ou guardar payloads/QR nele. Pedido que não recebeu ID na criação é caso distinto: não tentar novo pagamento; exigir revisão ou repetir somente a mesma chave persistida de idempotência quando a ligação da aplicação estiver validada.

A carteira e a consulta administrativa aqui são componentes testáveis, não a tela administrativa publicada. Antes de abrir o Beta financeiro, testar separadamente uma notificação genuína da aplicação, projeção do histórico no painel e recuperação persistente, sem tocar na produção.

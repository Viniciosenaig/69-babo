# 69 BABO • Checkout Transparente Pix — candidato Beta

Esta pasta não é uma implantação nem um checkout utilizável. A branch parte de
`fix/checkout-orders-pix-beta-20261223` e não modifica `main`, `beta-public`,
a rota Checkout Pro, os preços, monetização ou o layout oficial.

## Implementado e reproduzível localmente

- `provider.mjs`: contrato Orders automático, apenas `pix/bank_transfer`; valor
  do pedido imutável; autenticação de notificações com o ID original; confirmação
  por consulta autenticada e validação explícita de aplicação, recebedor, pedido,
  pagamento, valor e evidência de liquidação. Sem cartões, redirecionamento ou fallback.
- `beta-service.mjs` e `pix-wallet-beta.mjs`: serviços injetáveis para conectar
  à carteira Beta, exibir QR/Pix copia e cola apenas enquanto válido, acompanhar o
  status, e consultar registros administrativos sanitizados com OWNER + MFA.
  Sem transporte habilitado por padrão. QR PNG produzido localmente do Pix validado.
- `schema-lab.sql`: fixture PostgreSQL isolada; uma transação por crédito,
  unicidade por pedido/pagamento e trilha de observações. Não é uma migration aplicada.
- Rode `npm install --ignore-scripts` e `npm test` com Node 22+; o teste do runtime
  requer o binário workerd distribuído por Miniflare para a arquitetura local.
  Testes usam identidades, requisições e fundos fictícios. Nada é enviado ao provedor.

## Bloqueios para o ensaio remoto

1. Confirmar aplicação configurada como **Checkout Transparente / Orders**, vinculada
   ao recebedor da empresa, com credencial emitida no painel **Teste** e assinatura
   de Teste própria. A aplicação Checkout Pro 4133521703510974 não deve ser usada
   como se fosse Transparente; a divergência do chamado WCS-63088 não foi dispensada.
2. Implementar o cabo de produção **somente no Beta**: reutilizar autenticação do
   testador, política de catálogo e reserva, e adicionar armazenamento/RPC segregados
   por produto. A RPC antiga aceita IDs do Pro, não serve para Orders do
   Transparente. Vincular o crédito de teste existente uma única vez, na mesma
   transação, com auditoria e tratamento de reversões; não espelhar saldos em dois
   livros. Administrador: OWNER verificado com AAL2, sem segredos, QR ou dados do pagador.
3. Integrar os componentes ao contêiner existente da carteira Beta e área
   administrativa exclusiva de teste, sem alterar o shell do site oficial.
   Confirmar CSP de QR apenas no Beta. Publicar o worker e Edge Function separados,
   desligados por padrão; configurar somente credenciais de teste em segredos.
4. Homologar um pedido de 100 moedas por R$ 5,99 no Mercado Pago Sandbox, com
   QR mostrado exclusivamente em área restrita, confirmação simulada do provedor
   e nova consulta server-side; reentregar a notificação e verificar um só crédito.
   O guia APRO do provedor apresenta valor de exemplo diferente: não pressupor que
   esse teste de R$ 5,99 passou. Não escanear Pix com conta real. Se os IDs
   divergirem novamente, não exibir o QR, não resolver por alias improvisado e não creditar.

Referências oficiais:
- https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-integration/websites/pix
- https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/integration-test/pix
- https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/notifications

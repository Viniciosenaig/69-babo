# Migração Checkout Pro — Orders (21/12/2026)

O painel Mercado Pago exibe aviso de descontinuação de Preferences. O proprietário criou a aplicação de Checkout Pro com Orders em Teste e informou ter inserido o token de teste e a assinatura do webhook no painel separado da Beta (não verificados por consulta direta). Nenhuma credencial em Git ou neste documento. Nenhuma cobrança ativa.

## Implementação candidata
- `server/mercadopago-orders-sandbox.mjs`: contrato server-only, sem cliente de rede ou escritor de saldo. Monta requisição POST /v1/orders de um pedido previamente reservado, com valor exato em centavos, chave UUID idempotente, email sintético e moeda validada na resposta. Exige ORDTST, usuário vendedor e aplicação esperados, moeda BRL, referência do pedido e URL HTTPS exata no checkout brasileiro. Nunca aceita ID produtivo. O endereço de teste neste fluxo usa o domínio brasileiro normal com order ID de teste; a URL de Preferences não serve para este contrato.
- Valida notificação com assinatura HMAC do ID da query, request-id e timestamp, ambiente e identificadores esperados. Normalização de ID alfanumérico e janela de replay são políticas a confirmar com notificação real do fornecedor.
- Somente GET autenticado da order correspondente pode alimentar a normalização. Resultado integral e acreditado, pagamento único acreditado, valor e conta de destino conferidos: apenas candidato a crédito. Eventos ambíguos, estornos, múltiplos pagamentos, contestação ou divergência exigem revisão. O repositório transacional precisa validar unicidade e frescor; este contrato não grava moedas.
- 57 testes unitários sintéticos novos, 458 no conjunto local. Sem teste externo, sem deploy e sem conexão com carteira, cadastro ou dinheiro real.

## Pendências antes do ensaio real
1. Verificar os segredos no ambiente Beta sem imprimir valores; fixar o ID da aplicação de teste e da conta vendedora de teste.
2. Adaptar Edge Functions Beta e banco transacional existente para IDs ORDTST/PAY, guardar ID da order e reconciliar estados, efeitos de estorno e contestação. Não converter IDs em números nem reaproveitar o esquema de Preferences sem migração. Revisar política de nonce/reentrega, dados de pagamento, validade/consulta e permissões.
3. Teste de ponta a ponta sandbox: assinatura da notificação de teste, pagamento aprovado/rejeitado/pendente e estorno, sem saldo real. Confirmar que a plataforma não libera crédito por retorno do navegador ou webhook não confirmado, nem duplica créditos.
4. Confirmar que o modelo comercial é aceito pelo provedor antes de ativar produção; não habilitar cobranças reais antes da auditoria de segurança e financeira.

Documentação oficial:
- https://www.mercadopago.com.br/developers/pt/docs/checkout-pro-orders/create-order
- https://www.mercadopago.com.br/developers/pt/docs/checkout-pro-orders/notifications
- https://www.mercadopago.com.br/developers/pt/docs/checkout-pro-orders/payment-management/status/order-status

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

## Ensaio do transporte e persistência na Beta
- SQL candidato `server/recharge-beta-orders-draft.sql`: reserva com preço do catálogo e conta/sessão autorizadas; vínculo imutável ORDTST + conta + aplicação; eventos monotônicos, idempotentes e privados; crédito único integrado ao saldo **fictício**; qualquer controvérsia ou reembolso retém todo o lote para revisão, sem estorno automático. Reutilização de pagamento e identificadores produtivos negados. A interface mantém o formato anterior, mas não expõe IDs externos. O preflight legado é bloqueado quando aplicação Orders é configurada.
- `tests/recharge-beta-orders-draft.sql` passou em transação de rollback no PostgreSQL Beta: RLS/ACL, gate, sessão, preço, reserva e retry, associação imutável, crédito, duplicidade, evento antigo, reembolso em revisão, pagamento reutilizado e status do cliente. Schema temporário e usuários sintéticos não permaneceram após rollback.
- `server/beta-recharge-orders-edge.mjs`: funções Checkout/Webhook prontas para deploy **fechado** na Beta. Exigem os segredos já nomeados e identificadores `MP_TEST_COLLECTOR_ID`, `MP_TEST_APPLICATION_ID`, flags de sandbox, JWT/conta convidada e teste de vendedor autenticado antes do POST. A marca de conta de teste, a assinatura real e o formato exato do checkout precisam ser validados com o provedor. Não imprimir segredos. Não se aceita fallback produtivo.
- 12 novos testes HTTP com transporte simulado, 470 testes locais ao total. Nenhum pagamento externo testado. Nenhuma transferência ou cobrança real autorizada por esta entrega.

## Implantação fechada confirmada
- 21/12/2026: migração `recharge_beta_orders_closed` aplicada exclusivamente ao projeto Beta após ensaio com ROLLBACK. As duas Edge Functions Beta (checkout e webhook) estão ACTIVE, versão 4. Checkout exige JWT, webhook autentica o provedor por assinatura; os RPCs de conciliação não podem ser invocados por anon/authenticated.
- Conta do proprietário incluída exclusivamente na lista de testadores Beta. Após a mudança: gate desativado; um testador; zero pedidos, zero créditos. Aplicação e vendedor ainda não vinculados. O ambiente oficial não foi alterado nesta etapa.
- A auditoria retornou RLS habilitada sem políticas no schema privado (intencional, negar acesso direto) e aviso preexistente de proteção contra senhas vazadas desativada. Revisar antes do lançamento: https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection .
- Restam IDs de vendedor e aplicação, configuração segura e verificação em tempo real das credenciais, flags sandbox, teste externo de checkout/notificação e aprovação comercial antes de qualquer dinheiro real.


## Revalidação de segurança em 21/12/2026
- O checkout consulta o RPC de status com o JWT do próprio testador, antes de consultar o Mercado Pago. Gate desligado, usuário não elegível, sessão inválida ou modo divergente interrompem o fluxo sem requisição ao fornecedor. A reserva transacional segue como autoridade para conta, aplicação e preço.
- 70 testes locais dos dois arquivos de testes de Orders passaram, incluindo negação de chamadas ao fornecedor com gate desligado. O banco Beta tem o schema privado instalado, zero pedidos/créditos e gate desligado; os quatro RPCs Orders negam execução a anon/authenticated e permitem service_role.
- A elegibilidade comercial não foi aprovada. O modelo de marketplace, moedas, presentes, conteúdo de criadores 18+ e saques precisa ser informado integralmente ao Mercado Pago e aprovado antes de produção. Não mascarar o objeto das transações. Nenhum serviço contratado, nenhum pagamento externo ou real executado.

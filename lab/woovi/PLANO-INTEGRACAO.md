# Woovi no 69 BABO Aurora — plano de integração por etapas
30/12/2026 • ambiente fechado Beta. Não autoriza cobranças reais ou novos custos.

## Prioridade 1 — Recebimento Pix e integridade financeira
- Cobrança dinâmica por pedido, QR e BR Code sem e-mail quando API permite. Identificador estável, valor e destinatário validados server-side. Reconsulta antes de retry.
- Webhook RSA-SHA256 com a chave exclusiva do Sandbox, assinatura sobre bytes originais. Apenas o pulso de cadastro assinado recebe 200 sem efeitos; pagamento requer confirmação independente por API.
- Consultar a cobrança e a transação, depois GET /api/v1/charge/{correlationID}/refund. Lista ausente, indisponível ou não vazia impede crédito. Escopo a acrescentar no Sandbox: CHARGE_REFUND_GET_LIST (somente leitura).
- Os 12 escopos existentes não são equivalentes a permissões ilimitadas. Manter separados os AppIDs de teste e produção.
- Antes de abrir o gate de emissão, provisionar apenas pedido e operador de teste autorizado. Após ensaio, fechar gate e preservar evidências.

## Prioridade 2 — Atendimento e transparência (a implementar)
- Histórico de compras com status claros: pendente, pago, expirado, em análise, devolvido.
- Recibo PDF de Pix recebido (RECEIPT_GET_BY_TYPE), condicionado à titularidade do pedido e pagamento confirmado. Nunca expor AppID, PDF de outro usuário ou dados bancários desnecessários.
- Painel financeiro administrativo com reconciliação, notificações pendentes, transações e extrato (STATEMENT_GET). Paginação, minimização de informações pessoais e resultados não expostos ao cliente.
- Eventos de expiração e devolução: atualizar status, registrar ocorrência, encaminhar divergências para revisão. Não creditar transferência avulsa sem pedido. Reembolso financeiro permanece manual e sujeito a autorização específica.

## Prioridade 3 — Monetização (a implementar depois da homologação)
- VIP mensal: Pix Automático com consentimento explícito no banco do pagador, aviso claro, cancelamento e confirmação de cada parcela. Não substituir pagamentos individuais nem mudar preços sem autorização.
- Ads, Boost e VIP avulso: cobrança dinâmica individual associada à modalidade e validade do pedido.
- Ganhos de criadores: manter a regra comercial atual e saques manuais; avaliar split ou subconta apenas após validação contratual, contábil e operacional. Não conceder poderes de saque, transferência, contratação de empréstimo ou operação de ativos digitais automaticamente.
- Mercado Pago e Asaas: manter intocados e disponíveis segundo configuração existente; não migrar transações históricas.

## Evidência e limites
A integração de cadastro Woovi respondeu HTTP 200 no Sandbox em 30/12; isso não equivale a pagamento homologado. A correção de conciliação nesta branch possui teste local independente (node --test lab/woovi/reconciliation.test.mjs). Os testes usam fixtures e não acessam provedor nem banco real. Não ativar produção antes de emissão, pagamento simulado, reconciliação, crédito único, falhas e devoluções validados em conjunto.

## Documentação oficial
- https://developers.woovi.com/docs/refund/charge-refund-get-all-api
- https://developers.woovi.com/en/docs/apis/api-scopes
- https://developers.woovi.com/en/docs/webhook/seguranca/webhook-sandbox-public-key
- https://developers.woovi.com/docs/pix-automatic/pix-automatic-what-is-it
- https://developers.woovi.com/api-redoc

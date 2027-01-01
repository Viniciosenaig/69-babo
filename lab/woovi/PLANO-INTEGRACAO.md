# Woovi no 69 BABO Aurora — plano de integração por etapas
30/12/2026 • ambiente fechado Beta. Não autoriza cobranças reais ou novos custos.

## Prioridade 1 — Recebimento Pix e integridade financeira
- Cobrança dinâmica por pedido, QR e BR Code sem e-mail quando API permite. Identificador estável, valor e destinatário validados server-side. Reconsulta antes de retry.
- Webhook RSA-SHA256 com a chave exclusiva do Sandbox, assinatura sobre bytes originais. Apenas o pulso de cadastro assinado recebe 200 sem efeitos; pagamento requer confirmação independente por API.
- Consultar a cobrança e a transação, depois GET /api/v1/charge/{correlationID}/refund. Lista ausente, indisponível ou não vazia impede crédito. O escopo de leitura CHARGE_REFUND_GET_LIST foi validado no Sandbox em 01/01/2027.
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

## Registro anterior de 30/12/2026
A integração de cadastro e o webhook de pagamento Woovi responderam HTTP 200 no Sandbox em 30/12. A reconciliação autenticada recuperou o pedido que havia falhado, retornou `credited` e, ao repetir, `already_credited`. SQL confirmou 2 pedidos, 2 créditos e 200 moedas fictícias, com gate desativado. A nova chave nomeada foi verificada com HTTP 200 e `backendKey: named`, sem alteração do total. 13 testes independentes locais passaram. A correção de conciliação nesta branch possui teste local independente (node --test lab/woovi/reconciliation.test.mjs). Os testes usam fixtures e não acessam provedor nem banco real. Não ativar produção antes de emissão, pagamento simulado, reconciliação, crédito único, falhas e devoluções validados em conjunto.

## Homologação de 01/01/2027 — Supabase Beta e Woovi Sandbox

- Para repetir os testes locais, instalar @electric-sql/pglite 0.6.4 em ambiente descartável e executar `node --test lab/woovi/edge.test.mjs lab/woovi/reconciliation.test.mjs` com Node 24. Resultado de 19 testes aprovados.
- Instalação nova usa supabase-beta-woovi.sql. Em instalação Beta existente com suporte ao identificador curto E555, aplicar lab/woovi/beta-retry.sql com a liberação fechada. Para pedidos conhecidos e bloqueados, a função devolve HTTP 503 para permitir nova tentativa. Um pedido desconhecido continua ignorado. A migração preserva a execução exclusiva pelo backend.
- Criado o segredo WOOVI_BETA_OPERATOR_KEY exclusivamente no Beta. O AppID do Sandbox permitiu CHARGE_GET, CHARGE_POST, TRANSACTION_GET e CHARGE_REFUND_GET_LIST. A API indicou ausência por HTTP 400 com o campo error igual a “Cobrança não encontrada”. Aceitar só essa resposta exata ou 404 para pedido sem vínculo. Reconsultar antes de repetir qualquer emissão.
- Ensaio de backend com um pedido do laboratório de 599 centavos simulados e 100 moedas fictícias. QR e BR Code válidos sem dados de cliente. Repetir a emissão recuperou a cobrança sem novo POST à Woovi. A chamada ao simulador terminou sem resposta direta utilizável. A reconsulta confirmou COMPLETED e lista vazia de devoluções. O webhook assinado recebeu HTTP 200 em 01/01/2027 às 19:13:14 UTC, com registro credited e um único crédito SQL.
- Oito reprocessamentos autenticados em dois grupos de quatro retornaram already_credited. A base passou de dois pedidos e dois créditos (200 moedas) para três pedidos e três créditos (300 moedas). Foram simulados cinco retornos da consulta de devoluções no Beta, incluindo 403, 503, lista ausente, devolução pendente e confirmada. Todos foram bloqueados antes de tentar creditar. Nenhuma devolução financeira foi iniciada.
- Encerramento com liberação SQL desativada e função v29 sem rotas temporárias de teste. A aprovação cobre o percurso do pedido de laboratório ao crédito no Beta. Não cobre o checkout público, o lançamento comercial, a carteira oficial ou estorno posterior ao crédito.

## Documentação oficial
- https://developers.woovi.com/docs/refund/charge-refund-get-all-api
- https://developers.woovi.com/en/docs/apis/api-scopes
- https://developers.woovi.com/en/docs/webhook/seguranca/webhook-sandbox-public-key
- https://developers.woovi.com/docs/pix-automatic/pix-automatic-what-is-it
- https://developers.woovi.com/api-redoc

## Rotação de credenciais do Beta
- Chave administrativa antiga `default` revogada; chave nomeada `beta_backend_20261230` criada e validada. Chave pública e credenciais legadas preservadas. Não registrar valores em logs, frontend ou repositório.
- As funções implantadas `beta-asaas-health`, `beta-asaas-wallet-lab`, `beta-asaas-static-qr-qa`, `beta-recharge`, `beta-recharge-webhook` e `beta-woovi-pix` agora leem a chave nomeada; preservar essa configuração em implantações futuras. Os Workers financeiro e Beta não apresentaram dependência de chave administrativa Supabase. Uma eventual integração externa não inventariada deve ser revisada.
- `WOOVI_BETA_RECOVERY_KEY` é um segredo aleatório exclusivo da rota de conciliação Beta, sem capacidade de gerar cobrança. Não reutilizar em produção.

## Bloqueios de produção registrados em 30/12/2026, fora do ensaio Beta
- O e-mail automático de ativação da conta não representa aprovação comercial específica do modelo 69 BABO. A política geral da Woovi restringe pornografia e conteúdo adulto: https://developers.woovi.com/docs/faq/faq-general-policies . Solicitar avaliação explícita do escopo +18 sensual não explícito e da monetização por moedas/presentes, sem omitir a atividade.
- AppID de produção criado em 29/12 foi notificado com escopos de consulta, sem `CHARGE_POST` e `CHARGE_REFUND_GET_LIST`. Confirmar escopos atuais somente após aprovação comercial.
- Não existe função Woovi no Supabase oficial; o runtime de carteira existente é Mercado Pago. Desenvolver adaptador isolado para produção, com ledger oficial, preços server-side, verificação de titularidade, destinatário, valor, identificadores, devoluções e `account.environment=PRODUCTION`, chave de assinatura de produção, processamento idempotente e revisão de disputas, sem usar IDs ou chaves do Sandbox. Homologar e manter gates de emissão e crédito fechados até aprovação e conclusão dos testes.

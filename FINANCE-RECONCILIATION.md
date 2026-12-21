# BABO WALLET — critérios de liberação financeira

Estado: operações reais bloqueadas. Este documento define requisitos pendentes, não certifica implementação.

## Conciliação
- Moedas compradas não são sacáveis.
- Ganhos de presentes, na referência de 45.000 micros de BRL por moeda: 13.500 micros (30%) para o criador e 31.500 micros (70%) para a plataforma, antes de taxas.
- Estorno integral: compensar débito do comprador e ganhos do destinatário exatamente uma vez.
- Conciliar registros legados antes de calcular saldo sacável. Não misturar totais de origens diferentes sem rastreabilidade.
- Serializar alterações de saldo por conta; testar concorrência, duplicidade e falhas.

## Decisões OWNER
- Validar identidade e AAL2 no servidor; negar demais contas.
- Bloquear solicitação durante análise; verificar estado esperado e saldo reservado.
- Gravar decisão e justificativa no registro de auditoria na mesma transação que a mudança de estado.
- Não tratar aprovação como pagamento. Registrar comprovante e confirmação separadamente.
- Definir estado de rejeição e liberação de reserva antes de habilitar rejeições.

## Critérios de aceite
- Testar acesso anônimo, usuário comum, OWNER AAL1 e OWNER AAL2.
- Testar aprovação repetida, decisões concorrentes e rollback da auditoria.
- Testar primeiro saque de R$ 50 e posteriores de R$ 100, titularidade PIX e taxas.
- Confirmar prazo de cinco dias úteis, notificações e suporte.
- Manter pagamentos, saques e estornos bloqueados até aprovação dos testes.

## Recarga — auditoria e laboratório de 21/12/2026

Consulta sem escrita ao banco oficial: dez pacotes coincidem com o catálogo da candidata; não há pedidos de pagamento/recarga, créditos de recarga, lançamentos financeiros ou saques registrados nas tabelas verificadas. Não há comprovação produtiva aprovada de identidade/idade. Os portões de presentes LIVE e de mídia paga estão fechados.

A Edge Function Mercado Pago atualmente ativa trata publicações, não os pacotes de moedas. Antes de abrir o produto, substituir/restringir o checkout legado: exige autenticação, validação de liberação/consentimento/moderação de conteúdo e preço do servidor, reserva idempotente, proteção contra duplicidade, conferência da conta recebedora e ambiente, tratamento de estorno e conciliação com a carteira. O endpoint de notificações precisa ser separado do endpoint JWT do usuário e verificar a assinatura do provedor, vincular o ID assinado ao recurso consultado, consultar o objeto de pagamento pela API autenticada e rejeitar divergências. Não confiar em redirecionamento de sucesso do navegador.

Novo módulo server-only `server/recharge-sandbox.mjs` e suíte `tests/recharge-sandbox.test.mjs`: contrato de recarga isolado e desligado por padrão. Sessões e comprovações são sintéticas; preço vem do catálogo, pedido é reservado atomicamente no simulador, e uma preferência ambígua não é repetida automaticamente. Apenas checkout sandbox é aceito. Verificar assinatura e janela temporal, pagamento consultado, moeda, preço exato, ambiente, conta recebedora, referência e preferência. Crédito fictício único; estorno total não consumido compensável uma vez; divergências, estorno parcial, consumido e contestação congelam o saldo fictício para revisão. Nenhum saldo comprado é sacável. Não há chamada de rede ou credencial do provedor neste módulo.

Pendências obrigatórias:
- Implementar adaptador PostgreSQL transacional com catálogo e locks exclusivos, privilégios mínimos, idempotência persistente, trilha de eventos, conciliação do saldo e efeitos sobre os ganhos decorrentes do consumo. Testar com conexões concorrentes e rollback.
- Confirmar elegibilidade do modelo comercial (criadores, conteúdo, moedas pré-pagas, presentes, saques) junto ao provedor. Credenciais de teste devem ser configuradas no ambiente isolado por canal seguro, não em chat, Git ou frontend. Observar eventual requisito de identificação/KYC e política do gateway.
- Implementar adaptador Mercado Pago na infraestrutura backend separada; conferir a assinatura/host/formatos na integração real de teste. `preference_id` e `observed_at` no contrato interno são campos normalizados: obter vínculo confiável da preferência pelo recurso apropriado da API e revisão temporal confiável; não assumir que a resposta de pagamento bruta os contém. A janela de 5 minutos é uma política do laboratório, que deve ser confrontada com reentrega e reconciliação real.
- Efetuar pagamento aprovado/recusado/pendente/estornado em conta de teste, sem saldo real, e conferir notificações e conciliação; rever autorização de acesso à recarga em plataforma +18 e testar a proteção real de idade. Habilitar cobrança real separadamente somente após critérios de aceite.
- Manter a divisão 70/30 na geração de ganhos por presente/conteúdo, e não entregar antecipadamente 30% da compra de moedas a um criador desconhecido. Conferir taxas e sustentabilidade das promoções frente ao preço efetivo dos pacotes; contabilidade, reserva e política de restituição exigem revisão final.

Referências do fornecedor: https://www.mercadopago.com.br/developers/pt/docs/checkout-pro/overview ; https://www.mercadopago.com.br/developers/pt/docs/checkout-pro/payment-notifications ; https://www.mercadopago.com.br/developers/pt/docs/checkout-pro/integration-test/test-accounts . O laboratório não certifica compatibilidade com a API real nem aprovação comercial.

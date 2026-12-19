# Próxima etapa da BABO Wallet: homologação da recarga Mercado Pago
  
19/12/2026 — este trabalho **não habilita pagamentos reais**, nem cria uma preferência ou crédito comercial.

## Auditoria da produção
- Os dez pacotes do catálogo conferem com `babo_recharge_packages` (inclusive pacote de boas-vindas apenas para a primeira compra). Não foram alterados valores.
- Confirmado: zero ordens/créditos de recarga, zero débitos/recebimentos de presente, zero atribuições LIVE, zero estornos e zero saques; os dois portões financeiros de LIVE permanecem falsos. A configuração segue 70% plataforma e 30% criador.
- Existe uma Edge Function oficial `mercadopago` (v2) voltada a compras de publicações e não à carteira; zero ordens/compras legadas e zero publicações pagas. Ela não homologou a compra de moedas e não deve ser reaproveitada como se fosse uma integração de recarga pronta. Há verificação JWT no gateway, enquanto a origem do webhook usa assinatura própria; a rota de webhook precisa de configuração apropriada e teste independente. Não foi feita chamada para criar compra ou verificar credenciais. Nenhuma alteração na produção.
- O beta não tem Edge Function de pagamento instalada. Não há evidência de credenciais de teste e aprovação comercial do produto pelo provedor. O ensaio de presentes e transações temporárias já registrado no beta não substitui a recarga nem o saque homologados.

## Código novo
`finance/mercadopago-sandbox.mjs` é um módulo servidor não publicado, fora de beta-public. Verifica assinatura de notificação (ID da URL e corpo, timestamp, HMAC e ambiente), consulta **somente leitura GET** em origem oficial fixa e rejeita resposta real, exige conta recebedora, identificador de pedido, moeda BRL, valor em centavos exatos, pagamento aprovado/acreditado e nenhum montante estornado. Repetição do mesmo pagamento já contabilizado é distinguida de conflito. A quantidade de moedas vem do pedido, não do cliente/provedor.

`node --test tests/mercadopago-sandbox.test.mjs`: 27 testes aprovados; API, credenciais, eventos e pagamentos são fixtures locais. A janela de assinatura de 300 segundos (limite configurável até 900s) e condição de estorno zero são escolhas conservadoras de homologação; validar reentregas legítimas com o provedor antes da implantação. O retorno credit_candidate **não** grava nem autoriza sozinho um crédito; exige transação SQL independente, unicidade global do pagamento, ordem, chave de idempotência, reserva de oferta de primeira compra, sessão e elegibilidade. Não há endpoint, checkout, chave secreta, webhook publicado, integração operacional ou pagamento real nesta alteração.

## Caminho para liberar os dois fluxos solicitados
1. Na aplicação Mercado Pago existente, confirmar elegibilidade comercial do modelo de negócio, contas de teste e configurações de webhook. Utilizar credenciais de teste somente em ambiente servidor isolado; jamais copiá-las para chat/código público. Fontes oficiais: https://www.mercadopago.com.br/developers/pt/docs/checkout-pro-preferences/test-accounts e https://www.mercadopago.com.br/developers/pt/docs/checkout-pro-preferences/payment-notifications.
2. Implementar criação de oferta/recarga e confirmação de pagamento com credenciais de teste, assinatura, consulta direta e transação atômica de aprovação/crédito no banco beta, separados da recarga oficial. Testar resultado aprovado, negado, pendente, duplicado, estorno parcial/integral e contestação.
3. Executar a homologação de presentes entre contas, concorrência real e Android/iPhone; concluir integração de transporte e regras de elegibilidade. Manter media e saques separados.
4. Homologar cálculo líquido de ganhos, reservas, titularidade do PIX, AAL2 OWNER, transições de análise, evidência de liquidação manual, devolução de reservas e auditoria. Primeiro saque R$50, posteriores R$100 conforme regras vigentes. Não tratar aprovação como transferência.
5. Somente após aprovação técnica e comercial, habilitar a recarga de produção por etapas, verificar uma operação consentida e os registros, liberar presentes e, separadamente, saques. Não alterar os portões da LIVE nem de mídia para habilitar só recarga.

## Teste transacional local da recarga
- `finance/sandbox-wallet-lab.sql` e `tests/sandbox-wallet-lab.test.mjs`: registrados para reprodução em PostgreSQL local (PGlite). Todas as tabelas são temporárias, sem função pública, conta real, acesso à carteira ou chamada ao provedor.
- Duas identidades/duas ofertas fictícias: preço e moedas ficam gravados na ordem; segunda reserva do pacote de boas-vindas bloqueada; repetição do pedido e do pagamento não credita duas vezes; pagamento reutilizado em outra conta e ambiente real são rejeitados. Rollback deixa pedido e crédito íntegros.
- Resultado: 27 testes do adaptador e um ensaio transacional com múltiplas verificações. Não demonstra concorrência no Supabase, entrega de webhook, checkout de teste do Mercado Pago, estorno ou PIX.

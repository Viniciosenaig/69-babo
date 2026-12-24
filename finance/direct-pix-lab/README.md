# Pix direto: conciliação automática (ensaio local)

Decisão: o Pix entra diretamente na conta da empresa e o 69 BABO libera as moedas só após conciliar o recebimento confirmado com o pedido. Não depende do Checkout Pro. O cliente não pode confirmar o próprio pagamento.

Esta pasta não é uma migração de implantação. Usa IDs sintéticos, um banco de ensaio e um marcador explícito de execução local; não há chave Pix, integração bancária, acesso ao extrato nem saldo utilizável. Para rodar, instale @electric-sql/pglite no ambiente de testes e execute `node --test finance/direct-pix-lab/direct-pix-reconcile.test.mjs`.

Antes de habilitar o Beta: identificar a instituição da conta que receberá o Pix; verificar se a API autenticada dessa conta fornece um ID estável do recebimento, conta destinatária, valor, moeda, data, status liquidado e uma referência que possa ser ligada sem ambiguidade ao pedido. O backend deve obter a transação da fonte oficial. Se a instituição não retornar referência suficiente para um Pix comum, uma coincidência de valor ou comprovante enviado pelo cliente nunca autoriza o crédito. O pedido permanece pendente para revisão. Não publicar chave real, ligar cartões, abrir checkout nem ativar produção.

A aprovação é automática apenas para recebimentos confirmados e identificados. Nas demais situações, não há crédito. O protótipo preserva o valor definido no pedido e usa uma única operação atômica com unicidade por pedido e identificador da transferência. O pacote usado no ensaio é o existente de 100 moedas por R$ 5,99.

## Instituição escolhida: Mercado Pago

O [relatório Dinheiro em conta via API](https://www.mercadopago.com.br/developers/pt/docs/reports/account-money/api) é uma fonte documentada de conciliação em lote. A documentação consultada não comprova que um Pix espontâneo para chave fixa traga referência individual do pedido do 69 BABO nem que gere webhook imediato. Não habilitar crédito com base apenas no valor ou em anexos. Uma alternativa que preserva o recebimento na conta Mercado Pago é [Pix individual do Checkout API com Orders](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-integration/websites/pix), com validação em Sandbox antes de qualquer liberação e sem confundir o fluxo com Checkout Pro. A alternativa muda a forma de iniciar o pagamento e não foi escolhida ou implantada.
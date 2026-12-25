# Liberação pública do Pix: critérios e roteiro
**Estado: BLOQUEADO.** Este documento não ativa Pix, não agenda emissão e não muda preços, pacotes, monetização nem o layout.

## Evidência atual
- Carteira da branch `main`: botão de recarga Pix desativado. O código de Checkout Transparente está em uma branch Beta divergente; não fazer merge integral sobre `main`.
- O piloto de produção foi recusado pelo Mercado Pago antes de apresentar um QR pagável, inclusive com pagador voluntário distinto, seguindo a orientação do suporte. Não houve valor recebido, confirmação de pagamento nem crédito de moedas.
- A consulta autenticada em produção identificou a aplicação e o recebedor esperados nos pedidos recusados. Isso não demonstra o retorno de um pagamento aprovado. As respostas no Sandbox apontaram para uma aplicação de teste sintética; manter separação e validação por ambiente. A associação específica ainda demanda confirmação técnica.
- O receptor de produção do piloto é somente de observação. Ele não liquida pedidos, não credita moedas e não é a rota financeira pública. Uma rejeição de requisição sem assinatura não comprova o fluxo de uma notificação genuína de pagamento aprovado.

## 1. Reavaliar ao final da janela de segurança
- Verificar o parecer do Mercado Pago no atendimento existente, sem considerar o prazo de 24 horas uma aprovação automática. Não emitir nova cobrança só porque passou o prazo.
- Se o Mercado Pago orientar nova tentativa controlada, registrar a orientação, as condições acordadas e o escopo do teste. Manter carteira pública desativada e nunca tentar contornar rejeições de risco.

## 2. Fechar o Beta financeiro
- Portar seletivamente as alterações de Orders/Pix para uma branch atualizada, preservando os fluxos da `main`. Não levar segredos, dados do piloto ou SQL de fixture ao deploy.
- Testar carteira com conta convidada: valor definido no backend, QR e cópia e cola do mesmo pedido, expiração, acesso de outro usuário negado, painel somente para o papel autorizado, sem oferecer cartão.
- Homologar fila privada e agendador no Beta: falha de rede antes/depois da resposta, reentrega, concorrência, retomada após expiração do bloqueio de execução e encaminhamento para revisão. Nunca emitir novamente com chave de idempotência diferente para o mesmo pedido.
- Verificar crédito atômico e único, histórico no painel, conciliação e o tratamento de estorno/reembolso. Um pedido pendente, recusado, divergente ou cuja assinatura falhe não deve creditar.

## 3. Homologar produção em acesso restrito
- Nas condições confirmadas pelo suporte, verificar criação de um piloto Pix com o valor e recebedor corretos. Registrar de forma privada os IDs e a referência na criação, no webhook e na consulta autenticada.
- A assinatura da notificação só autentica a entrega; não liquidar com base apenas no corpo do evento. Confirmar na API Orders aplicação, recebedor, pedido, meio, moeda, valor pago e estado autorizado. Validar que webhook e recuperação não provocam crédito duplicado. Respeitar a distinção entre o piloto de observação (sem moedas) e a homologação da carteira (crédito testado no ambiente apropriado antes da abertura).
- Segregação de credenciais e associação da aplicação verificada por ambiente, sem adicionar IDs observados a uma lista de permissão só para desbloquear o fluxo.

## 4. Abrir de forma controlada somente após passar as etapas
- Deixar emissão pública desativada por padrão no backend, com uma chave de desligamento da entrada de novos pedidos. Primeiro publicar só o que foi homologado, exclusivamente Pix.
- Na abertura, acompanhar recusas, divergências de conciliação e duplicidades. Diante de incidente, parar novas emissões, preservar os pedidos existentes e reconciliar valores recebidos; não apagar registros nem interromper a conciliação.
- Evidências mínimas: um piloto aprovado, notificação assinada genuína, consulta de reconciliação sem divergências e teste de crédito único, de falhas e do painel. Sem essas evidências, o estado segue bloqueado.

Referências oficiais: [Consultar pedido](https://www.mercadopago.com.br/developers/pt/reference/online-payments/checkout-api/get-order/get) e [Notificações Orders](https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/notifications).
